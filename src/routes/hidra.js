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
const {json,send,redirect,errorPage,readBody,clientIp,ipKey,headers}=require("../http-kit");

const pairLimiter=createLimiter({limit:10});        // por IP, por minuto
const deviceLimiter=createLimiter({limit:120});     // por aparelho, por minuto
const DEVICE_ROUTES=new Set(["/api/ac/parear","/api/ac/politica","/api/ac/sinal","/api/ac/achados","/api/ac/print","/api/ac/sair","/api/ac/relatorio","/api/ac/arquivos"]);
const ADMIN_ACTIONS=new Set(["/admin/hidra/limpar-jogador","/admin/hidra/regras/restaurar","/admin/hidra/pausar","/admin/hidra/limpar","/admin/hidra/assinatura","/admin/hidra/assinatura/remover","/admin/hidra/teclas","/admin/hidra/jogos","/admin/hidra/achado","/admin/hidra/comando","/admin/hidra/banir","/admin/hidra/desbanir","/admin/hidra/revogar","/admin/hidra/analise","/admin/hidra/servidor"]);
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
    if(u.pathname==="/api/ac/achados"){json(res,200,{ok:true,...hidra.addFindings(device,await readJson(req))});return true;}
    if(u.pathname==="/api/ac/relatorio"){
      // Relatório de telagem: JSON comprimido com gzip (Content-Encoding: gzip), até 4 MB.
      const telagem=require("../hidra-telagem");
      if(String(req.headers["content-encoding"]||"").toLowerCase()!=="gzip")throw new hidra.HidraError(415,"invalid_report","Envie o relatório com Content-Encoding: gzip.");
      const buffer=await readRaw(req,telagem.MAX_GZ);
      json(res,200,{ok:true,...telagem.saveReport(device,buffer)});return true;
    }
    if(u.pathname==="/api/ac/arquivos"){json(res,200,{ok:true,...require("../hidra-assinaturas").addFiles(device,await readJson(req))});return true;}
    if(u.pathname==="/api/ac/sair"){await readJson(req);json(res,200,{ok:true,...hidra.stop(device)});return true;}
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

/** Token do link secreto de download (variável HIDRA_DOWNLOAD_TOKEN, 24+ caracteres); comparação em tempo constante. */
function downloadTokenOk(given){
  const want=String(process.env.HIDRA_DOWNLOAD_TOKEN||"").trim();
  if(want.length<24||!/^[A-Za-z0-9_-]+$/.test(want))return false;
  const a=crypto.createHash("sha256").update(String(given)).digest(),b=crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a,b);
}

