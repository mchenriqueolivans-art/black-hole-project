"use strict";
/*
 * Cofre (dono, 2026-12-03): o único lugar do site onde dinheiro é aceito ou recusado.
 *
 * Camadas, todas obrigatórias:
 * 1. Endereço secreto: COFRE_PATH (24 a 64 letras/números). Sem ele o cofre não existe. Não fica
 *    dentro de /admin e nada no site aponta para ele. Quem não pode entrar recebe o mesmo
 *    "Página não encontrada" de qualquer endereço inventado.
 * 2. Conta: só os IDs do Discord em COFRE_IDS (vazio = só o dono), com a sessão de painel em dia
 *    (login do Discord com verificação em duas etapas, cai após 30 min sem uso).
 * 3. Senha do cofre: guardada só como hash scrypt (sal aleatório). 5 erros travam o cofre por
 *    30 minutos. Aberto, o cofre fecha sozinho depois de 10 minutos SEM USO e nunca passa de 2 horas
 *    (dono, 27 Dez 2026: o Financeiro e os Jogadores moram aqui dentro), preso à sessão e ao endereço do cofre.
 * 4. Cada decisão (pagar/recusar saque, aceitar/recusar depósito) pede a senha de novo.
 * Tudo vai para a auditoria (audit_logs, eventos "cofre.*").
 *
 * Depósito: o Mercado Pago confirma sozinho (webhook confere valor, moeda e recebedor). O que não
 * bate cai em 'review' e só sai daqui. Saque: a pessoa pede, o dono trava ("Vou pagar agora"), faz o
 * Pix e marca "pago" aqui;
 * quando a API de pagamentos for ligada, o "pagar" é o ponto para disparar a transferência.
 */
const crypto=require("node:crypto");
const store=require("./store");
const referrals=require("./referrals");
const {config,paymentReadiness}=require("./config");

const OWNER_ID="1005627760485597236";
const UNLOCK_MS=10*60*1000;          // sem uso
const UNLOCK_MAX_MS=2*60*60*1000;    // no total, mesmo usando
const MAX_FAILS=5;
const LOCK_MS=30*60*1000;
const SCRYPT={N:32768,r:8,p:1,maxmem:64*1024*1024};

function fail(message,code){const e=new Error(message);e.code=code;e.expose=true;throw e;}

/* ---------- endereço e quem entra ---------- */
function slug(){
  const s=String(process.env.COFRE_PATH||"").trim().replace(/^\/+|\/+$/g,"");
  return /^[A-Za-z0-9_-]{24,64}$/.test(s)?s:"";
}
function base(){const s=slug();return s?"/"+s:"";}
function isCofrePath(path){
  const b=base(),p=String(path||"").split("?")[0];
  return Boolean(b)&&(p===b||p.startsWith(b+"/"));
}
function allowedIds(){
  const list=String(process.env.COFRE_IDS||"").split(",").map(x=>x.trim()).filter(x=>/^\d{16,22}$/.test(x));
  return new Set(list.length?list:[OWNER_ID]);
}
const allowed=id=>allowedIds().has(String(id||""));

/* ---------- senha ---------- */
function hashPassword(password){
  const salt=crypto.randomBytes(16);
  const key=crypto.scryptSync(String(password),salt,32,SCRYPT);
  return ["scrypt",SCRYPT.N,SCRYPT.r,SCRYPT.p,salt.toString("base64"),key.toString("base64")].join("$");
}
function matchesHash(password,stored){
  const parts=String(stored||"").split("$");
  if(parts.length!==6||parts[0]!=="scrypt")return false;
  const [,N,r,p,salt,key]=parts;
  const want=Buffer.from(key,"base64");
  if(want.length<16)return false;
  const got=crypto.scryptSync(String(password),Buffer.from(salt,"base64"),want.length,{N:Number(N),r:Number(r),p:Number(p),maxmem:SCRYPT.maxmem});
  return crypto.timingSafeEqual(want,got);
}
const state=()=>store.row("SELECT * FROM cofre_state WHERE id=1")||{pass_hash:null,fails:0,locked_until:0};
const hasPassword=()=>Boolean(state().pass_hash);
/** A senha pode ser (re)criada só quando não existe, ou com COFRE_REDEFINIR_SENHA=1 na hospedagem. */
const canSetPassword=()=>!hasPassword()||process.env.COFRE_REDEFINIR_SENHA==="1";

