"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC protocolo v1.19 (app 1.17.0, 2026-12-06): 4 fontes novas que sao PISTA para a staff, nunca banimento.
//  - Uso de dados (SRUM): secao uso_dados da telagem e os achados DATA_USAGE_MATCH/DATA_USAGE_GONE;
//  - data de compilacao (TimeDateStamp do PE): migracao 49, pe_ts em /api/ac/arquivos, familias vindas do cofre
//    na politica (signatures.pe_timestamps) e o achado PE_STAMP_MATCH;
//  - eventos 500/501 do NTFS: NTFS_USN_DELETED (limpeza de rastro) e NTFS_USN_CREATED;
//  - nome sem sentido: RANDOM_NAME_EXE.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-v119-")),"v.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
delete process.env.HIDRA_BLOB_KEY;
const community=require("../src/community"); // roda as migracoes
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const ass=require("../src/hidra-assinaturas");
const cofre=require("../src/hidra-cofre");
const telagem=require("../src/hidra-telagem");
const regras=require("../src/hidra-regras");
const burla=require("../src/hidra-burla");
const pe=require("../src/hidra-pe");
const {makePe,makeAppHost}=require("./hidra-pe-fixture");

const org="5555555555555557901";
ass.setAutoBanNotifier(()=>{});
hidra.setNotifier(async()=>true);
let n=0,seq=0;
const hex=s=>crypto.createHash("sha256").update("v119:"+s).digest("hex");
const sha256=b=>crypto.createHash("sha256").update(b).digest("hex");
function pc(){
  const id="2222222222222229"+String(100+(++n));
  community.syncDiscordProfile({id,username:"V"+n,global_name:"V"+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const {token}=hidra.pair({code,hwid:{machine:hex("m"+n),board:hex("b"+n),disk:hex("d"+n)},device_name:"PC-V"+n,app_version:"1.17.0"});
  return {id,device:()=>hidra.authDevice("Bearer "+token)};
}
const beat=p=>hidra.heartbeat(p.device(),{seq:++seq,boot_id:"boot-v119-0001",app_version:"1.17.0"});
const fileOf=(sha,extra={})=>({sha256:sha,name:"menu.exe",path:"C:\\Users\\x\\Downloads\\menu.exe",size:100,signer:"",source:"downloads",...extra});
const stampOf=(sha,source)=>store.row("SELECT * FROM hidra_pe_stamps WHERE sha256=? AND source=?",sha,source);
const plan=(sql,...args)=>store.all("EXPLAIN QUERY PLAN "+sql,...args).map(r=>r.detail).join(" | ");
const NEW_CODES=["DATA_USAGE_MATCH","DATA_USAGE_GONE","PE_STAMP_MATCH","NTFS_USN_DELETED","NTFS_USN_CREATED","RANDOM_NAME_EXE"];
const short=ms=>new Date(ms).toISOString().slice(0,16).replace("T"," ")+"Z";
const fams=()=>ass.policy().signatures.pe_timestamps;

/** O PC manda o arquivo que o site pediu (mesmo caminho do /api/ac/amostra). */
function upload(p,buf,name="loader.exe"){
  ass.addFiles(p.device(),{files:[fileOf(sha256(buf),{name,path:"C:\\Users\\x\\Downloads\\"+name,size:buf.length})]});
  cofre.want(sha256(buf),{reason:"pedido",by:org});
  assert.ok((beat(p).amostras||[]).includes(sha256(buf)),"o sinal pede o arquivo");
  return cofre.receive(p.device(),{sha:sha256(buf),name,gz:zlib.gzipSync(buf)});
}

// ---- migracao 49 ----------------------------------------------------------------------------------------------------
test("migracao 49 cria hidra_pe_stamps e o indice por data; a busca por data usa o indice",()=>{
  assert.ok(store.row("SELECT 1 x FROM schema_migrations WHERE version=49 AND name='hidra_datas_de_compilacao'"));
  const cols=store.all("PRAGMA table_info(hidra_pe_stamps)").map(c=>c.name);
  assert.deepEqual(cols,["sha256","source","ts","machine","repro","managed","device_id","first_seen"]);
  const idx=store.all("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='hidra_pe_stamps'").map(r=>r.name);
  assert.ok(idx.includes("hidra_pe_stamps_ts"));
  assert.throws(()=>store.run("INSERT INTO hidra_pe_stamps(sha256,source,ts,first_seen) VALUES('x','outra',1,1)"),/CHECK/i);
  const p1=plan(`SELECT COUNT(DISTINCT x.device_id) FROM hidra_pe_stamps q JOIN hidra_file_sightings x ON x.sha256=q.sha256
    WHERE q.ts=? AND q.repro=0 AND q.managed=0`,1733412345);
  assert.match(p1,/hidra_pe_stamps_ts/,p1);
  const p2=plan("SELECT ts FROM hidra_pe_stamps WHERE ts=? AND source='cofre'",1733412345);
  assert.match(p2,/hidra_pe_stamps_ts/,p2);
});

// ---- /api/ac/arquivos -----------------------------------------------------------------------------------------------
test("arquivos: pe_ts/pe_maq/pe_repro validados; so data aproveitavel vira linha 'app'; primeiro relato vale",()=>{
  const p=pc();
  const good=hex("good"),repro=hex("repro"),junk=[hex("j1"),hex("j2"),hex("j3"),hex("j4"),hex("j5"),hex("j6")],old=hex("old");
  const r=ass.addFiles(p.device(),{files:[
    fileOf(good,{pe_ts:1733412345,pe_maq:34404}),
    fileOf(repro,{pe_ts:1733412345,pe_maq:34404,pe_repro:true}),
    fileOf(junk[0],{pe_ts:"1733412345"}),fileOf(junk[1],{pe_ts:-5}),fileOf(junk[2],{pe_ts:4294967296}),
    fileOf(junk[3],{pe_ts:1733412345.5}),fileOf(junk[4],{pe_ts:0}),fileOf(junk[5],{pe_ts:0x6ada71a9}),
    fileOf(old)
  ]});
  assert.equal(r.accepted,9,"app antigo e campos estragados nao derrubam o envio");
  const g=stampOf(good,"app");
  assert.equal(g.ts,1733412345);assert.equal(g.machine,34404);assert.equal(g.repro,0);assert.equal(g.device_id,p.device().id);
  for(const s of [repro,...junk,old])assert.equal(stampOf(s,"app"),undefined,"nada gravado para "+s.slice(0,6));
  // pe_maq estragado vira 0 (qualquer Machine).
  const m=hex("maq");
  ass.addFiles(p.device(),{files:[fileOf(m,{pe_ts:1733412000,pe_maq:70000})]});
  assert.equal(stampOf(m,"app").machine,0);
  // Relato diferente para o mesmo arquivo (outro PC) e ignorado.
  const q=pc();
  ass.addFiles(q.device(),{files:[fileOf(good,{pe_ts:1700000000,pe_maq:332})]});
  assert.equal(stampOf(good,"app").ts,1733412345);
  assert.equal(stampOf(good,"cofre"),undefined,"o app nunca grava como cofre");
});

test("arquivos: fontes novas rastro e uso_dados ficam; desconhecida continua virando process",()=>{
  const p=pc();
  const a=hex("rastro"),b=hex("uso"),c=hex("x");
  ass.addFiles(p.device(),{files:[fileOf(a,{source:"rastro"}),fileOf(b,{source:"uso_dados"}),fileOf(c,{source:"outra"})]});
  const src=sha=>store.row("SELECT source FROM hidra_file_sightings WHERE sha256=? AND device_id=?",sha,p.device().id).source;
  assert.equal(src(a),"rastro");assert.equal(src(b),"uso_dados");assert.equal(src(c),"process");
});

// ---- cofre e familias -----------------------------------------------------------------------------------------------
test("cofre: o arquivo guardado grava a data lida do proprio arquivo; nao PE grava 0",()=>{
  const p=pc();
  const exe=makePe({ts:1730000000});
  assert.deepEqual(upload(p,exe),{stored:true});
  const s=stampOf(sha256(exe),"cofre");
  assert.equal(s.ts,1730000000);assert.equal(s.machine,34404);assert.equal(s.repro,0);assert.equal(s.managed,0);
  const notPe=Buffer.concat([Buffer.from("MZ"),crypto.randomBytes(3000)]);
  assert.deepEqual(upload(p,notPe,"x.exe"),{stored:true});
  assert.equal(stampOf(sha256(notPe),"cofre").ts,0,"marcado como lido (nao tenta de novo) e nunca vira familia");
});

test("familia: so data do cofre com hash marcado; tirar a marcacao tira a familia; a versao da politica muda",()=>{
  const p=pc();
  const exe=makePe({ts:1731111111});
  upload(p,exe,"vbr.exe");
  const v0=ass.policy().version;
  assert.ok(!fams().some(f=>f.ts===1731111111),"guardado mas nao marcado: nao e familia");
  // Data so informada pelo app (mesmo de um hash marcado) nunca vira familia.
  const appOnly=hex("app-only");
  ass.addFiles(p.device(),{files:[fileOf(appOnly,{pe_ts:1731222222,pe_maq:34404})]});
  ass.addSignature(org,{kind:"hash",value:appOnly,label:"So app",severity:"high"});
  assert.ok(!fams().some(f=>f.ts===1731222222));
  const id=ass.addSignature(org,{kind:"hash",value:sha256(exe),label:"Vbr",severity:"high"});
  const fam=fams().find(f=>f.ts===1731111111);
  assert.deepEqual(fam,{ts:1731111111,maq:34404,label:"Fam\u00edlia Vbr",severity:"medium"},"grave vira medio: e pista");
  const v1=ass.policy().version;
  assert.notEqual(v1,v0,"familia nova muda a versao: os apps baixam de novo");
  ass.removeSignature(org,id);
  assert.ok(!fams().some(f=>f.ts===1731111111),"tirou a marcacao, a familia sai");
  assert.notEqual(ass.policy().version,v1);
  // Gravidade leve continua leve.
  ass.addSignature(org,{kind:"hash",value:sha256(exe),label:"Vbr",severity:"low"});
  assert.equal(fams().find(f=>f.ts===1731111111).severity,"low");
});

test("familia: build reproduzivel, .NET e data da lista DENY nunca entram",()=>{
  const p=pc();
  for(const [label,exe] of [["Repro",makePe({ts:1732000001,repro:true})],["Net",makePe({ts:1732000002,clr:true})],["Apphost",makePe({ts:0x6ada71a9})]]){
    upload(p,exe,label+".exe");
    ass.addSignature(org,{kind:"hash",value:sha256(exe),label,severity:"medium"});
  }
  const ts=new Set(fams().map(f=>f.ts));
  assert.ok(!ts.has(1732000001)&&!ts.has(1732000002)&&!ts.has(0x6ada71a9));
});

test("familia: data comum (arquivos assinados de 3 contas) fica fora",()=>{
  const p=pc();
  const exe=makePe({ts:1733000000});
  upload(p,exe,"comum.exe");
  ass.addSignature(org,{kind:"hash",value:sha256(exe),label:"Comum",severity:"medium"});
  assert.ok(fams().some(f=>f.ts===1733000000));
  // Um programa assinado com a mesma data num PC so: ainda conta como familia.
  const a=pc(),b=pc(),c=pc();
  ass.addFiles(a.device(),{files:[fileOf(hex("signed-a"),{signer:"Empresa X",pe_ts:1733000000,pe_maq:34404})]});
  ass.invalidate();
  assert.ok(fams().some(f=>f.ts===1733000000),"1 conta so ainda nao e comum");
  ass.addFiles(b.device(),{files:[fileOf(hex("signed-b"),{signer:"Empresa Y",pe_ts:1733000000,pe_maq:34404})]});
  ass.invalidate();
  assert.ok(fams().some(f=>f.ts===1733000000),"revisao 2026-12-06: 2 contas ainda nao bastam");
  ass.addFiles(c.device(),{files:[fileOf(hex("signed-c"),{signer:"Empresa Z",pe_ts:1733000000,pe_maq:34404})]});
  ass.invalidate();
  assert.ok(!fams().some(f=>f.ts===1733000000),"3 contas: data comum");
});

test("familia: 'comum' nao conta conta banida, PC de teste nem arquivo marcado; a staff pode forcar a familia",()=>{
  // Revisao 2026-12-06: o autor do cheat manda SHAs inventados com a data do proprio build para a familia sumir.
  const p=pc();
  const exe=makePe({ts:1733100000});
  upload(p,exe,"alvo.exe");
  ass.addSignature(org,{kind:"hash",value:sha256(exe),label:"Alvo",severity:"high"});
  const has=()=>{ass.invalidate();return fams().some(f=>f.ts===1733100000);};
  assert.ok(has());
  const forge=(who,tag)=>ass.addFiles(who.device(),{files:[fileOf(hex("forjado-"+tag),{signer:"Microsoft Corporation",pe_ts:1733100000,pe_maq:34404})]});
  const x=pc(),y=pc(),z=pc();
  forge(x,"x");forge(y,"y");
  // A terceira conta e banida: nao conta.
  forge(z,"z");hidra.ban(org,z.id,"cheat confirmado");
  assert.ok(has(),"conta banida nao conta");
  // PC de teste da staff nao conta.
  const prev=process.env.HIDRA_OWNER_IDS;process.env.HIDRA_OWNER_IDS=org;
  try{
    const t=pc();forge(t,"t");require("../src/hidra-pc-teste").mark(org,t.device().id);
    assert.ok(has(),"PC de teste nao conta");
    // Arquivo que e ele mesmo um hash marcado como cheat nao conta como "programa comum".
    const m=pc();forge(m,"m");ass.addSignature(org,{kind:"hash",value:hex("forjado-m"),label:"Outro",severity:"medium"});
    assert.ok(has(),"hash marcado nao conta");
    // A quarta conta normal fecha 3: vira comum e sai da politica.
    const w=pc();forge(w,"w");
    assert.ok(!has(),"3 contas validas: comum");
    assert.ok(ass.commonStamps().has(1733100000));
    // A staff forca: volta para a politica (e a versao muda).
    const v=ass.policy().version;
    ass.forceFamily(org,1733100000,true);
    assert.ok(has(),"forcada pela staff");
    assert.notEqual(ass.policy().version,v);
    assert.equal(ass.forcedStamps()["1733100000"].by,org);
    // A tela do cofre mostra "forcada" e o botao de desfazer.
    const vault=require("../web/components/hidra-cofre").cofreTab({csrf:"t",userId:org},"/admin/hidra?aba=cofre");
    assert.match(vault,/for\u00e7ada pela staff/);
    assert.match(vault,/Desfazer for\u00e7ar/);
    ass.forceFamily(org,1733100000,false);
    assert.ok(!has(),"soltou: comum de novo");
    const vault2=require("../web/components/hidra-cofre").cofreTab({csrf:"t",userId:org},"/admin/hidra?aba=cofre");
    assert.match(vault2,/data comum \(programas assinados em 3 ou mais contas\): fora da pol\u00edtica/);
    assert.match(vault2,/For\u00e7ar fam\u00edlia/);
    // So data do cofre e aproveitavel pode ser forcada.
    assert.throws(()=>ass.forceFamily(org,1733100001,true),/invalid_stamp|cofre/);
    assert.throws(()=>ass.forceFamily(org,0,true),/invalid_stamp|cofre/);
  }finally{if(prev===undefined)delete process.env.HIDRA_OWNER_IDS;else process.env.HIDRA_OWNER_IDS=prev;}
});

test("familia: apphost/singlefilehost do .NET (qualquer versao do SDK) nunca vira familia",()=>{
  // Revisao 2026-12-06: a DENY so tinha o .NET 8.0.33. Um cheat em C# publicado com outra versao tem a data do
  // apphost, igual em todo app .NET daquela versao: virava PE_STAMP_MATCH em massa.
  const p=pc();
  const host=makeAppHost({ts:1738888888});
  upload(p,host,"cheat-csharp.exe");
  const s=stampOf(sha256(host),"cofre");
  assert.equal(s.managed,1,"gravado como .NET/stub");
  ass.addSignature(org,{kind:"hash",value:sha256(host),label:"CSharp",severity:"high"});
  assert.ok(!fams().some(f=>f.ts===1738888888));
});

test("retencao e 'Limpar' apagam a data informada pelo app junto com os arquivos vistos",()=>{
  const p=pc(),q=pc();
  ass.addFiles(p.device(),{files:[fileOf(hex("ret-p"),{pe_ts:1734000000,pe_maq:34404})]});
  ass.addFiles(q.device(),{files:[fileOf(hex("ret-q"),{pe_ts:1734000001,pe_maq:34404})]});
  assert.ok(stampOf(hex("ret-p"),"app"));
  hidra.wipePlayer(org,p.id);
  assert.equal(stampOf(hex("ret-p"),"app"),undefined,"Limpar do jogador");
  assert.ok(stampOf(hex("ret-q"),"app"),"o de outra conta fica");
  // Retencao: arquivo nao visto ha mais de 60 dias sai, e a data junto.
  store.run("UPDATE hidra_file_sightings SET last_seen=? WHERE sha256=?",Date.now()-61*86400000,hex("ret-q"));
  hidra.purgeOld();
  assert.equal(stampOf(hex("ret-q"),"app"),undefined,"retencao");
});

test("backfill: amostra antiga marcada sem data ganha a data lida do arquivo (ate 5 por vez)",async()=>{
  const p=pc();
  const list=[];
  for(let i=0;i<7;i++){
    const exe=makePe({ts:1734000000+i});
    upload(p,exe,"old"+i+".exe");
    ass.addSignature(org,{kind:"hash",value:sha256(exe),label:"Antigo "+i,severity:"medium"});
    list.push(sha256(exe));
  }
  // Como se as amostras fossem de antes da v1.19.
  for(const s of list)store.run("DELETE FROM hidra_pe_stamps WHERE sha256=? AND source='cofre'",s);
  assert.equal(await cofre.backfill(),5);
  assert.equal(await cofre.backfill(),2);
  for(let i=0;i<7;i++)assert.equal(stampOf(list[i],"cofre").ts,1734000000+i);
  assert.equal(await cofre.backfill(),0);
  ass.invalidate();
  assert.ok(fams().some(f=>f.ts===1734000006));
});

test("politica base: data_usage_days e lista fixa vazia; site sem familias manda lista vazia",()=>{
  assert.equal(hidra.POLICY.data_usage_days,30);
  assert.deepEqual(hidra.POLICY.signatures.pe_timestamps,[]);
  const pol=ass.policy();
  assert.equal(pol.data_usage_days,30);
  assert.ok(Array.isArray(pol.signatures.pe_timestamps)&&pol.signatures.pe_timestamps.length<=500);
  for(const f of pol.signatures.pe_timestamps){
    assert.ok(["low","medium"].includes(f.severity));
    assert.ok(pe.usable({ts:f.ts,repro:false,managed:false}));
  }
});

// ---- achados ----------------------------------------------------------------------------------------------------------
test("codigos novos aceitos, com teto de gravidade; nenhum bane sozinho",()=>{
  const p=pc();
  const findings=NEW_CODES.map((code,i)=>({code,severity:"high",label:"teste "+i,detail:"C:\\Users\\x\\Downloads\\aD2T54IRZJ0nDjkP"+i+".exe",data:{nome:"aD2T54IRZJ0nDjkP.exe"}}));
  const r=hidra.addFindings(p.device(),{findings});
  assert.equal(r.accepted,NEW_CODES.length,"o site antigo jogava fora estes codigos");
  const got=Object.fromEntries(hidra.findings({status:"all",discordId:p.id}).map(f=>[f.code,f.severity]));
  // Dono, 2026-12-06: prova "fraca" (aba Manual) nunca passa de leve: programa apagado e nome aleatorio.
  assert.equal(got.DATA_USAGE_MATCH,"medium");assert.equal(got.DATA_USAGE_GONE,"low");
  assert.equal(got.PE_STAMP_MATCH,"medium");assert.equal(got.RANDOM_NAME_EXE,"low");
  assert.equal(got.NTFS_USN_CREATED,"low");
  // Dono, 2026-12-06: limpeza de rastros entra leve; so sobe com o jogo aberto ou durante a analise da staff.
  assert.equal(got.NTFS_USN_DELETED,"low","limpeza entra leve fora da analise");
  assert.equal(hidra.activeBan({discordId:p.id}),null,"pista nunca bane");
  // E o arquivo conhecido aparece com esses codigos: continua sem ban (so hash Hacker confirmado bane).
  assert.ok(!hidra.NEVER_TRUSTED.has("PE_STAMP_MATCH")&&!hidra.NEVER_TRUSTED.has("RANDOM_NAME_EXE"));
});

test("PE_STAMP_MATCH medio aponta o caminho: o cofre pede o arquivo",()=>{
  const p=pc();
  const sha=hex("stamp-match"),where="C:\\Users\\x\\Downloads\\aD2T54IRZJ0nDjkP.exe";
  ass.addFiles(p.device(),{files:[fileOf(sha,{name:"aD2T54IRZJ0nDjkP.exe",path:where})]});
  cofre.fromFindings(p.device(),[{code:"PE_STAMP_MATCH",severity:"medium",label:"Pista: data de compila\u00e7\u00e3o igual a Fam\u00edlia Vbr",detail:where}]);
  assert.equal(store.row("SELECT reason FROM hidra_samples WHERE sha256=?",sha)?.reason,"alerta");
});

test("NTFS_USN_DELETED: antes de ativar o Hidra cai para leve; durante a analise da staff vira grave",()=>{
  const before=pc();
  const twoDaysAgo=Date.now()-2*86400000;
  hidra.addFindings(before.device(),{findings:[{code:"NTFS_USN_DELETED",severity:"high",label:"Di\u00e1rio USN apagado (evento 501)",
    detail:"D: por fsutil.exe em "+short(twoDaysAgo)+" (di\u00e1rio 0x1 \u2192 0x2)"}]});
  const f=hidra.findings({status:"all",discordId:before.id}).find(x=>x.code==="NTFS_USN_DELETED");
  assert.equal(f.severity,"low");
  const during=pc();
  const now=Date.now();
  hidra.startReview(org,during.id,{now});
  const t=now+2*60000;
  hidra.addFindings(during.device(),{findings:[{code:"NTFS_USN_DELETED",severity:"medium",label:"Di\u00e1rio USN apagado (evento 501)",
    detail:"D: por fsutil.exe em "+short(t)+" (di\u00e1rio 0x1 \u2192 0x2)"}]},{now:t+60000});
  const g=hidra.findings({status:"all",discordId:during.id}).find(x=>x.code==="NTFS_USN_DELETED");
  assert.equal(g.severity,"high");
  assert.match(g.label,/^Durante a an\u00e1lise/);
  assert.equal(hidra.activeBan({discordId:during.id}),null,"grave, mas sem banimento");
});

// ---- telagem ----------------------------------------------------------------------------------------------------------
test("telagem: secao uso_dados limpa (campos, numeros, teto) e campos novos nas outras secoes",()=>{
  const rows=Array.from({length:1005},(_,i)=>({caminho:"C:\\Users\\x\\Downloads\\a"+i+".exe",nome:"a"+i+".exe",enviados:"1234",recebidos:282066944,
    janela:"7d",existe:false,nome_aleatorio:true,compilado:"2026-11-30T21:14:05Z",lixo:"x"}));
  const r=telagem.sanitize({sections:{uso_dados:rows,processos:[{processo:"a.exe",caminho:"C:\\a.exe",compilado:"2026-11-30T21:14:05Z",nome_aleatorio:false}],
    drivers:[{nome:"x.sys",compilado:"2025-01-01T00:00:00Z"}],injecao:[{caminho:"C:\\i.exe",nome_aleatorio:true}]}});
  assert.equal(r.sections.uso_dados.length,1000);
  assert.equal(r.truncated.uso_dados,true);
  assert.deepEqual(r.sections.uso_dados[0],{caminho:"C:\\Users\\x\\Downloads\\a0.exe",nome:"a0.exe",enviados:1234,recebidos:282066944,janela:"7d",
    existe:false,compilado:"2026-11-30T21:14:05Z",nome_aleatorio:true});
  assert.equal(r.sections.processos[0].compilado,"2026-11-30T21:14:05Z");
  assert.equal(r.sections.processos[0].nome_aleatorio,false);
  assert.equal(r.sections.drivers[0].compilado,"2025-01-01T00:00:00Z");
  assert.equal(r.sections.injecao[0].nome_aleatorio,true);
  assert.equal(telagem.LABEL.uso_dados,"Uso de dados (internet por programa)");
  // Site antigo / app antigo: sem a secao, nada muda.
  assert.equal(telagem.sanitize({sections:{}}).sections.uso_dados,undefined);
});

test("telagem: analyze marca uso_dados (nome de cheat medio, apagado em pasta de usuario leve) e o 501 do fsutil",()=>{
  const rep=telagem.sanitize({sections:{
    uso_dados:[
      {caminho:"C:\\Users\\x\\Downloads\\cheatengine-x86_64.exe",nome:"cheatengine-x86_64.exe",enviados:1,recebidos:2,janela:"24h",existe:true},
      {caminho:"C:\\Users\\x\\Downloads\\glyqsikhawxoyzqr.exe",nome:"glyqsikhawxoyzqr.exe",enviados:1,recebidos:282066944,janela:"7d",existe:false,nome_aleatorio:true},
      {caminho:"C:\\Users\\x\\AppData\\Local\\Temp\\is-ABCD.tmp\\setup.exe",nome:"setup.exe",enviados:1,recebidos:2,janela:"7d",existe:false},
      {caminho:"Microsoft.WindowsStore_8wekyb3d8bbwe",enviados:1,recebidos:2,janela:"30d",existe:false},
      {caminho:"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",nome:"chrome.exe",enviados:1,recebidos:2,janela:"30d",existe:true}],
    eventos:[
      {log:"Microsoft-Windows-Ntfs/Operational",id:501,quando:"2026-12-06T10:00:00Z",mensagem:"Processo=fsutil.exe; Volume=D:; Diario=0x1; Usn=0x2"},
      {log:"Microsoft-Windows-Ntfs/Operational",id:501,quando:"2026-12-06T10:00:00Z",mensagem:"Processo=SearchIndexer.; Volume=C:; Diario=0x1; Usn=0x2"},
      {log:"System",id:501,mensagem:"Processo=fsutil.exe"}]}});
  const {flags}=telagem.analyze(rep);
  const at=(s,i)=>flags.filter(f=>f.section===s&&f.index===i);
  assert.equal(at("uso_dados",0)[0].severity,"medium","assinatura grave vira media: e o nome, nao o arquivo");
  assert.equal(at("uso_dados",1)[0].severity,"low");
  assert.match(at("uso_dados",1)[0].why,/nome sem sentido/);
  assert.equal(at("uso_dados",2).length,0,"instalador em Temp");
  assert.equal(at("uso_dados",3).length,0,"app da loja");
  assert.equal(at("uso_dados",4).length,0);
  assert.equal(at("eventos",0)[0].severity,"low","revisao 2026-12-06: so destaque; o alerta e o NTFS_USN_DELETED");
  assert.equal(at("eventos",1).length,0,"indexador do Windows");
  assert.equal(at("eventos",2).length,0,"501 de outro log");
});

test("telagem: o relatorio com uso_dados vira alerta REPORT_FLAG medio com o caminho, sem ban",()=>{
  const p=pc();
  const body=zlib.gzipSync(JSON.stringify({reason:"inicio",sections:{uso_dados:[
    {caminho:"C:\\Users\\x\\Downloads\\ksdumper.exe",nome:"ksdumper.exe",enviados:10,recebidos:20,janela:"2h",existe:true}]}}));
  telagem.saveReport(p.device(),body);
  const f=hidra.findings({status:"all",discordId:p.id}).find(x=>x.code==="REPORT_FLAG");
  assert.equal(f.severity,"medium");
  assert.equal(f.detail,"C:\\Users\\x\\Downloads\\ksdumper.exe");
  assert.equal(hidra.activeBan({discordId:p.id}),null);
});

test("telagem: 501 do fsutil antes de ativar o Hidra nao vira alerta medio (nem soma duas vezes)",()=>{
  const p=pc();
  const body=zlib.gzipSync(JSON.stringify({reason:"inicio",sections:{eventos:[
    {log:"Microsoft-Windows-Ntfs/Operational",id:501,quando:new Date(Date.now()-3600000).toISOString(),mensagem:"Processo=fsutil.exe; Volume=C:; Diario=0x1; Usn=0x2"}]}}));
  telagem.saveReport(p.device(),body);
  assert.equal(hidra.findings({status:"all",discordId:p.id}).filter(x=>x.code==="REPORT_FLAG").length,0);
});

// ---- regras, burla e painel -------------------------------------------------------------------------------------------
test("regras: fonte uso_dados (e dentro de executados) com existe e nome_aleatorio",()=>{
  assert.deepEqual(regras.FONTES.uso_dados,["telagem:uso_dados"]);
  assert.ok(regras.FONTES.executados.includes("telagem:uso_dados"));
  const parsed=regras.parse('regra "Loader apagado [[{nome}]]" {\n nivel = medio\n fonte = uso_dados\n existe = false\n nome_aleatorio = true\n}');
  assert.equal(parsed.errors.length,0,JSON.stringify(parsed.errors));
  const p=pc();
  const report={sections:{uso_dados:[{caminho:"C:\\Users\\x\\Downloads\\glyqsikhawxoyzqr.exe",nome:"glyqsikhawxoyzqr.exe",existe:false,nome_aleatorio:true},
    {caminho:"C:\\Users\\x\\Downloads\\obs64.exe",nome:"obs64.exe",existe:false,nome_aleatorio:false}]}};
  const fired=regras.run(p.device(),parsed,{report,dryRun:true});
  assert.equal(fired.length,1);
  assert.equal(fired[0].count,1);
  assert.match(fired[0].name,/glyqsikhawxoyzqr/);
});

test("roteiro de burla tem o teste do diario do disco (opcional)",()=>{
  const t=burla.TESTS.find(x=>x.key==="usn");
  assert.ok(t);assert.equal(t.core,false);
  assert.deepEqual(t.codes,["NTFS_USN_DELETED","USN_JOURNAL_RESET"]);
  assert.match(t.how,/fsutil usn deletejournal/);
});

test("painel: rotulo, etiqueta e explicacao de cada codigo novo; fsutil vira prova forte",()=>{
  const {CODE_LABEL}=require("../web/components/hidra");
  const X=require("../web/components/hidra-explica");
  for(const code of NEW_CODES){
    assert.ok(CODE_LABEL[code],"rotulo "+code);
    assert.ok(X.explain(code),"explicacao "+code);
  }
  assert.equal(CODE_LABEL.PE_STAMP_MATCH,"Mesma data de compila\u00e7\u00e3o de um cheat conhecido");
  assert.equal(CODE_LABEL.NTFS_USN_DELETED,"Di\u00e1rio do disco apagado (evento 501)");
  assert.equal(X.explain("RANDOM_NAME_EXE").forca,"fraca");
  assert.equal(X.explain("PE_STAMP_MATCH").forca,"media");
  assert.match(X.forcaBadge("NTFS_USN_DELETED","D: por fsutil.exe em 2026-12-06 10:00Z"),/data-forca="forte"/);
  assert.match(X.forcaBadge("NTFS_USN_DELETED","C: por SearchIndexer. em 2026-12-06 10:00Z"),/data-forca="media"/);
  // Revisao 2026-12-06: rebaixado para leve (antes de ativar o Hidra) nao mostra "Prova forte".
  const antes="D: por fsutil.exe em 2026-12-06 10:00Z (di\u00e1rio 0x1 \u2192 0x2) \u2014 antes de ativar o Hidra neste PC (pode ser o otimizador)";
  assert.match(X.forcaBadge("NTFS_USN_DELETED",antes,"low"),/data-forca="media"/);
  assert.match(X.forcaBadge("NTFS_USN_DELETED",antes),/data-forca="media"/,"sem gravidade: o texto basta");
  assert.match(X.forcaBadge("NTFS_USN_DELETED","D: por fsutil.exe em 2026-12-06 10:00Z","low"),/data-forca="media"/);
  assert.match(X.forcaBadge("NTFS_USN_DELETED","D: por fsutil.exe em 2026-12-06 10:00Z","high"),/data-forca="forte"/);
  // O painel passa a gravidade: o aviso rebaixado aparece sem "Prova forte".
  const q=pc();
  hidra.addFindings(q.device(),{findings:[{code:"NTFS_USN_DELETED",severity:"high",label:"Di\u00e1rio USN apagado (evento 501)",
    detail:"D: por fsutil.exe em "+short(Date.now()-2*86400000)+" (di\u00e1rio 0x1 \u2192 0x2)"}]});
  const fq=hidra.findings({status:"all",discordId:q.id}).find(x=>x.code==="NTFS_USN_DELETED");
  assert.equal(fq.severity,"low");
  assert.doesNotMatch(require("../web/components/hidra-explica").forcaBadge(fq.code,fq.detail,fq.severity),/forte/);
});

test("painel: arquivo mostra a data de compilacao; o cofre mostra quantos PCs tem a mesma data",()=>{
  const p=pc();
  const exe=makePe({ts:1735000000});
  upload(p,exe,"fam.exe");
  const q=pc();
  ass.addFiles(q.device(),{files:[fileOf(hex("same-date"),{pe_ts:1735000000,pe_maq:34404})]});
  const R=makePe({ts:1735000001,repro:true});
  upload(p,R,"repro.exe");
  ass.addSignature(org,{kind:"hash",value:sha256(exe),label:"Fam",severity:"medium"});
  // Nao executavel (ts 0) e data padrao do compilador (Delphi) com o motivo certo.
  const junk=Buffer.concat([Buffer.from("MZ"),crypto.randomBytes(500)]);
  upload(p,junk,"junk.exe");
  const delphi=makePe({ts:0x2A425E19});
  upload(p,delphi,"delphi.exe");
  // Amostra NAO marcada com data aproveitavel: sem "Familia" (nao esta na politica).
  const solta=makePe({ts:1735000002});
  upload(p,solta,"solta.exe");
  q.device();ass.addFiles(q.device(),{files:[fileOf(hex("same-date-2"),{pe_ts:1735000002,pe_maq:34404})]});
  const session={csrf:"t",userId:org};
  const files=require("../web/components/hidra-assinaturas").filesPanel(session,p.id,"/admin/hidra");
  assert.match(files,/Compilado em /);
  assert.match(files,/build reproduz\u00edvel: a data \u00e9 um hash/);
  assert.match(files,/sem data \(n\u00e3o \u00e9 execut\u00e1vel\)/);
  assert.match(files,/data padr\u00e3o do compilador/);
  assert.doesNotMatch(files,/build reproduz\u00edvel\/\.NET/,"texto antigo misturava os motivos");
  const vault=require("../web/components/hidra-cofre").cofreTab(session,"/admin/hidra?aba=cofre");
  assert.match(vault,/Fam\u00edlia: 2 PCs com a mesma data/);
  assert.equal((vault.match(/Fam\u00edlia: 2 PCs/g)||[]).length,1,"a amostra nao marcada nao aparece como familia");
});
