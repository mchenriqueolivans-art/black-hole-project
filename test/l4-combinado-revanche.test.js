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

// ---------------- as 4 falhas corrigidas em 1 Jan 2027 ----------------
const fechado=(x)=>{const {a,b,c,d,p}=x;vota(p,[a,a],[b,a],[c,c],[d,c]);pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0},recebe:{[a]:50,[b]:50}});pv.responderProposta(b,p.id,true,termo(b,p));return x;};
test("voltar ao normal depois do combinado aceito também pede o aceite de todos",()=>{
  const {a,b,p}=fechado(duo());assert.equal(bal(a),8000);
  pv.combinarSala(a,p.id,{});
  assert.ok(pv.ver(pv.partida(p.id),b).time.proposta,"b recebe a proposta");
  const html=require("../web/components/valendo").partidaPage({userId:b,csrf:"x"},pv.ver(pv.partida(p.id),b),{saldo:bal(b)});
  assert.match(html,/Voltar ao normal:/);assert.match(html,/Aceitando, você paga R\$\s?10/);assert.match(html,/Recusando, vale o combinado/);
  assert.throws(()=>pv.iniciar(a,p.id),/aceit/);assert.equal(bal(a),8000,"nada muda sem o aceite");
  pv.responderProposta(b,p.id,false);assert.equal(pv.parteDe(p,pv.naSala(p.id,b)),0,"recusou: o combinado continua");
  // mandar a divisão igual à mão é o mesmo pedido
  pv.combinarSala(a,p.id,{paga:{[a]:1000,[b]:1000}});assert.equal(pv.naSala(p.id,b).deve_cents,0);assert.ok(pv.ver(pv.partida(p.id),b).time.proposta);
  // ninguém respondeu no prazo: o combinado continua e o JOGAR cobra o que foi aceito
  store.run("UPDATE pv_times SET prop_ate=1 WHERE partida_id=? AND lado=1",p.id);pv.iniciar(a,p.id);assert.equal(bal(b),10000);assert.equal(bal(a),8000);
});
test("todos aceitaram voltar ao normal: cada um paga a sua e a diferença volta",()=>{
  const {a,b,p,t}=fechado(duo());pv.combinarSala(a,p.id,{});pv.responderProposta(b,p.id,true,termo(b,p));
  assert.equal(pv.naSala(p.id,a).deve_cents,null);assert.equal(pv.naSala(p.id,b).deve_cents,null);assert.equal(pv.ver(pv.partida(p.id),a).lados[0].combinado,false);
  assert.deepEqual(t.map(bal),[9000,9000,9000,9000]);pv.iniciar(a,p.id);assert.deepEqual(t.map(bal),[9000,9000,9000,9000]);
});
test("sem combinado aceito, o capitão ainda cancela a própria proposta na hora",()=>{
  const {a,b,c,d,p}=duo();vota(p,[a,a],[b,a],[c,c],[d,c]);pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0}});pv.combinarSala(a,p.id,{});
  assert.equal(pv.ver(pv.partida(p.id),b).time.proposta,null);pv.iniciar(a,p.id);assert.equal(bal(b),9000);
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
    if(recebe){pv.combinarSala(a,p.id,{paga:{[a]:1000,[b]:1000},recebe:{[a]:recebe,[b]:100-recebe}});pv.responderProposta(b,p.id,true,termo(b,p));}
    pv.iniciar(a,p.id);pv.reportar(a,p.id,1);pv.reportar(c,p.id,1);return x;};
  const x=joga(95),premio=pv.premioDe(4000,pv.partida(x.p.id).taxa_pct),deu=Math.floor(premio/2)-Math.floor(premio*5/100);
  assert.equal(av(x.a).length,1);assert.ok(av(x.a)[0].includes(referrals.money(deu)),av(x.a)[0]);assert.deepEqual(av(x.b),[],"quem abriu mão não recebeu de ninguém");
  assert.deepEqual(av(joga(0).a),[],"divisão normal não avisa");assert.deepEqual(av(joga(95,true).a),[],"conta antiga não avisa");
});
test("colega sai e volta: o combinado cai e o JOGAR espera todos verem",()=>{
  const [a,b,e,c,d,f]=Array.from({length:6},()=>user()),p=sala(a,3);for(const u of [b,e])pv.entrar(u,p.id,1);for(const u of [c,d,f])pv.entrar(u,p.id,2);
  vota(p,[a,a],[b,a],[e,a],[c,c],[d,c],[f,c]);pv.combinarSala(a,p.id,{paga:{[a]:2000,[b]:0,[e]:1000}});for(const u of [b,e])pv.responderProposta(u,p.id,true,termo(u,p));
  pv.sair(e,p.id);pv.entrar(e,p.id,1);
  assert.throws(()=>pv.iniciar(a,p.id),/combinado do Time Azul caiu/);
  assert.match(require("../web/components/valendo").partidaPage({userId:b,csrf:"x"},pv.ver(pv.partida(p.id),b),{saldo:bal(b)}),/O combinado caiu/);
  store.run("UPDATE pv_times SET caiu_ate=1 WHERE partida_id=?",p.id);pv.iniciar(a,p.id);assert.deepEqual([a,b,e].map(bal),[9000,9000,9000]);
});
test("colega saiu, mas não tinha combinado: o JOGAR não espera",()=>{
  const {a,b,p}=duo();pv.sair(b,p.id);pv.entrar(b,p.id,1);pv.iniciar(a,p.id);assert.equal(bal(b),9000);
});