function checkStrength(password){
  const p=String(password||"");
  if(p.length<10)fail("A senha do cofre precisa ter pelo menos 10 caracteres.","fraca");
  if(p.length>128)fail("Senha longa demais (máximo 128 caracteres).","fraca");
  if(/^(.)\1+$/.test(p)||/^(?:0123456789|1234567890|senha|password)/i.test(p))fail("Senha fácil demais. Misture letras, números e símbolos.","fraca");
}
function setPassword(actor,password,confirm){
  if(!allowed(actor))fail("Sem permissão.","negado");
  if(!canSetPassword())fail("A senha do cofre já existe.","negado");
  checkStrength(password);
  if(String(password)!==String(confirm||""))fail("As duas senhas não são iguais.","diferente");
  const redefining=hasPassword();
  store.run("INSERT OR IGNORE INTO cofre_state(id) VALUES(1)");
  store.run("UPDATE cofre_state SET pass_hash=?,set_by=?,set_at=CURRENT_TIMESTAMP,fails=0,locked_until=0 WHERE id=1",hashPassword(password),String(actor));
  store.audit(redefining?"cofre.senha.redefinida":"cofre.senha.criada",null,actor,"");
}
/** Confere a senha. Errar 5 vezes seguidas trava o cofre por 30 minutos (para todos). */
function verify(actor,password,now=Date.now()){
  if(!allowed(actor))fail("Sem permissão.","negado");
  const s=state();
  if(!s.pass_hash)fail("Crie a senha do cofre primeiro.","sem-senha");
  if(Number(s.locked_until)>now)fail(`Cofre travado por excesso de tentativas. Tente de novo em ${Math.ceil((Number(s.locked_until)-now)/60000)} min.`,"travado");
  if(typeof password!=="string"||!password||password.length>128||!matchesHash(password,s.pass_hash)){
    const fails=Number(s.fails||0)+1;
    if(fails>=MAX_FAILS){
      store.run("UPDATE cofre_state SET fails=0,locked_until=? WHERE id=1",now+LOCK_MS);
      store.audit("cofre.travado",null,actor,"5 senhas erradas");
      console.warn("[COFRE] travado por 30 min após 5 senhas erradas");
      fail("Senha errada. O cofre foi travado por 30 minutos.","travado");
    }
    store.run("UPDATE cofre_state SET fails=? WHERE id=1",fails);
    store.audit("cofre.senha.errada",null,actor,`tentativa ${fails}/${MAX_FAILS}`);
    fail(`Senha errada. Restam ${MAX_FAILS-fails} tentativa(s) antes de travar.`,"senha");
  }
  if(Number(s.fails))store.run("UPDATE cofre_state SET fails=0 WHERE id=1");
  return true;
}

/* ---------- cofre aberto (10 min sem uso, 2 h no máximo, preso à sessão) ---------- */
const unlocked=new Map();
const sha=v=>crypto.createHash("sha256").update(String(v)).digest("hex");
function unlock(actor,sessionKey,password,now=Date.now()){
  verify(actor,password,now);
  for(const [k,v] of unlocked)if(v.exp<=now)unlocked.delete(k);
  while(unlocked.size>=50)unlocked.delete(unlocked.keys().next().value);
  const token=crypto.randomBytes(32).toString("hex");
  unlocked.set(sha(token),{actor:String(actor),session:sha(sessionKey),exp:now+UNLOCK_MS,fim:now+UNLOCK_MAX_MS});
  store.audit("cofre.aberto",null,actor,"");
  return token;
}
function isUnlocked(token,actor,sessionKey,now=Date.now()){
  if(!/^[a-f0-9]{64}$/.test(String(token||"")))return false;
  const entry=unlocked.get(sha(token));
  if(!entry)return false;
  if(entry.exp<=now){unlocked.delete(sha(token));return false;}
  const ok=entry.actor===String(actor)&&entry.session===sha(sessionKey)&&allowed(actor);
  if(ok)entry.exp=Math.min(now+UNLOCK_MS,entry.fim);   // cada página aberta conta mais 10 minutos, até o limite
  return ok;
}
function lock(token){if(token)unlocked.delete(sha(token));}

