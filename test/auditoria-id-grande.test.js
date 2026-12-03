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

test("auditoria do Hidra apaga sozinha depois de 24 horas; o resto da auditoria fica",()=>{
  store.run("INSERT INTO audit_logs(event,actor,metadata,created_at) VALUES('hidra.view.player','1','velho',datetime('now','-25 hours')),('hidra.ban','1','novo',datetime('now','-2 hours')),('result.save','1','pagamento velho',datetime('now','-3 days'))");
  require("../src/hidra-ac").purgeOld();
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE metadata='velho'").n,0,"hidra com mais de 24h sai");
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE metadata='novo'").n,1,"hidra recente fica");
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs WHERE metadata='pagamento velho'").n,1,"outros registros ficam");
  assert.match(auditTab({userId:"1",csrf:"x"}),/somem sozinhos depois de 24 horas/);
});
