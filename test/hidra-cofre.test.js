"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC (2026-12-05): cofre de cheats — o PC manda o próprio arquivo que o site pediu; o site confere, cifra e guarda.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const {once}=require("node:events");
const {execFileSync}=require("node:child_process");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-cofre-")),"c.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.HIDRA_DATA_KEY=crypto.randomBytes(32).toString("hex");
delete process.env.HIDRA_BLOB_KEY;
const owner="5555555555555555961";
const staff="5555555555555555962";
process.env.HIDRA_OWNER_IDS=owner;
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const V=require("../src/hidra-cofre");
const store=require("../src/store");
const {createHttp}=require("../src/http");

let server,base,sOwner,sStaff;
let n=0;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
function pc(){
  const id="22222222222222299"+String(10+(++n));signIn(id,"Cofre "+n,false);
  const {code}=hidra.createPairCode(id);
  const sha=s=>crypto.createHash("sha256").update("cofre:"+s+n).digest("hex");
  const token=hidra.pair({code,hwid:{machine:sha("m"),board:sha("b"),disk:sha("d")},device_name:"PC-"+n,app_version:"1.15.0"}).token;
  return {id,token,device:()=>hidra.authDevice("Bearer "+token)};
}
/** Um "cheat" de mentira: bytes aleatórios com cabeçalho MZ. */
function fakeExe(size=4000){const b=crypto.randomBytes(size);b[0]=0x4d;b[1]=0x5a;return b;}
const sha256=b=>crypto.createHash("sha256").update(b).digest("hex");
function see(p,buf,name="menu.exe",dir="C:\\Users\\x\\Downloads\\"){
  ass.addFiles(p.device(),{files:[{sha256:sha256(buf),name,path:dir+name,size:buf.length,signer:"",source:"downloads"}]});
}
let seq=0;
const beat=(p,now)=>hidra.heartbeat(p.device(),{seq:++seq,boot_id:"boot-cofre-0001",app_version:"1.15.0"},now?{now}:{});
const upload=(p,buf,{sha=sha256(buf),name="menu.exe",gz=zlib.gzipSync(buf)}={})=>fetch(base+"/api/ac/amostra",{method:"POST",
  headers:{Authorization:"Bearer "+p.token,"Content-Type":"application/octet-stream","Content-Encoding":"gzip","X-AC-Sha256":sha,"X-AC-Name":encodeURIComponent(name)},body:gz});
const post=(s,url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:s.cookie,"Content-Type":"application/x-www-form-urlencoded"},
  body:new URLSearchParams({csrf:s.csrf,voltar:"/admin/hidra?aba=cofre",...fields}).toString()});
const get=(s,url)=>fetch(base+url,{redirect:"manual",headers:{Cookie:s.cookie}});

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOwner=signIn(owner,"Dono",true);sStaff=signIn(staff,"Staff",true);
  hidra.setNotifier(async()=>true);
});
test.after(()=>{V.setFetch(null);server.close();});

test("marcar como cheat pede o arquivo; só o PC que tem recebe o pedido, no máximo a cada 10 min",async()=>{
  const cheat=fakeExe();
  const a=pc(),b=pc();
  see(a,cheat);
  ass.addSignature(owner,{kind:"hash",value:sha256(cheat),label:"Mod menu Z",severity:"high"});
  const row=store.row("SELECT status,reason FROM hidra_samples WHERE sha256=?",sha256(cheat));
  assert.equal(row.status,"wanted");assert.equal(row.reason,"cheat");
  assert.deepEqual(beat(a).amostras,[sha256(cheat)],"PC com o arquivo recebe o pedido no sinal");
  assert.equal(beat(b).amostras,undefined,"PC sem o arquivo não recebe nada");
  assert.equal(beat(a).amostras,undefined,"não repete antes de 10 min");
  assert.deepEqual(beat(a,Date.now()+V.ASK_GAP_MS+1000).amostras,[sha256(cheat)],"depois de 10 min pede de novo");
  // Hacker confirmado sobe o motivo.
  ass.addSignature(owner,{kind:"hash",value:sha256(cheat),label:"Mod menu Z",severity:"high",autoBan:true});
  assert.equal(store.row("SELECT reason FROM hidra_samples WHERE sha256=?",sha256(cheat)).reason,"hacker");
});

