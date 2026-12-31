"use strict";
/*
 * Saque automático pelo Mercado Pago (dono, 22 Dez 2026: "Pix do saque automático": você aprova no Cofre e o Pix sai
 * sozinho). API de Payouts: POST /v1/payouts com transação Pix para a chave CPF do jogador.
 *
 * Mesmo desenho do saque pelo Asaas (src/asaas.js), pensado para NUNCA mandar dois Pix:
 *  1. Reserva no banco ANTES de chamar o Mercado Pago (clique duplo não manda 2 Pix).
 *  2. Toda tentativa do mesmo saque usa a MESMA chave de idempotência e a MESMA referência externa: repetir o pedido
 *     devolve o payout que já existe em vez de criar outro (e o Mercado Pago recusa referência repetida).
 *  3. Sem resposta clara (rede caiu, 5xx): fica "incerto". "Tentar de novo" é seguro pelo item 2.
 *  4. O saque só vira "pago" quando a consulta na API do Mercado Pago diz que a transação deu certo
 *     (conferência sozinha a cada 2 minutos e no aviso do Mercado Pago). Falha libera para tentar de novo.
 * O destino é sempre a chave Pix do tipo CPF do saque: só o próprio dono do CPF consegue cadastrar essa chave.
 *
 * Ligar: MP_SAQUE_AUTOMATICO=1. Com token de teste (TEST-...) vai sem assinatura. Em produção o Mercado Pago exige
 * a assinatura X-signature (Ed25519 do corpo, em base64): a chave privada fica em MP_SAQUE_CHAVE_PRIVADA (PEM) e a
 * pública é enviada à equipe de Integrações do Mercado Pago. Gerar as duas:
 *   openssl genpkey -algorithm ed25519 -out mpprivate.pem && openssl pkey -in mpprivate.pem -pubout -out mppublic.pem
 * Teste local (BH_PAGAMENTO_SIMULADO=1 sem token): o Pix é simulado e cai na conferência seguinte.
 */
const crypto=require("node:crypto");
const store=require("./store");
const {config}=require("./config");

const API="https://api.mercadopago.com";
const resKey=wid=>"mp:saque:"+Number(wid);
const ESTADOS_ATIVOS=["enviando","enviado","incerto","pago"];

function setting(key){const r=store.row("SELECT value FROM hidra_settings WHERE key=?",key);if(!r)return null;try{return JSON.parse(r.value);}catch{return null;}}
function putSetting(key,value,actor){store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,?,?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,key,JSON.stringify(value),String(actor||"sistema"),new Date().toISOString());}
const delSetting=key=>store.run("DELETE FROM hidra_settings WHERE key=?",key);
const cpfDigits=v=>String(v??"").replace(/\D/g,"");
const fmtCpf=d=>`${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}`;
// Referência e chave de idempotência: até 50 caracteres, só letras, números e hífen. A "rodada" só muda depois de uma
// falha CONFIRMADA (nada saiu): aí um Pix novo precisa de referência nova. Repetição de envio incerto usa a mesma.
const ref=(wid,rodada=0)=>"bh-saque-"+Number(wid)+(Number(rodada)>0?"-"+Number(rodada):"");
const rodadaKey=wid=>"mp:saque-rodada:"+Number(wid);
const rodadaDe=wid=>Number(setting(rodadaKey(wid))?.n||0);
function proximaRodada(wid){putSetting(rodadaKey(wid),{n:rodadaDe(wid)+1},"sistema");}
const erro=(message,code)=>Object.assign(new Error(message),{code,expose:true});

/** Chave privada Ed25519 (PEM). Aceita o PEM com "\n" escrito como texto (variável de ambiente de uma linha só). */
function privateKey(){
  const raw=String(process.env.MP_SAQUE_CHAVE_PRIVADA||"").trim().replace(/\\n/g,"\n");
  if(!raw)return null;
  try{const k=crypto.createPrivateKey(raw);return k.asymmetricKeyType==="ed25519"?k:null;}catch{return null;}
}
/** "simulado" (teste local), "teste" (token TEST-), "producao" ou null (desligado). */
function modo(){
  if(String(process.env.MP_SAQUE_AUTOMATICO||"").trim()!=="1")return null;
  if(!config.mpToken)return config.simulatedPayments?"simulado":null;
  return /^TEST-/.test(config.mpToken)?"teste":"producao";
}
/** O que falta para ligar (o Cofre mostra). */
function issues(){
  const out=[];
  if(String(process.env.MP_SAQUE_AUTOMATICO||"").trim()!=="1")out.push("MP_SAQUE_AUTOMATICO não está ligado (=1).");
  else if(!config.mpToken&&!config.simulatedPayments)out.push("MP_ACCESS_TOKEN ausente.");
  if(modo()==="producao"&&!privateKey())out.push("Falta a chave privada Ed25519 em MP_SAQUE_CHAVE_PRIVADA (e mandar a pública ao Mercado Pago).");
  return out;
}
const ready=()=>Boolean(modo())&&!issues().length;
const payoutState=wid=>setting(resKey(wid));

