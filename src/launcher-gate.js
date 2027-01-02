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
const {send,errorPage,headers,clientIp,ipKey,streamFiles,cookie,cookies}=require("./http-kit");
const {createLimiter}=require("./rate-limit");

const HEADER="x-blackhole-launcher";
const FILA="/launcher/fila";
const JANELA=900; // segundos (15 min: relógio do PC um pouco errado não pode travar o download)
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
/** "" quando o pedido veio do launcher (assinatura certa, recente e não repetida); senão o motivo da recusa. */
function motivoRecusa(req,p,now=Date.now()){
  if(doNavegador(req))return "navegador";
  const key=chave();
  if(!key)return "sem-chave";
  const raw=String(req.headers[HEADER]||"");
  if(!raw)return "sem-assinatura";
  const m=/^v1\.(\d{9,11})\.([A-Za-z0-9_-]{16,64})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if(!m)return "formato";
  const [,ts,nonce,sig]=m;
  if(!iguais(sig,assinar(key,req.method,p,ts,nonce)))return "assinatura";
  if(Math.abs(now/1000-Number(ts))>JANELA)return "relogio";
  for(const [n,exp] of usados)if(exp<now)usados.delete(n);
  if(usados.has(nonce))return "repetido";
  if(usados.size>20000)usados.clear();
  usados.set(nonce,now+JANELA*2000);
  return "";
}
function doLauncher(req,p,now=Date.now()){return motivoRecusa(req,p,now)==="";}

/*
 * Telas só do launcher (dono, 17 Dez 2026): "Criar campeonato" (/criar) e a aba GUILDA (/launcher/guilda) abrem
 * só dentro do launcher. Link direto no navegador cai na página do launcher.
 * O navegador do launcher (WebView2) manda Sec-Fetch-* como qualquer Chromium, então aqui vale só a assinatura
 * (o launcher assina a abertura da página com a mesma chave). Assinatura boa = cookie bh_app (30 dias, HMAC da
 * chave), que cobre os redirecionamentos e os envios de formulário seguintes. O cookie fica só no launcher:
 * o Chrome/Edge da pessoa não tem.
 */
