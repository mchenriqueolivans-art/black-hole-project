"use strict";
// Auditoria do Hidra quebrava com id do Discord gravado como número (2026-12-03).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-aud-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
const store=require("../src/store");
const {auditTab}=require("../web/components/hidra-jogadores");

test("registro antigo com id grande não derruba a aba Auditoria",()=>{
  store.run("INSERT INTO audit_logs(event,entity_id,actor,metadata) VALUES('hidra.download',1143880250443452496,'1143880250443452496','1.9.1')");
  assert.doesNotThrow(()=>auditTab({userId:"1",csrf:"x"}));
});
test("novos registros guardam o id do Discord no texto, sem estourar o número",()=>{
  store.audit("hidra.download","1143880250443452497","1143880250443452497","1.9.1");
  const r=store.row("SELECT CAST(entity_id AS TEXT) e,metadata FROM audit_logs ORDER BY id DESC LIMIT 1");
  assert.equal(r.e,null);assert.match(r.metadata,/id:1143880250443452497/);
  store.audit("result.save",42,"1","x");
  assert.equal(store.row("SELECT entity_id e FROM audit_logs ORDER BY id DESC LIMIT 1").e,42,"ids pequenos continuam iguais");
});

test("auditoria do Hidra zera à meia-noite de Brasília; o resto da auditoria fica",()=>{
  const hidra=require("../src/hidra-ac");
  // 2026-12-03 01:30 em Brasília = 04:30 UTC; a meia-noite de Brasília foi 03:00 UTC.
  const agora=Date.UTC(2026,11,3,4,30);
  assert.equal(new Date(hidra.lastMidnightBrt(agora)).toISOString(),"2026-12-03T03:00:00.000Z");
  assert.equal(new Date(hidra.lastMidnightBrt(Date.UTC(2026,11,3,2,59))).toISOString(),"2026-12-02T03:00:00.000Z","23h59 em Brasília ainda é o dia anterior");
  store.run("DELETE FROM audit_logs");
  store.run("INSERT INTO audit_logs(event,actor,metadata,created_at) VALUES('hidra.view.player','1','antes','2026-12-03 02:59:00'),('hidra.ban','1','depois','2026-12-03 03:10:00'),('result.save','1','pagamento','2026-11-01 10:00:00')");
  hidra.auditMidnight(agora);
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE metadata='antes'").n,0,"o de antes da meia-noite sai");
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE metadata='depois'").n,1,"o de depois da meia-noite fica");
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE metadata='pagamento'").n,1,"outros registros ficam");
  assert.match(auditTab({userId:"1",csrf:"x"}),/todo dia à meia-noite/);
});
