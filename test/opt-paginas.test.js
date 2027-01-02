"use strict";
// Otimização das páginas (2026-12-06): menos bytes por página sem mudar o visual. Cada teste confere o HTML que o
// servidor entrega e os arquivos novos (tamanho real das imagens, sem recorte, mais leves que os originais).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-opt-"));
process.env.DB_PATH=path.join(temp,"o.sqlite");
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

const WEB=path.join(__dirname,"..","web");
let server,base;
const get=(url,cookie)=>fetch(base+url,{redirect:"manual",headers:cookie?{Cookie:cookie}:{}});
function signIn(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return "winnerscup_session="+community.newSession(id,false).token;}

/** Largura e altura de um WebP (cabeçalhos VP8, VP8L e VP8X). */
function webpSize(buf){
  assert.equal(buf.toString("ascii",0,4),"RIFF");
  assert.equal(buf.toString("ascii",8,12),"WEBP");
  const fmt=buf.toString("ascii",12,16);
  if(fmt==="VP8X")return {w:1+buf.readUIntLE(24,3),h:1+buf.readUIntLE(27,3)};
  if(fmt==="VP8 ")return {w:buf.readUInt16LE(26)&0x3fff,h:buf.readUInt16LE(28)&0x3fff};
  if(fmt==="VP8L"){const b=buf.readUInt32LE(21);return {w:(b&0x3fff)+1,h:((b>>>14)&0x3fff)+1};}
  throw new Error("WebP desconhecido: "+fmt);
}
/** Versão menor da mesma imagem: largura pedida, mesma proporção (sem recorte) e arquivo mais leve. */
function assertReduced(original,small,width){
  const a=fs.readFileSync(path.join(WEB,original)),b=fs.readFileSync(path.join(WEB,small));
  const sa=webpSize(a),sb=webpSize(b);
  assert.equal(sb.w,width,small+" com a largura certa");
  assert.ok(Math.abs(sb.h-Math.round(sa.h*width/sa.w))<=1,small+" sem recorte (mesma proporção de "+original+")");
  assert.ok(b.length<a.length,small+" mais leve que "+original);
}
/** Atributo de uma tag <img> (o HTML do site usa aspas duplas). */
const attr=(tag,name)=>{const m=tag.match(new RegExp(`\\s${name}="([^"]*)"`));return m?m[1]:null;};

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("loja: fotos da grade com srcset 512/768 (a de 512 é a mesma foto, só reduzida)",async()=>{
  const html=await (await get("/loja")).text();
  const cards=[...html.matchAll(/<li class="bh-st-card" data-shop-cat="[a-z]+"><div class="bh-st-card-img">(<img [^>]+>)/g)].map(m=>m[1]);
  assert.equal(cards.length,10,"as 10 fotos da grade");
  for(const tag of cards){
    const src=attr(tag,"src"),slug=src.match(/^\/images\/loja\/([a-z0-9-]+)\.webp\?v=[0-9a-f]{16}$/)[1];
    const srcset=attr(tag,"srcset");
    assert.match(srcset,new RegExp(`^/images/loja/${slug}-512\\.webp\\?v=[0-9a-f]{16} 512w, /images/loja/${slug}\\.webp\\?v=[0-9a-f]{16} 768w$`),slug);
    assert.equal(attr(tag,"sizes"),"(max-width: 760px) calc(50vw - 25px), (max-width: 1180px) calc(33vw - 25px), 330px");
    assert.equal(attr(tag,"width"),"768");assert.equal(attr(tag,"height"),"1024");
    assert.equal(attr(tag,"loading"),"lazy");
    assertReduced(`images/loja/${slug}.webp`,`images/loja/${slug}-512.webp`,512);
    const small=srcset.split(" ")[0];
    const res=await get(small);
    assert.equal(res.status,200,small);
    assert.equal(res.headers.get("content-type"),"image/webp");
    assert.match(res.headers.get("cache-control"),/immutable/,"versionada com cache longo");
  }
});

