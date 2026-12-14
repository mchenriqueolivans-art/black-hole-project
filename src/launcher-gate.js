"use strict";
/*
 * Launcher obrigatório (dono, 13 Dez 2026, "igual a Riot"): os instaladores dos apps só saem para o launcher
 * BLACK HOLE. O navegador (site, botão do Discord, link colado) cai numa página que manda baixar o launcher.
 *
 * Como o site reconhece o launcher: o launcher manda o cabeçalho X-BlackHole-Launcher com
 *   v1.<segundos unix>.<nonce>.<assinatura>
 * assinatura = HMAC-SHA256(LAUNCHER_CHAVE, "v1|GET|<caminho>|<segundos>|<nonce>") em base64url.
 * Vale 2 minutos e cada nonce vale uma vez só. Pedido com cabeçalhos Sec-Fetch-* (todo navegador manda e
 * nenhuma página consegue tirar) é sempre do navegador, mesmo que copie o cabeçalho.
 * A chave fica só na Square (LAUNCHER_CHAVE) e no launcher compilado (build.ps1 lê de um arquivo fora do git).
 *
 * Liga com LAUNCHER_OBRIGATORIO=on (precisa da LAUNCHER_CHAVE). Desligado = tudo como antes.
 * HEAD (o launcher pergunta se a conta pode baixar) e as rotas de atualização automática dos apps
 * (/api/hermes/atualizacao/baixar, /api/hidra/...) não passam por aqui: app instalado continua se atualizando.
 *
 * /launcher e /launcher/baixar: a página e o instalador do launcher, abertos a todos.
 */
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const {send,errorPage,headers,clientIp,ipKey,streamFiles}=require("./http-kit");
const {createLimiter}=require("./rate-limit");

const HEADER="x-blackhole-launcher";
const JANELA=120; // segundos
// Rotas que entregam instalador (não as de atualização dos apps).
const INSTALADORES=new Set(["/otimizador/baixar/arquivo","/hermes/baixar/arquivo","/otimizador/teste/baixar","/hermes/teste/baixar","/hidra-core/baixar","/hidra/arquivo"]);
const usados=new Map(); // nonce -> expira (ms)
const setupLimiter=createLimiter({limit:6}); // por IP, por minuto

function chave(){return String(process.env.LAUNCHER_CHAVE||"").trim();}
function ligado(){return /^(on|1|true|sim)$/i.test(String(process.env.LAUNCHER_OBRIGATORIO||"").trim())&&chave().length>=32;}

function assinar(key,method,p,ts,nonce){
  return crypto.createHmac("sha256",key).update(`v1|${method}|${p}|${ts}|${nonce}`).digest("base64url");
}
function iguais(a,b){
  const x=Buffer.from(String(a)),y=Buffer.from(String(b));
  return x.length===y.length&&crypto.timingSafeEqual(x,y);
}
function doNavegador(req){
  return Boolean(req.headers["sec-fetch-mode"]||req.headers["sec-fetch-site"]||req.headers["sec-fetch-dest"]);
}
/** true quando o pedido veio do launcher (assinatura certa, recente e não repetida). */
function doLauncher(req,p,now=Date.now()){
  if(doNavegador(req))return false;
  const key=chave();
  if(!key)return false;
  const m=/^v1\.(\d{9,11})\.([A-Za-z0-9_-]{16,64})\.([A-Za-z0-9_-]{43})$/.exec(String(req.headers[HEADER]||""));
  if(!m)return false;
  const [,ts,nonce,sig]=m;
  if(Math.abs(now/1000-Number(ts))>JANELA)return false;
  if(!iguais(sig,assinar(key,req.method,p,ts,nonce)))return false;
  for(const [n,exp] of usados)if(exp<now)usados.delete(n);
  if(usados.has(nonce))return false;
  if(usados.size>20000)usados.clear();
  usados.set(nonce,now+JANELA*2000);
  return true;
}

