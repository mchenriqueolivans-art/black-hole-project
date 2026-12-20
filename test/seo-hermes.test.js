"use strict";
// Divulgação do Hermes (2026-12-06): /hermes aberta a visitante, prévia de link (og:*), endereço canônico,
// JSON-LD do app, robots.txt e sitemap.xml para o Google achar as páginas de vitrine.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-seo-hermes-"));
process.env.DB_PATH=path.join(temp,"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup.com.br";
process.env.ADMIN_DISCORD_IDS="7777777777777777777";
process.env.COFRE_PATH=process.env.COFRE_PATH||"/cofre-teste-seo-abc123";

const store=require("../src/store");
const seo=require("../src/routes/seo");
const {PRODUTO_DESTINO}=require("../src/routes/overlay");
const {createHttp}=require("../src/http");

let server,base;
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

const get=(p,opts={})=>fetch(base+p,{redirect:"manual",...opts});
const meta=(html,prop)=>(html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`))||[])[1];

test("/otimizador abre para visitante, com h1, título da aba BLACK HOLE e sem token de formulário",async()=>{
  const res=await get("/otimizador");
  assert.equal(res.status,200);
  const html=await res.text();
  assert.match(html,/<title>HIDRA Optimizer \u2013 Otimizador de PC para jogos \| BLACK HOLE<\/title>/,"s\u00f3 o /otimizador tem t\u00edtulo pr\u00f3prio (dono, 12 Dez)");
  assert.match(html,/<h1 class="bh-hx-title"><span>HIDRA<\/span> <span>Optimizer<\/span><\/h1>/);
  assert.equal((html.match(/<h1\b/g)||[]).length,1,"um h1 só");
  assert.doesNotMatch(html,/bh-csrf|name="csrf"/,"página de visitante não leva token");
  assert.match(html,/href="\/otimizador\/baixar"/);
  assert.match(html,/href="\/loja#hermes"/);
  assert.match(html,/fetchpriority="high"/,"a arte do topo carrega primeiro");
});

test("/hermes: prévia de link, canônico e JSON-LD válidos",async()=>{
  const html=await (await get("/otimizador")).text();
  assert.match(html,/<link rel="canonical" href="https:\/\/blackholecup\.com\.br\/otimizador">/);
  assert.equal(meta(html,"og:url"),"https://blackholecup.com.br/otimizador");
  assert.match(meta(html,"og:title"),/HIDRA Optimizer/);
  assert.ok((meta(html,"og:description")||"").length>60);
  assert.equal(meta(html,"og:description"),meta(html,"description"));
  const img=meta(html,"og:image");
  assert.match(img,/^https:\/\/blackholecup\.com\.br\/images\/og-hermes\.jpg\?v=/);
  assert.equal(meta(html,"og:image:width"),"1200");
  assert.equal(meta(html,"og:image:height"),"630");
  assert.equal(meta(html,"twitter:card"),"summary_large_image");
  const ld=html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ld,"tem JSON-LD");
  const data=JSON.parse(ld[1]);
  assert.equal(data["@type"],"SoftwareApplication");
  assert.equal(data.name,"HIDRA Optimizer");
  assert.equal(data.url,"https://blackholecup.com.br/otimizador");
  assert.equal(data.operatingSystem,"Windows 10, Windows 11");
  // A imagem da prévia é servida de verdade.
  const pic=await get(new URL(img).pathname+new URL(img).search);
  assert.equal(pic.status,200);
  assert.match(pic.headers.get("content-type")||"",/image\/jpeg/);
});

test("/hermes não promete número de FPS",async()=>{
  const html=await (await get("/otimizador")).text();
  const text=html.replace(/<[^>]+>/g," ");
  assert.doesNotMatch(text,/\+\s?\d+\s?%|\d+\s?FPS a mais|dobr[ae] o FPS|zero risco/i);
});

test("/hermes só aceita GET e HEAD",async()=>{
  assert.equal((await get("/otimizador",{method:"HEAD"})).status,200);
  assert.equal((await get("/otimizador",{method:"POST"})).status,405);
});

test("baixar e termos ganham canônico e prévia; a aba segue BLACK HOLE",async()=>{
  for(const p of ["/otimizador/baixar","/otimizador/termos"]){
    const html=await (await get(p)).text();
    assert.match(html,new RegExp(`<link rel="canonical" href="https://blackholecup\\.com\\.br${p.replace(/\//g,"\\/")}">`));
    assert.match(meta(html,"og:image")||"",/og-hermes\.jpg/);
    assert.match(html,/<title>BLACK HOLE<\/title>/);
  }
});

test("outras páginas ganham só a prévia básica, sem canônico inventado",async()=>{
  const html=await (await get("/loja")).text();
  assert.equal(meta(html,"og:site_name"),"BLACK HOLE");
  assert.equal(meta(html,"og:title"),"BLACK HOLE");
  assert.doesNotMatch(html,/rel="canonical"/);
  assert.equal(meta(html,"og:image"),undefined);
});

test("robots.txt aberto, aponta o mapa e bloqueia as áreas de conta, sem citar o cofre",async()=>{
  const res=await get("/robots.txt");
  assert.equal(res.status,200);
  assert.match(res.headers.get("content-type")||"",/^text\/plain/);
  const txt=await res.text();
  assert.match(txt,/^User-agent: \*$/m);
  assert.match(txt,/^Sitemap: https:\/\/blackholecup\.com\.br\/sitemap\.xml$/m);
  for(const p of ["/admin","/api/","/entrar","/minha-conta","/hermes/entrar","/hermes/baixar/arquivo"])
    assert.match(txt,new RegExp(`^Disallow: ${p.replace(/\//g,"\\/")}$`,"m"));
  assert.doesNotMatch(txt,/cofre/i,"o endereço secreto do cofre nunca é anunciado");
  assert.doesNotMatch(txt,/^Disallow: \/hermes$/m,"a página do Hermes fica liberada");
  assert.equal((await get("/robots.txt",{method:"POST"})).status,405);
});

test("sitemap.xml lista só páginas de vitrine, todas abertas a visitante",async()=>{
  const res=await get("/sitemap.xml");
  assert.equal(res.status,200);
  assert.match(res.headers.get("content-type")||"",/^application\/xml/);
  const body=await res.text();
  assert.match(body,/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  const locs=[...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  assert.ok(locs.includes("https://blackholecup.com.br/otimizador"));
  assert.ok(locs.includes("https://blackholecup.com.br/jogo/valorant"));
  assert.equal(locs.length,seo.sitemapPaths().length);
  for(const loc of locs){
    assert.ok(loc.startsWith("https://blackholecup.com.br/"),loc);
    const p=new URL(loc).pathname;
    const page=await get(p);
    assert.equal(page.status,200,`${p} abre sem login (sem redirecionar para /entrar)`);
  }
});

test("QR e links das lives levam o Hermes à página /hermes",()=>{
  assert.equal(PRODUTO_DESTINO.hermes,"/otimizador");
});

test("a home leva ao /hermes e /hermes/ com barra redireciona sem repassar a query",async()=>{
  // A página de início completa (/inicio, aberta pelo "Quero conhecer" da tela estática) leva ao Hermes.
  assert.match(await (await get("/")).text(),/href="\/inicio"/,"a tela estática leva à página completa");
  const home=await (await get("/inicio")).text();
  assert.match(home,/href="\/otimizador"/,"link interno para a página do Hermes");
  const r=await get("/hermes/?x=1");
  assert.equal(r.status,301);
  assert.equal(r.headers.get("location"),"/otimizador");
});

test("endere\u00e7o novo /otimizador: o /hermes antigo redireciona (301) e o app segue entrando por /hermes/entrar",async()=>{
  for(const [de,para] of [["/hermes","/otimizador"],["/hermes/baixar","/otimizador/baixar"],["/hermes/termos","/otimizador/termos"]]){
    const r=await get(de);
    assert.equal(r.status,301,de);
    assert.equal(r.headers.get("location"),para);
  }
  assert.equal((await get("/otimizador/")).headers.get("location"),"/otimizador");
  const entrar=await get("/hermes/entrar?porta=50123&estado="+"a".repeat(32));
  assert.notEqual(entrar.status,404,"o app instalado abre /hermes/entrar");
  assert.equal((await get("/otimizador/nada")).status===200,false);
});

test("texto do /hermes bate com o app: 2 etapas, navegador principal, sem 'volta tudo'",async()=>{
  const text=(await (await get("/otimizador")).text()).replace(/<[^>]+>/g," ");
  assert.match(text,/2 etapas/);
  assert.doesNotMatch(text,/3 etapas|volta tudo|desfaz tudo|tudo reversível/i);
  assert.doesNotMatch(text,/navegador nem/,"só o navegador principal fica aberto");
});
