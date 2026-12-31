"use strict";
// Login e licença do Hermes Optimizer (dono, 2026-12-03): licença sai das compras pagas, reembolso derruba,
// uma conta = um PC, recibo assinado no formato v2 do app, código de login de uso único.
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-hermes-"));
process.env.DB_PATH=path.join(temp,"h.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup.com.br";
process.env.ADMIN_DISCORD_IDS="7777777777777777777";
process.env.HERMES_API_RATE="1000";
const {privateKey,publicKey}=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
process.env.HERMES_LICENSE_KEY=privateKey.export({type:"pkcs8",format:"der"}).toString("base64");

const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const lic=require("../src/hermes-licenca");
const {createHttp}=require("../src/http");

const DAY=86400000;
const ana="2222222222222222222",bia="4444444444444444444",staff="7777777777777777777";
const hx=s=>crypto.createHash("sha256").update(s).digest("hex");
const PC1={machine:hx("m1"),board:hx("b1"),disk:hx("d1"),cpu:hx("cpu"),gpu:hx("gpu")};
const PC2={machine:hx("m2"),board:hx("b2"),disk:hx("d2"),cpu:hx("cpu"),gpu:hx("gpu")};
let server,base;
function signIn(id,name,admin=false){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function buy(id,slug){const o=licensing.createOrder(id,slug);licensing.confirmOrderPayment(o.id,"mp-"+slug+"-"+o.id);return o.id;}
const post=(url,body,token)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
function verifyReceipt(r){
  const payload=["BLACKHOLE-RECIBO-v2",r.accountId,r.machineId,r.issuedAtUtc,r.expiresAtUtc].join("\n");
  return crypto.verify("sha256",Buffer.from(payload),{key:publicKey,dsaEncoding:"ieee-p1363"},Buffer.from(r.signature,"base64"));
}

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  signIn(ana,"Ana");signIn(bia,"Bia");signIn(staff,"Staff",true);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("licença: compras somam dias a partir do fim da anterior; revogada e vencida não valem",()=>{
  const t0=Date.parse("2026-12-01T00:00:00Z");
  const two=lic.purchasedUntil([{slug:"hermes-30-dias",paid_at:"2026-12-01 00:00:00"},{slug:"hermes-15-dias",paid_at:"2026-12-05 00:00:00"}]);
  assert.equal(two.end,t0+45*DAY,"15 dias comprados no meio dos 30 somam no fim");
  assert.equal(lic.decideLicense({orders:[{slug:"hermes-30-dias",paid_at:"2026-12-01 00:00:00"}],now:t0+29*DAY}).active,true);
  const over=lic.decideLicense({orders:[{slug:"hermes-30-dias",paid_at:"2026-12-01 00:00:00"}],now:t0+31*DAY});
  assert.equal(over.active,false);assert.equal(over.reason,"vencida");
  assert.equal(lic.decideLicense({orders:[],now:t0}).reason,"sem_plano");
  assert.equal(lic.decideLicense({orders:[{slug:"hermes-1-ano",paid_at:"2026-12-01 00:00:00"}],account:{revoked_at:1,revoked_reason:"x"},now:t0}).reason,"revogada","revogar vence a compra");
  assert.equal(lic.decideLicense({orders:[],account:{granted_until:t0+5*DAY},now:t0}).active,true,"dias dados pela staff valem");
  assert.equal(lic.decideLicense({orders:[],staff:true,now:t0}).staff,true,"organização tem licença de equipe");
  assert.equal(lic.decideLicense({orders:[{slug:"outro-produto",paid_at:"2026-12-01 00:00:00"}],now:t0}).active,false,"só produto hermes-* conta");
});

test("mesmo PC: 2 peças fortes, ou 1 forte + processador e vídeo; clone de MachineGuid não passa",()=>{
  assert.ok(lic.samePc(PC1,{...PC1,machine:hx("novo windows")}),"Windows reinstalado");
  assert.ok(lic.samePc(PC1,{...PC1,machine:hx("x"),disk:hx("disco novo")}),"Windows + disco trocados: placa-mãe + 2 fracas");
  assert.ok(!lic.samePc(PC1,{...PC2,machine:PC1.machine}),"MachineGuid copiado para outro PC do mesmo modelo");
  assert.ok(!lic.samePc(PC1,PC2));
  assert.throws(()=>lic.cleanHardware({board:hx("b")}),/identificar este PC/);
  assert.equal(lic.cleanHardware({...PC1,gpu:"nao-hex"}).gpu,"","peça fora do formato vira vazia");
});

test("ativar: sem plano não ativa; com plano devolve token e recibo v2 assinado que confere com a chave pública",async()=>{
  const code0=lic.createLoginCode(ana);
  const none=await post("/api/hermes/ativar",{codigo:code0,pc:PC1});
  assert.equal(none.status,402);
  const body0=await none.json();
  assert.equal(body0.erro,"sem_licenca");assert.equal(body0.conta.nome,"Ana");

  buy(ana,"hermes-30-dias");
  const r=await post("/api/hermes/ativar",{codigo:code0,pc:PC1,nome_pc:"Core i5 · Iris Xe",versao:"1.0.0"});
  assert.equal(r.status,200,"o código não foi gasto pela recusa e vale depois da compra");
  const ok=await r.json();
  assert.match(ok.token,/^[a-f0-9]{64}$/);
  assert.equal(ok.recibo.accountId,"discord:"+ana);
  assert.equal(ok.recibo.machineId,PC1.machine);
  assert.ok(verifyReceipt(ok.recibo),"assinatura confere (IEEE P1363, SHA-256)");
  assert.match(ok.recibo.issuedAtUtc,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/,"segundos inteiros, igual ao texto canônico do app");
  assert.ok(Date.parse(ok.recibo.expiresAtUtc)-Date.parse(ok.recibo.issuedAtUtc)<=7*DAY);
  assert.equal(ok.licenca.ativa,true);
  assert.equal(lic.publicKeyBase64(),publicKey.export({type:"spki",format:"der"}).toString("base64"));

  const again=await post("/api/hermes/ativar",{codigo:code0,pc:PC1});
  assert.equal(again.status,400,"código de uso único");
  const raw=store.row("SELECT token_hash FROM hermes_devices WHERE discord_id=?",ana).token_hash;
  assert.notEqual(raw,ok.token,"o banco só guarda o hash do token");

  const renewed=await post("/api/hermes/renovar",{pc:PC1},ok.token);
  assert.equal(renewed.status,200,"mesmo PC renova");
  assert.ok(verifyReceipt((await renewed.json()).recibo));
  const reinstalled=await post("/api/hermes/renovar",{pc:{...PC1,machine:hx("reinstalou")}},ok.token);
  assert.equal(reinstalled.status,409,"MachineGuid novo não renova pelo token: volta ao login (e conta como troca)");
  const copied=await post("/api/hermes/renovar",{pc:PC2},ok.token);
  assert.equal(copied.status,409,"token copiado para outro PC não renova");
});

test("uma conta = um PC: outro PC é recusado; trocar sozinho 1 vez a cada 30 dias; staff solta o PC",async()=>{
  buy(bia,"hermes-3-meses");
  const first=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(bia),pc:PC1,nome_pc:"PC da Bia"})).json();
  const code=lic.createLoginCode(bia);
  const other=await post("/api/hermes/ativar",{codigo:code,pc:PC2});
  assert.equal(other.status,409);
  const why=await other.json();
  assert.equal(why.erro,"outro_pc");assert.equal(why.pode_trocar,true);assert.equal(why.pc_atual,"PC da Bia");
  const swap=await post("/api/hermes/ativar",{codigo:code,pc:PC2,trocar:true});
  assert.equal(swap.status,200,"troca com o mesmo código depois do aviso");
  const old=await post("/api/hermes/renovar",{pc:PC1},first.token);
  assert.equal(old.status,401,"o PC antigo perde o acesso na troca");
  const back=await post("/api/hermes/ativar",{codigo:lic.createLoginCode(bia),pc:PC1,trocar:true});
  assert.equal(back.status,409);
  const wait=await back.json();
  assert.equal(wait.pode_trocar,false);assert.ok(wait.troca_em,"diz quando pode trocar de novo");
  lic.adminAction("soltar-pc",bia,{actor:staff});
  assert.equal((await post("/api/hermes/ativar",{codigo:lic.createLoginCode(bia),pc:PC1})).status,200,"PC solto pela staff entra em qualquer PC");
});