/* ---------- decisões (cada uma pede a senha) ---------- */
const id=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<1)fail("Pedido inválido.","invalido");return n;};
/**
 * Por que NÃO pagar o saque desta pessoa agora (null = pode pagar). Depósito estornado nos últimos
 * ESTORNO_DIAS dias ou saldo negativo (o próprio saque já está descontado) travam o pagamento.
 * O estorno antigo solta sozinho (rodada 2, 2026-12-06): o saldo já desconta o depósito estornado, e a
 * perda real (saldo negativo) continua travada pela segunda regra. A data vem da auditoria do estorno.
 */
const ESTORNO_DIAS=90;
function payoutRisk(discordId){
  // Partida negada (29 Dez 2026): o saque espera o Concluído em Painel › Resolver situação.
  if(require("./situacoes").emSituacao(discordId))
    return {code:"em-situacao",message:"Pausado: esse jogador está numa partida negada. Resolva em Painel › Resolver situação e aperte Concluído."};
  if(store.row(`SELECT 1 x FROM audit_logs WHERE event='wallet.deposit.reversed' AND actor=?
    AND created_at>=datetime('now',?) LIMIT 1`,String(discordId),`-${ESTORNO_DIAS} days`))
    return {code:"estorno",message:`Essa conta teve depósito estornado nos últimos ${ESTORNO_DIAS} dias. Não pague este saque.`};
  if(referrals.balance(String(discordId)).available<0)
    return {code:"saldo-negativo",message:"O saldo dessa conta fica negativo com este saque. Não pague."};
  return null;
}
/*
 * Saque, em dois passos (segurança, 2026-12-06):
 * 1. "iniciar" (Vou pagar agora): trava o saque. Daí em diante o jogador não cancela mais e o CPF aparece.
 * 2. "pagar" (Já paguei o Pix): só depois da trava. "recusar" vale antes ou depois da trava.
 */
