"use strict";
// Novidades que o L4 publicou (31 Dez 2026 / 1 Jan 2027): o dinheiro sempre fecha.
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-l4-")),"t.sqlite");process.env.MP_PAYMENTS_ENABLED="false";
const store=require("../src/store"),community=require("../src/community"),pv=require("../src/partida-valendo"),chat=require("../src/chat-partida"),referrals=require("../src/referrals");
let n=0;const J="el-rush";
const user=(c=10000)=>{const id=String(970000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"lq"+n,global_name:"Lq "+n});
  if(c)store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at) VALUES(?,?,'approved',?,CURRENT_TIMESTAMP)",id,c,"lq"+n);return id;};
const bal=id=>referrals.balance(id).available,soma=a=>a.reduce((t,x)=>t+bal(x),0);
const sala=(a,porTime,valor="10")=>pv.criarSala(a,{gameId:J,nome:"Sala "+(++n),modoJogo:"clash",porTime,rodadas:1,valor,paga:"cada"});
const duo=()=>{const [a,b,c,d]=[user(),user(),user(),user()],p=sala(a,2);pv.entrar(b,p.id,1);pv.entrar(c,p.id,2);pv.entrar(d,p.id,2);return {a,b,c,d,p,t:[a,b,c,d]};};
const vota=(p,...v)=>v.forEach(([q,x])=>pv.votar(q,p.id,x));
const termo=(u,p)=>pv.ver(pv.partida(p.id),u).time.proposta.termo;

test("quem paga a mais só é cobrado quando todos do time aceitam, e cancelar devolve tudo",()=>{
  const {a,b,c,d,p,t}=duo(),antes=soma(t);
  vota(p,[a,a],[b,a],[c,c],[d,c]);
  assert.throws(()=>pv.combinarSala(b,p.id,{paga:{[a]:0,[b]:2000}}),/capitão/);
  assert.throws(()=>pv.combinarSala(a,p.id,{paga:{[a]:500,[b]:500}}),/soma/);
  assert.throws(()=>pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0},recebe:{[a]:90,[b]:20}}),/100%/);
  pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0},recebe:{[a]:50,[b]:50}});
  assert.equal(soma(t),antes,"proposta não cobra");assert.throws(()=>pv.iniciar(a,p.id),/aceit/);
  pv.responderProposta(b,p.id,true,termo(b,p));
  assert.equal(bal(a),8000);pv.cancelarSala(a,p.id);assert.deepEqual(t.map(bal),[10000,10000,10000,10000]);
});
test("combinado até o fim: o time paga o total, o prêmio sai na divisão e nada aparece nem some",()=>{
  const {a,b,c,d,p,t}=duo();vota(p,[a,a],[b,a],[c,c],[d,c]);
  pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0},recebe:{[a]:70,[b]:30}});pv.responderProposta(b,p.id,true,termo(b,p));
  pv.iniciar(a,p.id);assert.deepEqual(t.map(bal),[8000,10000,9000,9000]);
  pv.reportar(a,p.id,1);pv.reportar(c,p.id,1);
  const premio=pv.premioDe(4000,pv.partida(p.id).taxa_pct);
  assert.equal(bal(a)+bal(b),18000+premio);assert.equal(bal(b),10000+Math.floor(premio*30/100));assert.equal(bal(c)+bal(d),18000);
  // revanche: ninguém é cobrado antes de todos aceitarem, e cada um paga o que pagou
  const s=t.map(bal);pv.pedirRevanche(a,p.id);pv.pedirRevanche(b,p.id);pv.pedirRevanche(c,p.id);assert.deepEqual(t.map(bal),s);
  const o=pv.pedirRevanche(d,p.id);assert.ok(o.nova);assert.deepEqual(t.map((u,i)=>s[i]-bal(u)),[2000,0,1000,1000]);
  assert.equal(pv.pedirRevanche(a,p.id).nova.id,o.nova.id,"apertar de novo não cria outra");assert.equal(s[0]-bal(a),2000);
});
test("sem saldo para a parte combinada não aceita; saiu alguém do time, o combinado cai e o extra volta",()=>{
  const [a,b,c]=[user(1500),user(),user()],p=sala(a,2);pv.entrar(b,p.id,1);vota(p,[a,a],[b,a]);
  assert.throws(()=>pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0}}),/Saldo/);assert.equal(bal(a),500);
  pv.combinarSala(a,p.id,{paga:{[a]:500,[b]:1500}});pv.responderProposta(b,p.id,true,termo(b,p));assert.equal(bal(b),8500);
  pv.remover(a,p.id,b);assert.equal(bal(b),10000);assert.throws(()=>pv.entrar(b,p.id,1),/expulso/);assert.equal(bal(a),500);
  pv.entrar(c,p.id,1);assert.equal(bal(c),9000);pv.cancelarSala(a,p.id);assert.equal(bal(a),1500);
});
test("partida achada na fila continua sem poder ser cancelada pelo jogador",()=>{
  const [a,b]=[user(),user()];for(const u of [a,b])pv.montarSquad(u,{gameId:J,porTime:1,valor:"2"});
  const f=pv.ativaDe(a);assert.ok(f);assert.throws(()=>pv.sair(a,f.id),/não (pode ser cancelada|dá mais para sair)/);assert.throws(()=>pv.cancelarSala(a,f.id));
});
test("sala sem JOGAR em 15 minutos fecha e devolve",()=>{
  const a=user(),p=sala(a,1);assert.equal(bal(a),9000);store.run("UPDATE pv_partidas SET criado_em=datetime('now','-16 minutes') WHERE id=?",p.id);pv.expirar(true);
  assert.equal(pv.partida(p.id).status,"cancelada");assert.equal(bal(a),10000);
});
test("chat: time é só do time, quem está fora não lê, link é barrado",()=>{
  const {a,b,c,p}=duo(),x=user();chat.mandar(a,p.id,"oi geral");chat.mandar(a,p.id,"segredo do time",true);
  assert.deepEqual(chat.ler(b,p.id).msgs.map(m=>m.texto),["oi geral","segredo do time"]);assert.deepEqual(chat.ler(c,p.id).msgs.map(m=>m.texto),["oi geral"]);
  assert.throws(()=>chat.ler(x,p.id),/quem está na partida/);assert.throws(()=>chat.mandar(c,p.id,"entra https://golpe.com.br/x"));assert.equal(chat.canSee(c,"pv:"+p.id+":1"),false);
});
