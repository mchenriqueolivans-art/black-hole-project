"use strict";
// Frente CSS (2026-12-14): menos CSS travando a primeira pintura, com o visual idêntico.
// - /loja baixa look.css (recorte gerado do player-hub.css) no lugar do player-hub.css inteiro;
// - game-choose.css é o recorte da escolha de módulo de /jogo/:id (com o brilho bh-gm-sweep);
// - CSS sai sem comentários; brotli rápido do boot não fica em cache; vídeo/GIF saem do disco;
// - social.css (logado) vai para o fim do <body>.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-css-"));
process.env.DB_PATH=path.join(temp,"css.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const {assetUrl}=require("../src/static-assets");
const {createHttp}=require("../src/http");
const recortes=require("./css-recortes");

const WEB=path.join(__dirname,"..","web");
const read=f=>fs.readFileSync(path.join(WEB,f),"utf8");
const lf=s=>s.replace(/\r\n/g,"\n");
let server,base;
const get=(url,headers={})=>fetch(base+url,{redirect:"manual",headers});
const sheetsOf=html=>[...html.matchAll(/<link rel="stylesheet" href="\/([a-z-]+\.css)\?v=[0-9a-f]{16}">/g)].map(m=>m[1]);
const classesOf=html=>new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap(m=>m[1].split(/\s+/)));

