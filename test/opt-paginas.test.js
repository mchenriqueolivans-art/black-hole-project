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
