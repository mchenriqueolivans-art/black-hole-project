"use strict";
// Auditoria (2026-12-06): o cartão PNG é aberto ao visitante, então tem limite por IP e no máximo
// 2 desenhos ao mesmo tempo; o excesso recebe 503 com Retry-After (o bot cai no cartão em texto).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-card-"));
process.env.DB_PATH=path.join(temp,"card.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const card=require("../src/player-card");
const {createHttp}=require("../src/http");

const realFetch=global.fetch;
// Foto do Discord de mentira: demora um pouco para os desenhos ficarem ao mesmo tempo.
let avatarDelay=0;
global.fetch=(url,options)=>{
  if(/^https:\/\/cdn\.discordapp\.com\//.test(String(url)))
    return new Promise(resolve=>setTimeout(()=>resolve(new Response("",{status:404})),avatarDelay));
  return realFetch(url,options);
};
const ids=["8200000000000000001","8200000000000000002","8200000000000000003","8200000000000000004"];
let server,base;
test.before(async()=>{
  for(const id of ids)community.syncDiscordProfile({id,username:"card_"+id.slice(-1),global_name:"Cartão "+id.slice(-1),avatar:"a".repeat(32)});
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(async()=>{
  global.fetch=realFetch;
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});

// Desenho lento de mentira (segura a vaga por "ms"), para criar concorrência sem depender da CPU.
const realDraw=card.hooks.draw;
const slowDraw=ms=>{card.hooks.draw=async(...args)=>{await new Promise(r=>setTimeout(r,ms));return realDraw(...args);};};
const restore=()=>{card.hooks.draw=realDraw;card.limits.waitMs=1500;avatarDelay=0;};
const isPng=png=>assert.deepEqual([...png.subarray(0,4)],[0x89,0x50,0x4e,0x47]);
const forgetAll=()=>ids.forEach(id=>card.forget(id));

test("no máximo 2 desenhos ao mesmo tempo: sem espera, o 3º recebe 'ocupado' (busy), que o bot trata como sem imagem",async()=>{
  assert.equal(card.MAX_DRAWS,2);
  forgetAll();slowDraw(300);card.limits.waitMs=0;
  try{
    const a=card.pngFor(ids[0]),b=card.pngFor(ids[1]);
    await new Promise(r=>setTimeout(r,50));
    assert.equal(card.stats().drawing,2);
    await assert.rejects(card.pngFor(ids[2]),e=>e.busy===true);
    // Mesmo jogador já em desenho reaproveita o pedido em andamento (não conta como outro desenho).
    const again=card.pngFor(ids[0]);
    assert.equal(card.stats().drawing,2,"o mesmo jogador não pega outra vaga");
    const [pa,pb,pa2]=await Promise.all([a,b,again]);
    assert.equal(pa2,pa,"mesmo PNG do pedido em andamento");
    isPng(pa);isPng(pb);
    assert.equal(card.stats().drawing,0,"terminou: libera as vagas");
    isPng(await card.pngFor(ids[2]));
    // O mesmo try/catch do /perfil do bot (src/discord.js) vira cartão em texto.
    forgetAll();
    const x=card.pngFor(ids[0]),y=card.pngFor(ids[1]);
    await new Promise(r=>setTimeout(r,50));
    let png=null;
    try{png=await card.pngFor(ids[3]);}catch{png=null;}
    assert.equal(png,null,"ocupado: o bot cai no embed de reserva");
    await Promise.all([x,y]);
  }finally{restore();}
});

test("rodada 2: a busca da foto não ocupa vaga de desenho",async()=>{
  forgetAll();avatarDelay=300;card.limits.waitMs=0;
  try{
    const jobs=ids.map(id=>card.pngFor(id));
    await new Promise(r=>setTimeout(r,100));
    assert.deepEqual(card.stats(),{drawing:0,waiting:0},"4 cartões esperando a foto, nenhuma vaga presa");
    await Promise.allSettled(jobs);
  }finally{restore();}
});

test("rodada 2: sem vaga, o pedido espera um pouco na fila em vez de falhar na hora",async()=>{
  forgetAll();slowDraw(200);
  try{
    const jobs=ids.map(id=>card.pngFor(id));
    await new Promise(r=>setTimeout(r,50));
    assert.deepEqual(card.stats(),{drawing:2,waiting:2});
    const pngs=await Promise.all(jobs);
    pngs.forEach(isPng);
    assert.deepEqual(card.stats(),{drawing:0,waiting:0});
    // Espera passou do limite: ocupado.
    forgetAll();slowDraw(400);card.limits.waitMs=100;
    const a=card.pngFor(ids[0]),b=card.pngFor(ids[1]);
    await assert.rejects(card.pngFor(ids[2]),e=>e.busy===true);
    await Promise.all([a,b]);
    assert.deepEqual(card.stats(),{drawing:0,waiting:0});
  }finally{restore();}
});

test("site responde 503 com Retry-After quando o desenho está ocupado",async()=>{
  forgetAll();slowDraw(300);card.limits.waitMs=0;
  try{
    const x=card.pngFor(ids[0]),y=card.pngFor(ids[1]);
    await new Promise(r=>setTimeout(r,50));
    const r=await realFetch(base+"/perfil/"+ids[3]+"/cartao.png",{headers:{"X-Test":"busy"}});
    assert.equal(r.status,503);
    assert.ok(Number(r.headers.get("retry-after"))>=1);
    await Promise.all([x,y]);
  }finally{restore();}
});

test("limite por IP nas rotas do cartão (visitante, sem login)",async()=>{
  // Cartão já em cache: a resposta é barata, mas o limite conta todos os pedidos do mesmo IP.
  await card.pngFor(ids[0]);
  let last;
  for(let i=0;i<40;i++){
    last=await realFetch(base+"/perfil/"+ids[0]+"/cartao.png?r="+i);
    if(last.status===429)break;
    assert.equal(last.status,200,"pedido "+i);
    await last.arrayBuffer();
  }
  assert.equal(last.status,429,"passou do limite: 429");
  assert.ok(Number(last.headers.get("retry-after"))>=1);
  // O @nick/cartao.png usa o mesmo limite.
  const handle=require("../src/player-hub").hub(ids[0]).handle;
  assert.equal((await realFetch(base+"/@"+handle+"/cartao.png")).status,429);
});