test("overlay: no gerador as artes das telas escondidas só baixam quando aparecem; a cena do OBS baixa tudo",async()=>{
  const cookie=signIn("2222222222222222222","Streamer");
  const res=await get("/overlay",cookie);
  assert.equal(res.status,200);
  const html=await res.text();
  // Cada tela escondida (Começando, Já volto, Encerramento): artes do fundo Split e das cartas com loading="lazy".
  const frames=[...html.matchAll(/<div class="bh-sc-frame bh-ovs-frame is-editavel" data-fmt="h" data-ovs-frame="([a-z]+)"( hidden)?>/g)];
  assert.deepEqual(frames.map(m=>[m[1],Boolean(m[2])]),[["cartao",false],["inicio",true],["volto",true],["fim",true]]);
  const artes=[...html.matchAll(/<img data-arte="[a-z]+" [^>]+>/g)].map(m=>m[0]);
  const cartas=[...html.matchAll(/<div class="bh-ad-media"><img [^>]+>/g)].map(m=>m[0]);
  assert.equal(artes.length,9,"3 artes em cada uma das 3 telas");
  assert.equal(cartas.length,9,"3 cartas em cada uma das 3 telas");
  for(const tag of [...artes,...cartas])assert.match(tag,/ alt="" loading="lazy" decoding="async">$/,tag);
  // O quadro que abre visível (Cartão QR) continua igual, sem lazy.
  const cartao=html.slice(html.indexOf('data-ovs-frame="cartao"'),html.indexOf('data-ovs-frame="inicio"'));
  assert.doesNotMatch(cartao,/loading="lazy"/);
  // OBS: a Fonte de navegador carrega tudo de uma vez (nada de lazy na cena nem na divulgação).
  for(const url of ["/overlay/cena","/overlay/cena?fundo=1","/overlay/cena?fmt=v&fundo=6&bn=1","/overlay/divulgacao"]){
    const cena=await (await get(url)).text();
    assert.match(cena,/<img /,url);
    assert.doesNotMatch(cena,/loading="lazy"/,url);
  }
});

test("overlay: cena e divulgação têm ícone próprio (o navegador não pede /favicon.ico, que caía no /entrar)",async()=>{
  for(const url of ["/overlay/cena","/overlay/divulgacao"]){
    const html=await (await get(url)).text();
    const icon=(html.match(/<link rel="icon" type="image\/png" sizes="64x64" href="([^"]+)">/)||[])[1];
    assert.match(icon||"",/^\/images\/icone-blackhole-64\.png\?v=[0-9a-f]{16}$/,url);
    assert.ok(html.indexOf(icon)<html.indexOf("</head>"),"no <head>");
    const r=await get(icon);
    assert.equal(r.status,200);
    assert.equal(r.headers.get("content-type"),"image/png");
  }
});

test("perfil: selos em WebP com srcset 192/256 (256 = tamanho do PNG original, para tela 3x)",async()=>{
  const id="4444444444444444444";
  signIn(id,"Selos");
  require("../src/profiles").saveProfile(id,"valorant",{nickname:"Selos",ingameId:"Selos#BR1",platform:"pc",region:"BR"});
  const res=await get("/perfil/"+id);
  assert.equal(res.status,200);
  const html=await res.text();
  const tags=[...html.matchAll(/<img class="award-image" [^>]+>/g)].map(m=>m[0]);
  assert.equal(tags.length,6,"os 6 selos");
  const nomes=["award-trophy","award-medal","player-award-america-2027","player-award-sup","player-award-mvp","player-award-legend"];
  tags.forEach((tag,i)=>{
    const n=nomes[i];
    assert.match(attr(tag,"src"),new RegExp(`^/images/${n}\\.webp\\?v=[0-9a-f]{16}$`),n);
    assert.match(attr(tag,"srcset"),new RegExp(`^/images/${n}-192\\.webp\\?v=[0-9a-f]{16} 192w, /images/${n}\\.webp\\?v=[0-9a-f]{16} 256w$`),n);
    assert.equal(attr(tag,"sizes"),"122px","o tamanho do selo na aba Conquistas (perfil.css, 2 Jan 2027)");
    assert.equal(attr(tag,"loading"),"lazy");
    assert.doesNotMatch(tag,/\.png/,"o perfil não pede mais o PNG");
  });
  for(const n of nomes){
    const png=fs.readFileSync(path.join(WEB,"images",n+".png"));
    const big=fs.readFileSync(path.join(WEB,"images",n+".webp"));
    const pw=png.readUInt32BE(16),ph=png.readUInt32BE(20);
    assert.deepEqual(webpSize(big),{w:pw,h:ph},n+".webp no mesmo tamanho do PNG");
    assert.ok(big.length<png.length,n+".webp mais leve que o PNG");
    assertReduced(`images/${n}.webp`,`images/${n}-192.webp`,192);
    for(const file of [n+".webp",n+"-192.webp"]){
      const r=await get("/images/"+file);
      assert.equal(r.status,200,file);
      assert.equal(r.headers.get("content-type"),"image/webp");
    }
  }
});

