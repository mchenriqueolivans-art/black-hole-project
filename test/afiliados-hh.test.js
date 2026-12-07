"use strict";
// Afiliados HH (Hermes + Hidra) e HERMES MAX (dono, 2026-12-06): código @discord, desconto, comissão a liberar.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-aff-"));
process.env.DB_PATH=path.join(temp,"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const affiliates=require("../src/afiliados-hh");

let n=0;
const user=(username)=>{const id="65000000000000"+(1000+(++n));community.syncDiscordProfile({id,username:username||"aff"+n,global_name:"Afiliado "+n});return id;};

test("código HH: vem do @ do Discord, normalizado, fixo e sem repetir",()=>{
  const a=user("Nick.Pro");
  assert.equal(affiliates.codeOf(a),"nick.pro");
  assert.equal(affiliates.codeOf(a),"nick.pro","não muda");
  const b=user("nick.pro ");
  assert.equal(affiliates.codeOf(b),"nick.pro2","colisão ganha número");
  assert.equal(affiliates.ownerOf("@NICK.PRO"),a);
  assert.equal(affiliates.ownerOf(" @nick.pro2"),b);
  assert.equal(affiliates.ownerOf("x"),null);
  assert.equal(affiliates.ownerOf("ninguem.aqui"),null);
  const c=user("!!");
  assert.match(affiliates.codeOf(c),/^afiliado\d+$/,"@ inválido usa o nome de exibição");
  const d="65000000000000"+(1000+(++n));community.syncDiscordProfile({id:d,username:"!!",global_name:"--"});
  assert.equal(affiliates.codeOf(d),"bh"+d.slice(-4),"sem nada aproveitável vira bh + dígitos");
});

test("banco novo já tem o HERMES MAX a R$ 600",()=>{
  const p=store.row("SELECT * FROM products WHERE slug='hermes-max'");
  assert.equal(p.price_cents,60000);
  assert.equal(p.name,"HERMES MAX");
  assert.equal(p.active,1);
});

const lic=require("../src/hermes-licenca");
const DAY=86400000;
test("HERMES MAX: licença vitalícia, nunca vence",()=>{
  const now=Date.parse("2028-01-01T00:00:00Z");
  const r=lic.decideLicense({orders:[{slug:"hermes-max",paid_at:"2026-12-01 00:00:00"}],now});
  assert.equal(r.active,true);
  assert.equal(r.plan,"HERMES MAX");
  assert.equal(r.endsAt,lic.LIFETIME_END);
  // Comprar 30 dias depois do MAX não encurta nada.
  const r2=lic.decideLicense({orders:[{slug:"hermes-max",paid_at:"2026-12-01 00:00:00"},{slug:"hermes-30-dias",paid_at:"2026-12-02 00:00:00"}],now});
  assert.equal(r2.endsAt,lic.LIFETIME_END);
});

test("bônus de dias soma ao que a pessoa já tem; com MAX não muda nada",()=>{
  const now=Date.now();
  const a=user();
  lic.adminAction("dias",a,{days:5,now});
  assert.equal(lic.addBonusDays(a,10,{now}).endsAt,now+15*DAY);
  const b=user();
  store.run("INSERT INTO orders(product_id,discord_id,status,price_cents,paid_at) VALUES((SELECT id FROM products WHERE slug='hermes-max'),?,'paid',60000,datetime('now'))",b);
  assert.equal(lic.addBonusDays(b,10,{now}).endsAt,lic.LIFETIME_END);
  assert.equal(Number(store.row("SELECT granted_until g FROM hermes_accounts WHERE discord_id=?",b)?.g||0),0,"MAX não ganha dias à toa");
});