test("reembolso e revogação derrubam na próxima renovação; sair não libera o PC",async()=>{
  const carl="8888888888888888888";signIn(carl,"Carl");
  const orderId=buy(carl,"hermes-30-dias");
  const s=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(carl),pc:PC1})).json();
  licensing.revokeForOrder(orderId,"refund");
  const refunded=await post("/api/hermes/renovar",{pc:PC1},s.token);
  assert.equal(refunded.status,402,"compra reembolsada: sem licença");
  assert.equal((await refunded.json()).erro,"sem_licenca");

  lic.adminAction("dias",carl,{days:30,actor:staff});
  assert.equal((await post("/api/hermes/renovar",{pc:PC1},s.token)).status,200,"dias dados pela staff");
  lic.adminAction("revogar",carl,{reason:"chargeback",actor:staff});
  const revoked=await post("/api/hermes/renovar",{pc:PC1},s.token);
  const revokedBody=await revoked.json();
  assert.equal(revoked.status,403,"revogar trava a renovação na hora");
  assert.equal(revokedBody.erro,"sem_licenca");
  assert.match(revokedBody.mensagem,/chargeback/,"o app recebe o motivo");
  lic.adminAction("reativar",carl,{actor:staff});
  const s2=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(carl),pc:PC1})).json();
  assert.equal((await post("/api/hermes/sair",{},s2.token)).status,200);
  assert.equal((await post("/api/hermes/renovar",{pc:PC1},s2.token)).status,401,"token apagado ao sair");
  const elsewhere=await post("/api/hermes/ativar",{codigo:lic.createLoginCode(carl),pc:PC2});
  assert.equal(elsewhere.status,409,"sair não solta o PC (senão dava para revezar a conta entre PCs)");
});

