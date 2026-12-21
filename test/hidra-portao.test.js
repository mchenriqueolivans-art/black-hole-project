"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Frente 4 (dono, 2026-12-02): portão da partida — a senha da sala só aparece para o time depois do início e,
// com "Exigir Hidra AC", só para quem está com o Hidra ligado agora.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-portao-")),"p.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const squads=require("../src/squads");
const hidra=require("../src/hidra-ac");
const portao=require("../src/hidra-portao");
const org="5555555555555555405";
const hx=s=>crypto.createHash("sha256").update("portao:"+s).digest("hex");

let n=0;
function player(){
  const id="9600000000000000"+String(10+(++n)).padStart(3,"0");
  community.syncDiscordProfile({id,username:"P"+n,global_name:"P"+n,avatar:null});
  return id;
}
function connect(id,now=Date.now()){
  const {code}=hidra.createPairCode(id,now);
  const {token}=hidra.pair({code,hwid:{machine:hx("m"+id),board:hx("b"+id),disk:hx("d"+id)},device_name:"PC",app_version:"1.0.0"},{now});
  const dev=()=>hidra.authDevice("Bearer "+token);
  hidra.heartbeat(dev(),{seq:1,boot_id:"boot-portao-"+id.slice(-4),state:"protegido",app_version:"1.0.0"},{now});
  return dev;
}
function cup(){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:org,title:"Copa Portão "+(++n),startsAt:"2099-12-20T20:00",
    mode:"solo",teamSize:1,capacity:8,feeCents:0,rounds:3});
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  return t;
}
function team(t){
  const cap=player();
  community.createGuild(cap,"Guilda "+cap.slice(-5),"G"+cap.slice(-3),"","free-fire");
  const r=squads.createRoom(cap,t.id,"Time "+cap.slice(-4));
  squads.setPrize(cap,r.id,"equal");
  squads.confirmFree(cap,r.id);
  return {cap,r};
}

test("portão: sem PC → desligado → pronto → banido",()=>{
  const id=player();
  assert.equal(portao.gate(id).reason,"sem-pc");
  const T=Date.now();
  connect(id,T);
  assert.equal(portao.gate(id,{now:T+1000}).ok,true);
  assert.equal(portao.gate(id,{now:T+10*60000}).reason,"desligado","sem sinal há 10 min = Hidra fechado");
  hidra.ban(org,id,"Cheat confirmado");
  assert.equal(portao.gate(id,{now:T+1000}).reason,"banido");
});

test("senha da sala: só depois do início, e só para o time",()=>{
  const t=cup();
  store.setRoomAccess(t.id,{password:"sala 4821 · senha bh77",requireHidra:false},org);
  const {cap,r}=team(t);
  let v=squads.view(cap,r.id);
  assert.equal(v.lobby.started,false);
  assert.equal(v.lobby.password,undefined,"antes do início a senha não sai do servidor");
  store.updateStatus(t.id,"closed",org);
  v=squads.view(cap,r.id);
  assert.equal(v.lobby.password,"sala 4821 · senha bh77");
  // ADM olhando a sala de fora não recebe a senha pela sala (ele já a tem no painel).
  const admin=squads.view(org,r.id,{isAdmin:true});
  assert.equal(admin.lobby,null);
  // API pública de campeonatos usa lista fechada de campos: a senha não está nela.
  const api=fs.readFileSync(path.join(__dirname,"../src/routes/api.js"),"utf8");
  assert.doesNotMatch(api,/room_password/);
});

test("Exigir Hidra AC: senha travada sem o Hidra ligado e liberada quando ele liga",()=>{
  const t=cup();
  store.setRoomAccess(t.id,{password:"BH-9090",requireHidra:true},org);
  const {cap,r}=team(t);
  store.updateStatus(t.id,"closed",org);
  let v=squads.view(cap,r.id);
  assert.equal(v.lobby.required,true);
  assert.equal(v.lobby.gate.ok,false);
  assert.equal(v.lobby.gate.reason,"sem-pc");
  assert.equal(v.lobby.password,undefined);
  connect(cap);
  v=squads.view(cap,r.id);
  assert.equal(v.lobby.gate.ok,true);
  assert.equal(v.lobby.password,"BH-9090");
});

test("painel: salvar a sala grava, audita e trava depois de finalizado",()=>{
  const t=cup();
  const saved=store.setRoomAccess(t.id,{password:"  abc\u0007123  ",requireHidra:true},org);
  assert.equal(saved.room_password,"abc123");
  assert.equal(Number(saved.require_hidra),1);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='tournament.room_access' AND entity_id=?",String(t.id))||
    store.row("SELECT 1 x FROM audit_logs WHERE event='tournament.room_access' AND entity_id=?",t.id));
  store.run("INSERT INTO official_tournaments(tournament_id,published_by) VALUES(?,?)",t.id,org);
  assert.throws(()=>store.setRoomAccess(t.id,{password:"x"},org),/finalizado/);
});
