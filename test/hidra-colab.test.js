"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC (2026-12-07): cofre colaborativo — quem tem o cargo manda arquivos pelo site ou pela API e consulta o banco.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-colab-")),"c.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.HIDRA_DATA_KEY=crypto.randomBytes(32).toString("hex");
process.env.HIDRA_COLAB_POR_DIA="3";
delete process.env.HIDRA_BLOB_KEY;
delete process.env.VIRUSTOTAL_API_KEY;
const owner="5555555555555555971";
const colab="5555555555555555972";
const other="5555555555555555973";
process.env.HIDRA_OWNER_IDS=owner;
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const V=require("../src/hidra-cofre");
const C=require("../src/hidra-colab");
const store=require("../src/store");
const {createHttp}=require("../src/http");

let server,base,sColab,sOther;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function fakeExe(size=3000){const b=crypto.randomBytes(size);b[0]=0x4d;b[1]=0x5a;return b;}
const sha256=b=>crypto.createHash("sha256").update(b).digest("hex");
const api=(key,url,opt={})=>fetch(base+url,{...opt,headers:{...(key?{Authorization:"Bearer "+key}:{}),...(opt.headers||{})}});

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sColab=signIn(colab,"Colab",false);sOther=signIn(other,"Outro",false);
  C._teste.definir(id=>id===colab||id===owner);
});
test.after(()=>{C._teste.definir(null);server.close();});

test("acesso exige o cargo 1580442651528798369, inclusive para admin e dono",async()=>{
  const {client}=require("../src/discord");
  const {config}=require("../src/config");
  const ready=client.isReady,fetchGuild=client.guilds.fetch;
  const wasAdmin=config.adminIds.has(owner);
  const seen=[];
  let hasRole=false;
  C._teste.definir(null);
  config.adminIds.add(owner);
  client.isReady=()=>true;
  client.guilds.fetch=async()=>({ownerId:owner,members:{fetch:async options=>{seen.push(options);return {roles:{cache:{has:role=>role===C.role()&&hasRole}}};}}});
  try{
    assert.equal(C.role(),"1580442651528798369");
    assert.equal(await C.pode(owner),false,"admin e dono sem o cargo não entram");
    hasRole=true;
    assert.equal(await C.pode(owner),true,"o cargo libera o acesso");
    assert.equal(seen.length,2,"a permissão é conferida de novo a cada acesso");
    assert.ok(seen.every(x=>x.force===true));
    hasRole=false;
    assert.equal(await C.pode(owner),false,"remover o cargo revoga o acesso");
  }finally{
    client.isReady=ready;client.guilds.fetch=fetchGuild;
    if(!wasAdmin)config.adminIds.delete(owner);
    C._teste.definir(id=>id===colab||id===owner);
  }
});

test("página: só quem tem o cargo entra; o envio pelo site guarda no cofre e mostra o veredito",async()=>{
  assert.equal((await fetch(base+"/hidra/cofre",{headers:{Cookie:sOther.cookie}})).status,403);
  const page=await fetch(base+"/hidra/cofre",{headers:{Cookie:sColab.cookie}});
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/Cofre de cheats/);assert.match(html,/cofre-colab\.js/);
  assert.match(html,/<dialog[^>]+id="bh-colab-api"/);
  assert.match(html,/data-api-open/);
  assert.doesNotMatch(html,/Últimos acusados pelo VirusTotal/);
  const keyPage=await fetch(base+"/hidra/cofre/chave",{method:"POST",headers:{Cookie:sColab.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:sColab.csrf,acao:"nova"})});
  assert.equal(keyPage.status,200);
  const keyHtml=await keyPage.text();
  assert.match(keyHtml,/id="bh-colab-api"[^>]*data-auto-open="true"/);
  assert.match(keyHtml,/id="bh-colab-key">bhc_/);
  const exe=fakeExe();
  const bad=await fetch(base+"/hidra/cofre/enviar",{method:"POST",headers:{Cookie:sColab.cookie,"X-CSRF-Token":"0".repeat(64),"Content-Type":"application/octet-stream"},body:exe});
  assert.equal(bad.status,403,"sem o token da sessão não entra");
  const ok=await fetch(base+"/hidra/cofre/enviar",{method:"POST",headers:{Cookie:sColab.cookie,"X-CSRF-Token":sColab.csrf,"Content-Type":"application/octet-stream",
    "X-Nome":encodeURIComponent("injetor fake.exe"),"X-Nota":encodeURIComponent("achei na telagem")},body:exe});
  assert.equal(ok.status,200);
  const d=await ok.json();
  assert.equal(d.sha256,sha256(exe));assert.equal(d.veredito,"em_analise");
  const row=store.row("SELECT status,reason,discord_id,name FROM hidra_samples WHERE sha256=?",sha256(exe));
  assert.deepEqual({...row},{status:"stored",reason:"colab",discord_id:colab,name:"injetor fake.exe"});
  const again=await fetch(base+"/hidra/cofre",{headers:{Cookie:sColab.cookie}});
  const list=await again.text();
  assert.match(list,/injetor fake\.exe/);assert.match(list,/achei na telagem/);assert.match(list,/Em análise/);
  // Outra conta não vê os envios de ninguém nem consegue mandar.
  const no=await fetch(base+"/hidra/cofre/enviar",{method:"POST",headers:{Cookie:sOther.cookie,"X-CSRF-Token":sOther.csrf},body:exe});
  assert.equal(no.status,403);
});

