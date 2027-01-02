"use strict";
/*
 * Rotas do Hidra Ant Cheater (Hidra AC), dono 2026-12-01. Três grupos:
 *  - API do app (/api/ac/*): sem cookie, autenticada por token de aparelho (Bearer). Atendida
 *    ANTES do portão de sessão em src/http.js. Protocolo: hidra-ac/docs/PROTOCOLO.md.
 *  - Página do jogador (/hidra): gerar código de pareamento, ver e desconectar os PCs.
 *  - Painel da staff (/admin/hidra*): ao vivo por campeonato, alertas, prints e banimentos.
 *    Quem chama já garantiu sessão de administrador; aqui ainda se confere o CSRF.
 */
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const {URLSearchParams}=require("node:url");
const {config}=require("../config");
const hidra=require("../hidra-ac");
const {createLimiter}=require("../rate-limit");
const {json,send,redirect,errorPage,readBody,clientIp,ipKey,headers,streamFiles}=require("../http-kit");

const pairLimiter=createLimiter({limit:10});        // por IP, por minuto
const deviceLimiter=createLimiter({limit:120});     // por aparelho, por minuto
const codeLimiter=createLimiter({limit:8});         // código do launcher: por conta, por minuto
const DEVICE_ROUTES=new Set(["/api/ac/parear","/api/ac/politica","/api/ac/sinal","/api/ac/achados","/api/ac/print","/api/ac/sair","/api/ac/relatorio","/api/ac/arquivos","/api/ac/amostra","/api/ac/atualizacao"]);
const ADMIN_ACTIONS=new Set(["/admin/hidra/limpar-jogador","/admin/hidra/regras/restaurar","/admin/hidra/pausar","/admin/hidra/limpar","/admin/hidra/assinatura","/admin/hidra/assinatura/remover","/admin/hidra/teclas","/admin/hidra/jogos","/admin/hidra/jogos/adicionar","/admin/hidra/jogos/remover","/admin/hidra/excecao","/admin/hidra/pc-teste","/admin/hidra/piloto","/admin/hidra/achado","/admin/hidra/comando","/admin/hidra/banir","/admin/hidra/desbanir","/admin/hidra/revogar","/admin/hidra/servidor","/admin/hidra/fila/liberar","/admin/hidra/veredito/limites","/admin/hidra/suspeito","/admin/hidra/teste-menu-todos","/admin/hidra/cofre/pedir","/admin/hidra/cofre/apagar","/admin/hidra/virustotal","/admin/hidra/cofre/familia","/admin/hidra/contas-liberar"]);
const ID=/^\d{16,22}$/;

