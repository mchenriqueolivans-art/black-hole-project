"use strict";
// Revisão (2026-12-06): os controles de direção (U+202A-202E, U+2066-2069, U+200E, U+200F e U+061C) saem do
// que é gravado: mensagem do chat, nome e TAG de guilda e nome de time. Com U+202E, "moc.eplog" aparece na
// tela como "golpe.com". U+200C/U+200D e os seletores de variante ficam: fazem parte de emoji composto.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-direcao-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const social=require("../src/social");
const squads=require("../src/squads");
const {semDirecao}=require("../src/security");
test.after(()=>store.db.close());

const DIRECAO=["\u202a","\u202b","\u202c","\u202d","\u202e","\u2066","\u2067","\u2068","\u2069",
  "\u200e","\u200f","\u061c"];
// Coração em chamas (ZWJ + seletor) e texto com ZWNJ: ficam inteiros.
const EMOJI="boa \u2764\ufe0f\u200d\ud83d\udd25 \ud83c\udff3\ufe0f\u200d\ud83c\udf08 a\u200cb";
let n=0;
const user=()=>{const id=String(8710000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"dir"+n,global_name:"Dir "+n});return id;};
function cup(){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa Direcao "+(++n),
    startsAt:"2027-12-05T20:00",mode:"squad",teamSize:4,capacity:12,feeCents:500,rounds:3,first:"R$ 48,00"});
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  return store.tournament(t.id);
}

test("semDirecao tira só os controles de direção; ZWJ, ZWNJ e seletores ficam",()=>{
  for(const c of DIRECAO)assert.equal(semDirecao("a"+c+"b"),"ab",JSON.stringify(c));
  assert.equal(semDirecao(EMOJI),EMOJI);
  assert.equal(semDirecao(null),"");
});

test("chat: a mensagem é gravada sem controles de direção e o emoji composto fica inteiro",()=>{
  const [a,b]=[user(),user()];
  social.requestFriend(a,null,b);social.answerFriend(b,null,a,true);
  const T0=Date.UTC(2027,0,11,12,0,0);
  const body=id=>store.row("SELECT body FROM chat_messages WHERE id=?",id).body;
  const sent=social.send(a,null,b,"bora \u202bjogar\u202c \u2067agora\u2069 \u200eok\u200f\u061c",T0);
  assert.equal(body(sent.id),"bora jogar agora ok");
  assert.equal(body(social.send(a,null,b,EMOJI,T0+1000).id),EMOJI);
  // Só controles de direção: não sobra mensagem.
  assert.throws(()=>social.send(a,null,b,"\u202e\u202c\u2066\u2069",T0+2000),/Escreva uma mensagem/);
  // Texto invertido: o U+202E sai do que é gravado, então "moc.eplog" nunca aparece na tela como "golpe.com".
  assert.equal(body(social.send(a,null,b,"acesse \u202emoc.eplog\u202c agora",T0+3000).id),"acesse moc.eplog agora");
  // Endereço com controle de direção no meio continua barrado.
  assert.throws(()=>social.send(a,null,b,"golpe\u2066.com\u2069",T0+4000),/só aceita links/);
});

test("guilda: nome e TAG gravados sem controles de direção, ao criar e ao editar",()=>{
  const owner=user();
  const g=community.createGuild(owner,"\u202eLobos\u202c \u200fBR","\u2066LB\u2069","","free-fire").guild;
  const row=()=>store.row("SELECT name,tag FROM esports_guilds WHERE id=?",g.id);
  assert.deepEqual({...row()},{name:"Lobos BR",tag:"LB"});
  community.editGuild(g.id,owner,{name:"\u202dLobos.BR\u202c\u061c",tag:"\u200eLBR\u200f",description:"",gameId:"free-fire"});
  assert.deepEqual({...row()},{name:"Lobos.BR",tag:"LBR"});
  // Nome com link continua aceito (o filtro de links é só do chat): "Lobos.BR", "Furia.TV", "Time de joao.dev".
  const outro=user();
  assert.equal(community.createGuild(outro,"Furia.TV","FTV","","free-fire").guild.name,"Furia.TV");
});

test("time: nome gravado sem controles de direção, ao criar a sala e ao renomear",()=>{
  const cap=user();
  community.createGuild(cap,"Guilda Direcao","GDIR","","free-fire");
  const t=cup();
  const r=squads.createRoom(cap,t.id,"\u202eTime \u2067Dir\u2069");
  assert.equal(store.row("SELECT name FROM squad_rooms WHERE id=?",r.id).name,"Time Dir");
  assert.equal(squads.rename(cap,r.id,"\u202dNovo\u202c \u200eNome\u061c").name,"Novo Nome");
  assert.equal(store.row("SELECT name FROM squad_rooms WHERE id=?",r.id).name,"Novo Nome");
  // Nome comum com ponto continua aceito.
  assert.equal(squads.rename(cap,r.id,"Time de joao.dev").name,"Time de joao.dev");
});

