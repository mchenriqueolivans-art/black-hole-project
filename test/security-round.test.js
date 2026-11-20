"use strict";
// Rodada de segurança (2026-11-20): cookie malformado não derruba o site e a
// classificação não sai pela API para quem não está inscrito.
const test=require("node:test");
const assert=require("node:assert/strict");
const os=require("node:os"),path=require("node:path"),fs=require("node:fs");

const dir=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-"));
process.env.DB_PATH=path.join(dir,"sec.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";

const {cookies}=require("../src/http-kit");

test("cookies(): valor mal codificado é ignorado em vez de lançar",()=>{
  for(const raw of ["winnerscup_session=%","winnerscup_session=%E0%A4%A","a=1; b=%ZZ; c=ok","=;;=%ZZ","__proto__=x; a=1",""]){
    assert.doesNotThrow(()=>cookies({headers:{cookie:raw}}),raw);
  }
  const parsed=cookies({headers:{cookie:"a=1; b=%ZZ; c=ol%C3%A1"}});
  assert.equal(parsed.a,"1");
  assert.equal(parsed.b,undefined);
  assert.equal(parsed.c,"olá");
  assert.equal(cookies({headers:{cookie:"__proto__=x"}}).polluted,undefined);
  assert.equal(({}).x,undefined);
});

test("site responde normalmente a cookie malformado e esconde a classificação de quem não está inscrito",async()=>{
  const server=require("../src/http").createHttp();
  const community=require("../src/community");
  const store=require("../src/store");
  const {config}=require("../src/config");
  await new Promise(r=>server.listening?r():server.once("listening",r));
  const base="http://127.0.0.1:"+server.address().port;
  try {
    for(const bad of ["winnerscup_session=%","winnerscup_session=%E0%A4%A","=;;=%ZZ"]){
      const r=await fetch(base+"/entrar",{headers:{cookie:bad},redirect:"manual",signal:AbortSignal.timeout(5000)});
      assert.ok(r.status>0&&r.status<500,"status "+r.status+" para "+bad);
      await r.text();
    }
    const lider="910000000000000001",fora="910000000000000002",admin="910000000000000003";
    for(const [id,name] of [[lider,"lider"],[fora,"fora"],[admin,"admin"]])community.syncDiscordProfile({id,username:name+"_s",global_name:name,avatar:null});
    const g=community.createGuild(lider,"Guilda Segura","GSG","desc","valorant");
    const t=store.createTournament({guildId:config.guildId,gameId:"valorant",ownerId:admin,title:"Copa Fechada",
      startsAt:new Date(Date.now()+5*86400000).toISOString(),mode:"squad",teamSize:1,capacity:8,feeCents:0,rounds:1,vehicle:"Livre",first:"A",second:"B",mvp:"C",banner:null});
    store.updateStatus(t.id,"open",admin);
    const reg=store.register({tournamentId:t.id,discordId:lider,captain:"lider",teamName:"Guilda Segura",players:"lider",esportsGuildId:g.guild.id}).registration;
    store.result(t.id,reg.id,1,1,7,admin);
    const get=async(url,id)=>{
      const s=community.newSession(id,false);
      const r=await fetch(base+url,{headers:{cookie:"winnerscup_session="+s.token},signal:AbortSignal.timeout(5000)});
      return r.text();
    };
    for(const url of ["/api/tournaments/"+t.id,"/api/public/tournaments"]){
      const closed=await get(url,fora);
      assert.ok(!closed.includes('"kills":7'),"não inscrito recebeu a classificação em "+url);
      const open=await get(url,lider);
      assert.ok(open.includes('"kills":7'),"inscrito deveria receber a classificação em "+url);
    }
  } finally {
    server.close();
  }
});