/** Regras da folha `origem` que podem casar com a página (todas as classes do seletor existem no HTML). */
function regrasQueCasam(css,usadas){
  const out=[];
  const walk=items=>{for(const it of items){
    if(it.dentro)walk(it.dentro);
    else if(it.tipo==="regra"&&it.cabeca.split(",").some(sel=>{
      const cls=[...sel.replace(/:not\([^)]*\)/g,"").matchAll(/\.([\w-]+)/g)].map(m=>m[1]);
      return cls.length&&cls.every(c=>usadas.has(c));
    }))out.push(lf(it.texto));
  }};
  walk(recortes.itens(css));
  return out;
}
const nomesAnimados=css=>new Set([...lf(css).matchAll(/animation(?:-name)?:\s*([\w-]+)/g)].map(m=>m[1]).filter(n=>!/^(none|inherit|initial)$/.test(n)));

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("look.css e game-choose.css estão em dia com as folhas de origem (gerados por test/css-recortes.js)",()=>{
  for(const r of recortes.RECORTES){
    // Compara sem o fim de linha (CRLF no Windows, LF no checkout do CI/deploy) e confere que o recorte usa o da origem.
    assert.equal(lf(read(r.saida)),lf(recortes.gerar(r)),`web/${r.saida} desatualizado: rode node test/css-recortes.js`);
    assert.equal(recortes.fimDeLinha(read(r.saida)),recortes.fimDeLinha(read(r.origem)),`web/${r.saida}: mesmo fim de linha da origem`);
    // Cada regra do recorte é exatamente uma regra da origem (nenhuma foi reescrita à mão).
    const origem=lf(read(r.origem));
    const walk=items=>{for(const it of items){
      if(it.dentro)walk(it.dentro);
      else if(it.tipo!=="comentario"&&it.tipo!=="espaco")assert.ok(origem.includes(lf(it.texto)),`${r.saida}: ${it.cabeca.slice(0,60)}`);
    }};
    walk(recortes.itens(read(r.saida)));
    // Anima sempre: toda animação citada tem a sua @keyframes dentro do próprio recorte.
    const css=read(r.saida);
    for(const nome of nomesAnimados(css))assert.match(css,new RegExp("@keyframes "+nome+"\\{"),`${r.saida}: @keyframes ${nome}`);
  }
  assert.match(read("look.css"),/@keyframes bh-ph-spin\{/,"moldura girando (bh-ph-spin vem de fora do bloco)");
  assert.match(read("game-choose.css"),/\.bh-game-module::after\{[\s\S]*animation:bh-gm-sweep 4s/,"brilho passando no card do módulo");
  assert.match(read("game-choose.css"),/@keyframes bh-gm-sweep\{/);
  assert.match(read("game-choose.css"),/@media\(prefers-reduced-motion:reduce\)\{\.bh-game-module,\.bh-game-module-art\{transition:none\}\}/);
  // As folhas inteiras continuam com tudo (perfil, aparência, missões, campeonatos e inscrição usam).
  assert.match(read("player-hub.css"),/\.bh-look-fundo\{/);
  assert.match(read("game.css"),/\.bh-game-module::after\{/);
});

test("/loja: look.css no lugar do player-hub.css, sem perder nenhuma regra que casa na página",async()=>{
  const html=await (await get("/loja")).text();
  const sheets=sheetsOf(html);
  assert.deepEqual(sheets.slice(-3),["shop.css","loja-vitrine.css","look.css"],"look.css por último, na posição do player-hub.css");
  assert.ok(!sheets.includes("player-hub.css"));
  const usadas=classesOf(html);
  for(const c of ["bh-look-fundo","bh-look-ava","bh-look-nome","bh-hx-head"])assert.ok(usadas.has(c),c+" está na /loja");
  // Tudo do player-hub.css que casa na /loja continua chegando: no look.css ou no fim do loja-vitrine.css.
  const look=lf(read("look.css")),vitrine=lf(read("loja-vitrine.css"));
  for(const regra of regrasQueCasam(read("player-hub.css"),usadas)){
    const linha=regra.trim();
    assert.ok(look.includes(linha)||vitrine.includes(linha),"regra do player-hub.css sem cópia: "+linha.slice(0,80));
  }
  // As regras .bh-hx-head copiadas para o fim do loja-vitrine.css são as mesmas do player-hub.css.
  const ph=lf(read("player-hub.css"));
  const fim=vitrine.slice(vitrine.lastIndexOf("/* Cabeçalho do banner do HIDRA"));
  for(const linha of fim.split("\n").filter(l=>l.startsWith(".bh-hx-head")))assert.ok(ph.split("\n").includes(linha),linha);
  assert.ok(ph.includes(".bh-hx-head{flex-wrap:wrap;align-items:flex-start}")&&fim.includes("@media (max-width:640px){.bh-hx-head{flex-wrap:wrap;align-items:flex-start}}"));
  assert.ok(ph.includes(".bh-hx-head h2{font-size:1.55rem}")&&fim.includes("@media (max-width:640px){.bh-hx-head h2{font-size:1.55rem}}"));
  const res=await get(assetUrl("look.css"));
  assert.equal(res.status,200);
  assert.match(res.headers.get("content-type"),/^text\/css/);
});

test("/jogo/:id (escolha do módulo): toda regra do game.css que casa na página está no game-choose.css",async()=>{
  const res=await get("/jogo/fate-trigger");
  assert.equal(res.status,200);
  const html=await res.text();
  assert.match(html,/class="bh-game-choose"/);
  const usadas=classesOf(html);
  const corte=lf(read("game-choose.css"));
  const casam=regrasQueCasam(read("game.css"),usadas);
  assert.ok(casam.length>20);
  for(const regra of casam)assert.ok(corte.includes(regra.trim()),"falta no game-choose.css: "+regra.slice(0,80));
  const sheet=await get(assetUrl("game-choose.css"));
  assert.equal(sheet.status,200);
});

test("CSS sai sem comentários e sem recuo, com as mesmas regras; nenhum texto/url de CSS tem /* dentro",async()=>{
  for(const file of fs.readdirSync(WEB).filter(f=>f.endsWith(".css"))){
    const css=read(file);
    for(const m of css.replace(/\/\*[\s\S]*?\*\//g,"").matchAll(/"[^"\n]*"|'[^'\n]*'|url\([^)]*\)/g))
      assert.ok(!m[0].includes("/*")&&!m[0].includes("*/"),file+": "+m[0]);
  }
  for(const file of ["ui.css","tokens.css","loja-vitrine.css","look.css","game-choose.css"]){
    const served=await (await get(assetUrl(file),{"Accept-Encoding":"identity"})).text();
    assert.ok(!served.includes("/*"),file+" sem comentário");
    assert.doesNotMatch(served,/\n[ \t]/,file+" sem recuo");
    // Mesmas regras: tirando comentários e espaços em branco dos dois lados, o texto é igual (só o ?v das url muda).
    const norm=s=>s.replace(/\/\*[\s\S]*?\*\//g,"").replace(/url\("?([^")?]+)(\?v=[0-9a-f]{16})?"?\)/g,"url($1)").replace(/\s+/g," ").trim();
    assert.equal(norm(served),norm(read(file)),file);
  }
});

test("vídeo e GIF saem do disco, com os mesmos cabeçalhos, e continuam no ar",async()=>{
  for(const file of ["media/blackhole-campeonato.gif","media/blackhole-login.mp4","media/buraco-negro-roxo.webm","media/buraco-negro-roxo.mp4"]){
    const disk=fs.readFileSync(path.join(WEB,file));
    const url=assetUrl(file);
    const res=await get(url);
    assert.equal(res.status,200,file);
    assert.equal(res.headers.get("content-length"),String(disk.length),file);
    assert.match(res.headers.get("cache-control"),/immutable/,file);
    assert.ok(res.headers.get("content-security-policy"),"cabeçalhos de segurança de sempre");
    assert.equal(res.headers.get("x-content-type-options"),"nosniff");
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(disk),file+" inteiro");
    const etag=res.headers.get("etag");
    assert.equal((await get(url,{"If-None-Match":etag})).status,304);
    const head=await fetch(base+url,{method:"HEAD"});
    assert.equal(head.status,200);
    assert.equal(head.headers.get("content-length"),String(disk.length));
    // Sem ?v (link antigo, post do Discord): também responde, revalidando por ETag.
    const old=await get("/"+file);
    assert.equal(old.status,200);
    assert.match(old.headers.get("cache-control"),/no-cache/);
    await old.arrayBuffer();
  }
});

test("vídeo sai em pedaços quando o navegador pede (Safari do iPhone)",async()=>{
  const file="media/subida-radiante.mp4",disk=fs.readFileSync(path.join(WEB,file)),url=assetUrl(file),n=disk.length;
  for(const [range,a,z] of [["bytes=0-1",0,1],["bytes=100-",100,n-1],["bytes=-50",n-50,n-1],["bytes=10-"+(n*2),10,n-1]]){
    const res=await get(url,{Range:range});
    assert.equal(res.status,206,range);
    assert.equal(res.headers.get("content-range"),`bytes ${a}-${z}/${n}`);
    assert.equal(res.headers.get("content-length"),String(z-a+1));
    assert.ok(res.headers.get("content-security-policy"));
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(disk.subarray(a,z+1)),range);
  }
  for(const h of [{},{Range:"bytes=5-2"},{Range:"bytes=0-1,4-5"},{Range:"bytes="+n+"-"},{Range:"bytes=0-1","If-Range":'"velho"'}]){
    const res=await get(url,h);assert.equal(res.status,200);assert.equal(res.headers.get("accept-ranges"),"bytes");
    assert.equal(Buffer.from(await res.arrayBuffer()).length,n);
  }
});

test("logado: social.css no fim do <body> (antes dos scripts); carteira.css continua no <head>",async()=>{
  const id="8888888888888888888";
  community.syncDiscordProfile({id,username:"Css Teste",global_name:"Css Teste",avatar:null});
  const cookie="winnerscup_session="+community.newSession(id,false).token;
  const html=await (await get("/loja",{Cookie:cookie})).text();
  const head=html.slice(0,html.indexOf("</head>"));
  assert.match(head,/carteira\.css\?v=/);
  assert.doesNotMatch(head,/social\.css/);
  const tail=html.slice(html.indexOf("</main>"));
  const at=tail.indexOf(assetUrl("social.css"));
  assert.ok(at>0,"social.css no body");
  assert.ok(at<tail.indexOf("<script"),"antes dos scripts (que esperam por ele)");
  assert.equal(html.split("social.css").length-1,1,"uma vez só");
  // Visitante não baixa social.css.
  assert.doesNotMatch(await (await get("/loja")).text(),/social\.css/);
});
