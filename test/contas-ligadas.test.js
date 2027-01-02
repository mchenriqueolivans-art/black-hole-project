"use strict";
// Contas ligadas (dono, 2026-12-03): achar contas secundárias do Discord por navegador, PC do Hidra e internet.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-contas-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const L=require("../src/contas-ligadas");

let n=0;
const id=()=>"63000000000000"+String(1000+(++n));
const DAY=86400000;
const reasons=(a,b)=>(L.linkedAccounts(a).find(x=>x.discord_id===b)||{reasons:[]}).reasons.map(r=>r.kind);

test("mesmo navegador liga as contas; marca e internet ficam embaralhadas",()=>{
  const a=id(),b=id(),c=id();
  const nav=L.newBrowserId();
  L.record(a,{browserId:nav,ip:"200.1.1.1"});
  L.record(b,{browserId:nav,ip:"200.9.9.9"});
  L.record(c,{browserId:L.newBrowserId(),ip:"201.5.5.5"});
  assert.deepEqual(reasons(a,b),["browser"]);
  assert.deepEqual(reasons(a,c),[],"outro navegador e outra internet: sem ligação");
  const stored=store.all("SELECT value_hash FROM account_marks").map(r=>r.value_hash).join(" ");
  assert.ok(!stored.includes(nav)&&!stored.includes("200.1.1.1"),"nada guardado em texto puro");
  assert.equal(L.linkedAccounts(a)[0].strong,true);
});

test("mesma internet é pista fraca, vale 30 dias e some quando muita gente usa",()=>{
  const now=Date.now();
  const a=id(),b=id(),old=id();
  L.record(a,{ip:"177.7.7.7"},now);L.record(b,{ip:"177.7.7.7"},now);
  L.record(old,{ip:"177.7.7.7"},now-40*DAY);
  assert.deepEqual(reasons(a,b),["ip"]);
  assert.equal(L.linkedAccounts(a).find(x=>x.discord_id===b).strong,false);
  assert.deepEqual(reasons(a,old),[],"login de 40 dias atrás não conta");
  // lan house: mais de 5 contas na mesma internet não liga ninguém
  const lan=[id(),id(),id(),id(),id(),id()];
  for(const x of lan)L.record(x,{ip:"189.0.0.1"},now);
  assert.deepEqual(reasons(lan[0],lan[1]),[]);
});

test("mesmo PC no Hidra (peça igual) é pista forte; conta banida aparece marcada",()=>{
  const a=id(),b=id();
  const hw=s=>require("node:crypto").createHash("sha256").update(s).digest("hex");
  const ins=(who,board)=>store.run(`INSERT INTO hidra_devices(discord_id,token_hash,device_name,hw_machine,hw_board,hw_disk,app_version,build_hash,created_at,last_ip)
    VALUES(?,?,?,?,?,?,?,?,?,?)`,who,hw("t"+who),"PC",hw("m"+who),board,hw("d"+who),"1.0.0","",Date.now(),"");
  ins(a,hw("placa-igual"));ins(b,hw("placa-igual"));
  assert.deepEqual(reasons(a,b),["pc"]);
  assert.match(L.linkedAccounts(a)[0].reasons[0].text,/placa-mãe/);
  store.run("INSERT INTO hidra_bans(discord_id,kind,reason,created_by,created_at) VALUES(?,?,?,?,?)",b,"account","teste","1",Date.now());
  assert.equal(L.linkedAccounts(a)[0].banned,true);
});

test("Partida Valendo: visita única antiga não trava; uso de verdade trava; a staff solta um par (2 Jan 2027)",()=>{
  const dono=id(),amigo=id(),outro=id(),now=Date.now(),nav=L.newBrowserId();
  L.record(dono,{browserId:nav},now-30*DAY);L.record(dono,{browserId:nav},now);      // o dono usa o navegador sempre
  L.record(amigo,{browserId:nav},now-20*DAY);                                         // o amigo entrou uma vez, há 20 dias
  assert.equal(L.aparelhoEmComum([[dono],[amigo]],now),null,"visita única de 20 dias atrás não conta");
  assert.ok(L.aparelhoEmComum([[dono],[amigo]],now-10*DAY),"com 5 dias da visita ainda travava");
  L.record(outro,{browserId:nav},now-3*DAY);L.record(outro,{browserId:nav},now-1*DAY);  // visita recente
  assert.ok(L.aparelhoEmComum([[dono],[outro]],now),"visita recente trava");
  L.liberarPar("staff",dono,outro);
  assert.equal(L.aparelhoEmComum([[dono],[outro]],now),null,"par liberado pela staff não trava");
  assert.equal(L.linkedAccounts(dono).find(x=>x.discord_id===outro).liberada,true,"continua aparecendo para a staff, marcada");
  L.liberarPar("staff",outro,dono,false);
  assert.ok(L.aparelhoEmComum([[dono],[outro]],now),"voltar a travar desfaz");
  process.env.CONTAS_LIBERADAS=`${outro}:${dono}`;
  assert.equal(L.aparelhoEmComum([[dono],[outro]],now),null,"par da variável CONTAS_LIBERADAS também solta");
  delete process.env.CONTAS_LIBERADAS;
});