function decideWithdrawal(actor,password,withdrawalId,action,reason=""){
  verify(actor,password);
  const wid=id(withdrawalId);
  if(!["iniciar","pagar","recusar","cancelar"].includes(action))fail("Ação inválida.","invalido");
  let blocked=null;
  const result=store.tx(()=>{
    const w=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    if(!w)fail("Saque não encontrado.","invalido");
    if(w.status==="cancelled"&&!["recusar","cancelar"].includes(action))fail("NÃO faça o Pix: o jogador cancelou esse saque.","cancelado-jogador");
    if(w.status!=="requested")fail("Esse saque já foi resolvido.","resolvido");
    const meta=extra=>JSON.stringify({id:wid,quem:w.discord_id,valor:w.amount_cents,motivo:String(reason||"").slice(0,200),...extra});
    if(action==="iniciar"){
      if(w.paying_at)fail("Esse saque já está travado para pagamento.","ja-travado");
      const risk=payoutRisk(w.discord_id);
      if(risk){blocked={risk,meta:meta({por:risk.code})};return w;}
      referrals.startPayout(wid,actor);
      store.audit("cofre.saque.em_pagamento",null,actor,meta());
      return w;
    }
    // Auditoria 2026-12-12: saque já mandado ao Asaas (ou com envio incerto) não pode ser recusado nem marcado
    // como pago à mão: o Pix pode cair e o dinheiro sairia duas vezes. Quem fecha é o aviso do Asaas.
    const asaasSt=require("./asaas").payoutState(wid);
    if(asaasSt&&["enviando","enviado","incerto","pago"].includes(asaasSt.state))
      fail("Esse saque está no Asaas ("+asaasSt.state+"). Confira no painel do Asaas; o site fecha sozinho quando a transferência cair ou falhar.","asaas-em-andamento");
    // Mesmo cuidado com o saque automático do Mercado Pago (22 Dez 2026).
    const mpSt=require("./mp-saque").payoutState(wid);
    if(mpSt&&require("./mp-saque").ESTADOS_ATIVOS.includes(mpSt.state))
      fail("Esse saque está no Mercado Pago ("+mpSt.state+"). O site fecha sozinho quando o Pix cair ou falhar.","mp-em-andamento");
    if(action==="pagar"&&!w.paying_at)fail("Clique em \"Vou pagar agora\" antes de fazer o Pix.","sem-trava");
    // "Não paguei: cancelar" (27 Dez 2026) só responde a um pedido do jogador; o valor volta para o saldo dele.
    if(action==="cancelar"&&!w.cancelar_em)fail("O jogador não pediu para cancelar esse saque.","invalido");
    referrals.decideWithdrawal(wid,action==="pagar"?"paid":action==="cancelar"?"cancelled":"rejected",actor);
    store.audit(action==="pagar"?"cofre.saque.pago":action==="cancelar"?"cofre.saque.cancelado":"cofre.saque.recusado",null,actor,meta());
    return w;
  });
  // Bloqueio fica registrado (fora da transação, que só leu) e o Cofre mostra o motivo.
  if(blocked){store.audit("cofre.saque.bloqueado",null,actor,blocked.meta);fail(blocked.risk.message,blocked.risk.code);}
  return result;
}
/*
 * Saque pelo Asaas (dono, 2026-12-12): só depois de "Vou pagar agora". Reserva no banco ANTES de chamar o
 * Asaas (clique duplo não manda 2 Pix); o webhook de validação do Asaas só aprova o que foi reservado aqui.
 * O saque vira "pago" quando o Asaas avisa que a transferência caiu (TRANSFER_DONE).
 */
async function payWithAsaas(actor,password,withdrawalId,{asaas=require("./asaas"),fetcher}={}){
  verify(actor,password);
  if(!asaas.ready())fail("O Asaas ainda não está ligado.","asaas-desligado");
  const wid=id(withdrawalId);
  const w=store.tx(()=>{
    const row=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    if(!row)fail("Saque não encontrado.","invalido");
    if(row.status==="cancelled")fail("NÃO pague: o jogador cancelou esse saque.","cancelado-jogador");
    if(row.status!=="requested")fail("Esse saque já foi resolvido.","resolvido");
    if(!row.paying_at)fail("Clique em \"Vou pagar agora\" antes.","sem-trava");
    if(row.cancelar_em)fail("NÃO pague: o jogador pediu para cancelar esse saque.","cancelar-pedido");
    if(require("./mp-saque").payoutState(wid))fail("Esse saque já foi mandado pelo Mercado Pago.","outro-meio");
    const risk=payoutRisk(row.discord_id);
    if(risk)fail(risk.message,risk.code);
    asaas.reservePayout(row,actor);
    return row;
  });
  const out=await asaas.sendPayout(w,actor,fetcher?{fetcher}:{});
  store.audit("cofre.saque.asaas",null,actor,JSON.stringify({id:wid,quem:w.discord_id,valor:w.amount_cents,transferencia:out.tid}));
  return out;
}
/*
 * Saque automático pelo Mercado Pago (dono, 22 Dez 2026: "você aprova no Cofre e o Pix sai sozinho").
 * Um clique com a senha: trava o saque (o jogador não cancela mais), confere o risco, reserva no banco e só então
 * chama o Mercado Pago. Vira "pago" quando a conferência na API diz que o Pix caiu (src/mp-saque.js).
 */
