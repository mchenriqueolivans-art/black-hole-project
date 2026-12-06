"use strict";
// Auditoria (2026-12-06): ?erro= da Loja, dos Afiliados e da página de links leva só uma CHAVE.
// Texto livre na URL nunca vira alerta oficial ("faça o Pix para a chave...").
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-flash-"));
process.env.DB_PATH=path.join(temp,"flash.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");

const me="8100000000000000001";
const GOLPE="Sua chave Pix foi bloqueada. Envie R$ 10 para golpe@exemplo.com";
let server,base,cookie,csrf;
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  community.syncDiscordProfile({id:me,username:"flash_user",global_name:"Flash"});
  const s=community.newSession(me,false);
  cookie="winnerscup_session="+s.token;
  csrf=community.getSession(s.token).csrf;
});
test.after(async()=>{
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});
const page=async url=>(await fetch(base+url,{redirect:"manual",headers:{Cookie:cookie}})).text();
const post=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",
  headers:{Cookie:cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf,...fields})});

test("texto livre em ?erro= não aparece em nenhuma das páginas",async()=>{
  const q="?erro="+encodeURIComponent(GOLPE);
  for(const url of ["/loja","/afiliados","/minha-conta","/minha-conta/configuracoes"]){
    const html=await page(url+q);
    assert.doesNotMatch(html,/golpe@exemplo/,url);
    assert.doesNotMatch(html,/Chave Pix foi bloqueada|chave Pix foi bloqueada/,url);
  }
  // Chaves que existem em Object.prototype também não acham nada.
  for(const key of ["constructor","__proto__","toString","hasOwnProperty"]){
    const html=await page("/afiliados?erro="+key);
    assert.doesNotMatch(html,/bh-aff-flash is-error/,key);
  }
});

test("chave conhecida mostra o texto fixo da página certa",async()=>{
  assert.match(await page("/loja?erro=saldo"),/Saldo insuficiente para este plano/);
  assert.match(await page("/afiliados?erro=cpf"),/Informe um CPF válido/);
  assert.match(await page("/minha-conta/configuracoes?erro=handle-reservado"),/Esse @ é reservado/);
  // Chave de outra página não vale aqui.
  assert.doesNotMatch(await page("/loja?erro=cpf"),/CPF/);
});

test("os formulários mandam só a chave no redirecionamento",async()=>{
  const saque=await post("/afiliados/saque",{amount:"abc",pix_key:""});
  assert.equal(saque.status,302);
  assert.equal(saque.headers.get("location"),"/afiliados?erro=valor");
  const pouco=await post("/afiliados/saque",{amount:"1",pix_key:""});
  assert.equal(pouco.headers.get("location"),"/afiliados?erro=minimo");
  const cpf=await post("/afiliados/saque",{amount:"20",pix_key:"123"});
  assert.equal(cpf.headers.get("location"),"/afiliados?erro=cpf");
  const carteira=await post("/loja/carteira",{slug:"produto-que-nao-existe"});
  assert.equal(carteira.headers.get("location"),"/loja?erro=produto#destaque");
  const handle=await post("/perfil/handle",{handle:"pix_blackhole"});
  assert.equal(handle.headers.get("location"),"/minha-conta/configuracoes?erro=handle-reservado#links");
  const link=await post("/perfil/links",{link_t_1:"Loja",link_u_1:"http://inseguro.com"});
  assert.equal(link.headers.get("location"),"/minha-conta/configuracoes?erro=link-https#links");
});
