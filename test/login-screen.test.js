"use strict";
// Tela de ENTRADA (login) no tema roxo e preto: porta de entrada do site
// privado, com o buraco negro VOID (motion/void-hole.js — canvas 2D, fixo e
// animado, sem Three.js). O botão preserva o retorno seguro e NADA do fluxo de
// OAuth muda. Mantém as garantias de segurança/acessibilidade; as asserções de
// estrutura acompanham o novo visual.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-login-"));
process.env.DB_PATH=path.join(temp,"login.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");
const {loginScreen,safeNext,loginUrl}=require("../web/components/login");

let server,base,sOrg,sMember;
const get=(url,who)=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie}:{}});
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return {cookie:"winnerscup_session="+community.newSession(id,admin).token};}
function links(html){
  return Array.from(html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi),match=>({
    href:/\bhref="([^"]*)"/i.exec(match[1])?.[1].replaceAll("&amp;","&"),
    text:match[2].replace(/<[^>]*>/g,"").replace(/\s+/g," ").trim()
  }));
}
function oauthLink(html){
  const matches=links(html).filter(link=>/^\/entrar\/discord(?:\?|$)/.test(link.href||""));
  assert.equal(matches.length,1,"uma única ação de entrada inicia o OAuth real");
  assert.match(matches[0].text,/Continuar com Discord/i,"a ação identifica o provedor");
  return matches[0];
}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn("5555555555555555555","Org",true);
  sMember=signIn("2222222222222222222","Ana",false);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("só caminho interno passa no ?next= da tela de login",()=>{
  assert.equal(safeNext("/loja"),"/loja");
  assert.equal(safeNext("/torneio/3?aba=times"),"/torneio/3?aba=times");
  for(const bad of ["https://evil.example","//evil.example","javascript:alert(1)","/com espaço","",null,undefined,"loja","/\\evil.example","/..//evil.example","/entrar/discord?next=/loja","/api/me","/"+"a".repeat(300)])
    assert.equal(safeNext(bad),null,String(bad));
  assert.equal(loginUrl("/loja"),"/entrar/discord?next=%2Floja");
  assert.equal(loginUrl("https://evil.example"),"/entrar/discord");
  assert.equal(loginUrl(null),"/entrar/discord");
  assert.equal(loginUrl("/loja","admin"),"/entrar/discord?next=%2Floja&destination=admin");
});

test("o login é uma tela independente, sem navegação para o resto do site",()=>{
  const html=loginScreen({next:"/loja"});
  assert.match(html,/<body\b[^>]*class="[^"]*\bbh-login-page\b[^"]*"/,"usa a estrutura própria de login");
  assert.match(html,/<main\b[^>]*id="conteudo"/,"conteúdo principal identificável");
  assert.equal((html.match(/<h1\b/g)||[]).length,1,"um único título de entrada");
  assert.doesNotMatch(html,/<nav\b|class="[^"]*\bbh-(?:header|footer|menu)\b/,"não entrega navegação ou rodapé globais");
  for(const link of links(html)){
    assert.ok(link.href?.startsWith("#")||/^\/entrar\/discord(?:\?|$)/.test(link.href||""),
      "o login não oferece link de acesso ao restante do site: "+link.href);
  }
  assert.equal(oauthLink(html).href,"/entrar/discord?next=%2Floja","botão leva ao OAuth preservando o next");
  assert.doesNotMatch(html,/<script>|<script[^>]*>[^<]|\sstyle="|\son(?:click|load)="/,"CSP: nada inline");
  assert.doesNotMatch(html,/ainda não publicada/,"sem tarja fora do preview");
});