async function payWithMercadoPago(actor,password,withdrawalId,opts={}){
  verify(actor,password);
  return enviarPeloMercadoPago(actor,withdrawalId,opts);
}
/**
 * Saque na hora (dono, 22 Dez 2026): o próprio site manda o Pix, SEM a senha, só quando src/saque-na-hora.js já
 * conferiu as regras (até R$ 50 no dia, sem aviso, dentro do teto). Mesmas travas do botão: risco, outro meio, reserva.
 */
async function pagarSozinho(withdrawalId,{meio="mercadopago",...opts}={}){
  if(meio==="asaas")return enviarPeloAsaas("automatico",withdrawalId,opts);
  return enviarPeloMercadoPago("automatico",withdrawalId,{...opts,naHora:true});
}
/** O mesmo saque na hora, pelo Asaas (dono, 29 Dez 2026): trava, confere o risco e reserva numa transação; só então envia. */
async function enviarPeloAsaas(actor,withdrawalId,{asaas=require("./asaas"),fetcher}={}){
  if(!asaas.saqueLigado())fail("O saque automático do Asaas não está ligado.","asaas-desligado");
  const wid=id(withdrawalId);
  let blocked=null;
  const w=store.tx(()=>{
    const row=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    if(!row)fail("Saque não encontrado.","invalido");
    if(row.status==="cancelled")fail("NÃO pague: o jogador cancelou esse saque.","cancelado-jogador");
    if(row.status!=="requested")fail("Esse saque já foi resolvido.","resolvido");
    if(row.cancelar_em)fail("NÃO pague: o jogador pediu para cancelar esse saque.","cancelar-pedido");
    if(row.paying_at)fail("Esse saque já está com o Cofre.","ja-travado");
    if(require("./mp-saque").payoutState(wid))fail("Esse saque já foi mandado pelo Mercado Pago.","outro-meio");
    const risk=payoutRisk(row.discord_id);
    if(risk){blocked={risk,meta:JSON.stringify({id:wid,quem:row.discord_id,valor:row.amount_cents,por:risk.code,via:"asaas"})};return row;}
    referrals.startPayout(wid,actor);
    store.audit("cofre.saque.em_pagamento",null,actor,JSON.stringify({id:wid,quem:row.discord_id,valor:row.amount_cents}));
    store.run("UPDATE referral_withdrawals SET na_hora_em=CURRENT_TIMESTAMP WHERE id=?",wid);
    const locked=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    asaas.reservePayout(locked,actor);
    return locked;
  });
  if(blocked){store.audit("cofre.saque.bloqueado",null,actor,blocked.meta);fail(blocked.risk.message,blocked.risk.code);}
  const out=await asaas.sendPayout(w,actor,fetcher?{fetcher}:{});
  store.audit("cofre.saque.asaas",null,actor,JSON.stringify({id:wid,quem:w.discord_id,valor:w.amount_cents,transferencia:out.tid}));
  return out;
}
async function enviarPeloMercadoPago(actor,withdrawalId,{mp=require("./mp-saque"),fetcher,naHora=false}={}){
  if(!mp.ready())fail("O saque automático do Mercado Pago ainda não está ligado.","mps-desligado");
  const wid=id(withdrawalId);
  let blocked=null;
  const w=store.tx(()=>{
    const row=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    if(!row)fail("Saque não encontrado.","invalido");
    if(row.status==="cancelled")fail("NÃO pague: o jogador cancelou esse saque.","cancelado-jogador");
    if(row.status!=="requested")fail("Esse saque já foi resolvido.","resolvido");
    if(row.cancelar_em)fail("NÃO pague: o jogador pediu para cancelar esse saque.","cancelar-pedido");
    if(require("./asaas").payoutState(wid))fail("Esse saque já foi mandado pelo Asaas.","outro-meio");
    if(mp.payoutState(wid))fail("Esse saque já foi enviado ao Mercado Pago.","mp-ja-enviado");
    const risk=payoutRisk(row.discord_id);
    if(risk){blocked={risk,meta:JSON.stringify({id:wid,quem:row.discord_id,valor:row.amount_cents,por:risk.code,via:"mercadopago"})};return row;}
    if(naHora&&row.paying_at)fail("Esse saque já está com o Cofre.","ja-travado");
    if(!row.paying_at){referrals.startPayout(wid,actor);store.audit("cofre.saque.em_pagamento",null,actor,JSON.stringify({id:wid,quem:row.discord_id,valor:row.amount_cents}));}
    if(naHora)store.run("UPDATE referral_withdrawals SET na_hora_em=CURRENT_TIMESTAMP WHERE id=?",wid);
    const locked=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    mp.reservePayout(locked,actor);
    return locked;
  });
  if(blocked){store.audit("cofre.saque.bloqueado",null,actor,blocked.meta);fail(blocked.risk.message,blocked.risk.code);}
  const out=await mp.sendPayout(w,actor,fetcher?{fetcher}:{});
  store.audit("cofre.saque.mercadopago",null,actor,JSON.stringify({id:wid,quem:w.discord_id,valor:w.amount_cents,payout:out.pid}));
  return out;
}
/** Envio incerto: repete com a mesma referência (o Mercado Pago devolve o que já existe; não paga duas vezes). */
async function retryMercadoPago(actor,password,withdrawalId,{mp=require("./mp-saque"),fetcher}={}){
  verify(actor,password);
  if(!mp.ready())fail("O saque automático do Mercado Pago ainda não está ligado.","mps-desligado");
  const wid=id(withdrawalId);
  const w=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
  const st=mp.payoutState(wid);
  if(!w||w.status!=="requested"||!st||st.state!=="incerto")fail("Só saque com envio incerto pode ser repetido.","invalido");
  // A conta pode ter ganhado um estorno ou uma partida negada desde o primeiro envio.
  const risk=payoutRisk(w.discord_id);
  if(risk){store.audit("cofre.saque.bloqueado",null,actor,JSON.stringify({id:wid,quem:w.discord_id,valor:w.amount_cents,por:risk.code,via:"mercadopago-repetir"}));fail(risk.message,risk.code);}
  const out=await mp.sendPayout(w,actor,fetcher?{fetcher}:{});
  store.audit("cofre.saque.mercadopago.repetido",null,actor,JSON.stringify({id:wid,payout:out.pid}));
  return out;
}
/** Último recurso para envio incerto, depois de conferir no app do Mercado Pago: "caiu" marca pago; "nao-saiu" libera. */
function resolveMercadoPago(actor,password,withdrawalId,what,{mp=require("./mp-saque")}={}){
  verify(actor,password);
  const wid=id(withdrawalId);
  if(!["caiu","nao-saiu"].includes(what))fail("Ação inválida.","invalido");
  store.tx(()=>{
    const w=store.row("SELECT * FROM referral_withdrawals WHERE id=?",wid);
    if(!w||w.status!=="requested")fail("Esse saque já foi resolvido.","resolvido");
    mp.resolveManual(wid,what==="caiu",actor);
  });
}
/*
 * Depósito em análise (segurança, 2026-12-06): aceitar só se o pagamento estiver APROVADO no Mercado
 * Pago na hora da decisão. Entra no saldo o menor valor entre o pago e o pedido, e o payment_id fica
 * gravado para um estorno futuro descontar de novo. Com o Mercado Pago desligado, aceitar não existe.
 */
