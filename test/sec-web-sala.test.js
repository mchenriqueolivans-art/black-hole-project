"use strict";
// Auditoria (2026-12-06): código da sala com 8 caracteres (os antigos de 4 continuam valendo) e
// limite de tentativas ERRADAS de código por conta e por IP, contra força bruta.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-sala-"));
process.env.DB_PATH=path.join(temp,"sala.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.RATE_LIMIT_WRITE_PER_MINUTE="1000";

const {config}=require("../src/config");
const community=require("../src/community");
const store=require("../src/store");
const squads=require("../src/squads");
const {createHttp}=require("../src/http");

let n=0;
function user(){const id="84000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"s"+n,global_name:"Jogador "+n});return id;}
function cup(){
  const t=store.createTournament({guildId:config.guildId,gameId:"free-fire",ownerId:"1",title:"Copa "+(++n),startsAt:"2027-02-05T20:00",
    mode:"squad",teamSize:2,capacity:8,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open","1");
  return store.tournament(t.id);
}
let server,base;
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(async()=>{
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});
function session(id){
  const s=community.newSession(id,false);
  return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};
}
const join=(who,codigo)=>fetch(base+"/api/salas/entrar",{method:"POST",
  headers:{Cookie:who.cookie,"X-CSRF-Token":who.csrf,"Content-Type":"application/json"},
  body:JSON.stringify({codigo})});

test("sala nova tem código de 8 caracteres; código antigo de 4 continua entrando",()=>{
  const t=cup(),cap=user(),mate=user(),old=user(),oldMate=user();
  const r=squads.createRoom(cap,t.id,"Nova");
  const code=squads.room(r.id).code;
  assert.match(code,/^BH-[A-HJ-NP-Z2-9]{8}$/);
  // Com e sem o "BH-", minúsculo e com espaço: a mesma sala.
  assert.equal(squads.joinByCode(mate,code.slice(3).toLowerCase()).id,r.id);
  const legacy=squads.createRoom(old,cup().id,"Antiga");
  store.run("UPDATE squad_rooms SET code='BH-AB2C' WHERE id=?",legacy.id);
  assert.equal(squads.joinByCode(oldMate,"bh-ab2c").id,legacy.id,"código antigo de 4 ainda vale");
});

test("recusa com o código CERTO (já está em outra sala) não conta no limite de tentativas",async()=>{
  const t=cup(),cap=user(),me=user();
  const alvo=squads.createRoom(cap,t.id,"Alvo certo");
  squads.createRoom(me,t.id,"Minha sala");
  const who=session(me);
  for(let i=0;i<12;i++){
    const r=await join(who,squads.room(alvo.id).code);
    assert.equal(r.status,400,"tentativa "+i);
    assert.match((await r.json()).message,/já está em uma sala ou equipe deste campeonato/);
  }
});

test("tentativas erradas de código têm limite por conta",async()=>{
  const who=session(user());
  for(let i=0;i<10;i++){
    const r=await join(who,"BH-ZZZZZZZ"+"ABCDEFGHJK"[i]);
    assert.equal(r.status,400,"tentativa "+i);
  }
  const blocked=await join(who,"BH-ZZZZZZZZ");
  assert.equal(blocked.status,429,"11ª tentativa errada é recusada");
  assert.match((await blocked.json()).message,/Muitas tentativas de código erradas/);
  // Mesmo com o código certo, espera a janela passar.
  const t=cup(),cap=user();
  const r=squads.createRoom(cap,t.id,"Alvo");
  assert.equal((await join(who,squads.room(r.id).code)).status,429);
  // Outra conta (no mesmo IP) ainda entra com o código certo.
  const other=session(user());
  const ok=await join(other,squads.room(r.id).code);
  assert.equal(ok.status,200);
  assert.equal((await ok.json()).room_id,r.id);
});

test("tentativas erradas de código têm limite por IP, somando contas",async()=>{
  // O teste roda tudo do mesmo IP (127.0.0.1): já houve 10 erros acima; mais 20 contas novas, 1 erro cada.
  for(let i=0;i<20;i++){
    const r=await join(session(user()),"BH-YYYYYYYY");
    assert.equal(r.status,400,"conta "+i);
  }
  const fresh=session(user());
  assert.equal((await join(fresh,"BH-YYYYYYYY")).status,429,"o IP passou de 30 erros em 15 min");
});

test("campos do código aceitam o formato novo",()=>{
  const game=fs.readFileSync(path.join(__dirname,"..","web","components","game.js"),"utf8");
  const squad=fs.readFileSync(path.join(__dirname,"..","web","components","squad.js"),"utf8");
  assert.match(game,/id="gt-code" name="codigo" maxlength="11"/);
  assert.match(squad,/id="sn-codigo" name="codigo" maxlength="11"/);
});