test("API: chave pessoal, consulta pelo SHA-256 (uma ou várias) e envio; o arquivo nunca sai pela API",async()=>{
  assert.equal((await api("","/api/cofre/consulta?sha256="+"a".repeat(64))).status,401);
  assert.equal((await api("bhc_"+"x".repeat(43),"/api/cofre/consulta?sha256="+"a".repeat(64))).status,401);
  const key=C.novaChave(colab);
  const unknown=await(await api(key,"/api/cofre/consulta?sha256="+"b".repeat(64))).json();
  assert.equal(unknown.veredito,"desconhecido");
  const exe=fakeExe();
  const sent=await api(key,"/api/cofre/enviar?nome=spoofer.exe&nota=teste",{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:exe});
  assert.equal(sent.status,200);
  const s=await sent.json();
  assert.equal(s.sha256,sha256(exe));
  assert.equal(store.row("SELECT via FROM hidra_colab_envios WHERE sha256=?",sha256(exe)).via,"api");
  // A staff marca: a consulta vira cheat; Hacker confirmado vira cheat_confirmado.
  ass.addSignature(owner,{kind:"hash",value:sha256(exe),label:"Spoofer X",severity:"high"});
  const r1=await(await api(key,"/api/cofre/consulta?sha256="+sha256(exe))).json();
  assert.equal(r1.veredito,"cheat");assert.equal(r1.fontes.hidra.rotulo,"Spoofer X");
  assert.equal(JSON.stringify(r1).includes(colab),false,"nunca devolve quem mandou");
  ass.addSignature(owner,{kind:"hash",value:sha256(exe),label:"Spoofer X",severity:"high",autoBan:true});
  const batch=await(await api(key,"/api/cofre/consulta",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sha256:[sha256(exe),"c".repeat(64),"nao-e-hash"]})})).json();
  assert.deepEqual(batch.resultados.map(x=>x.veredito),["cheat_confirmado","desconhecido","invalido"]);
  // Gerar outra chave derruba a antiga.
  const key2=C.novaChave(colab);
  assert.equal((await api(key,"/api/cofre/consulta?sha256="+"b".repeat(64))).status,401);
  assert.equal((await api(key2,"/api/cofre/consulta?sha256="+"b".repeat(64))).status,200);
  // Perdeu o cargo: a chave para na hora.
  C._teste.definir(id=>id===owner);
  assert.equal((await api(key2,"/api/cofre/consulta?sha256="+"b".repeat(64))).status,403);
  C._teste.definir(id=>id===colab||id===owner);
  // Conta banida no Hidra não usa.
  store.run("INSERT INTO hidra_bans(kind,discord_id,reason,created_by,created_at) VALUES('account',?,?,?,?)",colab,"teste",owner,Date.now());
  assert.equal((await api(key2,"/api/cofre/consulta?sha256="+"b".repeat(64))).status,403);
  store.run("UPDATE hidra_bans SET lifted_at=? WHERE discord_id=?",Date.now(),colab);
});

