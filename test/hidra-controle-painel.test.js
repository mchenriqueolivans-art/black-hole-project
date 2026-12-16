"use strict";
// Hidra Controle (dono, 16 Dez 2026): painel do responsável pelo campeonato (cargo ou assinatura), códigos por jogador
// e banimento só do campeonato.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-hctl-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const squads=require("../src/squads");
const P=require("../src/hidra-painel");
const view=require("../web/components/hidra-painel");

const DONO="960000000000000001",OUTRO="960000000000000002",STAFF="960000000000000003";
const J1="960000000000000011",J2="960000000000000012",FORA="960000000000000099";
for(const [id,n] of [[DONO,"Dono"],[OUTRO,"Outro"],[STAFF,"Staff"],[J1,"Jogador <b>Um</b>"],[J2,"Jogador Dois"],[FORA,"Fora"]])
  community.syncDiscordProfile({id,username:"u"+id.slice(-3),global_name:n});
P._teste.cargo(async id=>id===STAFF);

function cup(owner,title){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:owner,title,startsAt:"2026-01-05T20:00",
    mode:"duo",teamSize:2,capacity:8,feeCents:0,rounds:3});
  store.run("UPDATE tournaments SET status='closed' WHERE id=?",t.id); // campeonato já começou
  return store.tournament(t.id);
}
function team(tid,name,ids){
  const r=store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code,status) VALUES(?,?,?,?,'confirmed')",tid,ids[0],name,"C"+tid+name.replace(/\W/g,"")).lastInsertRowid;
  ids.forEach((id,i)=>store.run("INSERT INTO squad_members(room_id,discord_id,slot) VALUES(?,?,?)",r,id,i+1));
  return Number(r);
}
const pagar=(id,quando)=>{
  const p=store.row("SELECT id,price_cents FROM products WHERE slug=?",P.SLUG);
  store.run("INSERT INTO orders(product_id,discord_id,status,price_cents,paid_at) VALUES(?,?,'paid',?,?)",p.id,id,p.price_cents,quando);
};

const T1=cup(DONO,"Copa do Dono"),T2=cup(OUTRO,"Copa do Outro");
const SALA=team(T1.id,"Time A",[J1,J2]);
team(T2.id,"Time B",[FORA]);

test("produto da assinatura existe (semanal, R$ 34,10) e o preço está cadastrado",()=>{
  const p=store.row("SELECT * FROM products WHERE slug=?",P.SLUG);
  assert.ok(p&&p.active===1&&p.price_cents===3410);
});

test("sem cargo nem assinatura: sem acesso; assinatura em dia: só os campeonatos dele; cargo: todos",async()=>{
  assert.equal((await P.acesso(DONO)).ok,false);
  pagar(DONO,new Date(Date.now()-5*86400000).toISOString().slice(0,19).replace("T"," "));
  const acc=await P.acesso(DONO);
  assert.equal(acc.ok,true);assert.equal(acc.staff,false);
  assert.ok(acc.ate>Date.now()+1*86400000&&acc.ate<Date.now()+3*86400000,"7 dias a partir do pagamento");
  assert.deepEqual(P.campeonatos(acc,DONO).map(t=>t.id),[T1.id]);
  assert.throws(()=>P.campeonato(acc,DONO,T2.id),/não é seu/);
  const st=await P.acesso(STAFF);
  assert.equal(st.staff,true);
  assert.ok(P.campeonatos(st,STAFF).some(t=>t.id===T2.id));
});

test("assinatura vencida não entra; dois pagamentos somam 14 dias",async()=>{
  pagar(OUTRO,"2020-01-01 10:00:00");
  assert.equal((await P.acesso(OUTRO)).ok,false);
  const now=Date.now(),hoje=new Date(now).toISOString().slice(0,19).replace("T"," ");
  pagar(OUTRO,hoje);pagar(OUTRO,hoje);
  const a=await P.acesso(OUTRO);
  assert.ok(a.ate>now+13*86400000,"14 dias encadeados");
});