test("troféu: página do campeonato e ranking da guilda com srcset 416/512 (416 = mesma arte reduzida)",async()=>{
  const {config}=require("../src/config");
  const owner="6666666666666666666";
  signIn(owner,"Organizador");
  const t=store.createTournament({guildId:config.guildId,gameId:"valorant",ownerId:owner,title:"Copa do Troféu",startsAt:"2026-12-20T22:00:00.000Z",
    mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open",owner);
  // Aberto e sem aba, o endereço manda para a página do jogo; com aba abre a página do campeonato.
  const res=await get("/torneio/"+t.id+"?aba=guildas");
  assert.equal(res.status,200);
  const html=await res.text();
  const tag=(html.match(/<div class="bh-tn-trophy[^"]*" aria-hidden="true">[\s\S]*?(<img [^>]+>)/)||[])[1];
  assert.ok(tag,"troféu na página do campeonato");
  assert.match(attr(tag,"src"),/^\/media\/trofeu-blackhole\.webp\?v=[0-9a-f]{16}$/);
  assert.match(attr(tag,"srcset"),/^\/media\/trofeu-blackhole-416\.webp\?v=[0-9a-f]{16} 416w, \/media\/trofeu-blackhole\.webp\?v=[0-9a-f]{16} 512w$/);
  // 136 px no celular (score.css, até 760 px) e até 256 px no PC.
  assert.equal(attr(tag,"sizes"),"(max-width: 760px) 136px, 256px");
  assert.equal(attr(tag,"width"),"512");assert.equal(attr(tag,"height"),"640");
  // Ranking do campeonato na página da guilda (6,2rem = 99 px, guildas.css).
  const guilds=fs.readFileSync(path.join(WEB,"components","guilds.js"),"utf8");
  assert.match(guilds,/<img class="bh-gu-poster-trophy[^>]*\$\{trofeuAttrs\("99px"\)\} alt="" loading="lazy">/);
  // Nenhum componente aponta mais direto para o troféu grande sem o srcset.
  for(const f of fs.readdirSync(path.join(WEB,"components")).filter(f=>f.endsWith(".js")&&f!=="trofeu.js")){
    const src=fs.readFileSync(path.join(WEB,"components",f),"utf8");
    if(f==="game.js")continue; // tournamentPanel/trophyArt de game.js não são chamados por nenhuma página
    assert.doesNotMatch(src,/assetUrl\("media\/trofeu-blackhole\.webp"\)/,f);
  }
  assertReduced("media/trofeu-blackhole.webp","media/trofeu-blackhole-416.webp",416);
  const small=await get(attr(tag,"srcset").split(" ")[0]);
  assert.equal(small.status,200);
  assert.equal(small.headers.get("content-type"),"image/webp");
});

test("/@nick: sem identity.css; o selo de verificado vem do player-hub.css com as mesmas regras",async()=>{
  const id="7777777777777777777";
  signIn(id,"Criador Verificado");
  community.adminSetVerified(id,true,"teste");
  const handle=require("../src/player-hub").hub(id).handle;
  assert.ok(handle,"@ automático da conta");
  const res=await get("/@"+handle);
  assert.equal(res.status,200);
  const html=await res.text();
  assert.match(html,/<h1 class="bh-lp-name">[^<]*<span class="bh-id-verified" role="img" aria-label="Perfil verificado"/,"selo no nome");
  const sheets=[...html.matchAll(/<link rel="stylesheet" href="\/([a-z-]+\.css)\?v=[0-9a-f]{16}">/g)].map(m=>m[1]);
  assert.deepEqual(sheets,["tokens.css","ui.css","player-hub.css"],"a página de links não baixa mais o identity.css");
  // As 4 regras do selo são as mesmas do identity.css (o perfil e a conta continuam com as duas folhas).
  const rules=css=>css.split(/\r?\n/).filter(l=>/^\.bh-id-verified(-seal|-check)?( svg)?\{/.test(l));
  const fromIdentity=rules(fs.readFileSync(path.join(WEB,"identity.css"),"utf8"));
  assert.equal(fromIdentity.length,4);
  assert.deepEqual(rules(fs.readFileSync(path.join(WEB,"player-hub.css"),"utf8")),fromIdentity);
  // Nada mais da página usa classe que só existe no identity.css.
  const used=new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap(m=>m[1].split(/\s+/)));
  const identityOnly=new Set([...fs.readFileSync(path.join(WEB,"identity.css"),"utf8").matchAll(/\.(bh-[a-z0-9-]+)/g)].map(m=>m[1]));
  for(const other of ["ui.css","player-hub.css"])for(const m of fs.readFileSync(path.join(WEB,other),"utf8").matchAll(/\.(bh-[a-z0-9-]+)/g))identityOnly.delete(m[1]);
  assert.deepEqual([...used].filter(c=>identityOnly.has(c)),[]);
});