test("cheat em duas partes: avisa o .dll que falta, e só quando falta mesmo",async()=>{
  const {dllQueFalta}=require("../src/hidra-falta");
  const mark=Buffer.from("8b1202b96a612038727b930214d7a03213f5b9e6efae3318ee3b2dce24b36aae","hex");
  // Abridor do .NET de mentira: importações, endereço do pacote (0 = fora), marca e o nome num espaço de 1024 bytes.
  const host=(nome,pacote=0n)=>{
    const off=Buffer.alloc(8);off.writeBigInt64LE(pacote);
    const slot=Buffer.alloc(1024);slot.write(nome,"utf8");
    return Buffer.concat([Buffer.from("MZ"),crypto.randomBytes(1500),Buffer.from("\0KERNEL32.dll\0\0USER32.dll\0"),Buffer.alloc(372),off,mark,Buffer.alloc(8),slot,crypto.randomBytes(64)]);
  };
  assert.equal(dllQueFalta(host("Vênus Assist.dll")),"Vênus Assist.dll");
  assert.equal(dllQueFalta(host("bin\\menu.dll")),"menu.dll","só o nome, sem a pasta");
  assert.equal(dllQueFalta(host("menu.dll",4096n)),null,"arquivo único: o .dll já está dentro");
  assert.equal(dllQueFalta(host("<img src=x>.dll")),null,"nome que o Windows não aceita");
  assert.equal(dllQueFalta(fakeExe()),null);
  assert.equal(dllQueFalta(Buffer.from("MZ")),null);
  assert.equal(dllQueFalta(Buffer.concat([Buffer.from("PK"),host("menu.dll").subarray(2)])),null,"não é .exe");

  const quem="5555555555555555974";
  C._teste.definir(id=>id===colab||id===owner||id===quem);
  const s=signIn(quem,"Quem",false);
  const mandar=async(nome,corpo)=>(await fetch(base+"/hidra/cofre/enviar",{method:"POST",headers:{Cookie:s.cookie,"X-CSRF-Token":s.csrf,"Content-Type":"application/octet-stream","X-Nome":encodeURIComponent(nome)},body:corpo})).json();
  const um=await mandar("Vênus.exe",host("Vênus Assist.dll"));
  assert.equal(um.ok,true,"o .exe é guardado do mesmo jeito");assert.equal(um.falta,"Vênus Assist.dll");
  const dois=await mandar("VÊNUS ASSIST.DLL",fakeExe());
  assert.equal(dois.ok,true);assert.equal("falta" in dois,false);
  const tres=await mandar("Vênus.exe",host("Vênus Assist.dll"));
  assert.equal(tres.ok,true);assert.equal("falta" in tres,false,"já mandou o .dll: não avisa de novo");
  const html=await(await fetch(base+"/hidra/cofre",{headers:{Cookie:s.cookie}})).text();
  assert.match(html,/Mande todos os arquivos da pasta do cheat/);assert.match(html,/<dialog[^>]+id="bh-colab-falta"/);
  C._teste.definir(id=>id===colab||id===owner);
});

test("limite por dia e limpeza: envio de colaborador fica 90 dias; marcado fica para sempre",()=>{
  const day=Date.now()+5*86400000;
  for(let i=0;i<3;i++)C.enviar(owner,fakeExe(500),{name:"x"+i+".exe",now:day});
  assert.throws(()=>C.enviar(owner,fakeExe(500),{name:"x.exe",now:day}),e=>e.status===429);
  const keep=fakeExe(800);
  const r=C.enviar(owner,keep,{name:"guardar.exe",now:day+2*86400000});
  assert.equal(V.statusOf(r.sha256).status,"stored");
  V.purge(day+2*86400000+40*86400000);
  assert.equal(V.statusOf(r.sha256)?.status,"stored","40 dias: ainda está");
  V.purge(day+2*86400000+91*86400000);
  assert.equal(V.statusOf(r.sha256),null,"91 dias sem marca: sai");
  assert.equal(V.statusOf(sha256(Buffer.alloc(0))),null);
  assert.throws(()=>C.enviar(owner,Buffer.alloc(0),{name:"vazio"}),e=>e.status===400);
});