// ---- instalador do launcher (data/launcher/, fora do repositório) -----------------------------------------------
// A Square aceita até 10 MB por arquivo: BLACK-HOLE-Setup.json {"version","size","parts":["BLACK-HOLE-Setup.exe.001",...]}
// + os pedaços; ou o BLACK-HOLE-Setup.exe inteiro. O índice só vale se todos os pedaços existem e a soma bate com "size".
function setupFile(){
  const dir=path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"launcher");
  try{
    const index=path.join(dir,"BLACK-HOLE-Setup.json");
    if(fs.existsSync(index)){
      const m=JSON.parse(fs.readFileSync(index,"utf8"));
      const parts=Array.isArray(m.parts)?m.parts:[];
      if(!parts.length||parts.length>64||!parts.every(n=>/^BLACK-HOLE-Setup\.exe\.\d{3}$/.test(String(n))))return null;
      const files=parts.map(n=>path.join(dir,n));
      if(!files.every(f=>fs.existsSync(f)))return null;
      const size=files.reduce((t,f)=>t+fs.statSync(f).size,0);
      const version=/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(String(m.version))?String(m.version):"";
      const sha256=/^[a-f0-9]{64}$/.test(String(m.sha256))?String(m.sha256):"";
      const sig=/^[A-Za-z0-9+/]{86}==$/.test(String(m.sig||""))?String(m.sig):""; // ECDSA P-256 (o launcher confere)
      return size===Number(m.size)&&size>0?{files,size,version,sha256,sig}:null;
    }
    const file=path.join(dir,"BLACK-HOLE-Setup.exe");
    const st=fs.statSync(file);
    return st.isFile()&&st.size>0?{files:[file],size:st.size,version:"",sha256:"",sig:""}:null;
  }catch{return null;}
}

function paginaBaixeOLauncher(res,status){
  const pages=require("../web/views");
  const tem=Boolean(setupFile());
  const corpo=`<section class="panel centered"><h1>Baixe pelo launcher BLACK HOLE</h1>
<p>O HIDRA Optimizer, o HIDRA CORE e o HIDRA Ant Cheater são instalados e abertos só pelo launcher BLACK HOLE.</p>
<p>${tem?'<a class="button" href="/launcher/baixar">Baixar o launcher BLACK HOLE</a>':"O launcher BLACK HOLE será liberado em breve."}</p>
<p>Depois de instalar, entre com seu Discord no launcher e clique em BAIXAR no app que você quer.</p>
<p><a href="/">Voltar para o início</a></p></section>`;
  send(res,status,pages.layout("Baixe pelo launcher BLACK HOLE",corpo));
}

/*
 * /launcher/versoes.json (aberto): o launcher confere aqui se ele mesmo ou algum app tem versão nova.
 * Só versões e o sha256 do instalador do launcher; nada de conta. O launcher se atualiza sozinho e atualiza o app
 * antes de abrir (os apps também seguem com a atualização automática deles).
 */
async function versoes(){
  const out={launcher:null,apps:{}};
  const s=setupFile();
  // Só oferece a versão assinada pelo dono (a chave privada fica no PC dele; o launcher confere com a pública).
  if(s&&s.version&&s.sha256&&s.sig)out.launcher={version:s.version,size:s.size,sha256:s.sha256,sig:s.sig,url:"/launcher/baixar"};
  try{const p=require("./hermes-atualizacao").pkg();if(p?.version)out.apps.otimizador=String(p.version);}catch{}
  try{const i=await require("./hidra-core").info();if(i?.version)out.apps.core=String(i.version);}catch{}
  try{
    const dir=path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"hidra");
    const i=require("./hidra-atualizacao").installer(dir);if(i?.version)out.apps.anticheat=String(i.version);
  }catch{}
  return out;
}

async function handle(req,res,u){
  const p=u.pathname;
  if(p==="/launcher/versoes.json"){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    const body=JSON.stringify(await versoes());
    res.writeHead(200,headers({"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Robots-Tag":"noindex"}));
    res.end(req.method==="HEAD"?undefined:body);
    return true;
  }
  if(p==="/launcher"){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    paginaBaixeOLauncher(res,200);return true;
  }
  if(p==="/launcher/baixar"){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    const s=setupFile();
    if(!s){errorPage(res,503,"O launcher BLACK HOLE ainda não foi publicado. Volte em breve.");return true;}
    const h=headers({"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="BLACK-HOLE-Setup.exe"',
      "Content-Length":String(s.size),"Cache-Control":"no-store","X-Robots-Tag":"noindex"});
    if(req.method==="HEAD"){res.writeHead(200,h);res.end();return true;}
    const ip=ipKey(clientIp(req,require("./config").trustProxy))||"x";
    if(!setupLimiter.hit("launcher-setup:"+ip).ok){errorPage(res,429,"Muitos downloads seguidos. Espere um minuto.");return true;}
    res.writeHead(200,h);
    await streamFiles(res,s.files,"[LAUNCHER] download:");
    return true;
  }
  if(!ligado()||req.method!=="GET"||!INSTALADORES.has(p))return false;
  if(doLauncher(req,p))return false; // segue para a rota de sempre (login, plano, cargo continuam valendo)
  paginaBaixeOLauncher(res,403);
  return true;
}

module.exports={handle,INSTALADORES,versoes,_test:{assinar,doLauncher,ligado,usados}};