test("a cena é o buraco negro VOID (fixo e animado), decorativo e sem arte raster pesada",()=>{
  const html=loginScreen();
  assert.match(html,/<div\b[^>]*\bclass="bh-auth-scene"[^>]*\baria-hidden="true"[^>]*>\s*<div\b[^>]*\bdata-void-hole\b/,
    "a tela monta o buraco negro em [data-void-hole], dentro de uma cena decorativa fora da leitura");
  assert.match(html,/<script\b(?=[^>]*\btype="module")(?=[^>]*\bsrc="\/motion\/void-hole\.js(?:\?v=[a-f0-9]{16})?")[^>]*><\/script>/,
    "a cena é carregada como módulo externo local (CSP)");
  assert.doesNotMatch(html,/motion\/blackhole\.js|vendor\/three/,"o login não carrega mais o motor 3D (Three.js)");
  assert.doesNotMatch(html,/data-bh-mode=/,"o buraco negro do login é fixo: sem coreografia de scroll");
  const src=fs.readFileSync(path.join(__dirname,"..","web","motion","void-hole.js"),"utf8");
  assert.doesNotMatch(src,/bh-reduce/,"anima sempre: não lê escolha de reduzir");
  assert.doesNotMatch(src,/matchMedia\([^)]*prefers-reduced-motion/,"não desliga pelo aviso do sistema");
  assert.match(src,/visibilitychange/,"pausa com a aba oculta");
  assert.match(src,/requestAnimationFrame/,"é animado continuamente");
  assert.match(src,/getContext\("webgl"/,"versão principal: lente gravitacional em WebGL");
  assert.match(src,/getContext\("2d"\)/,"reserva em canvas 2D para máquinas sem WebGL");
  assert.match(src,/if\(!mountGL\(el\)\)mount2D\(el\)/,"cai na reserva sozinho quando o WebGL falha");
  assert.match(src,/const BRIGHT=[\s\S]*const BLUR=[\s\S]*const COMPOSITE=/,"acabamento: bloom em três passadas");
  assert.doesNotMatch(html,/void-gateway|void-observatory|bh-login-art|data-scene-texture/,
    "sem a arte raster pesada nem a moldura de imagem anteriores");
  assert.doesNotMatch(html,/<img\b/,"a composição não depende de nenhuma imagem retangular");
});

test("o botão do Discord acende o buraco negro e o clique mergulha sem prender o login",()=>{
  const html=loginScreen({next:"/loja"});
  assert.match(html,/<div\b(?=[^>]*\bdata-void-hole\b)(?=[^>]*\bdata-void-link="\[data-login-discord\]")[^>]*>/,
    "a cena sabe qual link a acende e dispara o mergulho");
  assert.match(html,/<p\b(?=[^>]*\brole="status")(?=[^>]*\baria-live="polite")(?=[^>]*\bdata-void-status\b)[^>]*><\/p>/,
    "leitor de tela é avisado quando o Discord está abrindo");
  assert.equal(oauthLink(html).href,"/entrar/discord?next=%2Floja","o link continua sendo o OAuth real (funciona sem JavaScript)");
  const src=fs.readFileSync(path.join(__dirname,"..","web","motion","void-hole.js"),"utf8");
  assert.match(src,/pointerenter[\s\S]*pointerleave[\s\S]*focus[\s\S]*blur/,"mouse e teclado acendem o disco");
  assert.match(src,/e\.button!==0\|\|e\.metaKey\|\|e\.ctrlKey\|\|e\.shiftKey\|\|e\.altKey/,
    "clique com modificador (nova aba etc.) segue o comportamento normal do link");
  assert.match(src,/if\(document\.hidden\)return;/,"aba oculta: sem mergulho, vai direto");
  assert.match(src,/setTimeout\(go,DIVE_MS\+\d+\)/,"cronômetro garante a ida ao Discord mesmo se a animação travar");
  assert.match(src,/location\.assign\(dive\.href\)/,"o mergulho termina indo para o mesmo endereço do link");
  assert.match(src,/pageshow[\s\S]*persisted[\s\S]*is-diving/,"voltar pelo cache do navegador desfaz o mergulho");
  const css=fs.readFileSync(path.join(__dirname,"..","web","auth.css"),"utf8");
  assert.match(css,/\.bh-auth\.is-diving \.bh-auth-card\{animation:bh-auth-card-out/,"o cartão sai durante o mergulho");
});

test("decisão do dono: o login anima sempre e começa sozinho, sem botão de reduzir",()=>{
  const html=loginScreen();
  assert.doesNotMatch(html,/data-bh-motion-toggle|Reduzir anima|Ativar anima/,"o login não oferece botão de reduzir animações");
  assert.doesNotMatch(html,/ui\/auth\.js/,"o script que só servia ao botão saiu");
  const src=fs.readFileSync(path.join(__dirname,"..","web","motion","void-hole.js"),"utf8");
  assert.match(src,/function sync\(\)\{\s*if\(dead\)return;\s*if\(document\.hidden\)\{stop\(\);return;\}\s*start\(\);/,
    "a cena começa sozinha e só pausa com a aba oculta");
  assert.doesNotMatch(src,/prefersStill|function still/,"não existe mais modo parado");
  const css=fs.readFileSync(path.join(__dirname,"..","web","auth.css"),"utf8");
  assert.doesNotMatch(css,/\.bh-reduce/,"o CSS do login não tem modo reduzido");
});

test("abertura de ~3 s antes do login: some sozinha, dá para pular e não prende ninguém",()=>{
  const html=loginScreen({next:"/loja"});
  const overlay=/<div class="bh-intro" data-void-intro aria-hidden="true">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(html)?.[0];
  assert.ok(overlay,"a camada da abertura existe e é decorativa (fora da leitura)");
  assert.match(overlay,/data-intro-anchor/,"o símbolo marca onde o buraco negro pequeno fica");
  assert.match(overlay,/Black Hole[\s\S]*Esports[\s\S]*Entrando no VOID/,"mostra a marca e o status, como uma tela de identidade");
  assert.doesNotMatch(overlay,/<a\b|<button\b|<input\b|tabindex/,"nada focável escondido atrás da abertura");
  assert.match(html,/<script\b(?=[^>]*\btype="module")(?=[^>]*\bsrc="\/motion\/void-intro\.js(?:\?v=[a-f0-9]{16})?")[^>]*><\/script>/,
    "o desenho é um módulo local (CSP)");
  assert.doesNotMatch(html,/intro-pending/,"o cartão só espera se o JavaScript rodar (a classe vem dele)");
  assert.equal(oauthLink(html).href,"/entrar/discord?next=%2Floja","o login por baixo continua o mesmo");
  const css=fs.readFileSync(path.join(__dirname,"..","web","auth.css"),"utf8");
  assert.match(css,/\.bh-intro\{[^}]*animation:bh-intro-out \.5s [^}]*2\.8s forwards\}/,
    "o CSS tira a abertura sozinho em 2,8 s + 0,5 s, mesmo sem JavaScript");
  assert.match(css,/@keyframes bh-intro-out\{to\{opacity:0;visibility:hidden\}\}/,"ao sumir ela deixa de bloquear cliques");
  const src=fs.readFileSync(path.join(__dirname,"..","web","motion","void-intro.js"),"utf8");
  assert.match(src,/const T_END=2\.8;/,"o fim do desenho bate com o tempo do CSS");
  assert.match(src,/setTimeout\(\(\)=>finish\(false\),T_END\*1000\)/,"termina pelo relógio, mesmo se os quadros travarem");
  assert.match(src,/addEventListener\("pointerdown",skipNow\)[\s\S]*addEventListener\("keydown",skipNow\)/,"clique, toque ou tecla pulam a abertura");
  assert.match(src,/body\.classList\.remove\("intro-pending"\)/,"no fim o cartão do login entra");
  const hole=fs.readFileSync(path.join(__dirname,"..","web","motion","void-hole.js"),"utf8");
  assert.match(hole,/introUntil=performance\.now\(\)\+4000/,"o buraco negro grande espera a abertura, com limite de 4 s");
});

test("a entrada informa o vínculo com Discord sem pedir senha",()=>{
  const html=loginScreen();
  const text=html.replace(/<[^>]*>/g," ").replace(/\s+/g," ");
  oauthLink(html);
  assert.match(text,/perfil/i,"informa acesso ao perfil Discord");
  assert.match(text,/servidor(?:es)?/i,"informa acesso à lista de servidores");
  assert.match(text,/primeira vez|conta (?:é|será) criada|criamos a sua conta/i,"explica o primeiro acesso sem fluxo de senha falso");
  assert.doesNotMatch(html,/<input\b[^>]*\btype="(?:email|password)"/i,"não pede credenciais que o site não autentica");
});

test("/admin/preview/login é só da organização e mostra a tarja de preview",async()=>{
  assert.equal((await get("/admin/preview/login")).status,302,"visitante vai ao login");
  assert.equal((await get("/admin/preview/login",sMember)).status,403,"membro comum não entra");
  const page=await get("/admin/preview/login?next=/loja",sOrg);
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/ainda não publicada/,"tarja de pré-visualização");
  assert.match(html,/\bbh-login-page\b/);
  assert.equal(oauthLink(html).href,"/entrar/discord?next=%2Floja","next interno preservado");
  const evil=await (await get("/admin/preview/login?next=https://evil.example",sOrg)).text();
  assert.equal(oauthLink(evil).href,"/entrar/discord","next externo é descartado");
});

