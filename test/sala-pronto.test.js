"use strict";
// Sala criada com PRONTO e COMEÇAR (dono, 1 Jan 2027): o dinheiro só sai no Pronto, volta inteiro em toda desistência e o
// total nunca muda. Junto, o que só existe com a Box: vale não entra em sala nem vira bônus de convite.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-pronto-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const referrals=require("../src/referrals");
const pv=require("../src/partida-valendo");
const vales=require("../src/vales");
const convite=require("../src/convite");

let n=0;
function user(saldo=2000){
  const id=String(960000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"sp"+n,global_name:"Sala "+n});
  if(saldo)store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'),datetime('now','-30 days'))",id,saldo);
  return id;
}
const bal=id=>referrals.balance(id).available;
const termo=(id,p)=>{const j=pv.naSala(p.id,id);return `${pv.parteDe(pv.partida(p.id),j)}:${j.recebe_pct==null?"=":j.recebe_pct}`;};
const pronto=(id,p,sim=true)=>pv.darPronto(id,p.id,sim,termo(id,p));
const darVale=(id,cents=500)=>vales.criar(id,cents,Number(store.run("INSERT INTO boxes(discord_id,raridade,motivo,ganha_em) VALUES(?,'rara',?,?)",id,"teste:"+(++n),Date.now()).lastInsertRowid));
const criar=(id,porTime=1)=>pv.criarSala(id,{gameId:"el-rush",porTime,valor:"5",senha:"abc"});
/** Dois times completos, com a votação de capitão já encerrada. */
function cheia(porTime){
  const us=Array.from({length:porTime*2},()=>user()),p=criar(us[0],porTime);
  us.slice(1).forEach((u,i)=>pv.entrar(u,p.id,i+1<porTime?1:2));
  store.run("UPDATE pv_times SET vota_ate=1 WHERE partida_id=?",p.id);pv.ver(pv.partida(p.id),us[0]);
  return {us,p};
}

test("entrar é de graça; no X1 os dois dão Pronto, cada um paga uma vez e o vencedor leva tudo menos a taxa",()=>{
  const a=user(),b=user(),p=criar(a);
  assert.throws(()=>pronto(a,p),/Espere o adversário/);
  pv.entrar(b,p.id,2);
  assert.equal(bal(a)+bal(b),4000,"ninguém pagou para entrar");
  pronto(a,p);pronto(a,p);
  assert.equal(bal(a),1500,"apertar duas vezes cobra uma só");
  assert.equal(pronto(b,p).status,"liberada");
  assert.equal(bal(b),1500);
  assert.throws(()=>pronto(a,p,false),undefined,"começou: não dá mais para tirar o Pronto");
  assert.equal(bal(a),1500);
  store.run("UPDATE pv_partidas SET liberada_em=datetime('now','-1 hour') WHERE id=?",p.id);
  pv.reportar(a,p.id,1);pv.reportar(b,p.id,1);
  const f=pv.partida(p.id);
  assert.equal(f.status,"finalizada");
  assert.equal(bal(a)+bal(b)+Number(f.taxa_cents||0),4000,"o dinheiro não some nem aparece");
  assert.equal(bal(b),1500);
});

test("tirar o Pronto, o adversário sair, ser removido ou a sala fechar: volta tudo, uma vez só",()=>{
  const a=user(),b=user(),c=user(),p=criar(a);
  pv.entrar(b,p.id,2);
  pronto(b,p);assert.equal(bal(b),1500);
  pronto(b,p,false);pronto(b,p,false);assert.equal(bal(b),2000,"tirar duas vezes devolve uma só");
  pronto(a,p);pv.sair(b,p.id);
  assert.equal(bal(a),2000,"o adversário saiu: o Pronto era contra ele");
  pv.entrar(c,p.id,2);pronto(c,p);pv.remover(a,p.id,c);
  assert.equal(bal(c),2000);
  pv.entrar(b,p.id,2);pronto(b,p);pv.cancelarSala(a,p.id);
  assert.deepEqual([bal(a),bal(b),bal(c)],[2000,2000,2000]);
  assert.throws(()=>pv.darPronto(b,p.id,true,"500:="));
  assert.equal(bal(b),2000,"sala fechada não cobra");
});

