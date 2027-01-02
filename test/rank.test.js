"use strict";
// Rank por partidas (dono, 30 Dez 2026): até o Prata só sobe; depois +30 / -30.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-rank-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
const store=require("../src/store");
require("../src/community");
const rank=require("../src/rank"),referrals=require("../src/referrals");
const V={venceu:true},D={venceu:false},F={venceu:false,falta:true},r=(x,n)=>Array(n).fill(x);
const nome=(...l)=>rank.calcula(l.flat()).name;

test("até o Prata só sobe, mesmo perdendo: 1 Ferro, 2 Bronze, 4 Prata",()=>{
  assert.equal(nome(),"Sem classificação");assert.equal(nome(D),"Ferro");assert.equal(nome(D,D),"Bronze");
  assert.equal(nome(r(D,3)),"Bronze");assert.equal(nome(r(D,4)),"Prata");assert.equal(nome(r(V,4)),"Prata");
});
test("do Prata em diante: 3 vitórias Esmeralda, +5 Diamante, +5 Vazio, +10 Antimatéria",()=>{
  const p=n=>nome(r(D,4),r(V,n));
  assert.deepEqual([2,3,7,8,12,13,22,23,40].map(p),["Prata","Esmeralda","Esmeralda","Diamante","Diamante","Vazio","Vazio","Antimatéria","Antimatéria"]);
});
test("derrota tira 30, pode cair de rank e nunca passa do Prata para baixo",()=>{
  const c=(...l)=>rank.calcula([...r(D,4),...l.flat()]);
  assert.equal(c(V,D).pontos,0);assert.equal(c(r(V,3),D).name,"Prata");assert.equal(c(r(V,3),D).pontos,60);
  assert.equal(c(r(D,9)).name,"Prata");assert.equal(c(r(D,9)).pontos,0);assert.equal(c(r(D,9),V).pontos,30);
  assert.deepEqual([c(V).pct,c(V).texto,c(V).next],[33,"30 de 90 pontos","Esmeralda"]);
  // A barra acompanha o texto: acabou de chegar no Esmeralda, 90 de 240.
  assert.deepEqual([c(r(V,3)).pct,c(r(V,3)).texto],[37,"90 de 240 pontos"]);
  assert.equal(c(r(V,23)).next,null);assert.equal(c(r(V,23)).texto,"690 pontos");
});
test("faltar no Diário não sobe até o Prata e depois é derrota",()=>{
  assert.equal(nome(r(F,6)),"Sem classificação");assert.equal(rank.calcula([...r(D,4),V,F]).pontos,0);
});
test("soma Diário, Partida Valendo, quedas homologadas e mata-mata; em aberto e cancelada não contam",()=>{
  const id="940000000000000001",ins=(sql,...a)=>Number(store.run(sql,...a).lastInsertRowid);
  const sq=ins("INSERT INTO di_squads(game_id,nome,capitao_id) VALUES('el-rush','T',?)",id);
  const diario=(n,status,sala,venceu)=>{
    const p=ins("INSERT INTO di_partidas(game_id,dia,numero,status,finalizada_em) VALUES('el-rush','2026-12-01',?,?,?)",n,status,"2026-12-01 1"+n+":00:00");
    const i=ins("INSERT INTO di_inscricoes(partida_id,squad_id,nome,na_sala_em) VALUES(?,?,'T',?)",p,sq,sala?"2026-12-01":null);
    ins("INSERT INTO di_jogadores(inscricao_id,discord_id) VALUES(?,?)",i,id);if(venceu)store.run("UPDATE di_partidas SET vencedor_id=? WHERE id=?",i,p);};
  diario(1,"finalizada",true,false);diario(2,"finalizada",false,false);diario(3,"aberta",true,false);diario(4,"cancelada",true,false);
  assert.equal(rank.de(id).name,"Ferro");
  const pv=(cod,status,lado)=>{const p=ins("INSERT INTO pv_partidas(game_id,origem,por_time,valor_cents,codigo,status,vencedor,finalizada_em) VALUES('el-rush','sala',1,500,?,?,1,'2026-12-02 10:00:00')",cod,status);
    ins("INSERT INTO pv_jogadores(partida_id,discord_id,lado) VALUES(?,?,?)",p,id,lado);};
  assert.equal(rank.calcula([...r(D,4),...rank.partidas(id)]).pontos,0,"derrota no Diário tira pontos como nas outras");
  pv("A","finalizada",2);pv("B","cancelada",1);
  assert.equal(rank.de(id).name,"Bronze");
  const a=ins("INSERT INTO tournament_archive(tournament_id,title,starts_at,finished_at,rounds) VALUES(77,'C','2026-12-03','2026-12-03T10:00:00Z',3)");
  ins("INSERT INTO tournament_archive_teams(archive_id,position,team_name,wins,rounds_played) VALUES(?,1,'T',1,3)",a);
  ins("INSERT INTO tournament_archive_players(archive_id,position,discord_id,game_name,team_name,team_position) VALUES(?,1,?,'p','T',1)",a,id);
  assert.deepEqual([rank.de(id).name,rank.de(id).pontos],["Prata",30]);
  const t=store.createTournament({guildId:"1",gameId:"valorant",ownerId:id,title:"Mata",startsAt:"2027-01-20T20:00",mode:"squad",teamSize:1,capacity:16,feeCents:0,rounds:1});
  const reg=n=>ins("INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status) VALUES(?,?,?,?,'confirmed')",t.id,id+n,"c","M"+n),x=reg(1),y=reg(2);
  ins("INSERT INTO players(registration_id,game_name,discord_id) VALUES(?,?,?)",x,"p",id);
  store.run("INSERT INTO bracket_matches(tournament_id,round,slot,a_reg,b_reg,winner_reg,decided_at) VALUES(?,1,0,?,?,?,'2026-12-04 10:00:00')",t.id,x,y,x);
  store.run("INSERT INTO bracket_matches(tournament_id,round,slot,a_reg,winner_reg,decided_at) VALUES(?,2,0,?,?,'2026-12-04 11:00:00')",t.id,x,x);
  assert.equal(rank.de(id).pontos,60,"venceu o jogo da chave; passar direto não conta");
  // Bônus de convite por elo (dono, 2 Jan 2027, src/convite.js): chegar no elo jogando de graça não paga nada; só o lucro paga.
  const quemConvidou="940000000000000002",community=require("../src/community"),convite=require("../src/convite");
  for(const x of [id,quemConvidou])community.syncDiscordProfile({id:x,username:"u"+x.slice(-3)});
  store.run("UPDATE user_accounts SET referred_by=? WHERE discord_id=?",quemConvidou,id);
  const conv=convite.estado(id);
  assert.deepEqual([conv.prox.key,conv.noElo],["prata",true],"já está no elo do primeiro bônus");
  assert.equal(referrals.syncPlayer(id),0,"rank sozinho não libera bônus de convite");
  assert.equal(store.row("SELECT COUNT(*) n FROM referral_rewards WHERE source_discord_id=?",id).n,0);
});
test("vitória no Diário vale os mesmos 30 pontos, e os 8 ícones existem",()=>{
  const id="940000000000000099",ins=(sql,...a)=>Number(store.run(sql,...a).lastInsertRowid);
  const sq=ins("INSERT INTO di_squads(game_id,nome,capitao_id) VALUES('el-rush','W',?)",id);
  for(let n=1;n<=7;n++){
    const p=ins("INSERT INTO di_partidas(game_id,dia,numero,status,finalizada_em) VALUES('el-rush','2026-12-05',?,'finalizada',?)",n,"2026-12-05 1"+n+":00:00");
    const i=ins("INSERT INTO di_inscricoes(partida_id,squad_id,nome,na_sala_em) VALUES(?,?,'W','x')",p,sq);
    ins("INSERT INTO di_jogadores(inscricao_id,discord_id) VALUES(?,?)",i,id);store.run("UPDATE di_partidas SET vencedor_id=? WHERE id=?",i,p);
  }
  assert.deepEqual([rank.de(id).name,rank.de(id).pontos],["Esmeralda",90]);
  for(const x of rank.RANKS)assert.ok(fs.existsSync(path.join(__dirname,"..","web","images",`rank-${x.key}.webp`)),x.key);
});
test("Diário: 2º e 3º lugar não perdem pontos; do 4º em diante perde; até o Prata conta como partida",()=>{
  const di=require("../src/diario"),ins=(sql,...a)=>Number(store.run(sql,...a).lastInsertRowid),q=n=>"95000000000000000"+n;
  const T={venceu:false,top3:true};
  assert.equal(nome(r(T,4)),"Prata");assert.equal(rank.calcula([...r(D,4),V,T,T]).pontos,30);assert.equal(rank.calcula([...r(D,4),V,T,D]).pontos,0);
  const antes=di.relogio.agora;di.relogio.agora=()=>Date.UTC(2026,11,6,22);
  try{
    const sq=[1,2,3,4].map(n=>ins("INSERT INTO di_squads(game_id,nome,capitao_id) VALUES('el-rush',?,?)","S"+n,q(n)));
    // O 2º lugar (k=1) nem confirmou a sala.
    const joga=(num,podio)=>{
      const p=ins("INSERT INTO di_partidas(game_id,dia,numero) VALUES('el-rush','2026-12-06',?)",num);
      const is=sq.map((s,k)=>{const i=ins("INSERT INTO di_inscricoes(partida_id,squad_id,nome,na_sala_em) VALUES(?,?,?,?)",p,s,"S"+(k+1),k===1?null:"x");ins("INSERT INTO di_jogadores(inscricao_id,discord_id) VALUES(?,?)",i,q(k+1));return i;});
      return {p,is,lanca:()=>di.lancarVencedor("med",p,is[podio[0]],{segundo:is[podio[1]],terceiro:is[podio[2]]})};
    };
    const a=joga(1,[0,1,2]);
    assert.throws(()=>di.lancarVencedor("med",a.p,a.is[0],{segundo:a.is[0]}),/dois lugares/);
    assert.throws(()=>di.lancarVencedor("med",a.p,a.is[0],{segundo:a.is[1],terceiro:a.is[1]}),/dois lugares/);
    assert.throws(()=>di.lancarVencedor("med",a.p,a.is[0],{segundo:999999}),/2º lugar/);
    assert.throws(()=>di.lancarVencedor("med",a.p,a.is[0],{terceiro:a.is[2]}),/2º lugar antes/);
    assert.equal(di.partida(a.p).status,"aberta","erro não encerra a partida nem paga");
    a.lanca();assert.deepEqual([di.partida(a.p).segundo_id,di.partida(a.p).terceiro_id],[a.is[1],a.is[2]]);
    assert.equal(store.row("SELECT COUNT(*) n FROM di_premios WHERE partida_id=?",a.p).n,1,"só o campeão recebe");
    assert.deepEqual([1,2,3,4].map(n=>rank.calcula([...r(D,4),V,V,...rank.partidas(q(n))]).pontos),[90,60,60,30]);
    assert.equal(rank.de(q(2)).name,"Ferro","2º lugar jogou, mesmo sem confirmar a sala");
  }finally{di.relogio.agora=antes;}
});