// ---- página do jogador --------------------------------------------------------------------------
/** /hidra e ações do jogador. O portão do site já exigiu sessão. */
async function handleMember(req,res,u,session){
  const p=u.pathname;
  const secret=/^\/hidra\/baixar\/([A-Za-z0-9_-]{1,128})(\/arquivo)?$/.exec(p);
  if(p!=="/hidra"&&p!=="/hidra/codigo"&&p!=="/hidra/desconectar"&&p!=="/hidra/baixar"&&!secret)return false;
  const view=require("../../web/components/hidra");
  // Sem link do Discord: painel bonito explicando onde pegar o link (aberto a todos).
  if(req.method==="GET"&&p==="/hidra/baixar"){send(res,200,view.downloadPage({}));return true;}
  if(!session){redirect(res,"/entrar?next="+encodeURIComponent(secret?p:"/hidra"));return true;}
  if(req.method==="GET"&&p==="/hidra"){send(res,200,view.memberPage(session,{}));return true;}
  // O app só é baixado pelo Discord da BLACK HOLE (dono, 2026-12-02): nenhuma página do site tem link.
  // O dono posta num canal do Discord o link secreto /hidra/baixar/<HIDRA_DOWNLOAD_TOKEN> → painel de download
  // com o botão (…/arquivo). Sem a variável, ou com o token errado, não há download. Exige login; cada download vai pra auditoria.
  if(secret){
    if(req.method!=="GET"||!downloadTokenOk(secret[1])){errorPage(res,404,"Link não encontrado. Pegue o link do Hidra AC no Discord da BLACK HOLE.");return true;}
    const inst=installer();
    if(!secret[2]){send(res,200,view.downloadPage({token:secret[1],inst}));return true;}
    if(!inst){errorPage(res,503,"O instalador ainda não foi publicado. Avise a organização.");return true;}
    require("../store").audit("hidra.download",session.userId,session.userId,inst.version||"");
    res.writeHead(200,headers({"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="HidraAC.exe"',
      "Content-Length":String(inst.size),"Cache-Control":"no-store","X-Robots-Tag":"noindex"}));
    // Um arquivo só ou os pedaços em ordem, um depois do outro (a hospedagem aceita até 10 MB por arquivo).
    (async()=>{
      try{for(const file of inst.files){
        for await(const chunk of fs.createReadStream(file)){if(!res.write(chunk))await new Promise(r=>res.once("drain",r));}
      }res.end();}
      catch(error){console.error("[HIDRA] download:",error.message);res.destroy();}
    })();
    return true;
  }
  if(req.method!=="POST"){errorPage(res,405,"Método não permitido.");return true;}
  const form=new URLSearchParams(await readBody(req,4000));
  if(!sameCsrf(form.get("csrf"),session.csrf)){errorPage(res,403,"Token de formulário inválido ou sessão expirada.");return true;}
  if(p==="/hidra/codigo"){
    try{
      const {code,expiresAt}=hidra.createPairCode(session.userId);
      // O código aparece só nesta resposta (não vai para a URL nem fica salvo em claro).
      send(res,200,view.memberPage(session,{code,expiresAt}));
    }catch(error){send(res,error.status===403?403:200,view.memberPage(session,{error:String(error.message||"Não foi possível gerar o código.")}));}
    return true;
  }
  if(p==="/hidra/desconectar"){
    hidra.revokeDevice(session.userId,Number(form.get("device_id")));
    redirect(res,"/hidra");return true;
  }
  return false;
}
/*
 * Instalador publicado pela organização em data/hidra/ (fora do repositório). Duas formas:
 *  - HidraAC.exe inteiro; ou
 *  - HidraAC.json + pedaços (a Square Cloud aceita até 10 MB por arquivo):
 *    {"version":"1.0.0","size":71883980,"sha256":"<hex>","parts":["HidraAC.exe.001",...]}
 * O índice só vale se todos os pedaços existem e a soma dos tamanhos bate com "size".
 */