/** Corpo do pedido: sempre igual para o mesmo saque (a repetição precisa ser idêntica). */
function body(r){
  const out={external_reference:ref(r.wid,r.rodada),description:"Saque BLACK HOLE "+Number(r.wid),
    transactions:[{type:"pix",pix:{type:"CPF",chave:fmtCpf(r.cpf)},amount:{currency:"BRL",value:r.cents/100},
      external_reference:ref(r.wid,r.rodada),description:"Saque BLACK HOLE"}]};
  if(config.publicBaseUrl)out.config={notification_url:config.publicBaseUrl.replace(/\/$/,"")+"/webhooks/mercadopago/saque"};
  return out;
}
class MpSaqueError extends Error{constructor(message,{status=0,uncertain=false}={}){super(message);this.status=status;this.uncertain=uncertain;}}
/** Chamada à API. POST: 2xx = criado; 400/401/403/404/422 = recusado (nada saiu); o resto (rede, 409, 429, 5xx) = incerto. */
async function request(method,endpoint,payload,{fetcher=fetch,idempotencyKey=""}={}){
  const m=modo();
  const raw=payload?JSON.stringify(payload):undefined;
  const headers={Authorization:`Bearer ${config.mpToken}`,"Content-Type":"application/json"};
  if(method==="POST"){
    headers["X-Idempotency-Key"]=idempotencyKey;
    if(m==="producao"){
      const key=privateKey();
      if(!key)throw new MpSaqueError("Sem a chave privada do saque.",{status:0});
      headers["X-enforce-signature"]="true";
      headers["X-signature"]=crypto.sign(null,Buffer.from(raw,"utf8"),key).toString("base64");
    }else{headers["X-enforce-signature"]="false";headers["X-test-token"]="true";}
  }
  let response;
  try{response=await fetcher(API+endpoint,{method,headers,body:raw,signal:AbortSignal.timeout(20000)});}
  catch(error){throw new MpSaqueError("Sem resposta do Mercado Pago: "+String(error&&error.message||error).slice(0,80),{uncertain:true});}
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
    const definite=method!=="POST"||[400,401,403,404,422].includes(response.status);
    const msg=String(data&&(data.message||data.error)||"").slice(0,120);
    throw new MpSaqueError(`Mercado Pago respondeu HTTP ${response.status}${msg?": "+msg:""}`,{status:response.status,uncertain:!definite});
  }
  return data;
}

