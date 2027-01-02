"use strict";
// Padrão do projeto (dono, 2 Jan 2027): as funções de cada jogo (Partida Valendo, Diário, criar) vêm de um
// cadastro só, ligado no /admin/jogos, sem reiniciar; o launcher lê o mesmo em /launcher/jogos.json.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-jr-"));
process.env.DB_PATH=path.join(temp,"jr.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const R=require("../src/jogo-recursos");
const pv=require("../src/partida-valendo");
const di=require("../src/diario");
const C=require("../src/criar-campeonato");
const {createHttp}=require("../src/http");

let server,base;
test.before(async()=>{server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;});
test.after(()=>server&&server.close());

test("padrão: tudo ligado só no El Rush, como antes",()=>{
  for(const r of R.RECURSOS)assert.equal(R.tem("el-rush",r.id),true,r.id);
  assert.equal(R.tem("free-fire","valendo"),false);
  assert.equal(pv.JOGOS.has("el-rush"),true);
  assert.equal(pv.JOGOS.has("free-fire"),false);
  assert.deepEqual([...di.JOGOS],["el-rush"]);
  assert.equal(C.gratis("el-rush"),true);
  // jogo inventado, que saiu da lista ou nome de protótipo nunca tem função
  for(const id of ["capa-hero","constructor","__proto__","x"])assert.equal(R.tem(id,"valendo"),false,id);
  assert.equal(R.tem("el-rush","toString"),false);
});

test("ligar na hora: Partida Valendo do Free Fire vale em todo o site sem reiniciar",async()=>{
  R.ligar("free-fire","valendo",true,"5555555555555555555");
  try{
    assert.equal(pv.JOGOS.has("free-fire"),true);
    assert.deepEqual(R.jogosCom("valendo").sort(),["el-rush","free-fire"]);
    const j=await (await fetch(base+"/launcher/jogos.json")).json();
    const ff=j.jogos.find(g=>g.id==="free-fire");
    assert.equal(ff.recursos.valendo,true);
    assert.match(ff.cor,/^#[0-9A-F]{6}$/i);
    assert.equal(j.jogos.find(g=>g.id==="gta-vi").recursos.guilda,false);
    // a página de escolha do Free Fire mostra a placa de verdade, não o "Em breve"
    const html=await (await fetch(base+"/jogo/free-fire")).text();
    assert.match(html,/href="\/jogo\/free-fire\/valendo"/);
    assert.doesNotMatch(html,/is-breve/);
  }finally{R.ligar("free-fire","valendo",false,"5555555555555555555");}
  assert.equal(pv.JOGOS.has("free-fire"),false);
  // o estado fica no banco: sobrevive a esvaziar o cache
  R.ligar("el-rush","diario",false,"x");R._limparCache();
  assert.equal(R.tem("el-rush","diario"),false);
  R.ligar("el-rush","diario",true,"x");
});

test("ligar recusa jogo ou função que não existem",()=>{
  assert.throws(()=>R.ligar("capa-hero","valendo",true,"x"),/Jogo inválido/);
  assert.throws(()=>R.ligar("el-rush","dinheiro",true,"x"),/Função inválida/);
});

test("/admin/jogos é só da organização; /launcher/jogos.json é aberto e sem cache",async()=>{
  const r=await fetch(base+"/admin/jogos",{redirect:"manual"});
  assert.notEqual(r.status,200);
  const p=await fetch(base+"/admin/jogos/acao",{method:"POST",redirect:"manual",body:"jogo=free-fire&recurso=valendo&ligado=1",headers:{"content-type":"application/x-www-form-urlencoded"}});
  assert.notEqual(p.status,200);
  assert.equal(R.tem("free-fire","valendo"),false);
  const j=await fetch(base+"/launcher/jogos.json");
  assert.equal(j.status,200);
  assert.equal(j.headers.get("cache-control"),"no-store");
});

test("fila do Discord: o link leva ao jogo certo e não aceita jogo sem Partida Valendo",async()=>{
  const ua={"user-agent":"Mozilla/5.0 (X11; Linux x86_64)"};
  let r=await fetch(base+"/launcher/fila?jogo=free-fire",{redirect:"manual",headers:ua});
  assert.equal(r.headers.get("location"),"/jogo/el-rush/valendo");
  R.ligar("free-fire","valendo",true,"x");
  try{
    r=await fetch(base+"/launcher/fila?jogo=free-fire",{redirect:"manual",headers:ua});
    assert.equal(r.headers.get("location"),"/jogo/free-fire/valendo");
  }finally{R.ligar("free-fire","valendo",false,"x");}
});

test("cada jogo tem a própria cor e arte na Partida Valendo (não a do El Rush) e no aviso do Discord",()=>{
  const css=fs.readFileSync(path.join(__dirname,"..","web","valendo.css"),"utf8");
  const {assetUrl}=require("../src/static-assets");
  for(const g of require("../src/games").GAMES.filter(x=>x.id!=="el-rush")){
    assert.ok(css.includes(`body[data-jogo="${g.id}"]{--jogo-cor:${g.cor};--jogo-texto:${g.texto}}`),"cor de "+g.id);
    assert.ok(css.includes(`body[data-jogo="${g.id}"] .bh-lob-bg>i{background-image:url(/images/heroi-${g.id}.webp)}`),"fundo de "+g.id);
    assert.ok(assetUrl(g.id==="gta-vi"?"images/pv-gta-vi-1.webp":`images/sala-${g.id}-1.webp`),"cartão de "+g.id);
    assert.ok(assetUrl(`images/pv-${g.id}-modulo.webp`));
    assert.ok(assetUrl(`images/heroi-${g.id}.webp`));
    assert.ok(assetUrl(`images/jogo-${g.id}-destaque.webp`));
  }
  assert.doesNotMatch(css.replace(/var\(--jogo-cor,#facc15\)|var\(--jogo-texto,#1a1300\)/gi,""),/#facc15|rgba\(250,204,21/i);
  const {mensagem}=require("../src/aviso-fila");
  const base={id:1,codigo:"PV-X",status:"pagando",valor_cents:500,por_time:1,taxa_pct:7,prazo_pagar:"2027-01-02 12:00:00"};
  assert.match(mensagem({...base,game_id:"free-fire"},{base:"https://x.test"}).embeds[0].image.url,/\/images\/jogo-free-fire-destaque\.webp$/);
  assert.match(mensagem({...base,game_id:"el-rush"},{base:"https://x.test"}).embeds[0].image.url,/\/images\/jogo-el-rush-banner\.webp$/);
});

test("fila de cada jogo: o squad do Free Fire só encontra quem busca no Free Fire",()=>{
  R.ligar("free-fire","valendo",true,"5555555555555555555");
  try{
    const a=pv.montarSquad("7100000000000000001",{gameId:"el-rush",porTime:1,valor:"5"});
    const b=pv.montarSquad("7100000000000000002",{gameId:"free-fire",porTime:1,valor:"5"});
    // mesmo modo e valor, jogos diferentes: nenhum dos dois acha partida
    assert.equal(pv.filaDe("7100000000000000001").status,"procurando");
    assert.equal(pv.filaDe("7100000000000000002").status,"procurando");
    assert.equal(pv.ativaDe("7100000000000000001"),null);
    assert.equal(a.game_id,"el-rush");assert.equal(b.game_id,"free-fire");
    // a tela do El Rush manda quem tem squad no Free Fire de volta para o Free Fire
    const rota=fs.readFileSync(path.join(__dirname,"../src/routes/valendo.js"),"utf8");
    assert.match(rota,/doJogo&&doJogo!==hub\[1\]/);
    assert.match(fs.readFileSync(path.join(__dirname,"../src/routes/diario.js"),"utf8"),/meu\.game_id!==jogo/);
  }finally{R.ligar("free-fire","valendo",false,"5555555555555555555");}
});

test("desligar a Partida Valendo de um jogo: squad já montado não procura nem acha partida",()=>{
  R.ligar("free-fire","valendo",true,"5555555555555555555");
  const a="7100000000000000011",b="7100000000000000012";
  const s1=pv.montarSquad(a,{gameId:"free-fire",porTime:2,valor:"5"});
  R.ligar("free-fire","valendo",false,"5555555555555555555");
  assert.throws(()=>pv.procurar(a,s1.id),/ainda não existe/);
  assert.throws(()=>pv.entrarSquad(b,s1.codigo),/ainda não existe/);
});