async function decideDeposit(actor,password,depositId,action,reason="",{mp=null,ready=null,fetcher}={}){
  verify(actor,password);
  const did=id(depositId);
  const d=store.row("SELECT * FROM wallet_deposits WHERE id=?",did);
  if(!d)fail("Depósito não encontrado.","invalido");
  let credited=null,paidCents=null;
  const doAsaas=/^asaas-pay_[A-Za-z0-9_-]{4,64}$/.test(String(d.payment_id||"")); // depósito pelo Asaas (29 Dez 2026)
  if(action==="aceitar"){
    // Só o que caiu em análise (o Mercado Pago avisou, mas algo não bateu) pode ser aceito à mão.
    if(d.status!=="review")fail("Só depósito em análise pode ser aceito aqui. Os outros o Mercado Pago confirma sozinho.","resolvido");
    if(!(ready?ready():doAsaas?require("./asaas").ready():paymentReadiness().ready))fail("O Mercado Pago está desligado no site. Não dá para conferir o Pix agora.","mp-desligado");
    if(!doAsaas&&(!d.payment_id||!/^\d{1,32}$/.test(String(d.payment_id))))fail("Esse depósito não tem pagamento do Mercado Pago ligado.","sem-pagamento");
    let p;
    try{
      if(doAsaas){
        const pay=await require("./asaas").request("GET","/payments/"+String(d.payment_id).slice(6),null,fetcher?{fetcher}:{});
        const ac=require("./asaas-carteira"),dono=ac.depositoDe(pay);
        p=dono&&Number(dono.id)===did?{...ac.comoPagamento(pay,did),live_mode:config.mpCredentialMode==="production"}:null;
      }else p=await (mp||require("./mercadopago")).payment(d.payment_id);
    }
    catch{fail("Não deu para consultar o Mercado Pago agora. Tente de novo.","mp-erro");}
    paidCents=p&&typeof p.transaction_amount==="number"&&Number.isFinite(p.transaction_amount)?Math.round(p.transaction_amount*100):null;
    const ok=p&&p.status==="approved"&&String(p.id)===String(d.payment_id)&&String(p.external_reference||"")===`wc-dep-${did}`
      &&p.currency_id==="BRL"&&p.live_mode===(config.mpCredentialMode==="production")&&Number.isSafeInteger(paidCents)&&paidCents>0;
    if(!ok){
      store.run("UPDATE wallet_deposits SET mp_status=? WHERE id=? AND status='review'",String(p&&p.status||"").slice(0,20),did);
      store.audit("cofre.deposito.bloqueado",null,actor,JSON.stringify({id:did,quem:d.discord_id,mp:String(p&&p.status||"").slice(0,20),pago:paidCents}));
      fail("O Mercado Pago não mostra esse Pix como aprovado (ou valor e moeda não conferem). Nada entrou no saldo.","mp-recusado");
    }
    credited=Math.min(paidCents,Number(d.amount_cents));
    const done=store.run(`UPDATE wallet_deposits SET status='approved',amount_cents=?,paid_cents=?,mp_status='approved',approved_at=CURRENT_TIMESTAMP,
      decided_by=?,decided_at=CURRENT_TIMESTAMP WHERE id=? AND status='review'`,credited,paidCents,String(actor),did);
    if(!done.changes)fail("Esse depósito já foi resolvido.","resolvido");
    try{referrals.syncPlayer(d.discord_id);}catch(error){console.error("[afiliados] depósito aceito",error?.message);}
  }else if(action==="recusar"){
    if(!["review","pending"].includes(d.status))fail("Esse depósito já foi resolvido.","resolvido");
    store.run("UPDATE wallet_deposits SET status='refused',decided_by=?,decided_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('review','pending')",String(actor),did);
  }else fail("Ação inválida.","invalido");
  store.audit(action==="aceitar"?"cofre.deposito.aceito":"cofre.deposito.recusado",null,actor,
    JSON.stringify({id:did,quem:d.discord_id,valor:credited??d.amount_cents,pedido:d.amount_cents,pago:paidCents,motivo:String(reason||"").slice(0,200)}));
  return d;
}

