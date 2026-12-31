"use strict";
// Saídas do saldo (dono, 30 Dez 2026): cinco pontos da revisão de segurança. Cada teste reproduz o golpe.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-seg-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";process.env.WALLET_PIX_IDS="*";
delete process.env.COFRE_IDS;delete process.env.WALLET_HOLD_DAYS;
const store=require("../src/store"),community=require("../src/community"),referrals=require("../src/referrals"),senha=require("../src/senha-saque");
const licensing=require("../src/licensing"),C=require("../src/criar-campeonato"),CP=require("../src/camp-pagamentos"),PC=require("../src/painel-campeonato");
const doacoes=require("../src/doacoes"),fin=require("../src/financeiro"),snh=require("../src/saque-na-hora"),cofre=require("../src/cofre");

let n=0;
const conta=(velha=true)=>{const id=String(970000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"sg"+n,global_name:"Seg "+n});
  if(velha)store.run("UPDATE user_accounts SET created_at=datetime('now','-60 days') WHERE discord_id=?",id);return id;};
const dep=(id,c,quando="-20 days")=>store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,payment_id,approved_at,created_at) VALUES(?,?,'approved',?,datetime('now',?),datetime('now',?))",id,c,"sg"+(++n),quando,quando);
const cpf=()=>{const b=String(100000000+(++n)*7919).slice(0,9).split("").map(Number);
  for(const t of [10,11]){let s=0;b.forEach((x,i)=>{s+=x*(t-i);});const r=(s*10)%11;b.push(r===10?0:r);}return b.join("");};
const S="739154";
const comSenha=(id,liberada=true)=>{senha.cadastrar(id,{cpf:cpf(),senha:S,repetir:S});if(liberada)store.run("UPDATE account_senha_saque SET criada_em=0 WHERE discord_id=?",id);};
const dia=d=>new Date(Date.now()+d*864e5).toISOString().slice(0,10)+"T12:00";
function camp(dono){
  const o=licensing.createOrder(dono,C.SLUG);licensing.confirmOrderPayment(o.id,"t-"+o.id);
  const f=new URLSearchParams();
  for(const [k,v] of Object.entries({title:"Copa Segura",game:"free-fire",formato:"pontos",modo:"squad4",capacity:"16",rounds:"3",fee:"0",first:"R$ 100",second:"",third:"",mvp:"",
    dia:[dia(3),dia(4)],dia_quedas:["2","1"],resultado:"manual",anticheat:"sem"}))for(const x of [].concat(v))f.append(k,x);
  const id=C.criar(dono,f).tournament.id;C.publicar(dono,id);CP.escolherForma(dono,id,"carteira");return id;
}
const porSaldo=(dono,id,valor,s)=>PC.executar(dono,"saldo",new URLSearchParams({id:String(id),valor,...(s===undefined?{}:{senha:s})}));
const partida=(vencedor,jogs)=>Number(store.run(`INSERT INTO pv_partidas(game_id,origem,criador_id,por_time,valor_cents,codigo,status,vencedor,finalizada_em)
  VALUES('el-rush','sala',?,2,1000,?,'finalizada',?,CURRENT_TIMESTAMP)`,jogs[0].id,"PV-SG"+(++n),vencedor).lastInsertRowid);
const doPV=(id,cents,quando="-1 hours")=>store.run("INSERT INTO pv_premios(partida_id,discord_id,amount_cents,criado_em) VALUES(?,?,?,datetime('now',?))",partida(1,[{id}]),id,cents,quando);