/** Corpo cru com teto (Buffer). Passou do teto: 413 e para de ler. */
async function readRaw(req,max){
  let size=0;const chunks=[];
  for await(const chunk of req){
    size+=chunk.length;
    if(size>max){const e=new hidra.HidraError(413,"too_large","Envio grande demais.");throw e;}
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readJson(req){
  const type=String(req.headers["content-type"]||"").toLowerCase();
  if(!type.startsWith("application/json"))throw new hidra.HidraError(415,"invalid_request","Envie JSON.");
  const raw=await readRaw(req,64*1024);
  try{return JSON.parse(raw.toString("utf8")||"{}");}catch{throw new hidra.HidraError(400,"invalid_request","JSON inválido.");}
}
function fail(res,error){
  if(error instanceof hidra.HidraError){
    const extra=error.status===429?{"Retry-After":"60"}:{};
    return json(res,error.status,{ok:false,error:error.code,message:error.message,...(error.extra||{})},extra);
  }
  console.error("[HIDRA]",error&&error.message);
  return json(res,500,{ok:false,error:"internal",message:"Falha no servidor. Tente de novo em instantes."});
}
const sameCsrf=(presented,expected)=>/^[a-f0-9]{64}$/.test(String(presented||""))&&/^[a-f0-9]{64}$/.test(String(expected||""))&&
  crypto.timingSafeEqual(Buffer.from(presented,"hex"),Buffer.from(expected,"hex"));

// ---- API do app ---------------------------------------------------------------------------------
/** Trata /api/ac/*. Retorna false se o caminho não é do Hidra. */
async function handleDevice(req,res,u){
  if(!u.pathname.startsWith("/api/ac/"))return false;
  if(!DEVICE_ROUTES.has(u.pathname)){json(res,404,{ok:false,error:"not_found",message:"Rota inexistente."});return true;}
  const ip=clientIp(req,config.trustProxy);
  try{
    if(u.pathname==="/api/ac/politica"){
      if(req.method!=="GET")throw new hidra.HidraError(405,"method","Use GET.");
      hidra.authDevice(req.headers.authorization);
      json(res,200,{ok:true,policy:hidra.policy()});return true;
    }
    if(u.pathname==="/api/ac/atualizacao"){
      // Atualização automática (v1.18, app 1.16.0): o .exe oficial inteiro, para o app conferir e se instalar.
      if(req.method!=="GET")throw new hidra.HidraError(405,"method","Use GET.");
      const device=hidra.authDevice(req.headers.authorization);
      const inst=require("../hidra-atualizacao").startDownload(device);
      res.writeHead(200,headers({"Content-Type":"application/octet-stream","Content-Length":String(inst.size),"Cache-Control":"no-store",
        "X-AC-Version":inst.version,"X-AC-Sha256":inst.sha256,"X-Robots-Tag":"noindex"}));
      streamFiles(res,inst.files,"[HIDRA] atualização:");
      return true;
    }
    if(req.method!=="POST")throw new hidra.HidraError(405,"method","Use POST.");
    if(u.pathname==="/api/ac/parear"){
      const limit=pairLimiter.hit("pair:"+ipKey(ip));
      if(!limit.ok)throw new hidra.HidraError(429,"rate_limited","Muitas tentativas. Espere um minuto.");
      const body=await readJson(req);
      json(res,200,{ok:true,...hidra.pair(body,{ip})});return true;
    }
    const device=hidra.authDevice(req.headers.authorization);
    const limit=deviceLimiter.hit("dev:"+device.id);
    if(!limit.ok)throw new hidra.HidraError(429,"rate_limited","Envios demais. Espere um minuto.");
    if(u.pathname==="/api/ac/sinal"){json(res,200,{ok:true,...hidra.heartbeat(device,await readJson(req),{ip})});return true;}
    // "Parar análise" (organização): nada coletado é guardado até retomar. O app também para de enviar.
    if(hidra.isPaused()&&u.pathname!=="/api/ac/sair"){json(res,200,{ok:true,paused:true,accepted:0,id:null});return true;}
    if(u.pathname==="/api/ac/achados"){
      const body=await readJson(req);
      const out=hidra.addFindings(device,body);
      // Cofre de cheats: alerta que aponta para um executável já visto neste PC pede o próprio arquivo.
      try{require("../hidra-cofre").fromFindings(device,body?.findings);}catch(error){console.error("[HIDRA] cofre:",error.message);}
      json(res,200,{ok:true,...out});return true;
    }
    if(u.pathname==="/api/ac/amostra"){
      // Cofre de cheats (v1.17): o arquivo que o site pediu (gzip, impressão digital em X-AC-Sha256) ou, em JSON,
      // o aviso de que não deu para mandar ({sha256,falta}).
      const cofre=require("../hidra-cofre");
      if(String(req.headers["content-type"]||"").toLowerCase().startsWith("application/json")){json(res,200,{ok:true,...cofre.miss(device,await readJson(req))});return true;}
      if(String(req.headers["content-encoding"]||"").toLowerCase()!=="gzip")throw new hidra.HidraError(415,"invalid_sample","Envie o arquivo com Content-Encoding: gzip.");
      const buffer=await readRaw(req,cofre.MAX_GZ);
      json(res,200,{ok:true,...cofre.receive(device,{sha:String(req.headers["x-ac-sha256"]||""),name:String(req.headers["x-ac-name"]||""),gz:buffer})});return true;
    }
    if(u.pathname==="/api/ac/relatorio"){
      // Relatório de telagem: JSON comprimido com gzip (Content-Encoding: gzip), até 4 MB.
      const telagem=require("../hidra-telagem");
      if(String(req.headers["content-encoding"]||"").toLowerCase()!=="gzip")throw new hidra.HidraError(415,"invalid_report","Envie o relatório com Content-Encoding: gzip.");
      const buffer=await readRaw(req,telagem.MAX_GZ);
      json(res,200,{ok:true,...telagem.saveReport(device,buffer)});return true;
    }
    if(u.pathname==="/api/ac/arquivos"){json(res,200,{ok:true,...require("../hidra-assinaturas").addFiles(device,await readJson(req))});return true;}
    if(u.pathname==="/api/ac/sair"){const body=await readJson(req);json(res,200,{ok:true,...hidra.stop(device,{motivo:String(body?.motivo||"")})});return true;}
    if(u.pathname==="/api/ac/print"){
      if(!String(req.headers["content-type"]||"").toLowerCase().startsWith("image/jpeg"))throw new hidra.HidraError(415,"invalid_image","Envie image/jpeg.");
      const buffer=await readRaw(req,hidra.PRINT_MAX_BYTES);
      json(res,200,{ok:true,...hidra.savePrint(device,buffer,{reason:String(req.headers["x-ac-reason"]||"periodico"),note:String(req.headers["x-ac-note"]||""),monitors:Number(req.headers["x-ac-monitors"]||0),hidden:Number(req.headers["x-ac-hidden-windows"]||0)})});return true;
    }
  }catch(error){
    // Corpo grande: fecha a conexão depois de responder (não lê o resto).
    if(error instanceof hidra.HidraError&&error.status===413)res.setHeader("Connection","close");
    fail(res,error);return true;
  }
  return true;
}

// ---- cofre colaborativo (dono, 2026-12-07) ----------------------------------------------------------
const colabSendLimiter=createLimiter({limit:10});   // envios por pessoa, por minuto
const colabAskLimiter=createLimiter({limit:120});   // consultas por pessoa, por minuto
function colabFail(res,error){
  const C=require("../hidra-colab");
  if(error instanceof C.ColabError||error instanceof hidra.HidraError)
    return json(res,error.status,{ok:false,erro:error.code,mensagem:error.message},error.status===429?{"Retry-After":"60"}:{});
  console.error("[HIDRA] cofre colaborativo:",error&&error.message);
  return json(res,500,{ok:false,erro:"interno",mensagem:"Falha no servidor. Tente de novo em instantes."});
}
/** API do cofre colaborativo (/api/cofre/*): chave pessoal no Authorization, sem cookie. */
async function handleColabApi(req,res,u){
  if(u.pathname!=="/api/cofre/enviar"&&u.pathname!=="/api/cofre/consulta"&&u.pathname!=="/api/cofre/banco")return false;
  if(u.pathname==="/api/cofre/banco"){json(res,404,{ok:false,erro:"nao_encontrado"});return true;}
  const C=require("../hidra-colab");
  try{
    const who=C.donoDaChave(req.headers.authorization);
    if(!who)throw new C.ColabError(401,"chave","Chave inválida. Gere a sua em blackholecup.com.br/hidra/cofre e mande em Authorization: Bearer <chave>.");
    if(!(await C.pode(who)))throw new C.ColabError(403,"sem_cargo","Esta chave é de quem não tem mais o cargo do cofre.");
    if(u.pathname==="/api/cofre/consulta"){
      if(!colabAskLimiter.hit("ask:"+who).ok)throw new C.ColabError(429,"calma","Muitas consultas. Espere um minuto.");
      if(req.method==="GET"&&u.searchParams.has("nome")&&!u.searchParams.has("sha256"))return json(res,200,{ok:true,...C.consultarNome(u.searchParams.get("nome"))}),true;
      if(req.method==="GET")return json(res,200,{ok:true,...C.consultar(u.searchParams.get("sha256"))}),true;
      if(req.method!=="POST")throw new C.ColabError(405,"metodo","Use GET ?sha256= ou POST com JSON.");
      const body=await readJson(req);
      return json(res,200,{ok:true,resultados:C.consultarVarios(Array.isArray(body?.sha256)?body.sha256:[body?.sha256])}),true;
    }
    if(req.method!=="POST")throw new C.ColabError(405,"metodo","Use POST com o arquivo no corpo.");
    if(!colabSendLimiter.hit("send:"+who).ok)throw new C.ColabError(429,"calma","Muitos envios. Espere um minuto.");
    const data=await readRaw(req,require("../hidra-cofre").MAX_BYTES);
    const r=C.enviar(who,data,{name:u.searchParams.get("nome")||"",note:u.searchParams.get("nota")||"",via:"api"});
    json(res,200,{ok:true,...r});return true;
  }catch(error){colabFail(res,error);return true;}
}
/** Página /hidra/cofre (só quem tem o cargo): enviar arquivos, ver os próprios envios e a chave da API. */
async function handleColabPage(req,res,u,session){
  const p=u.pathname;
  if(p==="/hidra/cofre/banco.json"){errorPage(res,404,"Página não encontrada.");return true;}
  const C=require("../hidra-colab");
  const view=require("../../web/components/hidra-colab");
  if(!session){
    if(req.method==="GET"){redirect(res,"/entrar?next="+encodeURIComponent("/hidra/cofre"));return true;}
    json(res,401,{ok:false,mensagem:"Entre com o Discord de novo."});return true;
  }
  if(!(await C.pode(session.userId))){
    if(req.method==="GET"){errorPage(res,403,"O cofre colaborativo é só para quem tem o cargo de colaborador do Hidra no Discord.");return true;}
    json(res,403,{ok:false,mensagem:"Você não tem o cargo do cofre."});return true;
  }
  if(req.method==="GET"&&p==="/hidra/cofre"){send(res,200,view.page(session,{msg:u.searchParams.get("ok")||""}));return true;}
  if(req.method!=="POST"){errorPage(res,405,"Método não permitido.");return true;}
  if(p==="/hidra/cofre/enviar"){
    try{
      if(!sameCsrf(req.headers["x-csrf-token"],session.csrf)||req.headers["sec-fetch-site"]==="cross-site")throw new C.ColabError(403,"csrf","Sessão expirada. Recarregue a página.");
      if(!colabSendLimiter.hit("send:"+session.userId).ok)throw new C.ColabError(429,"calma","Muitos envios. Espere um minuto.");
      const data=await readRaw(req,require("../hidra-cofre").MAX_BYTES);
      let name="",note="";
      try{name=decodeURIComponent(String(req.headers["x-nome"]||""));note=decodeURIComponent(String(req.headers["x-nota"]||""));}catch{/* fica vazio */}
      json(res,200,{ok:true,...C.enviar(session.userId,data,{name,note,via:"site"})});
    }catch(error){colabFail(res,error);}
    return true;
  }
  if(p==="/hidra/cofre/chave"){
    const form=new URLSearchParams(await readBody(req,4000));
    if(!sameCsrf(form.get("csrf"),session.csrf)){errorPage(res,403,"Token de formulário inválido ou sessão expirada.");return true;}
    if(form.get("acao")==="apagar"){C.apagarChave(session.userId);redirect(res,"/hidra/cofre?ok=chave-apagada");return true;}
    // A chave aparece uma vez só, nesta resposta (não vai para endereço nem para a auditoria).
    const key=C.novaChave(session.userId);
    send(res,200,view.page(session,{newKey:key}));return true;
  }
  errorPage(res,404,"Página não encontrada.");return true;
}

// ---- Hidra Controle (painel do responsável pelo campeonato, 16 Dez 2026) ---------------------------
const controleLimiter=createLimiter({limit:40}); // ações por conta, por minuto
const CONTROLE_TABS=new Set(["ao-vivo","telas","jogadores","alertas","banidos"]);
// Abas do campeonato criado no CRIAR (dono, 18 Dez 2026): src/painel-campeonato.js.
const CAMP_TABS=new Set(["resumo","pontuacao","chave","cronograma","times","pagamentos","config"]);
// Nomes antigos das abas (antes da reorganização de 18 Dez 2026) caem na aba nova.
const CAMP_ALIAS={resultados:"pontuacao",dados:"config"};
const campTab=v=>{v=String(v||"");v=CAMP_ALIAS[v]||v;return CAMP_TABS.has(v)?v:"";};
/**
 * Mensagem do painel depois de uma ação (?ok= / ?erro=): assinada com o CSRF da sessão, para um link montado
 * por outra pessoa não abrir um aviso falso dentro do painel (revisão, 18 Dez 2026).
 */
const flashSig=(csrf,kind,text)=>crypto.createHmac("sha256",String(csrf||"")).update(kind+"\n"+text).digest("base64url").slice(0,22);
function flashOk(csrf,kind,text,sig){
  const a=Buffer.from(flashSig(csrf,kind,text)),b=Buffer.from(String(sig||""));
  return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
/** Queda pedida na Pontuação: "geral" ou 1..99. */
const quedaPedida=v=>{v=String(v||"");return v==="geral"?"geral":/^\d{1,2}$/.test(v)&&Number(v)>=1?Number(v):"";};
async function handleControle(req,res,u,session){
  const P=require("../hidra-painel");
  const view=require("../../web/components/hidra-painel");
  if(!session){redirect(res,"/entrar?next="+encodeURIComponent("/hidra/controle"));return true;}
  const acc=await P.acesso(session.userId);
  // Quem criou um campeonato entra no painel para gerenciar ele, com ou sem o plano (o anti-cheat continua do plano).
  const PC=require("../painel-campeonato");
  const campRow=PC.atual(session.userId);
  // Pergunta do launcher (16 Dez 2026), igual à do Optimizer: 200 = tem o painel; sem acesso volta para a venda.
  // Sem acesso, o launcher mostra a tela dele (modelo padrão), não a página do site.
  if(u.pathname==="/hidra/controle/acesso"){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    if(!acc.ok&&!campRow){redirect(res,"/security#planos");return true;}
    send(res,200,"ok",undefined,{"Cache-Control":"no-store"});return true;
  }
  if(!acc.ok&&!campRow){
    if(req.method!=="GET"||u.pathname!=="/hidra/controle"){errorPage(res,403,"Você não tem acesso ao Hidra Controle.");return true;}

    send(res,200,view.semAcessoPage(session,{banido:Boolean(acc.banido)}),undefined,{"Cache-Control":"no-store"});return true;
  }
  // Tela de um jogador do campeonato aberto (só prints tirados depois que ele entrou com o código).
  const shot=/^\/hidra\/controle\/tela\/(\d{1,12})$/.exec(u.pathname);
  if(shot&&req.method==="GET"){
    if(!acc.ok){errorPage(res,403,"Você não tem acesso ao Hidra Controle.");return true;}
    const file=P.telaPermitida(session.userId,Number(shot[1]))?hidra.readPrint(Number(shot[1])):null;
    if(!file){errorPage(res,404,"Tela não encontrada.");return true;}
    auditView(session,"hidra.controle.tela",file.row.discord_id,file.row.id);
    res.writeHead(200,headers({"Content-Type":"image/jpeg","Cache-Control":"private, no-store","Content-Length":String(file.data.length)}));
    res.end(file.data);return true;
  }
  if(req.method==="GET"&&u.pathname==="/hidra/controle"){
    // Com campeonato do CRIAR, o anti-cheat é a sala DELE (nunca a de um campeonato antigo).
    const sala=!acc.ok?null:campRow?PC.salaDe(session.userId,campRow):P.salaAtiva(session.userId);
    let camp=null;
    if(campRow){try{camp=PC.situacao(campRow);}catch(error){console.error("[painel-camp]",String(error&&error.message||error).slice(0,200));}}
    const pedida=String(u.searchParams.get("aba")||"");
    let tab=CONTROLE_TABS.has(pedida)?pedida:camp&&campTab(pedida)?campTab(pedida):camp?"resumo":"ao-vivo";
    // Finalizado: do campeonato, só a aba Pagamentos (dono, 18 Dez 2026).
    if(camp&&camp.fase==="encerrado"&&!CONTROLE_TABS.has(tab))tab="pagamentos";
    let extra={};
    if(camp&&tab==="pontuacao"){
      const q=quedaPedida(u.searchParams.get("q"))||require("../../web/components/painel-campeonato").quedaPadrao(camp);
      try{extra=q==="geral"?{q,geral:PC.geral(camp.t)}:{q,quadro:PC.quadro(camp.t,q)};}
      catch(error){console.error("[painel-camp] pontuacao",String(error&&error.message||error).slice(0,200));extra={q:"geral",geral:{rounds:0,rows:[]}};}
    }
    const ok=String(u.searchParams.get("ok")||""),erro=String(u.searchParams.get("erro")||""),sig=u.searchParams.get("s");
    const flash=erro&&flashOk(session.csrf,"erro",erro,sig)?{text:erro.slice(0,200),bad:true}:ok&&flashOk(session.csrf,"ok",ok,sig)?{text:ok.slice(0,160)}:null;
    send(res,200,view.painelPage(session,{acc,sala,tab,flash,camp,extra,
      codigo:sala?P.codigoNaTela(session.userId,sala):null,
      contagem:sala?P.contagemCodigos(sala):null,
      resumo:acc.ok&&sala&&(tab==="ao-vivo"||tab==="alertas")?P.resumo(sala):null,
      telas:sala&&tab==="telas"?P.telas(sala):[],
      jogadores:sala&&(tab==="jogadores"||tab==="banidos")?P.jogadores(sala):[]}),undefined,{"Cache-Control":"no-store"});
    return true;
  }
  if(req.method!=="POST"||u.pathname!=="/hidra/controle/acao"){errorPage(res,405,"Método não permitido.");return true;}
  // Lançar queda e cronograma mandam um campo por time/queda: cabe em 24 KB.
  const form=new URLSearchParams(await readBody(req,24000));
  if(!sameCsrf(form.get("csrf"),session.csrf)||req.headers["sec-fetch-site"]==="cross-site"){errorPage(res,403,"Sessão expirada. Recarregue a página.");return true;}
  const tab=CONTROLE_TABS.has(form.get("aba"))?form.get("aba"):campTab(form.get("aba"))||(campRow?"resumo":"ao-vivo");
  let qBack=tab==="pontuacao"&&quedaPedida(form.get("q"))?"&q="+quedaPedida(form.get("q")):"";
  let abaBack=tab;
  const back=(kind,text)=>redirect(res,`/hidra/controle?aba=${abaBack}${qBack}&${kind}=${encodeURIComponent(text)}&s=${flashSig(session.csrf,kind,text)}`);
  try{
    if(!controleLimiter.hit("c:"+session.userId).ok)throw new P.PainelError(429,"Muitas ações em pouco tempo. Espere um minuto.");
    const acao=String(form.get("acao")||"");
    let msg="";
    if(acao.startsWith("camp-")){
      // Ligar o anti-cheat num campeonato criado sem ele: precisa do plano.
      if(acao==="camp-anticheat"){if(!acc.ok)throw new P.PainelError(403,"O anti-cheat precisa do HIDRA Security.");msg=PC.ligarAnticheat(session.userId,Number(form.get("id")));}
      else msg=PC.executar(session.userId,acao.slice(5),form);
      // Lançou uma queda nova: abre a próxima, sem precisar clicar. Na última, fica nela (tem o Finalizar).
      if(acao==="camp-lancar"&&/ lançada\./.test(msg)){
        const n=Number(form.get("round")),tt=require("../store").tournament(Number(form.get("id")));
        if(tt&&Number.isInteger(n)&&n<Number(tt.rounds))qBack="&q="+(n+1);
      }
      if(acao==="camp-encerrar"){abaBack="pagamentos";qBack="";}
    }
    else if(!acc.ok)throw new P.PainelError(403,"O anti-cheat precisa do HIDRA Security.");
    // Com campeonato do CRIAR no painel, a sala do anti-cheat é a dele: não cria outra nem encerra por fora.
    else if(campRow&&(acao==="criar"||acao==="encerrar"))throw new P.PainelError(400,"Este anti-cheat é do seu campeonato: ele não é criado nem encerrado por aqui.");
    else if(acao==="criar"){P.criarSala(session.userId,form.get("nome"));msg="Campeonato criado. Gere um código para cada jogador.";}
    else{
      const sala=campRow?PC.salaDe(session.userId,campRow):P.salaAtiva(session.userId);
      if(!sala)throw new P.PainelError(400,"Crie o campeonato primeiro (nome no topo do menu).");
      const who=String(form.get("jogador")||"");
      if(acao==="codigo"){P.gerarCodigo(session.userId,sala);msg="Código gerado. Mande para o jogador.";}
      else if(acao==="encerrar"){P.encerrarSala(session.userId,sala);msg="Campeonato encerrado.";}
      else if(acao==="banir"){P.banir(session.userId,sala,who,form.get("motivo"));msg="Jogador banido do campeonato.";}
      else if(acao==="desbanir"){P.desbanir(session.userId,sala,who);msg="Banimento tirado.";}
      else throw new P.PainelError(400,"Ação inválida.");
    }
    back("ok",msg);
  }catch(error){
    const known=error instanceof P.PainelError||error instanceof require("../painel-campeonato").PainelCampError||error instanceof require("../camp-pagamentos").CampPagError;
    if(!known)console.warn("[Hidra Controle]",error.message);
    back("erro",known?error.message:"Não deu certo. Tente de novo.");
  }
  return true;
}

/**
 * Código do campeonato no launcher (16 Dez 2026). Primeiro o código de pareamento da própria conta (sala do time
 * no site, que já conecta o app); senão, um código do Hidra Controle: liga o jogador ao campeonato e devolve um
 * código novo de conectar o app, só dele (cabeçalho X-Hidra-Parear para o launcher mostrar).
 * Devolve {motivo:""|texto, parear:""|"ABCD-EFGH"}.
 */
async function usarCodigo(userId,raw){
  const aceite=()=>require("../store").audit("hidra.termos.aceite",String(userId),String(userId),require("../../web/components/security-termos").VERSAO);
  if(hidra.codeUnlocksDownload(userId,raw)){aceite();return {motivo:"",parear:""};}
  const P=require("../hidra-painel");
  try{
    const r=await P.resgatarCodigo(userId,raw);
    if(!r)return {motivo:"Código inválido ou vencido.",parear:""};
    // Aceite dos termos: o launcher mostra "Ao clicar em LIBERAR/ATIVAR você aceita os Termos" ao lado do botão.
    aceite();
    return {motivo:"",parear:r.parear};
  }catch(error){
    if(error instanceof P.PainelError)return {motivo:error.message,parear:""};
    console.warn("[Hidra Controle] código:",error.message);
    return {motivo:"Não deu para conferir o código agora. Tente de novo.",parear:""};
  }
}

// ---- página do jogador --------------------------------------------------------------------------
/** /hidra e ações do jogador. O portão do site já exigiu sessão. */
async function handleMember(req,res,u,session){
  const p=u.pathname;
  if(p==="/hidra/controle"||p==="/hidra/controle/acao"||p==="/hidra/controle/acesso"||p.startsWith("/hidra/controle/tela/"))return handleControle(req,res,u,session);
  // Launcher com o anti-cheat já instalado (16 Dez 2026): só ativa o código do campeonato, sem baixar de novo.
  // Cabeçalho próprio (navegador de outro site não consegue mandar sem CORS) e nunca pedido de outro site.
  if(p==="/hidra/ativar-codigo"){
    if(req.method!=="POST"){errorPage(res,405,"Método não permitido.");return true;}
    if(!session){send(res,401,"Entre com o Discord.",undefined,{"X-BlackHole-Motivo":"login"});return true;}
    const raw=String(req.headers["x-hidra-codigo"]||"");
    if(!raw||req.headers["sec-fetch-site"]==="cross-site"){send(res,400,"Código ausente.",undefined,{"X-BlackHole-Motivo":"codigo"});return true;}
    if(!codeLimiter.hit("u:"+session.userId).ok){send(res,429,"Muitas tentativas. Espere um minuto.",undefined,{"X-BlackHole-Motivo":"codigo-limite"});return true;}
    const {motivo,parear}=await usarCodigo(session.userId,raw);
    if(motivo){send(res,403,motivo,undefined,{"X-BlackHole-Motivo":"codigo","X-BlackHole-Mensagem":encodeURIComponent(motivo)});return true;}
    send(res,200,"ok",undefined,{"Cache-Control":"no-store",...(parear?{"X-Hidra-Parear":parear}:{})});return true;
  }
  if(p==="/hidra/cofre"||p==="/hidra/cofre/enviar"||p==="/hidra/cofre/chave"||p==="/hidra/cofre/banco.json")return handleColabPage(req,res,u,session);
  const oldLink=p==="/hidra/baixar"||p.startsWith("/hidra/baixar/");
  if(p!=="/hidra"&&p!=="/hidra/codigo"&&p!=="/hidra/desconectar"&&p!=="/hidra/arquivo"&&!oldLink)return false;
  // Dono, 14 Dez 2026: a aba de download saiu do site; /hidra e os links antigos levam ao launcher BLACK HOLE.
  if(p!=="/hidra/arquivo"){redirect(res,"/launcher");return true;}
  if(!session){redirect(res,"/entrar?next="+encodeURIComponent("/launcher"));return true;}
  // Só quem tem o cargo do Discord baixa (dono, 2026-12-02). No launcher, o código da sala do campeonato também
  // libera o arquivo (dono, 14 Dez): cabeçalho X-Hidra-Codigo, só desta conta, ainda válido; tentativas limitadas.
  // Código do Hidra Controle (16 Dez 2026): mesmo para quem tem o cargo, o código liga a conta ao campeonato.
  let parear="";
  {
    const raw=String(req.headers["x-hidra-codigo"]||"");
    const podeBaixar=await require("../hidra-acesso").podeBaixar(session.userId);
    if(raw){
      if(!codeLimiter.hit("u:"+session.userId).ok){send(res,429,"Muitas tentativas. Espere um minuto.",undefined,{"X-BlackHole-Motivo":"codigo-limite"});return true;}
      const r=await usarCodigo(session.userId,raw);
      const motivo=r.motivo;parear=r.parear;
      if(motivo&&!podeBaixar){send(res,403,motivo,undefined,{"X-BlackHole-Motivo":"codigo","X-BlackHole-Mensagem":encodeURIComponent(motivo)});return true;}
    }else if(!podeBaixar){errorPage(res,403,"Você não tem acesso para baixar o Hidra AC.");return true;}
  }
  // Download: só com login do Discord; cada download vai para a auditoria.
  {
    if(req.method!=="GET"){errorPage(res,405,"Método não permitido.");return true;}
    const inst=installer();
    if(!inst){errorPage(res,503,"O instalador ainda não foi publicado. Avise a organização.");return true;}
    require("../store").audit("hidra.download",session.userId,session.userId,inst.version||"");
    res.writeHead(200,headers({"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="HidraAC.exe"',
      ...(parear?{"X-Hidra-Parear":parear}:{}),
      ...require("../launcher-gate").assinaturaApp(inst.version,inst.sig),
      "Content-Length":String(inst.size),"Cache-Control":"no-store","X-Robots-Tag":"noindex"}));
    // Um arquivo só ou os pedaços em ordem, um depois do outro (a hospedagem aceita até 10 MB por arquivo).
    streamFiles(res,inst.files,"[HIDRA] download:");
    return true;
  }
}
/*
 * Instalador publicado pela organização em data/hidra/ (fora do repositório). Duas formas:
 *  - HidraAC.exe inteiro; ou
 *  - HidraAC.json + pedaços (a Square Cloud aceita até 10 MB por arquivo):
 *    {"version":"1.0.0","size":71883980,"sha256":"<hex>","parts":["HidraAC.exe.001",...]}
 * O índice só vale se todos os pedaços existem e a soma dos tamanhos bate com "size".
 */
function installerDir(){return path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hidra");}
// Leitura do índice mudou para src/hidra-atualizacao.js (a atualização automática usa o mesmo instalador).
function installer(){return require("../hidra-atualizacao").installer(installerDir());}

/*
 * Auditoria de acesso (dono, 2026-12-02, segurança): quem da staff abriu o perfil, os prints e as telagens
 * de qual jogador. Um registro por pessoa+alvo a cada 10 min (a página de prints carrega várias imagens).
 */
const viewSeen=new Map();
function auditView(session,event,discordId,entityId){
  const k=session.userId+"|"+event+"|"+discordId,now=Date.now();
  if(now-(viewSeen.get(k)||0)<10*60000)return;
  viewSeen.set(k,now);
  if(viewSeen.size>5000)viewSeen.clear();
  try{require("../store").audit(event,entityId,String(session.userId),String(discordId));}catch(error){console.error("[HIDRA] auditoria:",error.message);}
}

// ---- painel da staff ----------------------------------------------------------------------------
async function handleAdmin(req,res,u,session){
  const p=u.pathname;
  if(p!=="/admin/hidra"&&!p.startsWith("/admin/hidra/"))return false;
  const view=require("../../web/components/hidra");
  if(req.method==="GET"){
    if(p==="/admin/hidra"){
      const tid=Number(u.searchParams.get("torneio"))||null;
      send(res,200,view.adminPage(session,{tab:u.searchParams.get("aba")||"",tournamentId:tid,q:u.searchParams.get("q")||"",auditType:u.searchParams.get("tipo")||"",rules:{saved:u.searchParams.get("salvo")==="1"},target:u.searchParams.get("alvo")||"",done:u.searchParams.get("feito")||"",grav:u.searchParams.get("grav")||"",jogo:u.searchParams.get("jogo")||"",ver:u.searchParams.get("ver")||"",st:u.searchParams.get("st")||"",demo:Math.min(96,Number(u.searchParams.get("teste"))||0)}));return true;
    }
    const player=/^\/admin\/hidra\/jogador\/(\d{16,22})$/.exec(p);
    if(player){auditView(session,"hidra.view.player",player[1],null);send(res,200,view.adminPlayer(session,player[1],{tab:u.searchParams.get("aba")||""}));return true;}
    const report=/^\/admin\/hidra\/telagem\/(\d{1,12})$/.exec(p);
    if(report){const r=require("../store").row("SELECT discord_id FROM hidra_reports WHERE id=?",Number(report[1]));
      if(r)auditView(session,"hidra.view.report",r.discord_id,Number(report[1]));
      send(res,200,view.adminReport(session,Number(report[1])));return true;}
    // Clique no nome do servidor (aba Discord): tenta o convite público; sem convite, explica e manda buscar pelo nome.
    const inv=/^\/admin\/hidra\/servidor\/(\d{16,22})\/convite$/.exec(p);
    if(inv){
      const url=await require("../hidra-discord").publicInvite(inv[1]);
      if(url){redirect(res,url);return true;}
      errorPage(res,404,"Esse servidor não deixa convite público aberto. Volte e use “Buscar no Disboard” ou “Buscar no Google” para achar o link de entrada.");return true;
    }
    // Cofre de cheats: baixar o arquivo num .zip com a senha "infected" (só o dono; vai para a auditoria).
    const sample=/^\/admin\/hidra\/cofre\/([a-f0-9]{64})\.zip$/.exec(p);
    if(sample){
      if(!require("../hidra-pc-teste").canMark(session.userId)){errorPage(res,403,"Só o dono do Hidra baixa arquivos do cofre.");return true;}
      const cofre=require("../hidra-cofre");
      let file;
      try{file=await cofre.readSample(sample[1]);}
      catch(error){if(error instanceof hidra.HidraError){errorPage(res,error.status,error.message);return true;}throw error;}
      const zip=cofre.zip(cofre.sampleName(file.row),file.data);
      require("../store").audit("hidra.cofre.baixado",null,String(session.userId),sample[1].slice(0,16)+" "+String(file.row.name||"").slice(0,80));
      const safe=String(file.row.name||"amostra").replace(/[^\w.-]/g,"_").slice(0,60);
      res.writeHead(200,headers({"Content-Type":"application/zip","Content-Disposition":'attachment; filename="cofre-'+safe+"-"+sample[1].slice(0,8)+'.zip"',
        "Cache-Control":"private, no-store","Content-Length":String(zip.length)}));
      res.end(zip);return true;
    }
    const shot=/^\/admin\/hidra\/print\/(\d{1,12})$/.exec(p);
    if(shot){
      const file=hidra.readPrint(Number(shot[1]));
      if(!file){errorPage(res,404,"Print não encontrado (prints saem após 7 dias).");return true;}
      auditView(session,"hidra.view.print",file.row.discord_id,file.row.id);
      res.writeHead(200,headers({"Content-Type":"image/jpeg","Cache-Control":"private, no-store","Content-Length":String(file.data.length)}));
      res.end(file.data);return true;
    }
    return false;
  }
  if(req.method!=="POST")return false;
  // Editor de regras: salvar (só sem erros) ou testar num jogador sem gravar nada.
  if(p==="/admin/hidra/regras"){
    const form=new URLSearchParams(await readBody(req,120000));
    if(!sameCsrf(form.get("csrf"),session.csrf)){errorPage(res,403,"Token de formulário inválido ou sessão expirada.");return true;}
    const regras=require("../hidra-regras");
    const text=String(form.get("texto")||"");
    if(form.get("acao")==="salvar"){
      const r=regras.save(session.userId,text);
      if(r.ok){redirect(res,"/admin/hidra?aba=regras&salvo=1");return true;}
      send(res,200,view.adminPage(session,{tab:"regras",rules:{text,errors:r.errors}}));return true;
    }
    const parsed=regras.parse(text);
    if(parsed.errors.length){send(res,200,view.adminPage(session,{tab:"regras",rules:{text,errors:parsed.errors}}));return true;}
    const who=String(form.get("jogador")||"");
    const device=require("../store").row("SELECT * FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY last_seen DESC NULLS LAST LIMIT 1",who);
    const test=device?{fired:regras.run(device,parsed,{dryRun:true})}:{error:"Esse jogador não tem PC conectado.",fired:[]};
    send(res,200,view.adminPage(session,{tab:"regras",rules:{text,test}}));return true;
  }
  if(!ADMIN_ACTIONS.has(p)){errorPage(res,404,"Ação não encontrada.");return true;}
  const form=new URLSearchParams(await readBody(req,8000));
  if(!sameCsrf(form.get("csrf"),session.csrf)){errorPage(res,403,"Token de formulário inválido ou sessão expirada.");return true;}
  // Pelo endereço secreto do painel o HTML sai com "/admin" trocado, inclusive no campo "voltar"; aqui volta a ser
  // "/admin" antes de conferir (senão todo botão caía no início do Hidra — dono, 2026-12-06).
  const pb=require("../painel-path").base();
  let back=String(form.get("voltar")||"");
  if(pb&&(back===pb||back.startsWith(pb+"/")||back.startsWith(pb+"?")))back="/admin"+back.slice(pb.length);
  const safeBack=/^\/admin\/hidra(?:\/jogador\/\d{16,22})?(?:\?[\w=&%-]{0,120})?$/.test(back)?back:"/admin/hidra";
  // Painel de controle do Ao vivo (dono, 2026-12-04): depois da ação, um aviso curto do que aconteceu (?feito=...).
  let done="";
  try{
    if(p==="/admin/hidra/achado")hidra.decideFinding(session.userId,Number(form.get("id")),String(form.get("acao")||""),{note:form.get("nota")||""});
    else if(p==="/admin/hidra/limpar-jogador"){
      if(String(form.get("confirmar")||"").trim().toUpperCase()!=="LIMPAR")throw new hidra.HidraError(400,"confirm","Para limpar o histórico deste jogador, digite LIMPAR no campo de confirmação.");
      hidra.wipePlayer(session.userId,String(form.get("discord_id")||""));
    }
    else if(p==="/admin/hidra/regras/restaurar")require("../hidra-regras").restore(session.userId,Number(form.get("id")));
    else if(p==="/admin/hidra/pausar"){const off=String(form.get("acao")||"")==="parar";hidra.setPaused(session.userId,off);done=off?"desligado":"ligado";}
    else if(p==="/admin/hidra/limpar"){
      // Irreversível: só com a palavra digitada.
      if(String(form.get("confirmar")||"").trim().toUpperCase()!=="LIMPAR")throw new hidra.HidraError(400,"confirm","Para limpar o histórico, digite LIMPAR no campo de confirmação.");
      hidra.wipeCollected(session.userId);done="limpo";
    }
    else if(p==="/admin/hidra/assinatura")require("../hidra-assinaturas").addSignature(session.userId,{kind:String(form.get("tipo")||""),value:String(form.get("valor")||""),label:String(form.get("nome")||""),severity:String(form.get("gravidade")||"high"),autoBan:form.get("confirmado")==="1"});
    else if(p==="/admin/hidra/teclas")require("../hidra-assinaturas").setProbeKeys(session.userId,String(form.get("teclas")||""));
    else if(p==="/admin/hidra/piloto"){
      // Piloto (Fase 2): ligar mede os PCs e segura o ban automático; encerrar congela o relatório.
      const P=require("../hidra-piloto");
      if(String(form.get("acao")||"")==="encerrar")P.stop(session.userId);else P.start(session.userId);
    }
    else if(p==="/admin/hidra/pc-teste"){
      // PC de teste da staff (só o dono): marcar ou tirar a marca.
      const T=require("../hidra-pc-teste");
      if(String(form.get("acao")||"")==="tirar")T.unmark(session.userId,Number(form.get("device_id")));
      else T.mark(session.userId,Number(form.get("device_id")));
    }
    else if(p==="/admin/hidra/excecao"){
      // Falso alarme que ensina: "Não avisar mais" num alerta, ou remover a exceção (aba Assinaturas).
      const X=require("../hidra-excecoes");
      if(String(form.get("acao")||"")==="remover")X.remove(session.userId,String(form.get("id")||""));
      else X.learn(session.userId,Number(form.get("id")),String(form.get("escopo")||""));
    }
    else if(p==="/admin/hidra/jogos/adicionar")require("../hidra-assinaturas").addGame(session.userId,{name:String(form.get("nome")||""),exes:String(form.get("exes")||"")});
    else if(p==="/admin/hidra/jogos/remover")require("../hidra-assinaturas").removeGame(session.userId,String(form.get("jogo")||""));
    else if(p==="/admin/hidra/jogos")require("../hidra-assinaturas").setGameExes(session.userId,String(form.get("jogo")||""),String(form.get("exes")||""));
    else if(p==="/admin/hidra/assinatura/remover")require("../hidra-assinaturas").removeSignature(session.userId,Number(form.get("id")));
    else if(p==="/admin/hidra/comando")hidra.requestCommand(session.userId,Number(form.get("device_id")),String(form.get("comando")||""));
    else if(p==="/admin/hidra/banir"){hidra.ban(session.userId,String(form.get("discord_id")||""),String(form.get("motivo")||""));done="banido";}
    else if(p==="/admin/hidra/suspeito"){
      // Painel de controle: marcar ou tirar "Suspeito de cheater" (sem banir).
      const V=require("../hidra-veredito"),who=String(form.get("discord_id")||"");
      if(String(form.get("acao")||"")==="tirar"){V.clearSuspect(session.userId,who);done="sem-suspeita";}
      else{V.markSuspect(session.userId,who,String(form.get("motivo")||""));done="suspeito";}
    }
    else if(p==="/admin/hidra/virustotal"){
      // Aba Arquivos do jogador: "Enviar para análise" (só a impressão digital vai ao VirusTotal).
      const vt=require("../hidra-virustotal");
      if(!vt.ligado())throw new hidra.HidraError(409,"vt_off","VirusTotal desligado: falta a variável VIRUSTOTAL_API_KEY no app do site na Square.");
      vt.enqueue(String(form.get("sha")||""),{priority:0,reason:"staff",force:true});
    }
    else if(p==="/admin/hidra/cofre/pedir")require("../hidra-cofre").want(String(form.get("sha")||""),{reason:"pedido",by:session.userId});
    else if(p==="/admin/hidra/cofre/familia")require("../hidra-assinaturas").forceFamily(session.userId,Number(form.get("ts")),String(form.get("acao")||"")!=="soltar");
    else if(p==="/admin/hidra/cofre/apagar"){
      if(!require("../hidra-pc-teste").canMark(session.userId))throw new hidra.HidraError(403,"owner_only","Só o dono do Hidra apaga arquivos do cofre.");
      await require("../hidra-cofre").remove(session.userId,String(form.get("sha")||""));
    }
    else if(p==="/admin/hidra/teste-menu-todos"){const r=hidra.menuTestAll(session.userId);done="menu-"+r.sent;}
    else if(p==="/admin/hidra/fila/liberar")require("../hidra-veredito").release(session.userId,String(form.get("discord_id")||""),{note:String(form.get("nota")||"")});
    else if(p==="/admin/hidra/veredito/limites")require("../hidra-veredito").setLimits(session.userId,{graves:form.get("graves"),medios:form.get("medios"),leves:form.get("leves"),dias:form.get("dias")});
    else if(p==="/admin/hidra/desbanir"){hidra.liftBan(session.userId,String(form.get("discord_id")||""));done="desbanido";}
    // Contas ligadas: "não são a mesma pessoa" solta a trava do mesmo aparelho na Partida Valendo entre as duas (dono, 2 Jan 2027).
    else if(p==="/admin/hidra/contas-liberar")require("../contas-ligadas").liberarPar(session.userId,String(form.get("a")||""),String(form.get("b")||""),String(form.get("acao")||"")!=="religar");
    else if(p==="/admin/hidra/servidor"){
      // Aba Discord: marca/desmarca um servidor como de cheat (vale para todos os jogadores).
      const D=require("../hidra-discord");
      if(String(form.get("acao")||"")==="desmarcar")D.unmarkGuild(String(form.get("guild_id")||""),session.userId);
      else D.markGuild(String(form.get("guild_id")||""),session.userId,{note:String(form.get("nota")||"")});
    }
    else if(p==="/admin/hidra/revogar"){
      const target=String(form.get("discord_id")||"");
      if(!ID.test(target))throw new hidra.HidraError(400,"invalid_account","Conta inválida.");
      hidra.revokeDevice(target,Number(form.get("device_id")),{by:session.userId});
    }
  }catch(error){
    if(error instanceof hidra.HidraError){errorPage(res,error.status,error.message);return true;}
    throw error;
  }
  // Só as ações do painel de controle (controle=1, Ao vivo) voltam com o aviso; as outras telas não mostram ?feito.
  const target=done&&form.get("controle")==="1"&&/^\/admin\/hidra(?:\?|$)/.test(safeBack)?safeBack+(safeBack.includes("?")?"&":"?")+"feito="+done+"#controles":safeBack;
  redirect(res,target);return true;
}

module.exports={handleDevice,handleColabApi,handleMember,handleAdmin,installer,installerDir};
