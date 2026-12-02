"use strict";
// Dono (2026-12-02): sem configurar nada, o servidor recusa app anterior ao 1.9.0.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
delete process.env.HIDRA_MIN_APP_VERSION;
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-hidramin-")),"m.sqlite");
const hidra=require("../src/hidra-ac");
test("Hidra AC: versão mínima padrão é 1.9.0",()=>{
  assert.equal(hidra.POLICY.min_app_version,"1.9.0");
  assert.equal(hidra.versionAtLeast("1.8.0",hidra.POLICY.min_app_version),false);
  assert.equal(hidra.versionAtLeast("1.9.0",hidra.POLICY.min_app_version),true);
});
