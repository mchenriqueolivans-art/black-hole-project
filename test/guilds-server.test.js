"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const appRoot=path.resolve(__dirname,".."),initialCwd=process.cwd();
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-server-"));
process.chdir(temp);Object.assign(process.env,{DB_PATH:path.join(temp,"test.sqlite"),MP_PAYMENTS_ENABLED:"false",PUBLIC_BASE_URL:"",PORT:"0",BIND_HOST:"127.0.0.1",BACKUP_INTERVAL_HOURS:"0",RATE_LIMIT_WRITE_PER_MINUTE:"1"});
// Discord is an external integration: this suite exercises the real HTTP server
// without importing its Discord SDK or connecting the bot.
const discordPath=require.resolve(path.join(appRoot,"src/discord"));
require.cache[discordPath]={id:discordPath,filename:discordPath,loaded:true,exports:{refreshAnnouncement(){},notifyPayment(){}}};
const community=require(path.join(appRoot,"src/community")),store=require(path.join(appRoot,"src/store"));
community.syncDiscordProfile({id:"200000000000000001",username:"server-test",global_name:"Server Test"});
const session=community.newSession("200000000000000001");
const {createHttp}=require(path.join(appRoot,"src/http"));
let server,base;
test.before(async()=>{server=createHttp();if(!server.listening)await new Promise(resolve=>server.once("listening",resolve));base="http://127.0.0.1:"+server.address().port;});
test.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();process.chdir(initialCwd);fs.rmSync(temp,{recursive:true,force:true});});
test("server gate returns JSON when a guild AJAX session expires",async()=>{
  for(const [method,url] of [["POST","/guildas/entrar"],["GET","/guildas/preview?c=invalid"]]){
    const response=await fetch(base+url,{method,headers:{"X-Requested-With":"fetch"},redirect:"manual"});
    assert.equal(response.status,401);assert.equal((await response.json()).ok,false);
  }
  const open=await fetch(base+"/guildas",{redirect:"manual"});assert.equal(open.status,200,"a lista de guildas é vitrine aberta");
  const normal=await fetch(base+"/minha-conta",{redirect:"manual"});assert.equal(normal.status,302);assert.match(normal.headers.get("location"),/^\/entrar\?next=/);
});
test("server write limiter preserves the guild AJAX error contract",async()=>{
  const options={method:"POST",headers:{"X-Requested-With":"fetch",cookie:"winnerscup_session="+session.token},body:new URLSearchParams({csrf:session.csrf,invite:"invalid"}),redirect:"manual"};
  assert.equal((await fetch(base+"/guildas/entrar",options)).status,400);
  const limited=await fetch(base+"/guildas/entrar",options);assert.equal(limited.status,429);assert.equal((await limited.json()).ok,false);assert.ok(Number(limited.headers.get("retry-after"))>0);
});