test("o arquivo chega: confere a impressão digital, cifra e guarda; não pedido ou diferente é recusado",async()=>{
  const cheat=fakeExe(9000),p=pc();
  see(p,cheat,"loader.exe");
  // Não pedido ainda.
  assert.equal((await upload(p,cheat)).status,409);
  V.want(sha256(cheat),{reason:"pedido",by:staff});
  // Auditoria 2026-12-06: pedido no cofre, mas ainda não entregue no sinal deste PC: recusado.
  assert.equal((await upload(p,cheat)).status,409);
  assert.deepEqual(beat(p).amostras,[sha256(cheat)]);
  // Conteúdo diferente da impressão digital.
  const wrong=await upload(p,fakeExe(9000),{sha:sha256(cheat)});
  assert.equal(wrong.status,400);assert.equal((await wrong.json()).error,"sample_mismatch");
  // Sem gzip.
  assert.equal((await fetch(base+"/api/ac/amostra",{method:"POST",headers:{Authorization:"Bearer "+p.token,"Content-Type":"application/octet-stream","X-AC-Sha256":sha256(cheat)},body:cheat})).status,415);
  // Outro PC (que nunca viu o arquivo) não pode mandar.
  assert.equal((await upload(pc(),cheat)).status,409);
  const ok=await upload(p,cheat,{name:"loader çá.exe"});
  assert.equal(ok.status,200);
  assert.deepEqual(await ok.json(),{ok:true,stored:true});
  const row=store.row("SELECT * FROM hidra_samples WHERE sha256=?",sha256(cheat));
  assert.equal(row.status,"stored");assert.equal(row.place,"disco");assert.equal(row.sealed,1);
  assert.equal(row.size,cheat.length);assert.equal(row.name,"loader çá.exe");
  const disk=fs.readFileSync(path.join(path.dirname(process.env.DB_PATH),"hidra","cofre",sha256(cheat)+".hac"));
  assert.equal(disk.subarray(0,4).toString(),"HAC1","cifrado no disco");
  assert.ok(!disk.includes(cheat.subarray(0,64)),"o conteúdo não aparece no disco");
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.cofre.guardado'"));
  // Mandar de novo não duplica.
  assert.deepEqual(await (await upload(p,cheat)).json(),{ok:true,stored:true,already:true});
  assert.equal(beat(p,Date.now()+V.ASK_GAP_MS*3).amostras,undefined,"guardado não é pedido de novo");
  // Arquivo maior que 16 MB é recusado (o gzip de zeros é pequeno, o original não).
  const big=Buffer.alloc(V.MAX_BYTES+10);
  // (o app informou um tamanho menor: o site pede, e o que chega é conferido de verdade)
  const q=pc();ass.addFiles(q.device(),{files:[{sha256:sha256(big),name:"grande.exe",path:"C:\\Users\\x\\Downloads\\grande.exe",size:1000,signer:"",source:"downloads"}]});
  V.want(sha256(big),{by:staff});beat(q);
  assert.equal((await upload(q,big)).status,413);
});

test("o PC avisa que não tem mais o arquivo: fica anotado e esse PC não é pedido de novo",async()=>{
  const cheat=fakeExe(),p=pc();
  see(p,cheat,"sumiu.exe");
  V.want(sha256(cheat),{by:staff});
  assert.deepEqual(beat(p).amostras,[sha256(cheat)]);
  const r=await fetch(base+"/api/ac/amostra",{method:"POST",headers:{Authorization:"Bearer "+p.token,"Content-Type":"application/json"},body:JSON.stringify({sha256:sha256(cheat),falta:"sumiu"})});
  assert.deepEqual(await r.json(),{ok:true,noted:true});
  assert.equal(beat(p,Date.now()+V.ASK_GAP_MS*2).amostras,undefined);
  const page=await (await get(sOwner,"/admin/hidra?aba=cofre")).text();
  assert.match(page,/O arquivo sumiu do PC/);
});

test("alerta que aponta para um executável sem assinatura pede o arquivo; Hidra System desligado não pede nada",async()=>{
  const cheat=fakeExe(),p=pc();
  see(p,cheat,"inject.exe","C:\\Users\\x\\AppData\\Local\\Temp\\");
  const r=await fetch(base+"/api/ac/achados",{method:"POST",headers:{Authorization:"Bearer "+p.token,"Content-Type":"application/json"},
    body:JSON.stringify({boot_id:"boot-cofre-0001",findings:[{code:"INJECTOR_IMPORTS",severity:"high",label:"Injetor",detail:"C:\\Users\\x\\AppData\\Local\\Temp\\inject.exe"}]})});
  assert.equal(r.status,200);
  assert.equal(store.row("SELECT reason FROM hidra_samples WHERE sha256=?",sha256(cheat)).reason,"alerta");
  hidra.setPaused(owner,true);
  try{
    assert.equal(beat(p).amostras,undefined,"desligado: nada é pedido");
    assert.deepEqual(await (await upload(p,cheat)).json(),{ok:true,paused:true,accepted:0,id:null});
  }finally{hidra.setPaused(owner,false);}
  assert.deepEqual(beat(p).amostras,[sha256(cheat)]);
});

