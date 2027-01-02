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
/* Sala (dono, 1 Jan 2027): não há mais proposta para aceitar. O capitão escolhe, cada um vê a parte dele e dá Pronto; é aí que paga. */
const termo=(u,p)=>pv.ver(pv.partida(p.id),u).eu.termo;
const pronto=(p,...us)=>us.forEach(u=>pv.darPronto(u,p.id,true,termo(u,p)));
const capitaes=p=>store.all("SELECT discord_id id FROM pv_jogadores WHERE partida_id=? AND capitao=1 AND saiu_em IS NULL ORDER BY lado",p.id).map(x=>x.id);
const comeca=p=>{for(const c of capitaes(p))pv.comecar(c,p.id);assert.equal(pv.partida(p.id).status,"liberada");};

test("quem paga a mais só é cobrado no Pronto dele, e cancelar devolve tudo",()=>{
  const {a,b,c,d,p,t}=duo(),antes=soma(t);
  assert.throws(()=>pronto(p,a),/votação de capitão/);
  vota(p,[a,a],[b,a],[c,c],[d,c]);
  assert.throws(()=>pv.combinarSala(b,p.id,{paga:{[a]:0,[b]:2000}}),/capitão/);
  assert.throws(()=>pv.combinarSala(a,p.id,{paga:{[a]:500,[b]:500}}),/soma/);
  assert.throws(()=>pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0},recebe:{[a]:90,[b]:20}}),/100%/);
  pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0},recebe:{[a]:50,[b]:50}});
  assert.equal(soma(t),antes,"combinar não cobra");
  assert.throws(()=>pv.comecar(a,p.id),/darem Pronto/);
  pronto(p,b);assert.equal(soma(t),antes,"b não paga nada");
  pronto(p,a);assert.equal(bal(a),8000);pv.cancelarSala(a,p.id);assert.deepEqual(t.map(bal),[10000,10000,10000,10000]);
});
test("combinado até o fim: o time paga o total, o prêmio sai na divisão e nada aparece nem some",()=>{
  const {a,b,c,d,p,t}=duo();vota(p,[a,a],[b,a],[c,c],[d,c]);
  pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0},recebe:{[a]:70,[b]:30}});pronto(p,...t);comeca(p);
  assert.deepEqual(t.map(bal),[8000,10000,9000,9000]);
  pv.reportar(a,p.id,1);pv.reportar(c,p.id,1);
  const premio=pv.premioDe(4000,pv.partida(p.id).taxa_pct);
  assert.equal(bal(a)+bal(b),18000+premio);assert.equal(bal(b),10000+Math.floor(premio*30/100));assert.equal(bal(c)+bal(d),18000);
  // revanche: ninguém é cobrado antes de todos aceitarem, e cada um paga o que pagou
  const s=t.map(bal);pv.pedirRevanche(a,p.id);pv.pedirRevanche(b,p.id);pv.pedirRevanche(c,p.id);assert.deepEqual(t.map(bal),s);
  const o=pv.pedirRevanche(d,p.id);assert.ok(o.nova);assert.deepEqual(t.map((u,i)=>s[i]-bal(u)),[2000,0,1000,1000]);
  assert.equal(pv.pedirRevanche(a,p.id).nova.id,o.nova.id,"apertar de novo não cria outra");assert.equal(s[0]-bal(a),2000);
});
test("sem saldo para a parte combinada não dá Pronto; saiu alguém do time, o combinado cai e o extra volta",()=>{
  const [a,b,c]=[user(1500),user(),user()],p=sala(a,2);pv.entrar(b,p.id,1);vota(p,[a,a],[b,a]);
  pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0}});assert.throws(()=>pronto(p,a),/Saldo/);assert.equal(bal(a),1500);
  pv.combinarSala(a,p.id,{paga:{[a]:500,[b]:1500}});pronto(p,a,b);assert.equal(bal(a),1000);assert.equal(bal(b),8500);
  pv.remover(a,p.id,b);assert.equal(bal(b),10000);assert.equal(bal(a),1500,"o time mudou: o Pronto de a cai e volta");
  assert.throws(()=>pv.entrar(b,p.id,1),/expulso/);assert.equal(pv.naSala(p.id,a).deve_cents,null,"o combinado caiu");
  pv.entrar(c,p.id,1);vota(p,[a,a],[c,a]);pronto(p,c);assert.equal(bal(c),9000,"paga a parte normal");pv.cancelarSala(a,p.id);assert.equal(bal(a),1500);assert.equal(bal(c),10000);
});
test("partida achada na fila continua sem poder ser cancelada pelo jogador",()=>{
  const [a,b]=[user(),user()];for(const u of [a,b])pv.montarSquad(u,{gameId:J,porTime:1,valor:"2"});
  const f=pv.ativaDe(a);assert.ok(f);assert.throws(()=>pv.sair(a,f.id),/não (pode ser cancelada|dá mais para sair)/);assert.throws(()=>pv.cancelarSala(a,f.id));
});
test("sala que não começou em 15 minutos fecha e devolve",()=>{
  const [a,b]=[user(),user()],p=sala(a,1);pv.entrar(b,p.id,2);pronto(p,a);assert.equal(bal(a),9000);
  store.run("UPDATE pv_partidas SET criado_em=datetime('now','-14 minutes') WHERE id=?",p.id);pv.expirar(true);assert.equal(pv.partida(p.id).status,"aberta");
  store.run("UPDATE pv_partidas SET criado_em=datetime('now','-16 minutes') WHERE id=?",p.id);pv.expirar(true);
  assert.equal(pv.partida(p.id).status,"cancelada");assert.equal(bal(a),10000);assert.equal(bal(b),10000);
});
test("chat: time é só do time, quem está fora não lê, link é barrado",()=>{
  const {a,b,c,p}=duo(),x=user();chat.mandar(a,p.id,"oi geral");chat.mandar(a,p.id,"segredo do time",true);
  assert.deepEqual(chat.ler(b,p.id).msgs.map(m=>m.texto),["oi geral","segredo do time"]);assert.deepEqual(chat.ler(c,p.id).msgs.map(m=>m.texto),["oi geral"]);
  assert.throws(()=>chat.ler(x,p.id),/quem está na partida/);assert.throws(()=>chat.mandar(c,p.id,"entra https://golpe.com.br/x"));assert.equal(chat.canSee(c,"pv:"+p.id+":1"),false);
});