test("sem saldo não dá Pronto, e termo velho não cobra",()=>{
  const a=user(),b=user(100),p=criar(a);pv.entrar(b,p.id,2);
  assert.throws(()=>pronto(b,p));assert.equal(bal(b),100);
  assert.throws(()=>pv.darPronto(a,p.id,true,"100:="),/divisão do time mudou/);
  assert.equal(bal(a),2000);
});

test("Duo: só começa com todos prontos e os dois capitães; saiu alguém, aquele time recebe de volta",()=>{
  const {us,p}=cheia(2),[a,b,c,d]=us;
  const caps=()=>store.all("SELECT discord_id FROM pv_jogadores WHERE partida_id=? AND capitao=1 AND saiu_em IS NULL",p.id).map(x=>x.discord_id);
  [a,b,c].forEach(u=>pronto(u,p));
  assert.throws(()=>pv.comecar(caps()[0],p.id),/dar Pronto/);
  pronto(d,p);
  assert.equal(pv.comecar(caps()[0],p.id).status,"aberta","um capitão só não começa");
  pv.sair(d,p.id);
  assert.deepEqual([bal(c),bal(d)],[2000,2000]);
  const e=user();pv.entrar(e,p.id,2);
  store.run("UPDATE pv_times SET vota_ate=1 WHERE partida_id=?",p.id);pv.ver(pv.partida(p.id),a);
  [a,b,c,e].forEach(u=>pronto(u,p));
  caps().forEach(u=>pv.comecar(u,p.id));
  assert.equal(pv.partida(p.id).status,"liberada");
  assert.deepEqual([a,b,c,e].map(bal),[1500,1500,1500,1500]);
});

test("vale não entra em sala: o Pronto cobra a carteira, e nenhum caminho prende o vale",()=>{
  const a=user(),b=user(),p=criar(a);darVale(a);darVale(b);pv.entrar(b,p.id,2);
  assert.throws(()=>pv.pagar(a,p.id,{vale:true}));
  pronto(a,p);
  assert.equal(bal(a),1500);assert.equal(vales.livres(a).length,1);
  pronto(b,p);assert.equal(vales.livres(b).length,1);
  assert.equal(store.row("SELECT COUNT(*) n FROM pv_jogadores WHERE partida_id=? AND vale_id IS NOT NULL",p.id).n,0);
});

test("partida paga com vale não conta como lucro no bônus de convite",()=>{
  const joga=vale=>{
    const a=user(),b=user();if(vale)darVale(a);
    pv.montarSquad(a,{gameId:"el-rush",porTime:1,valor:"5",vale});pv.montarSquad(b,{gameId:"el-rush",porTime:1,valor:"5"});
    const j=store.row("SELECT partida_id id FROM pv_jogadores WHERE discord_id=?",a);
    for(const u of [a,b])if(!store.row("SELECT 1 x FROM pv_jogadores WHERE partida_id=? AND discord_id=? AND pago_em IS NOT NULL",j.id,u))pv.pagar(u,j.id,{vale:vale&&u===a});
    assert.equal(Boolean(store.row("SELECT vale_id v FROM pv_jogadores WHERE partida_id=? AND discord_id=?",j.id,a).v),vale);
    store.run("UPDATE pv_partidas SET status='finalizada',vencedor=2,taxa_cents=70,finalizada_em=datetime('now','-30 days') WHERE id=?",j.id);
    return convite.lucro(a).ganhos;
  };
  assert.equal(joga(false),35,"pago com dinheiro: a parte dele na taxa");
  assert.equal(joga(true),0,"pago com vale: zero");
});

test("ranking de cada jogo abre, de jogadores e de guildas (2 Jan 2027: 4 jogos davam erro por imagem sem registro)",()=>{
  const {rankingPage}=require("../web/components/ranking");
  for(const g of require("../src/games").GAMES)for(const tipo of ["jogadores","guildas"])assert.match(rankingPage(g.id,tipo),/bh-rk-faixa/,g.id+" "+tipo);
});