test("organização (ADMIN_DISCORD_IDS) entra sem compra",async()=>{
  const r=await post("/api/hermes/ativar",{codigo:lic.createLoginCode(staff),pc:PC2});
  assert.equal(r.status,200);
  assert.equal((await r.json()).licenca.equipe,true);
});

test("navegador: /hermes/entrar leva ao Discord sem sessão; com sessão pede Conectar com CSRF e devolve ao app em 127.0.0.1",async()=>{
  const q="?porta=51234&estado=abcdefghijklmnop1234";
  const anon=await fetch(base+"/hermes/entrar"+q,{redirect:"manual"});
  assert.equal(anon.status,302);
  assert.equal(anon.headers.get("location"),"/entrar/discord?next="+encodeURIComponent("/hermes/entrar"+q));
  const who=signIn(ana,"Ana");
  const page=await fetch(base+"/hermes/entrar"+q,{headers:{Cookie:who.cookie}});
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/Conectar ao HIDRA/);assert.match(html,/name="csrf"/);
  const bad=await fetch(base+"/hermes/entrar"+"?porta=80&estado=x",{headers:{Cookie:who.cookie}});
  assert.equal(bad.status,400,"porta e estado validados");
  const noCsrf=await fetch(base+"/hermes/entrar",{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:"porta=51234&estado=abcdefghijklmnop1234"});
  assert.equal(noCsrf.status,403);
  const go=await fetch(base+"/hermes/entrar",{method:"POST",redirect:"manual",headers:{Cookie:who.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:who.csrf,porta:"51234",estado:"abcdefghijklmnop1234"})});
  assert.equal(go.status,200);
  const hand=await go.text();
  const m=hand.match(/http:\/\/127\.0\.0\.1:51234\/hermes-login\?codigo=([A-Za-z0-9_-]{32})&amp;estado=abcdefghijklmnop1234/);
  assert.ok(m,"leva só para 127.0.0.1 na porta pedida");
  assert.match(hand,/http-equiv="refresh"/);
  assert.equal((await post("/api/hermes/ativar",{codigo:m[1],pc:PC1})).status,200,"o código entregue ao app ativa (Ana já tem PC1)");
});

test("painel: só organização; ações exigem CSRF",async()=>{
  const org=signIn(staff,"Staff",true);
  const page=await fetch(base+"/admin/hermes",{headers:{Cookie:org.cookie}});
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/Licenças/);assert.match(html,/Ana/);
  const user=signIn(bia,"Bia");
  assert.equal((await fetch(base+"/admin/hermes",{headers:{Cookie:user.cookie},redirect:"manual"})).status,403);
  const noCsrf=await fetch(base+"/admin/hermes/acao",{method:"POST",redirect:"manual",headers:{Cookie:org.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:"acao=revogar&conta="+bia});
  assert.equal(noCsrf.status,403);
  const done=await fetch(base+"/admin/hermes/acao",{method:"POST",redirect:"manual",headers:{Cookie:org.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:org.csrf,acao:"dias",conta:bia,dias:"7"})});
  assert.equal(done.status,302);
  assert.match(done.headers.get("location"),/^\/admin\/hermes\?ok=dias/);
});

