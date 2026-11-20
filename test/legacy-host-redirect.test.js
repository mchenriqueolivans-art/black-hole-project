"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-legacy-host-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.chdir(temporary); // dotenv must never read the app's real environment.
const http=require("../src/http");
const legacyHostRedirect=req=>http.legacyHostRedirect(req,base);
const store=require("../src/store");
let base="";
const request=(host,url="/",method="GET")=>({method,url,headers:{host}});
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

test("endereço antigo da hospedagem vai para o domínio oficial mantendo o caminho",()=>{
 base="https://blackholecup.com.br";
 assert.equal(legacyHostRedirect(request("blackholecup-bot.squareweb.app","/guilda/7?x=1")),"https://blackholecup.com.br/guilda/7?x=1");
 assert.equal(legacyHostRedirect(request("BlackHoleCup-Bot.squareweb.app:443","/")),"https://blackholecup.com.br/");
 assert.equal(legacyHostRedirect(request("blackholecup-bot.squareweb.app","/",  "HEAD")),"https://blackholecup.com.br/");
});
test("domínio oficial, outros hosts e envios de formulário não são redirecionados",()=>{
 base="https://blackholecup.com.br";
 assert.equal(legacyHostRedirect(request("blackholecup.com.br","/")),"");
 assert.equal(legacyHostRedirect(request("127.0.0.1:8911","/")),"");
 assert.equal(legacyHostRedirect(request("blackholecup-bot.squareweb.app","/webhooks/mercadopago","POST")),"");
 assert.equal(legacyHostRedirect({method:"GET",url:"/",headers:{}}),"");
});
test("sem domínio oficial, ou quando ele é o próprio subdomínio, nada muda",()=>{
 base="";
 assert.equal(legacyHostRedirect(request("blackholecup-bot.squareweb.app","/")),"");
 base="https://blackholecup-bot.squareweb.app";
 assert.equal(legacyHostRedirect(request("blackholecup-bot.squareweb.app","/")),"");
});
test("destino nunca sai do domínio oficial",()=>{
 base="https://blackholecup.com.br";
 for(const url of ["//evil.example/x","/\\evil.example","http://evil.example/"]){
  assert.equal(legacyHostRedirect(request("blackholecup-bot.squareweb.app",url)),"https://blackholecup.com.br/");
 }
});
test("atrás do proxy vale o endereço original (X-Forwarded-Host)",()=>{
 base="https://blackholecup.com.br";
 assert.equal(legacyHostRedirect({method:"GET",url:"/",headers:{host:"blackholecup-bot.squareweb.app","x-forwarded-host":"blackholecup.com.br"}}),"");
 assert.equal(legacyHostRedirect({method:"GET",url:"/x",headers:{host:"10.0.0.5:80","x-forwarded-host":"blackholecup-bot.squareweb.app, proxy"}}),"https://blackholecup.com.br/x");
});