/** Limpar registros: esconde da tela o que já foi resolvido e o histórico. Não apaga nada (saldo e auditoria ficam). */
function clearRecords(actor,password){
  verify(actor,password);
  store.run("UPDATE cofre_state SET cleared_at=CURRENT_TIMESTAMP WHERE id=1");
  store.audit("cofre.registros.limpos",null,actor,"");
}

/* ---------- o que a tela mostra ---------- */
function overview(){
  const cleared=String(state().cleared_at||"");
  const name="COALESCE(u.display_name,u.username,x.discord_id) name,u.username";
  const withdrawals=store.all(`SELECT x.*,${name},
      (SELECT COALESCE(SUM(amount_cents),0) FROM wallet_deposits d WHERE d.discord_id=x.discord_id AND d.status='approved' AND d.approved_at>=datetime('now','-7 days')) recent_deposits
    FROM referral_withdrawals x LEFT JOIN user_accounts u ON u.discord_id=x.discord_id
    WHERE x.status='requested' OR COALESCE(x.decided_at,x.created_at)>?
    ORDER BY (x.status='requested') DESC,x.id DESC LIMIT 100`,cleared);
  const deposits=store.all(`SELECT x.*,${name} FROM wallet_deposits x LEFT JOIN user_accounts u ON u.discord_id=x.discord_id
    WHERE x.status='review' OR COALESCE(x.decided_at,x.approved_at,x.created_at)>?
    ORDER BY (x.status='review') DESC,x.id DESC LIMIT 100`,cleared);
  const log=store.all("SELECT event,actor,metadata,created_at FROM audit_logs WHERE (event LIKE 'cofre.%' OR event IN ('afiliado.hidra','afiliado.cancelada','afiliado.estornada') OR event LIKE 'wallet.deposit.%' OR event LIKE 'referral.withdrawal.%') AND created_at>? ORDER BY id DESC LIMIT 30",cleared);
  const open=withdrawals.filter(w=>w.status==="requested");
  // Saque aberto: avisa na linha se a conta tem estorno ou o saldo ficou negativo (o Cofre recusa pagar).
  for(const w of open){const risk=payoutRisk(w.discord_id);w.risk=risk?risk.message:"";}
  return {withdrawals,deposits,log,commissions:require("./afiliados-hh").staffList(),
    openCount:open.length,openTotal:open.reduce((s,w)=>s+referrals.payoutCents(w),0),
    // Taxas da BLACK HOLE (15 Dez): 5% dos saques pagos + 2% dos aluguéis de membro aceitos.
    feesTotal:Number(store.row("SELECT COALESCE(SUM(fee_cents),0) v FROM referral_withdrawals WHERE status='paid'").v)+Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM guild_rent_payments WHERE role='platform' AND status='approved'").v),
    reviewCount:deposits.filter(d=>d.status==="review").length,
    depositedToday:Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM wallet_deposits WHERE status='approved' AND approved_at>=datetime('now','-1 day')").v)};
}

/*
 * Afiliados HH (dono, 2026-12-06): venda do Hidra a organizador de fora, registrada à mão (30% a liberar
 * para o dono do código), e cancelar comissão ainda a liberar. Mexe em saldo: pede a senha do cofre.
 */
// "1.500,50" ou "1500,50" ou "1500.50" → 150050 centavos.
function reaisToCents(value){
  let v=String(value??"").trim().replace(/^R\$\s*/i,"");
  if(v.includes(","))v=v.replace(/\./g,"").replace(",",".");
  if(!/^\d+(\.\d{1,2})?$/.test(v))return NaN;
  return Math.round(Number(v)*100);
}
function registerHidraSale(actor,password,{code,amount,buyer}){
  verify(actor,password);
  try{return require("./afiliados-hh").recordHidraSale({code,amountCents:reaisToCents(amount),buyerLabel:buyer,actor});}
  catch(error){fail(String(error.message||"Pedido inválido."),/Código/.test(error.message)?"hh-codigo":"hh-venda");}
}
function cancelCommission(actor,password,commissionId){
  verify(actor,password);
  const cid=id(commissionId);
  try{return require("./afiliados-hh").cancel(cid,actor);}
  catch{fail("Essa comissão já foi liberada.","resolvido");}
}

module.exports={pagarSozinho,payWithMercadoPago,retryMercadoPago,resolveMercadoPago,payWithAsaas,base,isCofrePath,allowed,hasPassword,canSetPassword,setPassword,verify,unlock,isUnlocked,lock,registerHidraSale,cancelCommission,reaisToCents,
  decideWithdrawal,decideDeposit,payoutRisk,clearRecords,overview,hashPassword,matchesHash,UNLOCK_MS,UNLOCK_MAX_MS,money:referrals.money};
