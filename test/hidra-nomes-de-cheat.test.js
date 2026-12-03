"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — banimento automático só por arquivo marcado como "Hacker confirmado" (dono, 2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-autoban-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
// Frente 1 (dono, 2026-12-02): palavras de nome de cheat editáveis no painel, em seção própria.
const ass=require("../src/hidra-assinaturas");
const store=require("../src/store");
const org="5555555555555555403";
const words=()=>ass.policy().signatures.file_names.map(s=>s.match);

test("migração 32: tabela aceita tipo 'file' e mantém índice único e auto_ban",()=>{
  const sql=store.row("SELECT sql FROM sqlite_master WHERE name='hidra_signatures'").sql;
  assert.match(sql,/'file'/);
  assert.match(sql,/auto_ban/);
  assert.ok(store.row("SELECT 1 x FROM sqlite_master WHERE name='hidra_signatures_active'"));
});

test("palavra da staff entra na política dos apps, normalizada, sempre médio e nunca bane",()=>{
  ass.invalidate();
  const id=ass.addSignature(org,{kind:"file",value:"  Painel_FF--VIP ",severity:"high",autoBan:true,label:"x"});
  const s=store.row("SELECT * FROM hidra_signatures WHERE id=?",id);
  assert.equal(s.value,"painel ff vip");
  assert.equal(s.severity,"medium");
  assert.equal(s.auto_ban,0);
  assert.equal(s.label,"Arquivo com nome de cheat");
  ass.invalidate();
  assert.ok(words().includes("painel ff vip"));
  assert.ok(words().includes("xiater"),"lista fixa continua");
  // repetir não duplica
  assert.equal(ass.addSignature(org,{kind:"file",value:"painel ff vip"}),id);
  // remover tira da política
  ass.removeSignature(org,id);ass.invalidate();
  assert.ok(!words().includes("painel ff vip"));
});

test("palavra curta, vazia ou já fixa é recusada",()=>{
  assert.throws(()=>ass.addSignature(org,{kind:"file",value:"ff"}),/4 a 40/);
  assert.throws(()=>ass.addSignature(org,{kind:"file",value:"!!!"}),/4 a 40/);
  assert.throws(()=>ass.addSignature(org,{kind:"file",value:"x".repeat(41)}),/4 a 40/);
  assert.throws(()=>ass.addSignature(org,{kind:"file",value:"AIMBOT"}),/lista fixa/);
});

test("tela: seção própria 'Nomes de cheat', fora do cadastro genérico e da lista de assinaturas",()=>{
  const id=ass.addSignature(org,{kind:"file",value:"trapaceiro"});
  assert.ok(!ass.GENERIC_KINDS.includes("file"));
  assert.ok(!ass.signatures().some(s=>s.kind==="file"),"não polui a tabela de assinaturas");
  const {fixed,custom}=ass.fileNameWords();
  assert.ok(fixed.includes("aimbot"));
  assert.deepEqual(custom.map(w=>w.value),["trapaceiro"]);
  const html=require("../web/components/hidra-assinaturas").signaturesTab({userId:org,csrf:"t"},"/admin/hidra?aba=assinaturas");
  assert.match(html,/Nomes de cheat/);
  assert.match(html,/name="tipo" value="file"/);
  assert.match(html,/Remover trapaceiro/);
  assert.match(html,/palavras fixas do Hidra/);
  assert.doesNotMatch(html,/<option value="file">/);
  ass.removeSignature(org,id);
});
