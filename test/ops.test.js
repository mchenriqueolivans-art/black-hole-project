"use strict";
// Fase 12: operação e segurança — cabeçalhos de resposta e agendador de backup.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const {DatabaseSync}=require("node:sqlite");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-ops-"));
process.env.DB_PATH=path.join(temp,"o.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const {createHttp}=require("../src/http");
const store=require("../src/store");
const {scheduleBackups,backupDatabase}=require("../src/backup");

let server,base;
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("respostas trazem os cabeçalhos de segurança reforçados (Fase 12)",async()=>{
  const r=await fetch(base+"/",{redirect:"manual"});
  assert.match(r.headers.get("strict-transport-security"),/max-age=31536000/);
  assert.match(r.headers.get("permissions-policy"),/camera=\(\)/);
  assert.equal(r.headers.get("cross-origin-opener-policy"),"same-origin");
  assert.equal(r.headers.get("x-content-type-options"),"nosniff");
  assert.equal(r.headers.get("x-frame-options"),"DENY");
  assert.match(r.headers.get("content-security-policy"),/default-src 'none'/);
});

test("agendador de backup: desligado com intervalo 0; ligado devolve stop()",()=>{
  const off=scheduleBackups({db:store.db,dir:path.join(temp,"bk"),intervalHours:0});
  assert.equal(typeof off.stop,"function");
  off.stop(); // não lança
  const on=scheduleBackups({db:store.db,dir:path.join(temp,"bk"),intervalHours:6,keep:5,log:()=>{}});
  assert.equal(typeof on.stop,"function");
  on.stop();
  assert.doesNotThrow(()=>scheduleBackups({}).stop(),"sem argumentos vira no-op seguro");
});

test("backupDatabase gera cópia verificável (reforça a Fase 1)",()=>{
  const dir=path.join(temp,"bk2");
  const report=backupDatabase({db:store.db,dir,keep:3});
  assert.ok(fs.existsSync(report.file));
  const copy=new DatabaseSync(report.file,{readOnly:true});
  assert.equal(copy.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  copy.close();
});