// ---- atualização automática (dono, 2026-12-03) -----------------------------------------------------------
// O índice precisa vir assinado offline pelo dono (assinaturaPublicacao). Nos testes, um par de chaves gerado aqui.
const updKeys=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
require("../src/hermes-atualizacao").setUpdatePublicKeyForTests(updKeys.publicKey.export({type:"spki",format:"der"}).toString("base64"));
function signIndex(index){
  const text=["BLACKHOLE-ATUALIZACAO-v1",index.version,String(index.size),index.sha256].join("\n");
  return {...index,assinaturaPublicacao:crypto.sign("sha256",Buffer.from(text),{key:updKeys.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64")};
}
test("atualização: versão nova vai assinada na renovação; download só com login, mesmo PC e licença; pacote quebrado não vale",async()=>{
  const upd=require("../src/hermes-atualizacao");
  assert.ok(upd.newer("1.0.10","1.0.9")&&upd.newer("1.1.0","1.0.99")&&upd.newer("1.0.1","")&&!upd.newer("1.0.1","1.0.1")&&!upd.newer("1.0.0","1.2.0"),
    "comparação numérica, sem versão = 0.0.0");
  const caio="5555555555555555555";
  signIn(caio,"Caio");buy(caio,"hermes-30-dias");
  const PC3={machine:hx("m3"),board:hx("b3"),disk:hx("d3"),cpu:hx("cpu3"),gpu:hx("gpu3")};
  const act=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(caio),pc:PC3,versao:"1.0.0"})).json();
  assert.ok(act.token);

  const none=await (await post("/api/hermes/renovar",{pc:PC3,versao:"1.0.0"},act.token)).json();
  assert.equal(none.atualizacao,undefined,"sem pacote publicado não oferece nada");
  assert.equal((await post("/api/hermes/atualizacao/baixar",{pc:PC3},act.token)).status,404);

  const dir=upd.dir();fs.mkdirSync(dir,{recursive:true});
  const a=crypto.randomBytes(3000),b=crypto.randomBytes(1234),whole=Buffer.concat([a,b]);
  fs.writeFileSync(path.join(dir,"Hermes-Optimizer-atualizacao.zip.001"),a);
  fs.writeFileSync(path.join(dir,"Hermes-Optimizer-atualizacao.zip.002"),b);
  const index={version:"1.0.5",size:whole.length,sha256:hx2(whole),notes:"Prioridade dos jogos",parts:["Hermes-Optimizer-atualizacao.zip.001","Hermes-Optimizer-atualizacao.zip.002"]};
  fs.writeFileSync(path.join(dir,"HermesApp.json"),JSON.stringify(signIndex({...index,size:whole.length+1})));
  assert.equal(upd.pkg(),null,"tamanho que não bate: o índice não vale");
  fs.writeFileSync(path.join(dir,"HermesApp.json"),JSON.stringify(signIndex(index)));

  const offered=await (await post("/api/hermes/renovar",{pc:PC3,versao:"1.0.0"},act.token)).json();
  assert.equal(offered.atualizacao.versao,"1.0.5");
  assert.equal(offered.atualizacao.tamanho,whole.length);
  assert.equal(offered.atualizacao.sha256,hx2(whole));
  const text=["BLACKHOLE-ATUALIZACAO-v1","1.0.5",String(whole.length),hx2(whole)].join("\n");
  assert.ok(crypto.verify("sha256",Buffer.from(text),{key:publicKey,dsaEncoding:"ieee-p1363"},Buffer.from(offered.atualizacao.assinatura,"base64")),
    "assinada com a chave dos recibos");
  assert.equal((await (await post("/api/hermes/renovar",{pc:PC3,versao:"1.0.5"},act.token)).json()).atualizacao,undefined,"já atualizado: nada");

  assert.equal((await post("/api/hermes/atualizacao/baixar",{pc:PC3})).status,401,"sem login não baixa");
  assert.equal((await post("/api/hermes/atualizacao/baixar",{pc:PC2},act.token)).status,409,"token de outro PC não baixa");
  const got=await post("/api/hermes/atualizacao/baixar",{pc:PC3},act.token);
  assert.equal(got.status,200);
  assert.equal(got.headers.get("x-hermes-versao"),"1.0.5");
  assert.deepEqual(Buffer.from(await got.arrayBuffer()),whole,"os pedaços chegam inteiros e em ordem");
  fs.rmSync(dir,{recursive:true,force:true});
});
function hx2(buf){return crypto.createHash("sha256").update(buf).digest("hex");}