function installerDir(){return path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hidra");}
function installer(){
  const dir=installerDir();
  try{
    const index=path.join(dir,"HidraAC.json");
    if(fs.existsSync(index)){
      const m=JSON.parse(fs.readFileSync(index,"utf8"));
      const parts=Array.isArray(m.parts)?m.parts:[];
      if(!parts.length||parts.length>64||!parts.every(n=>/^HidraAC\.exe\.\d{3}$/.test(String(n))))return null;
      const files=parts.map(n=>path.join(dir,n));
      if(!files.every(f=>fs.existsSync(f)))return null;
      const size=files.reduce((t,f)=>t+fs.statSync(f).size,0);
      if(size!==Number(m.size))return null;
      return {files,size,version:String(m.version||"").slice(0,20),sha256:/^[a-f0-9]{64}$/.test(String(m.sha256))?String(m.sha256):""};
    }
    const whole=path.join(dir,"HidraAC.exe");
    if(fs.existsSync(whole))return {files:[whole],size:fs.statSync(whole).size,version:"",sha256:""};
  }catch(error){console.error("[HIDRA] instalador:",error.message);}
  return null;
}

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
      send(res,200,view.adminPage(session,{tab:u.searchParams.get("aba")||"",tournamentId:tid,q:u.searchParams.get("q")||"",auditType:u.searchParams.get("tipo")||"",rules:{saved:u.searchParams.get("salvo")==="1"}}));return true;
    }
    const player=/^\/admin\/hidra\/jogador\/(\d{16,22})$/.exec(p);
    if(player){auditView(session,"hidra.view.player",player[1],null);send(res,200,view.adminPlayer(session,player[1],{tab:u.searchParams.get("aba")||""}));return true;}
    const report=/^\/admin\/hidra\/telagem\/(\d{1,12})$/.exec(p);
    if(report){const r=require("../store").row("SELECT discord_id FROM hidra_reports WHERE id=?",Number(report[1]));
      if(r)auditView(session,"hidra.view.report",r.discord_id,Number(report[1]));
      send(res,200,view.adminReport(session,Number(report[1])));return true;}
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
  const back=String(form.get("voltar")||"");
  const safeBack=/^\/admin\/hidra(?:\/jogador\/\d{16,22})?(?:\?[\w=&%-]{0,120})?$/.test(back)?back:"/admin/hidra";
  try{
    if(p==="/admin/hidra/achado")hidra.decideFinding(session.userId,Number(form.get("id")),String(form.get("acao")||""),{note:form.get("nota")||""});
    else if(p==="/admin/hidra/limpar-jogador"){
      if(String(form.get("confirmar")||"").trim().toUpperCase()!=="LIMPAR")throw new hidra.HidraError(400,"confirm","Para limpar o histórico deste jogador, digite LIMPAR no campo de confirmação.");
      hidra.wipePlayer(session.userId,String(form.get("discord_id")||""));
    }
    else if(p==="/admin/hidra/regras/restaurar")require("../hidra-regras").restore(session.userId,Number(form.get("id")));
    else if(p==="/admin/hidra/pausar")hidra.setPaused(session.userId,String(form.get("acao")||"")==="parar");
    else if(p==="/admin/hidra/limpar"){
      // Irreversível: só com a palavra digitada.
      if(String(form.get("confirmar")||"").trim().toUpperCase()!=="LIMPAR")throw new hidra.HidraError(400,"confirm","Para limpar o histórico, digite LIMPAR no campo de confirmação.");
      hidra.wipeCollected(session.userId);
    }
    else if(p==="/admin/hidra/assinatura")require("../hidra-assinaturas").addSignature(session.userId,{kind:String(form.get("tipo")||""),value:String(form.get("valor")||""),label:String(form.get("nome")||""),severity:String(form.get("gravidade")||"high")});
    else if(p==="/admin/hidra/teclas")require("../hidra-assinaturas").setProbeKeys(session.userId,String(form.get("teclas")||""));
    else if(p==="/admin/hidra/jogos")require("../hidra-assinaturas").setGameExes(session.userId,String(form.get("jogo")||""),String(form.get("exes")||""));
    else if(p==="/admin/hidra/assinatura/remover")require("../hidra-assinaturas").removeSignature(session.userId,Number(form.get("id")));
    else if(p==="/admin/hidra/comando")hidra.requestCommand(session.userId,Number(form.get("device_id")),String(form.get("comando")||""));
    else if(p==="/admin/hidra/banir")hidra.ban(session.userId,String(form.get("discord_id")||""),String(form.get("motivo")||""));
    else if(p==="/admin/hidra/desbanir")hidra.liftBan(session.userId,String(form.get("discord_id")||""));
    else if(p==="/admin/hidra/analise"){
      // v1.11: "Iniciar análise" (screenshare) deixa os PCs do jogador em vigia apertada por 30 min; cair agora é grave.
      const who=String(form.get("discord_id")||"");
      if(String(form.get("acao")||"")==="encerrar")hidra.stopReview(session.userId,who);
      else hidra.startReview(session.userId,who);
    }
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
  redirect(res,safeBack);return true;
}

module.exports={handleDevice,handleMember,handleAdmin,installer,installerDir};