// ---------------- as 4 falhas corrigidas em 1 Jan 2027 ----------------
const fechado=(x)=>{const {a,b,c,d,p}=x;vota(p,[a,a],[b,a],[c,c],[d,c]);pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0},recebe:{[a]:50,[b]:50}});pronto(p,a,b);return x;};
test("mudar o combinado depois do Pronto derruba o Pronto do time, devolve e ninguém paga sem ver o valor novo",()=>{
  const {a,b,c,d,p}=fechado(duo());pronto(p,c,d);assert.equal(bal(a),8000);const velho=termo(b,p);
  pv.combinarSala(a,p.id,{});
  assert.deepEqual([a,b].map(bal),[10000,10000],"o que já tinha sido pago volta");assert.deepEqual([c,d].map(bal),[9000,9000],"o outro time continua pronto");
  assert.throws(()=>pv.darPronto(b,p.id,true,velho),/divisão do time mudou/,"clique com o valor antigo não cobra");assert.equal(bal(b),10000);
  assert.throws(()=>pv.comecar(a,p.id),/darem Pronto/);
  const html=require("../web/components/valendo").partidaPage({userId:b,csrf:"x"},pv.ver(pv.partida(p.id),b),{saldo:bal(b)});
  assert.match(html,/action="\/valendo\/sala\/pronto"/);assert.match(html,/R\$\s?10/,"a tela mostra quanto b paga agora");
});
test("voltou ao normal e todos deram Pronto: cada um paga a sua",()=>{
  const {a,b,c,d,p,t}=fechado(duo());pv.combinarSala(a,p.id,{});
  assert.equal(pv.naSala(p.id,a).deve_cents,null);assert.equal(pv.naSala(p.id,b).deve_cents,null);assert.equal(pv.ver(pv.partida(p.id),a).lados[0].combinado,false);
  pronto(p,a,b,c,d);assert.deepEqual(t.map(bal),[9000,9000,9000,9000]);comeca(p);assert.deepEqual(t.map(bal),[9000,9000,9000,9000]);
});
test("mandar a mesma divisão de novo não derruba o Pronto nem cobra outra vez",()=>{
  const {a,b,p}=duo();vota(p,[a,a],[b,a]);
  pronto(p,a,b);pv.combinarSala(a,p.id,{paga:{[a]:1000,[b]:1000}});pv.combinarSala(a,p.id,{});
  assert.ok(pv.naSala(p.id,b).pronto_em);assert.deepEqual([a,b].map(bal),[9000,9000]);
});
test("chat do time: quem chega depois não lê nem denuncia o que foi dito antes",()=>{
  const [a,b,c,e]=[user(),user(),user(),user()],p=sala(a,3);pv.entrar(b,p.id,1);pv.entrar(c,p.id,2);
  const antiga=chat.mandar(c,p.id,"segredo do vermelho",true);chat.mandar(c,p.id,"oi geral");
  pv.trocar(b,p.id,2);pv.entrar(e,p.id,2);
  for(const u of [b,e])assert.deepEqual(chat.ler(u,p.id).msgs.map(m=>m.texto),["oi geral"]);
  assert.throws(()=>require("../src/social").report(b,antiga,"x"),/não encontrada/);
  chat.mandar(c,p.id,"bem-vindo",true);for(const u of [b,e,c])assert.ok(chat.ler(u,p.id).msgs.some(m=>m.texto==="bem-vindo"));
  assert.ok(chat.ler(c,p.id).msgs.some(m=>m.texto==="segredo do vermelho"),"quem já estava continua lendo");
  pv.trocar(b,p.id,1);assert.ok(!chat.ler(b,p.id).msgs.some(m=>m.time),"saiu do time: não lê mais o chat dele");
});
test("expulso não volta como espectador; chamado de volta, pode",()=>{
  const {a,b,p}=duo();pv.remover(a,p.id,b);assert.throws(()=>pv.assistir(b,p.id),/expulso/);assert.throws(()=>chat.ler(b,p.id),/quem está na partida/);
  store.run("UPDATE pv_jogadores SET expulso=0 WHERE partida_id=? AND discord_id=?",p.id,b);pv.assistir(b,p.id);   // é o que o convite do dono faz
  const x=user();pv.assistir(x,p.id);assert.equal(pv.espectadores(p.id).length,2);
});
test("saque avisa quando conta nova do time abriu mão do prêmio, mesmo pagando a parte dela",()=>{
  const snh=require("../src/saque-na-hora"),av=id=>snh.avisos({discord_id:id,created_at:new Date().toISOString().slice(0,19).replace("T"," ")}).filter(x=>x.code==="de-conta-nova").map(x=>x.texto);
  const velha=id=>store.run("UPDATE user_accounts SET created_at=datetime('now','-60 days') WHERE discord_id=?",id);
  const joga=(recebe,quem)=>{const x=duo();const {a,b,c,d,p}=x;[a,c,d].forEach(velha);if(quem)velha(b);vota(p,[a,a],[b,a],[c,c],[d,c]);
    if(recebe){pv.combinarSala(a,p.id,{paga:{[a]:1000,[b]:1000},recebe:{[a]:recebe,[b]:100-recebe}});}
    pronto(p,a,b,c,d);comeca(p);pv.reportar(a,p.id,1);pv.reportar(c,p.id,1);return x;};
  const x=joga(95),premio=pv.premioDe(4000,pv.partida(x.p.id).taxa_pct),deu=Math.floor(premio/2)-Math.floor(premio*5/100);
  assert.equal(av(x.a).length,1);assert.ok(av(x.a)[0].includes(referrals.money(deu)),av(x.a)[0]);assert.deepEqual(av(x.b),[],"quem abriu mão não recebeu de ninguém");
  assert.deepEqual(av(joga(0).a),[],"divisão normal não avisa");assert.deepEqual(av(joga(95,true).a),[],"conta antiga não avisa");
});
test("colega sai e volta: o combinado e o Pronto do time caem, e todos veem os valores de novo",()=>{
  const [a,b,e,c,d,f]=Array.from({length:6},()=>user()),p=sala(a,3);for(const u of [b,e])pv.entrar(u,p.id,1);for(const u of [c,d,f])pv.entrar(u,p.id,2);
  vota(p,[a,a],[b,a],[e,a],[c,c],[d,c],[f,c]);pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0,[e]:1000}});pronto(p,a,b,e,c,d,f);
  pv.sair(e,p.id);assert.deepEqual([a,b,e].map(bal),[10000,10000,10000]);pv.entrar(e,p.id,1);
  assert.throws(()=>pv.comecar(a,p.id),/darem Pronto/);assert.equal(pv.naSala(p.id,a).deve_cents,null);
  vota(p,[a,a],[b,a],[e,a]);pronto(p,a,b,e);comeca(p);assert.deepEqual([a,b,e,c,d,f].map(bal),[9000,9000,9000,9000,9000,9000]);
});
test("colega saiu sem ter combinado: só o time dele dá Pronto de novo",()=>{
  const {a,b,c,d,p}=duo();vota(p,[a,a],[b,a],[c,c],[d,c]);pronto(p,a,b,c,d);pv.sair(b,p.id);
  assert.deepEqual([a,b,c,d].map(bal),[10000,10000,9000,9000]);pv.entrar(b,p.id,1);vota(p,[a,a],[b,a]);pronto(p,a,b);comeca(p);
  assert.deepEqual([a,b,c,d].map(bal),[9000,9000,9000,9000]);
});