test("instalador do site: página e termos abertos a todos; o arquivo pede login e chega inteiro com o nome da versão",async()=>{
  const upd=require("../src/hermes-atualizacao");
  const page=await fetch(base+"/hermes/baixar");
  assert.equal(page.status,200);
  assert.match(await page.text(),/ainda não foi publicado/,"sem pacote: avisa em vez de dar link quebrado");
  const terms=await fetch(base+"/hermes/termos");
  assert.equal(terms.status,200);
  const tt=await terms.text();
  assert.match(tt,/7 dias/);assert.match(tt,/pausa o Windows Update/);assert.match(tt,/SHA-256/);

  const dir=upd.dir();fs.mkdirSync(dir,{recursive:true});
  const a=crypto.randomBytes(2048),b=crypto.randomBytes(777),whole=Buffer.concat([a,b]);
  fs.writeFileSync(path.join(dir,"Hermes-Optimizer-atualizacao.zip.001"),a);
  fs.writeFileSync(path.join(dir,"Hermes-Optimizer-atualizacao.zip.002"),b);
  fs.writeFileSync(path.join(dir,"HermesApp.json"),JSON.stringify(signIndex({version:"1.0.7",size:whole.length,sha256:hx2(whole),parts:["Hermes-Optimizer-atualizacao.zip.001","Hermes-Optimizer-atualizacao.zip.002"]})));

  const anonPage=await (await fetch(base+"/hermes/baixar")).text();
  assert.match(anonPage,/Entrar com Discord para baixar/);assert.match(anonPage,/Versão 1\.0\.7/);assert.match(anonPage,new RegExp(hx2(whole)));
  const anon=await fetch(base+"/hermes/baixar/arquivo",{redirect:"manual"});
  assert.equal(anon.status,302,"sem login não baixa");
  assert.equal(anon.headers.get("location"),"/entrar/discord?next="+encodeURIComponent("/otimizador/baixar"));

  // Venda: sem licença ativa o arquivo não sai e a página volta para a venda.
  const lic=require("../src/hermes-licenca");const realLicense=lic.licenseOf;
  const who=signIn("6666666666666666666","Duda");
  lic.licenseOf=()=>({active:false});
  const semPlano=await fetch(base+"/hermes/baixar/arquivo",{headers:{Cookie:who.cookie},redirect:"manual"});
  assert.equal(semPlano.status,302,"sem licença não baixa");assert.equal(semPlano.headers.get("location"),"/otimizador");
  assert.doesNotMatch(await (await fetch(base+"/hermes/baixar",{headers:{Cookie:who.cookie}})).text(),/href="\/otimizador\/baixar\/arquivo"/);
  lic.licenseOf=()=>({active:true});
  assert.match(await (await fetch(base+"/hermes/baixar",{headers:{Cookie:who.cookie}})).text(),/href="\/otimizador\/baixar\/arquivo"/);
  const got=await fetch(base+"/hermes/baixar/arquivo",{headers:{Cookie:who.cookie}});
  assert.equal(got.status,200);
  assert.equal(got.headers.get("x-blackhole-app-versao"),"1.0.7");assert.equal(got.headers.get("x-blackhole-app-assinatura"),upd.pkg().assinaturaPublicacao);
  assert.match(got.headers.get("content-disposition"),/filename="HIDRA-Optimizer-1\.0\.7\.zip"/);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()),whole,"mesmo arquivo da atualização automática");
  assert.equal((await fetch(base+"/hermes/baixar/arquivo",{method:"POST",headers:{Cookie:who.cookie}})).status,405);
  lic.licenseOf=realLicense;
  fs.rmSync(dir,{recursive:true,force:true});
});