/** Reserva (dentro da transação do Cofre): grava ANTES de chamar o Mercado Pago. */
function reservePayout(w,actor){
  if(payoutState(w.id))throw erro("Esse saque já foi enviado ao Mercado Pago.","mp-ja-enviado");
  const cpf=cpfDigits(w.pix_key);
  if(cpf.length!==11||!require("./referrals").validCpf(cpf))throw erro("Saque sem CPF válido.","invalido");
  putSetting(resKey(w.id),{wid:Number(w.id),cents:require("./referrals").payoutCents(w),cpf,state:"enviando",tentativas:0,rodada:rodadaDe(w.id),at:Date.now()},actor);
}
/** Manda (ou repete com segurança) o Pix reservado. */
async function sendPayout(w,actor,opts={}){
  const r=payoutState(w.id);
  if(!r||!["enviando","incerto"].includes(r.state))throw new Error("Reserva do saque não encontrada.");
  const tentativa={...r,tentativas:Number(r.tentativas||0)+1};
  putSetting(resKey(w.id),tentativa,actor);
  if(modo()==="simulado"){
    const pid="sim-"+Number(w.id);
    putSetting(resKey(w.id),{...tentativa,pid,state:"enviado"},actor);
    store.audit("mp.saque.enviado",null,actor,JSON.stringify({id:Number(w.id),payout:pid,simulado:true}));
    onNotification(); // teste local: "cai" em ~2 s, sem esperar a conferência de 2 minutos
    return {pid,status:"created"};
  }
  let p;
  try{p=await request("POST","/v1/payouts",body(tentativa),{...opts,idempotencyKey:ref(w.id,tentativa.rodada)});}
  catch(error){
    // Já tentou antes: qualquer falha é incerta (a primeira pode ter criado o payout). Na primeira, 4xx = nada saiu.
    if(error.uncertain||tentativa.tentativas>1){
      putSetting(resKey(w.id),{...tentativa,state:"incerto",erro:String(error.message).slice(0,120)},actor);
      store.audit("mp.saque.incerto",null,actor,JSON.stringify({id:Number(w.id),erro:String(error.message).slice(0,120)}));
      throw erro("O Mercado Pago não confirmou. Confira no app do Mercado Pago ou clique em \"Tentar de novo\" (não paga duas vezes).","mp-incerto");
    }
    delSetting(resKey(w.id));proximaRodada(w.id);
    store.audit("mp.saque.recusado",null,actor,JSON.stringify({id:Number(w.id),erro:String(error.message).slice(0,120)}));
    throw erro("O Mercado Pago recusou o envio: "+String(error.message).slice(0,120),"mps-erro");
  }
  const pid=String(p&&p.id||"");
  if(!pid){
    putSetting(resKey(w.id),{...tentativa,state:"incerto",erro:"resposta sem id"},actor);
    throw erro("Resposta estranha do Mercado Pago. Confira no app antes de qualquer coisa.","mp-incerto");
  }
  putSetting(resKey(w.id),{...tentativa,pid,state:"enviado",erro:undefined},actor);
  store.audit("mp.saque.enviado",null,actor,JSON.stringify({id:Number(w.id),payout:pid}));
  return {pid,status:String(p.status||"")};
}

/** Lista de transações de um payout, aceitando os formatos que a API pode devolver. */
const listOf=x=>Array.isArray(x)?x:Array.isArray(x&&x.results)?x.results:Array.isArray(x&&x.transactions)?x.transactions:Array.isArray(x&&x.data)?x.data:[];
const cents=v=>Math.round(Number(v)*100);

/** Resultado conferido na API: "success" marca o saque pago; "error"/"canceled" libera para tentar de novo. */
function applyVerified(wid,t){
  const r=payoutState(wid);
  if(!r||r.state!=="enviado")return {kind:"ignored",wid};
  const st=String(t&&t.status||"").toLowerCase();
  // "success" com detalhe "in_progress" ainda não caiu na conta (documentação do Mercado Pago): espera a próxima conferência.
  if(st==="success"&&String(t.status_detail||"").toLowerCase()==="in_progress")return {kind:"unchanged",wid};
  if(st==="success"){
    const valor=t.amount&&t.amount.value!=null?cents(t.amount.value):r.cents;
    if(valor!==r.cents){store.audit("mp.saque.revisar",null,"mercadopago",JSON.stringify({id:wid,valor}));return {kind:"review",reason:"amount",wid};}
    const w=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    putSetting(resKey(wid),{...r,state:"pago"},"mercadopago");
    if(w&&w.status==="requested"){
      require("./referrals").decideWithdrawal(wid,"paid","mercadopago");
      store.audit("cofre.saque.pago",null,"mercadopago",JSON.stringify({id:wid,quem:w.discord_id,valor:w.amount_cents,via:"mercadopago",payout:r.pid}));
      return {kind:"payout-done",wid,discordId:w.discord_id,amountCents:w.amount_cents};
    }
    store.audit("mp.saque.duplicado",null,"mercadopago",JSON.stringify({id:wid,status:w&&w.status}));
    return {kind:"review",reason:"already-resolved",wid};
  }
  if(["error","canceled","cancelled","rejected","failed","refunded"].includes(st)){
    delSetting(resKey(wid));proximaRodada(wid);
    store.audit("mp.saque.falhou",null,"mercadopago",JSON.stringify({id:wid,status:st,motivo:String(t.status_detail||"").slice(0,120)}));
    // O saque continua travado esperando você no Cofre, com o motivo à vista (saque na hora, 22 Dez 2026).
    const motivo=String(t.status_detail||st).slice(0,120);
    store.run("UPDATE referral_withdrawals SET revisao=? WHERE id=? AND status='requested'",JSON.stringify(["O Pix pelo Mercado Pago falhou: "+motivo]),wid);
    try{const w=store.row("SELECT discord_id FROM referral_withdrawals WHERE id=?",wid);
      const u=w&&store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",w.discord_id);
      const p=require("./discord").notifyPayment({kind:"saque-mp-falhou",id:wid,nome:u&&(u.display_name||u.username),motivo});if(p&&p.catch)p.catch(()=>{});}catch{/* bot fora */}
    return {kind:"payout-failed",wid,reason:String(t.status_detail||st).slice(0,120)};
  }
  return {kind:"unchanged",wid};
}