test("lista do campeonato: jogadores da sala com time e código; nome não vira HTML na tela",async()=>{
  const lista=P.jogadores(T1.id);
  assert.deepEqual(lista.map(p=>p.discord_id).sort(),[J1,J2]);
  assert.ok(lista.every(p=>p.time==="Time A"&&p.codigo==="nao-pegou"&&p.liberado));
  const acc=await P.acesso(DONO);
  const html=view.painelPage({csrf:"a".repeat(64),userId:DONO},{acc,cups:[T1],t:store.row("SELECT * FROM tournaments WHERE id=?",T1.id),tab:"jogadores",jogadores:lista,resumo:null});
  assert.ok(html.includes("Jogador &lt;b&gt;Um&lt;/b&gt;"));
  assert.ok(!html.includes("<b>Um</b>"));
});

test("liberação manual: sem liberar o jogador não pega o código; liberado pega; quem não é do campeonato não entra",()=>{
  P.modoManual(DONO,T1,true);
  assert.throws(()=>squads.hidraCode(J1,SALA),/ainda não liberou/);
  P.liberar(DONO,T1,J1);
  const r=squads.hidraCode(J1,SALA);
  assert.match(r.code,/\w/);
  assert.equal(P.jogadores(T1.id).find(p=>p.discord_id===J1).codigo,"pegou");
  assert.throws(()=>P.liberar(DONO,T1,FORA),/não está neste campeonato/);
  P.bloquear(DONO,T1,J1);
  assert.throws(()=>squads.hidraCode(J1,SALA),/ainda não liberou/);
  assert.equal(P.liberarTodos(DONO,T1),2);
  assert.ok(squads.hidraCode(J2,SALA).code);
  P.modoManual(DONO,T1,false);
});

test("banir do campeonato: precisa de motivo, invalida o código e barra só neste campeonato; tirar o banimento volta",()=>{
  assert.throws(()=>P.banir(DONO,T1,J1,"x"),/motivo/);
  squads.hidraCode(J1,SALA);
  P.banir(DONO,T1,J1,"programa proibido");
  assert.throws(()=>squads.hidraCode(J1,SALA),/banido deste campeonato/);
  assert.throws(()=>P.banir(DONO,T1,J1,"de novo"),/já está banido/);
  assert.equal(require("../src/hidra-ac").activeBan({discordId:J1}),null,"não vira banimento geral do Hidra");
  const p=P.jogadores(T1.id).find(x=>x.discord_id===J1);
  assert.equal(p.banido,true);assert.equal(p.motivo,"programa proibido");
  P.desbanir(DONO,T1,J1);
  assert.ok(squads.hidraCode(J1,SALA).code);
  assert.throws(()=>P.desbanir(DONO,T1,J1),/não está banido/);
});

test("resumo ao vivo conta jogadores sem o anti-cheat",()=>{
  const r=P.resumo(T1.id);
  assert.equal(r.jogadores,2);assert.equal(r.faltando,2);assert.equal(r.aoVivo,0);assert.equal(r.alertas,0);
});

test("tela sem acesso oferece a assinatura com o preço do cadastro",()=>{
  const product=store.row("SELECT * FROM products WHERE slug=?",P.SLUG);
  const html=view.semAcessoPage({csrf:"a".repeat(64)},{product});
  assert.ok(html.includes("/loja/checkout?plano="+P.SLUG));
  assert.ok(html.includes("Assinar Hidra Controle"));
});

test("assinatura vencida: a liberação manual e o banimento do painel deixam de travar os jogadores",()=>{
  const T3=cup(FORA,"Copa Vencida");
  const sala=team(T3.id,"Time C",[J2]);
  pagar(FORA,"2020-01-01 10:00:00");
  P.modoManual(FORA,T3,true);
  P.banir(FORA,T3,J2,"teste de banimento");
  assert.ok(squads.hidraCode(J2,sala).code,"dono sem acesso: o código sai normal");
});
