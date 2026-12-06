"use strict";
// Aba Jogadores (dono, 2026-12-05): "6 PCs" era o mesmo PC conectado 6 vezes. Conta máquinas, não conexões.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-pcs-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const hidra=require("../src/hidra-ac");

const hw=s=>crypto.createHash("sha256").update(s).digest("hex");
let n=0;
const ins=(who,machine,revoked)=>store.run(`INSERT INTO hidra_devices(discord_id,token_hash,device_name,hw_machine,hw_board,hw_disk,app_version,build_hash,created_at,revoked_at,last_ip)
  VALUES(?,?,?,?,?,?,?,?,?,?,?)`,who,hw("t"+(++n)),"PC",machine,machine?hw("b"+machine):"",machine?hw("d"+machine):"","1.16.1","",Date.now(),revoked?Date.now():null,"");

test("o mesmo PC reconectado várias vezes conta como 1 PC; outra máquina soma",()=>{
  const a="64000000000000001",b="64000000000000002";
  for(let i=0;i<5;i++)ins(a,hw("pc-do-dono"),true);
  ins(a,hw("pc-do-dono"),false);
  ins(b,hw("pc-1"),false);ins(b,hw("pc-2"),false);
  const pcs=id=>hidra.players().find(p=>String(p.discord_id)===id).pcs;
  assert.equal(pcs(a),1,"6 conexões da mesma máquina = 1 PC");
  assert.equal(pcs(b),2,"duas máquinas diferentes = 2 PCs");
});

test("PC sem peças lidas conta pela própria conexão",()=>{
  const c="64000000000000003";
  ins(c,"",false);ins(c,"",false);
  assert.equal(hidra.players().find(p=>String(p.discord_id)===c).pcs,2);
});
