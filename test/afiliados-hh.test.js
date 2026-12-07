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