test("apelido, nome do Discord, descrição de guilda e pedido de entrada: gravados sem controles de direção",()=>{
  const profiles=require("../src/profiles");
  const id=user();
  profiles.saveProfile(id,"free-fire",{nickname:"\u202emoc.xip-ahnag\u202c",ingameId:"123456"});
  assert.equal(profiles.profile(id,"free-fire").nickname,"moc.xip-ahnag");
  const d=String(8710000000000000900n);
  community.syncDiscordProfile({id:d,username:"dirnome",global_name:"\u202eRei\u2069 do \u200fFF"});
  assert.equal(community.account(d).display_name,"Rei do FF");
  const owner=user();
  const g=community.createGuild(owner,"Guilda Descr","GDSC","\u202eDescricao\u202c","free-fire").guild;
  const desc=()=>store.row("SELECT description FROM esports_guilds WHERE id=?",g.id).description;
  assert.equal(desc(),"Descricao");
  community.editGuild(g.id,owner,{name:"Guilda Descr",tag:"GDSC",description:"Nova \u2066desc\u2069",gameId:"free-fire"});
  assert.equal(desc(),"Nova desc");
  const quem=user();
  community.requestJoin(quem,g.id,{nickname:"\u202eAna\u202c",playRole:"\u200eSuporte",schedule:"\u2067noite\u2069",message:"oi \u202etime\u202c"});
  const r=store.row("SELECT nickname,play_role,schedule,message FROM esports_guild_join_requests WHERE guild_id=? AND discord_id=?",g.id,quem);
  assert.deepEqual({...r},{nickname:"Ana",play_role:"Suporte",schedule:"noite",message:"oi time"});
  // Emoji composto no apelido continua inteiro.
  profiles.saveProfile(id,"free-fire",{nickname:"Rei \u2764\ufe0f\u200d\ud83d\udd25",ingameId:"123456"});
  assert.equal(profiles.profile(id,"free-fire").nickname,"Rei \u2764\ufe0f\u200d\ud83d\udd25");
});

test("chat: nome gravado antes da limpeza aparece sem controles de direção",()=>{
  const id=user();
  const username=community.account(id).username;
  store.run("UPDATE user_accounts SET display_name=? WHERE discord_id=?","\u202emoc.eplog",id);
  assert.equal(social.displayName(id,null),"moc.eplog");
  store.run("UPDATE user_accounts SET display_name=? WHERE discord_id=?","\u202e\u202c",id);
  assert.equal(social.displayName(id,null),username);
  store.run("INSERT INTO player_profiles(discord_id,game_id,nickname) VALUES(?,?,?)",id,"valorant","\u202eapelido\u202c");
  assert.equal(social.displayName(id,"valorant"),"apelido");
});

test("busca acha pelo nome colado com marca de direção (o nome é gravado sem ela)",()=>{
  const profiles=require("../src/profiles");
  const dono=user(),quem=user();
  profiles.saveProfile(dono,"free-fire",{nickname:"\u200fAli\u200f FF",ingameId:"777"});
  assert.equal(profiles.profile(dono,"free-fire").nickname,"Ali FF");
  assert.equal(social.searchPlayers(quem,null,"\u200fAli\u200f FF").length,1);
  assert.equal(social.requestFriend(quem,null,"\u200fAli\u200f FF").status,"sent");
  const d=String(8710000000000000901n);
  community.syncDiscordProfile({id:d,username:"yusufdir",global_name:"\u200fYusuf\u200f"});
  assert.ok(community.searchAccounts("\u200fYusuf\u200f").some(a=>a.discord_id===d));
  const lider=user();
  const g=community.createGuild(lider,"\u200fLobos\u200f Dir","LDIR","","free-fire").guild;
  assert.ok(community.guildsByGame("free-fire",{search:"\u200fLobos\u200f Dir"}).some(x=>x.id===g.id));
});

test("chat: mensagem gravada antes da limpeza é lida sem controles de direção",()=>{
  const [a,b]=[user(),user()];
  social.requestFriend(a,null,b);social.answerFriend(b,null,a,true);
  const sent=social.send(a,null,b,"premio aqui",Date.UTC(2027,0,12,12,0,0));
  store.run("UPDATE chat_messages SET body=?,created_at=? WHERE id=?","premio: \u202emoc.eplog",Date.now(),sent.id);
  const lida=social.messages(b,null,a).find(m=>m.id===sent.id);
  assert.equal(lida.body,"premio: moc.eplog");
});