test("banco interno alimenta o resumo e a consulta; exportação integral fica indisponível",async()=>{
  assert.equal(V.MAX_BYTES,25*1024*1024,"limite do cofre é 25 MB (dono, 2026-12-07)");
  const exe=fakeExe(600);
  ass.addSignature(owner,{kind:"hash",value:sha256(exe),label:"Menu Y",severity:"high"});
  // Um arquivo que o VirusTotal acusou (a tabela nasce com a chave ligada).
  process.env.VIRUSTOTAL_API_KEY="chave-de-teste";
  const vt=require("../src/hidra-virustotal");
  const vtSha="d".repeat(64);
  vt.enqueue(vtSha,{priority:0,name:"aimbot.exe"});
  store.run("UPDATE hidra_vt SET status='ok',malicious=12,total=70,label='trojan.cheat',checked_at=? WHERE sha256=?",Date.now(),vtSha);
  delete process.env.VIRUSTOTAL_API_KEY;
  C._limparBanco();
  const key=C.novaChave(owner);
  const b=C.banco();
  assert.ok(b.hidra.impressoes_digitais.some(x=>x.sha256===sha256(exe)&&x.rotulo==="Menu Y"));
  assert.ok(b.hidra.nomes.processes.some(x=>/ScreenShare-Signatures/.test(x.rotulo)),"nomes do ScreenShare entram");
  assert.ok(b.hidra.nomes.processes.some(x=>x.valor==="cheatengine"),"nomes do próprio Hidra entram");
  assert.ok(b.loldrivers.impressoes_digitais.length>1000,"LOLDrivers inteiro");
  assert.deepEqual(b.virustotal.find(x=>x.sha256===vtSha),{sha256:vtSha,nome:"aimbot.exe",acusam:12,total:70,classificacao:"trojan.cheat"});
  assert.equal(JSON.stringify(b).includes(colab),false,"nada de jogador");
  // Por nome.
  const n1=await(await api(key,"/api/cofre/consulta?nome=CheatEngine-x86_64.exe")).json();
  assert.equal(n1.veredito,"cheat");assert.ok(n1.achados.length>=1);
  const n2=await(await api(key,"/api/cofre/consulta?nome=notepad.exe")).json();
  assert.equal(n2.veredito,"desconhecido");
  // A página conserva o resumo, mas não oferece o banco integral.
  const html=await(await fetch(base+"/hidra/cofre",{headers:{Cookie:sColab.cookie}})).text();
  assert.match(html,/Nosso banco/);assert.match(html,/Drivers do LOLDrivers/);
  assert.doesNotMatch(html,/Últimos acusados pelo VirusTotal|aimbot\.exe/);
  assert.doesNotMatch(html,/Baixar o banco inteiro|\/api\/cofre\/banco|\/hidra\/cofre\/banco\.json/);
  for(const method of ["GET","POST"]){
    const res=await api(key,"/api/cofre/banco",{method});
    assert.equal(res.status,404);
    assert.equal(JSON.stringify(await res.json()).includes("impressoes_digitais"),false);
  }
  const dl=await fetch(base+"/hidra/cofre/banco.json",{headers:{Cookie:sColab.cookie}});
  assert.equal(dl.status,404);
  assert.equal((await fetch(base+"/hidra/cofre/banco.json",{headers:{Cookie:sOther.cookie}})).status,404);
});

test("análise semanal: o site separa os arquivos novos do cofre em .zip com senha + lista.json, uma vez só",async()=>{
  const A=require("../src/hidra-analise");
  const exe=fakeExe(900);
  C.enviar(colab,exe,{name:"loader.exe",note:"veio no discord do cheat",now:Date.now()+30*86400000});
  const n=await A.stage();
  assert.ok(n>=1);
  const lista=JSON.parse(fs.readFileSync(path.join(A.dir(),"lista.json"),"utf8"));
  const item=lista.arquivos.find(x=>x.sha256===sha256(exe));
  assert.ok(item,"o arquivo novo está na lista");
  assert.equal(item.nome,"loader.exe");assert.equal(item.motivo,"colab");assert.equal(item.nota_de_quem_enviou,"veio no discord do cheat");
  assert.match(item.arquivo,new RegExp("^cofre-loader\.exe-"+sha256(exe).slice(0,8)+"\.zip$"));
  const zip=fs.readFileSync(path.join(A.dir(),item.arquivo));
  assert.equal(zip.readUInt32LE(0),0x04034b50,"é um .zip");
  assert.ok(zip.includes(Buffer.from("loader.exe.amostra")),"dentro vai .amostra (não roda com dois cliques)");
  assert.equal(zip.includes(exe.subarray(100,200)),false,"conteúdo cifrado com a senha");
  // Baixado e apagado pela análise: não volta na próxima rodada.
  fs.unlinkSync(path.join(A.dir(),item.arquivo));
  await A.stage();
  const again=JSON.parse(fs.readFileSync(path.join(A.dir(),"lista.json"),"utf8"));
  assert.equal(again.arquivos.some(x=>x.sha256===sha256(exe)),false);
  assert.equal(fs.existsSync(path.join(A.dir(),item.arquivo)),false);
});