const APP_COOKIE="bh_app";
const APP_DIAS=30;
const soNoLauncher=p=>p==="/criar"||p.startsWith("/criar/")||p==="/launcher/guilda"||p==="/launcher/sala";
/** "" = assinatura boa; "relogio" = assinatura do launcher certa, mas a hora do PC está errada; "assinatura" = o resto. */
function motivoPagina(req,p,now=Date.now()){
  const key=chave(),raw=String(req.headers[HEADER]||"");
  const m=/^v1\.(\d{9,11})\.([A-Za-z0-9_-]{16,64})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if(!key||!m)return "assinatura";
  const [,ts,nonce,sig]=m;
  if(!iguais(sig,assinar(key,req.method,p,ts,nonce)))return "assinatura";
  if(Math.abs(now/1000-Number(ts))>JANELA)return "relogio";
  for(const [n,exp] of usados)if(exp<now)usados.delete(n);
  if(usados.has(nonce))return "assinatura";
  usados.set(nonce,now+JANELA*2000);
  return "";
}
function assinaturaPagina(req,p,now=Date.now()){return motivoPagina(req,p,now)==="";}
function marcaApp(now=Date.now()){
  const ts=String(Math.floor(now/1000));
  return ts+"."+crypto.createHmac("sha256",chave()).update("app|"+ts).digest("base64url");
}
function marcaValida(v,now=Date.now()){
  const m=/^(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(String(v||""));
  if(!m||!chave())return false;
  const idade=now/1000-Number(m[1]);
  return idade>=-JANELA&&idade<=APP_DIAS*86400&&iguais(m[2],crypto.createHmac("sha256",chave()).update("app|"+m[1]).digest("base64url"));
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
      if(!parts.length||parts.length>64||!parts.every(n=>/^BLACK-HOLE-Setup(?:-\d{1,4}\.\d{1,4}\.\d{1,4})?\.exe\.\d{3}$/.test(String(n))))return null;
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

function paginaBaixeOLauncher(res,status,{bloqueado=false,motivo="",texto=""}={}){
  const c=require("../web/components");
  const {assetUrl}=require("./static-assets");
  const s=setupFile();
  const mb=s?(s.size/1048576).toFixed(0)+" MB":"";
  const icon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-5-5m5 5 5-5M4 19h16"/></svg>';
  const cta=s?`<a class="bhl-cta" href="/launcher/baixar" download>${icon}BAIXAR O LAUNCHER</a>
      <div class="bhl-meta">Windows 10 e 11 (64 bits)${s.version?` · versão ${s.version}`:""} · ${mb} · grátis</div>`
    :`<span class="bhl-cta off">EM BREVE</span><div class="bhl-meta">O launcher BLACK HOLE será liberado em breve.</div>`;
  // Símbolos aparecem com 58 px: versão de 128 px (mesma arte, só reduzida). Os de 256 seguem nos painéis do Discord.
  const small=img=>{const f="images/"+img.replace(/\.webp$/,"-128.webp");try{return assetUrl(f);}catch{return assetUrl("images/"+img);}};
  const app=(img,nome,txt)=>`<div class="bhl-app"><img src="${small(img)}" alt="" width="58" height="58" loading="lazy"><div><b>${nome}</b><span>${txt}</span></div></div>`;
  const body=`<div class="bhl">
  <section class="bhl-hero">
    <img class="bhl-hero-img" src="${assetUrl("images/launcher-hero.webp")}" alt="" width="1400" height="467" fetchpriority="high" decoding="async">
    <div class="bhl-hero-body">
      <span class="bhl-kicker">Launcher BLACK HOLE</span>
      <h1>Sua central de competição.</h1>
      <p>Os apps da BLACK HOLE são instalados, abertos e atualizados por aqui. Um download, tudo no mesmo lugar.</p>
      ${cta}
      ${texto?`<p class="bhl-aviso">${texto}</p>`:bloqueado?`<p class="bhl-aviso">Esse download agora é feito só pelo launcher. Instale o launcher, entre com seu Discord e clique em <b>BAIXAR</b> no app.</p>`:""}
    </div>
  </section>
  <h2>O que vem no launcher</h2>
  <div class="bhl-apps">
    ${app("painel-optimizer-simbolo.webp","HIDRA Optimizer","Windows pronto para jogar.")}
    ${app("painel-core-simbolo.webp","HIDRA CORE","Transmissão de tela e acesso por código.")}
    ${app("painel-anticheat-simbolo.webp","HIDRA Ant Cheater","O anti-cheat dos campeonatos.")}
  </div>
  <h2>Como funciona</h2>
  <div class="bhl-steps">
    <div class="bhl-step"><b>Baixe e instale</b><span>Clique em BAIXAR O LAUNCHER e abra o arquivo. Se o Windows avisar, veja o <a href="#aviso-windows">passo a passo abaixo</a>.</span></div>
    <div class="bhl-step"><b>Entre com o Discord</b><span>O login é o mesmo do site. Seu plano e seus cargos valem lá dentro.</span></div>
    <div class="bhl-step"><b>Escolha o app</b><span>Clique em BAIXAR no app que você quer. Ele abre e se atualiza sempre pelo launcher.</span></div>
  </div>
  <h2 id="aviso-windows">O Windows mostrou um aviso? É normal</h2>
  <div class="bhl-why">
    <p>O launcher ainda não tem o <b>certificado digital da Microsoft</b>, a "licença" que faz o Windows reconhecer quem criou o programa. Ele está a caminho. Até lá, o Windows mostra a tela azul <b>"O Windows protegeu o computador"</b> porque não conhece o editor, <b>não porque achou vírus</b>.</p>
    <p class="bhl-why-sub">Para instalar, são só dois cliques:</p>
  </div>
  <div class="bhl-tuto">
    <figure class="bhl-shot">
      <div class="bhl-ss">
        <div class="bhl-ss-x">✕</div>
        <div class="bhl-ss-t">O Windows protegeu o computador</div>
        <p>O Microsoft Defender SmartScreen impediu que um aplicativo desconhecido fosse iniciado. A execução desse aplicativo pode colocar seu computador em risco.</p>
        <span class="bhl-ss-link bhl-hl">Mais informações<svg class="bhl-cur" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l13 7-6 1.6L9.5 18z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg></span>
        <div class="bhl-ss-btns"><span class="bhl-ss-b">Não executar</span></div>
      </div>
      <figcaption><b>1</b> Clique em <b>Mais informações</b></figcaption>
    </figure>
    <figure class="bhl-shot">
      <div class="bhl-ss">
        <div class="bhl-ss-x">✕</div>
        <div class="bhl-ss-t">O Windows protegeu o computador</div>
        <p>O Microsoft Defender SmartScreen impediu que um aplicativo desconhecido fosse iniciado.</p>
        <p class="bhl-ss-info">Aplicativo: BLACK-HOLE-Setup.exe<br>Editor: Editor desconhecido</p>
        <div class="bhl-ss-btns"><span class="bhl-ss-b bhl-hl">Executar assim mesmo<svg class="bhl-cur" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l13 7-6 1.6L9.5 18z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg></span><span class="bhl-ss-b">Não executar</span></div>
      </div>
      <figcaption><b>2</b> Clique em <b>Executar assim mesmo</b></figcaption>
    </figure>
    <figure class="bhl-shot bhl-shot-ok">
      <div class="bhl-ok">
        <div class="bhl-ok-ic">✓</div>
        <b>Pronto!</b>
        <span>O instalador abre. Depois é só entrar com o Discord e clicar em BAIXAR no app.</span>
      </div>
      <figcaption><b>3</b> Instale e entre com o Discord</figcaption>
    </figure>
  </div>
  <p class="bhl-nav">Se o <b>navegador</b> avisar que o arquivo "não é baixado com frequência", clique em <b>Manter</b> (Chrome) ou em <b>⋯ → Manter</b> (Edge). É o mesmo motivo: falta do certificado.</p>
  <p class="bhl-req">O launcher se atualiza sozinho. Os apps da BLACK HOLE só são instalados e abertos por ele.</p>
</div>`;
  const html=c.page({title:"Launcher BLACK HOLE",description:"Baixe o launcher BLACK HOLE: HIDRA Optimizer, HIDRA CORE e HIDRA Ant Cheater num lugar só.",body,motion:false,styles:["launcher.css"]});
  send(res,status,html,undefined,motivo?{"X-BlackHole-Motivo":motivo}:{});
}

/*
 * Assinatura do dono que vai junto de cada instalador de app (dono, 30 Dez 2026). O launcher calcula o tamanho e o
 * SHA-256 do arquivo que baixou e confere com a chave pública que está DENTRO dele: quem mexer só no site não consegue
 * mandar um instalador falso. O site só repassa; nunca assina.
 */
const assinaturaApp=(versao,sig)=>versao&&sig?{"X-BlackHole-App-Versao":String(versao),"X-BlackHole-App-Assinatura":String(sig)}:{};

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
  // Lista de jogos do launcher (dono, 2 Jan 2027: "algo padrão do nosso projeto"): nome, cores e funções de cada jogo
  // vêm daqui, iguais ao site. Aberta (não tem nada da conta); o launcher guarda a última e usa sem internet.
  if(p==="/launcher/jogos.json"){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    const R=require("./jogo-recursos"),soon=require("./community").GUILDS_SOON;
    const jogos=require("./games").GAMES.map(g=>({id:g.id,nome:g.name,tipo:g.type,frase:g.intro,cor:g.cor,texto:g.texto,
      recursos:{...R.doJogo(g.id),guilda:!soon.has(g.id)}}));
    const body=JSON.stringify({v:1,jogos});
    res.writeHead(200,headers({"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Robots-Tag":"noindex"}));
    res.end(req.method==="HEAD"?undefined:body);
    return true;
  }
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
  // Botões de fila do Discord: no Windows a página tenta abrir o launcher (1.0.30 ou mais novo); celular vai direto ao site.
  if(p===FILA){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    const R=require("./jogo-recursos"),pedido=String(new URL(req.url,"http://x").searchParams.get("jogo")||""),jogo=R.tem(pedido,"valendo")?pedido:R.primeiro("valendo");
    const site="/jogo/"+jogo+"/valendo",semCache={"Cache-Control":"no-store","X-Robots-Tag":"noindex"};
    if(!/Windows NT/.test(String(req.headers["user-agent"]||""))||doApp(req)){res.writeHead(302,headers({Location:site,...semCache}));res.end();return true;}
    send(res,200,require("../web/components/launcher-login").abrirFila({app:"blackhole-launcher://fila"+(jogo==="el-rush"?"":"/"+jogo),site}),undefined,semCache);
    return true;
  }
  if(p==="/launcher/baixar"){
    if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
    const s=setupFile();
    if(!s){errorPage(res,503,"O launcher BLACK HOLE ainda não foi publicado. Volte em breve.");return true;}
    const h=headers({"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="BLACK-HOLE-Setup.exe"',
      "Content-Length":String(s.size),"Cache-Control":"no-store","X-Robots-Tag":"noindex"});
    if(req.method==="HEAD"){res.writeHead(200,h);res.end();return true;}
    const ip=ipKey(clientIp(req,require("./config").config.trustProxy))||"x";
    if(!setupLimiter.hit("launcher-setup:"+ip).ok){errorPage(res,429,"Muitos downloads seguidos. Espere um minuto.");return true;}
    res.writeHead(200,h);
    await streamFiles(res,s.files,"[LAUNCHER] download:");
    return true;
  }
  if(ligado()&&soNoLauncher(p)){
    const mp=motivoPagina(req,p);
    if(!mp){res.setHeader("Set-Cookie",cookie(APP_COOKIE,marcaApp(),APP_DIAS*86400));return false;}
    if(marcaValida(cookies(req)[APP_COOKIE]))return false;
    // Relógio do PC errado (rodada de testes, 19 Dez 2026): quem já está no launcher não recebe "instale o launcher".
    if(mp==="relogio"){paginaBaixeOLauncher(res,403,{bloqueado:true,motivo:"relogio",texto:"O relógio do Windows está errado, por isso esta tela não abriu. Acerte em Configurações > Hora e idioma > Definir hora automaticamente e abra de novo."});return true;}
    paginaBaixeOLauncher(res,403,{bloqueado:true,motivo:"so-no-launcher",texto:"Essa tela abre só dentro do launcher BLACK HOLE. Instale o launcher, entre com seu Discord e abra por lá."});
    return true;
  }
  if(!ligado()||req.method!=="GET"||!INSTALADORES.has(p))return false;
  const motivo=motivoRecusa(req,p);
  if(!motivo)return false; // segue para a rota de sempre (login, plano, cargo continuam valendo)
  // Pedido com cabeçalho do launcher e recusado: registra o motivo (sem dados da conta) e avisa o launcher.
  if(req.headers[HEADER])console.warn("[LAUNCHER] download recusado:",motivo,p);
  paginaBaixeOLauncher(res,403,{bloqueado:true,motivo});
  return true;
}

/** Pedido feito de dentro do launcher (cookie bh_app válido). Só muda o visual; não dá acesso a nada. */
function doApp(req){try{return marcaValida(cookies(req)[APP_COOKIE]);}catch{return false;}}
module.exports={FILA,assinaturaApp,handle,INSTALADORES,versoes,soNoLauncher,doApp,motivoRecusa,_test:{assinar,doLauncher,ligado,usados,marcaApp,marcaValida}};