test("rotas de entrada mostram a tela sem iniciar OAuth e o botão leva ao Discord",async()=>{
  const before=store.row("SELECT COUNT(*) n FROM oauth_login_states").n;
  for(const route of ["/entrar","/login","/cadastrar","/admin/login"]){
    const entrar=await get(route+"?next="+encodeURIComponent("/guildas?game=valorant"));
    assert.equal(entrar.status,200,route);
    assert.match(entrar.headers.get("content-type"),/text\/html/);
    assert.equal(entrar.headers.get("location"),null);
    assert.equal(entrar.headers.get("set-cookie"),null,"a tela não emite state");
    const html=await entrar.text();
    assert.match(html,/\bbh-login-page\b/,route+" tem a tela independente");
    const target=oauthLink(html).href;
    const button=new URL(target,base);
    assert.equal(button.pathname,"/entrar/discord");
    assert.equal(button.searchParams.get("next"),"/guildas?game=valorant");
    assert.equal(button.searchParams.get("destination"),route==="/admin/login"?"admin":null);
  }
  assert.equal(store.row("SELECT COUNT(*) n FROM oauth_login_states").n,before,"só abrir a tela não cria state");
  const oauth=await get("/entrar/discord?next=%2Floja");
  assert.equal(oauth.status,302);
  const discord=new URL(oauth.headers.get("location"));
  assert.equal(discord.origin,"https://discord.com");
  assert.equal(discord.pathname,"/oauth2/authorize");
  assert.equal(discord.searchParams.get("scope"),"identify guilds");
  assert.match(oauth.headers.get("set-cookie"),/winnerscup_oauth=[a-f0-9]{64}; Max-Age=300/);
});

test("a home autenticada continua com a mesma cena após recriar o login",async()=>{
  const response=await get("/",sMember);
  assert.equal(response.status,200,"membro autenticado acessa a home");
  const home=await response.text();
  assert.match(home,/data-blackhole[^>]*data-bh-mode="home"[^>]*data-bh-dock/,"a home monta a cena do buraco negro no modo home (cena fixa)");
  assert.doesNotMatch(home,/data-bh-overlay/,"home sem overlay");
  assert.doesNotMatch(home,/data-void-intro|void-intro\.js/,"a abertura é só do login");
});