test("1: pôr saldo no prêmio pede a senha de saque, espera as 24 h e respeita o saldo pausado",()=>{
  const dono=conta();dep(dono,10000);const id=camp(dono),tem=()=>referrals.balance(dono).available,antes=tem();
  assert.throws(()=>porSaldo(dono,id,"20",S),/cadastre seu CPF/);
  comSenha(dono,false);assert.throws(()=>porSaldo(dono,id,"20",S),/a partir de/);
  store.run("UPDATE account_senha_saque SET criada_em=0 WHERE discord_id=?",dono);
  assert.throws(()=>porSaldo(dono,id,"20"),/Digite sua senha/);
  assert.throws(()=>porSaldo(dono,id,"20","111119"),/Senha errada/);
  assert.equal(store.row("SELECT erros FROM account_senha_saque WHERE discord_id=?",dono).erros,1,"o erro fica contado");
  const p=partida(1,[{id:dono}]);
  store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado) VALUES(?,?,1)",p,dono);
  store.run("INSERT INTO pv_situacoes(partida_id,aberta_por) VALUES(?,?)",p,dono);
  assert.throws(()=>porSaldo(dono,id,"20",S),/pausado/);
  store.run("UPDATE pv_situacoes SET status='concluida' WHERE partida_id=?",p);
  assert.equal(tem(),antes,"nada saiu até aqui");
  assert.match(porSaldo(dono,id,"20",S),/entrou no caixa/);assert.equal(tem(),antes-2000);
});
test("1: dinheiro recebido de outro jogador ainda na espera não vai para o prêmio",()=>{
  const a=conta(),dono=conta();dep(a,5000);comSenha(a);const id=camp(dono);comSenha(dono);
  doacoes.give(a,dono,"30",{senha:S});
  assert.throws(()=>porSaldo(dono,id,"30",S),/espera/);
  store.run("UPDATE wallet_donations SET created_at=datetime('now','-30 days') WHERE to_id=?",dono);
  assert.match(porSaldo(dono,id,"30",S),/entrou no caixa/);
});
test("2: entrar numa partida e receber de volta não conta como ter jogado",()=>{
  const id=conta();dep(id,5000,"-2 hours");
  const w={discord_id:id,created_at:new Date().toISOString().slice(0,19).replace("T"," ")};
  assert.ok(fin.sacouSemJogar(w));
  const p=partida(1,[{id}]);
  store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,pago_cents,pago_em,devolvido_em) VALUES(?,?,1,1000,datetime('now','-1 hours'),CURRENT_TIMESTAMP)",p,id);
  store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents,status) VALUES(1,1,?,1000,'refunded')",id);
  store.run("INSERT INTO guild_plan_payments(guild_id,discord_id,amount_cents,status) VALUES(1,?,1000,'reversed')",id);
  store.run("INSERT INTO passe_elite(discord_id,temporada,amount_cents,reverted_at) VALUES(?,'t',1000,CURRENT_TIMESTAMP)",id);
  store.run("INSERT INTO wallet_spends(discord_id,amount_cents,order_id,reverted_at) VALUES(?,1000,?,CURRENT_TIMESTAMP)",id,900000+n);
  assert.ok(fin.sacouSemJogar(w),"tudo foi devolvido: continua sem jogar");
  store.run("UPDATE pv_jogadores SET devolvido_em=NULL WHERE partida_id=?",p);
  assert.equal(fin.sacouSemJogar(w),null,"jogou de verdade");
});
test("3: prêmio recente da Partida Valendo não é doado adiante antes da espera",()=>{
  const a=conta(),b=conta();comSenha(a);doPV(a,5000);
  assert.equal(referrals.balance(a).available,5000);
  assert.throws(()=>doacoes.give(a,b,"20",{senha:S}),/Saldo insuficiente/);
  dep(a,2000);doacoes.give(a,b,"20",{senha:S});
  store.run("UPDATE pv_premios SET criado_em=datetime('now','-30 days') WHERE discord_id=?",a);
  doacoes.give(a,b,"20",{senha:S});
});
test("4: aluguel e prêmio de campeonato pagos por conta nova seguram o saque para conferir",()=>{
  const cod=id=>snh.avisos({discord_id:id,created_at:new Date().toISOString().slice(0,19).replace("T"," ")}).map(a=>a.code);
  const nova=conta(false),velha=conta(),x=conta(),y=conta(),z=conta();
  const alug=(de,para)=>store.run("INSERT INTO guild_rent_payments(loan_id,from_id,to_id,role,amount_cents) VALUES(?,?,?,'player',4500)",++n,de,para);
  alug(velha,x);assert.deepEqual(cod(x),[]);alug(nova,x);assert.deepEqual(cod(x),["de-conta-nova"]);
  const premio=(org,para,t)=>{store.run("INSERT INTO camp_dinheiro(tournament_id,kind,from_id,amount_cents) VALUES(?,'fundo',?,8000)",t,org);
    store.run("INSERT INTO camp_dinheiro(tournament_id,kind,to_id,amount_cents) VALUES(?,'premio',?,8000)",t,para);};
  premio(velha,y,880001);assert.deepEqual(cod(y),[]);premio(nova,z,880002);assert.deepEqual(cod(z),["de-conta-nova"]);
});
test("4: inscrição paga por conta nova também segura o prêmio e a sobra",()=>{
  const av=id=>snh.avisos({discord_id:id,created_at:new Date().toISOString().slice(0,19).replace("T"," ")}).filter(a=>a.code==="de-conta-nova").map(a=>a.texto);
  const nova=conta(false),velha=conta(),org=conta(),org2=conta(),g1=conta(),g2=conta();let t=881000;
  const insc=(t,de,st="approved")=>store.run("INSERT INTO squad_payments(room_id,tournament_id,discord_id,amount_cents,status) VALUES(?,?,?,3000,?)",++n+9000,t,de,st);
  const cai=(t,para,kind,c)=>store.run("INSERT INTO camp_dinheiro(tournament_id,kind,to_id,amount_cents) VALUES(?,?,?,?)",t,kind,para,c);
  insc(++t,velha);insc(t,nova,"refunded");insc(t,org);cai(t,org,"sobra",2000);assert.deepEqual(av(org),[],"conta antiga, devolvida e a própria não contam");
  insc(++t,nova);cai(t,org,"sobra",2000);assert.match(av(org)[0],/20,00/,"no máximo o que recebeu");
  insc(++t,nova);cai(t,g1,"premio",5000);assert.match(av(g1)[0],/30,00/);
  // Forma Pix: a inscrição não pagou o prêmio de g2, só a sobra do organizador.
  dep(org2,100);const c2=camp(org2);store.run("UPDATE campeonato_jogador SET pagar_com='pix' WHERE tournament_id=?",c2);
  insc(c2,nova);cai(c2,g2,"premio",5000);cai(c2,org2,"sobra",3000);assert.deepEqual(av(g2),[]);assert.equal(av(org2).length,1);
});
test("5: repetir um Pix incerto confere o risco de novo antes de mandar",async()=>{
  const DONO="1005627760485597236",SC="Cofre-Teste-2026!";
  community.syncDiscordProfile({id:DONO,username:"dono",global_name:"Dono"});cofre.setPassword(DONO,SC,SC);
  const id=conta();dep(id,5000);
  const wid=Number(store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key,status,paying_at) VALUES(?,2000,?,'requested',CURRENT_TIMESTAMP)",id,cpf()).lastInsertRowid);
  let envios=0;const mp={ready:()=>true,payoutState:()=>({state:"incerto"}),sendPayout:async()=>{envios++;return {pid:"p1"};}};
  store.audit("wallet.deposit.reversed",1,id,"");
  await assert.rejects(cofre.retryMercadoPago(DONO,SC,wid,{mp}),/estornado/);assert.equal(envios,0);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='cofre.saque.bloqueado' AND actor=?",DONO));
  store.run("DELETE FROM audit_logs WHERE event='wallet.deposit.reversed'");
  assert.equal((await cofre.retryMercadoPago(DONO,SC,wid,{mp})).pid,"p1");assert.equal(envios,1);
});