test("baixar: só o dono, num .zip com a senha infected; a staff pede o arquivo pela página do jogador",async()=>{
  const cheat=fakeExe(20000),p=pc();
  see(p,cheat,"aimbot.exe");
  // Página do jogador: botão "Pedir o arquivo".
  const page=await (await get(sStaff,"/admin/hidra/jogador/"+p.id+"?aba=arquivos")).text();
  assert.match(page,/Pedir o arquivo/);
  assert.equal((await post(sStaff,"/admin/hidra/cofre/pedir",{sha:sha256(cheat)})).status,302);
  assert.equal(store.row("SELECT reason,requested_by FROM hidra_samples WHERE sha256=?",sha256(cheat)).requested_by,staff);
  assert.match(await (await get(sStaff,"/admin/hidra/jogador/"+p.id+"?aba=arquivos")).text(),/Pedido ao PC/);
  beat(p);
  assert.equal((await upload(p,cheat,{name:"aimbot.exe"})).status,200);
  // Staff comum não baixa nem apaga.
  assert.equal((await get(sStaff,"/admin/hidra/cofre/"+sha256(cheat)+".zip")).status,403);
  assert.equal((await post(sStaff,"/admin/hidra/cofre/apagar",{sha:sha256(cheat)})).status,403);
  const tab=await (await get(sStaff,"/admin/hidra?aba=cofre")).text();
  assert.ok(!tab.includes(sha256(cheat)+".zip"),"sem botão Baixar para a staff");
  assert.match(tab,/virustotal\.com\/gui\/file\//);
  // Dono baixa.
  const res=await get(sOwner,"/admin/hidra/cofre/"+sha256(cheat)+".zip");
  assert.equal(res.status,200);
  assert.equal(res.headers.get("content-type"),"application/zip");
  const zip=Buffer.from(await res.arrayBuffer());
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  assert.equal(zip.readUInt16LE(6)&1,1,"criptografado");
  const nameLen=zip.readUInt16LE(26),csize=zip.readUInt32LE(18);
  assert.equal(zip.subarray(30,30+nameLen).toString(),"aimbot.exe.amostra");
  const enc=zip.subarray(30+nameLen,30+nameLen+csize);
  const plain=V.zipCipher("infected").decrypt(enc);
  assert.equal(plain[11],(V.crc32(cheat)>>>24)&0xff,"byte de conferência da senha");
  assert.ok(zlib.inflateRawSync(plain.subarray(12)).equals(cheat),"o arquivo volta inteiro com a senha");
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.cofre.baixado'"));
  // 7-Zip (se existir neste PC) abre com a senha.
  const seven=["C:\\Program Files\\7-Zip\\7z.exe"].find(f=>fs.existsSync(f));
  if(seven){
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-zip-"));
    fs.writeFileSync(path.join(tmp,"a.zip"),zip);
    execFileSync(seven,["x","-pinfected","-y","-o"+tmp,path.join(tmp,"a.zip")],{stdio:"ignore"});
    assert.ok(fs.readFileSync(path.join(tmp,"aimbot.exe.amostra")).equals(cheat),"7-Zip abre com a senha infected");
  }
  // Dono apaga.
  assert.equal((await post(sOwner,"/admin/hidra/cofre/apagar",{sha:sha256(cheat)})).status,302);
  assert.equal(store.row("SELECT 1 x FROM hidra_samples WHERE sha256=?",sha256(cheat)),undefined);
});

test("Blob storage: com a chave, o arquivo sobe privado, some do disco e volta inteiro no download",async()=>{
  const calls=[],objects=new Map();
  V.setFetch(async(url,opt={})=>{
    const u=new URL(url);calls.push([opt.method||"GET",u.pathname]);
    const ok=(response)=>new Response(JSON.stringify({status:"success",response}),{status:200,headers:{"Content-Type":"application/json"}});
    if(u.host==="files.test")return new Response(objects.get(u.pathname.slice(1)),{status:200});
    assert.equal(opt.headers.Authorization,"chave-de-teste");
    if(opt.method==="POST"&&u.pathname==="/v1/objects"){
      assert.equal(u.searchParams.get("private"),"true");
      const file=opt.body.get("file");assert.match(file.name,/\.hac$/);
      const buf=Buffer.from(await file.arrayBuffer());
      assert.equal(u.searchParams.get("checksum_sha256"),sha256(buf));
      const id="prv/123/hidra-cofre/"+u.searchParams.get("name")+"_x";objects.set(id,buf);
      return ok({id,private:true,size:buf.length});
    }
    if(u.pathname==="/v1/objects/download")return ok({url:"https://files.test/"+u.searchParams.get("object")});
    if(opt.method==="DELETE"){objects.delete(JSON.parse(opt.body).object);return ok({});}
    return new Response("{}",{status:404});
  });
  process.env.HIDRA_BLOB_KEY="chave-de-teste";
  try{
    const cheat=fakeExe(30000),p=pc();
    see(p,cheat,"esp.exe");V.want(sha256(cheat),{by:staff});beat(p);
    assert.equal((await upload(p,cheat,{name:"esp.exe"})).status,200);
    for(let i=0;i<50&&store.row("SELECT place FROM hidra_samples WHERE sha256=?",sha256(cheat)).place!=="blob";i++)await new Promise(r=>setTimeout(r,20));
    const row=store.row("SELECT place,blob_id FROM hidra_samples WHERE sha256=?",sha256(cheat));
    assert.equal(row.place,"blob");assert.match(row.blob_id,/^prv\//);
    assert.equal(fs.existsSync(path.join(path.dirname(process.env.DB_PATH),"hidra","cofre",sha256(cheat)+".hac")),false,"saiu do disco do site");
    assert.equal(objects.get(row.blob_id).subarray(0,4).toString(),"HAC1","no Blob vai cifrado");
    const back=await V.readSample(sha256(cheat));
    assert.ok(back.data.equals(cheat));
    assert.match(await (await get(sOwner,"/admin/hidra?aba=cofre")).text(),/Blob storage da Square/);
    await V.remove(owner,sha256(cheat));
    assert.equal(objects.has(row.blob_id),false,"apagar tira do Blob");
    // O que já estava no disco antes da chave sobe sozinho, um por vez (puxado pelos sinais).
    assert.ok([...objects.keys()].every(k=>k.startsWith("prv/")));
    assert.ok(calls.some(([m,p])=>m==="DELETE"&&p==="/v1/objects"));
  }finally{delete process.env.HIDRA_BLOB_KEY;V.setFetch(null);}
});

test("limpeza: arquivo não marcado sai em 30 dias; marcado como cheat fica",async()=>{
  const a=fakeExe(),b=fakeExe();
  const p=pc();see(p,a,"a.exe");see(p,b,"b.exe");
  V.want(sha256(a),{by:staff});
  ass.addSignature(owner,{kind:"hash",value:sha256(b),label:"Cheat B",severity:"high"});
  beat(p,Date.now()+V.ASK_GAP_MS*5);
  assert.equal((await upload(p,a,{name:"a.exe"})).status,200);
  assert.equal((await upload(p,b,{name:"b.exe"})).status,200);
  V.purge(Date.now()+31*86400000);
  assert.equal(store.row("SELECT 1 x FROM hidra_samples WHERE sha256=?",sha256(a)),undefined,"não marcado saiu");
  assert.equal(store.row("SELECT status FROM hidra_samples WHERE sha256=?",sha256(b)).status,"stored","marcado ficou");
  const page=await (await get(sOwner,"/admin/hidra?aba=cofre")).text();
  assert.match(page,/Cofre de cheats/);assert.match(page,/Marcado como cheat/);
  assert.ok(page.includes('href="/admin/hidra?aba=cofre"'),"Cofre no menu do Hidra");
});

test("v1.19: staff forca e solta a familia de uma data do cofre pela aba Cofre",async()=>{
  // Revisao 2026-12-06: o "comum" usa dado que o PC informa; a staff pode forcar a data de volta para a politica.
  const sha=crypto.createHash("sha256").update("forcar-familia").digest("hex");
  store.run("INSERT INTO hidra_pe_stamps(sha256,source,ts,machine,repro,managed,device_id,first_seen) VALUES(?,'cofre',1736000000,34404,0,0,NULL,?)",sha,Date.now());
  const A=require("../src/hidra-assinaturas");
  assert.equal((await post(sStaff,"/admin/hidra/cofre/familia",{ts:"1736000000",acao:"forcar"})).status,302);
  assert.equal(A.forcedStamps()["1736000000"].by,staff);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='hidra.pe.forcar'"));
  assert.equal((await post(sStaff,"/admin/hidra/cofre/familia",{ts:"1736000000",acao:"soltar"})).status,302);
  assert.equal(A.forcedStamps()["1736000000"],undefined);
  // Data que nao veio do cofre nao e forcada.
  await post(sStaff,"/admin/hidra/cofre/familia",{ts:"1736000001",acao:"forcar"});
  assert.equal(A.forcedStamps()["1736000001"],undefined);
});