/** Conferência: pergunta ao Mercado Pago por todos os saques enviados. Nunca confia no aviso, só na API. */
async function reconcile(opts={}){
  if(!modo())return {skipped:true};
  const out=[];
  const sent=store.all("SELECT value FROM hidra_settings WHERE key LIKE 'mp:saque:%'");
  for(const s of sent){
    let r;try{r=JSON.parse(s.value);}catch{continue;}
    // O site caiu no meio do envio: depois de 2 minutos vira "incerto" e o Cofre libera o "Tentar de novo" (mesma referência).
    if(r&&r.state==="enviando"&&Date.now()-Number(r.at||0)>2*60000){
      putSetting(resKey(r.wid),{...r,state:"incerto",tentativas:Math.max(1,Number(r.tentativas||0)),erro:"envio interrompido"},"sistema");
      store.audit("mp.saque.incerto",null,"sistema",JSON.stringify({id:Number(r.wid),erro:"envio interrompido"}));
      continue;
    }
    if(!r||r.state!=="enviado"||!r.pid)continue;
    if(modo()==="simulado"){out.push(applyVerified(r.wid,{status:"success",amount:{value:r.cents/100}}));continue;}
    try{
      const tx=listOf(await request("GET","/v1/payouts/"+encodeURIComponent(r.pid)+"/transactions",null,opts));
      // A nossa pela referência; sem referência nenhuma, só se for a única transação do payout. Referência de outro saque: ignora.
      const mine=tx.find(t=>String(t&&t.external_reference||"")===ref(r.wid,r.rodada))
        ||(tx.length===1&&!tx[0].external_reference?tx[0]:null);
      if(mine)out.push(applyVerified(r.wid,mine));
    }catch(e){console.error("[MP saque] conferir",r.wid,String(e&&e.message||e).slice(0,120));}
  }
  return {results:out};
}
let timer=null,busy=false;
async function tick(){
  if(busy||!modo())return;busy=true;
  try{const {results=[]}=await reconcile();for(const r of results)if(String(r.kind||"").startsWith("payout-"))console.info("[MP saque]",r.wid,r.kind);}
  catch(e){console.error("[MP saque] conferência",String(e&&e.message||e).slice(0,160));}
  finally{busy=false;}
}
/** A cada 2 minutos (e logo depois de cada aviso do Mercado Pago). */
function startReconcile(){
  if(timer)return timer;
  const first=setTimeout(tick,15000);first.unref();
  const t=setInterval(tick,2*60000);t.unref();
  timer={stop(){clearTimeout(first);clearInterval(t);timer=null;}};
  return timer;
}
/** Aviso do Mercado Pago: não lê nada do corpo, só dispara a conferência pela API. */
let agendado=false;
function onNotification(){
  if(agendado)return;          // vários avisos juntos viram uma conferência só
  agendado=true;
  const t=setTimeout(()=>{agendado=false;tick();},1500);t.unref?.();
}

/** Saque incerto, conferido à mão no app do Mercado Pago (último recurso, com a senha do Cofre). */
function resolveManual(wid,caiu,actor){
  const r=payoutState(wid);
  if(!r||r.state!=="incerto")throw erro("Só saque incerto pode ser resolvido à mão.","invalido");
  if(caiu){
    putSetting(resKey(wid),{...r,state:"pago",manual:true},actor);
    require("./referrals").decideWithdrawal(wid,"paid",actor);
    store.audit("mp.saque.confirmado_manual",null,actor,JSON.stringify({id:wid}));
  }else{
    delSetting(resKey(wid));
    store.audit("mp.saque.liberado_manual",null,actor,JSON.stringify({id:wid}));
  }
}

module.exports={modo,issues,ready,payoutState,reservePayout,sendPayout,applyVerified,reconcile,startReconcile,onNotification,resolveManual,
  ESTADOS_ATIVOS,MpSaqueError,_test:{body,ref,request,privateKey}};
