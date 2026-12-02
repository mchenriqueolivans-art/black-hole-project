"use strict";
// Hidra Ant Cheater (Hidra AC): pareamento, sinal, achados, prints e banimentos (dono, 2026-12-01).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-hidra-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const hidra=require("../src/hidra-ac");

let n=0;
function user(){const id="63000000000000"+String(1000+(++n));community.syncDiscordProfile({id,username:"h"+n,global_name:"Jogador "+n});return id;}
const hex=s=>crypto.createHash("sha256").update("hidra:"+s).digest("hex");
const hw=(tag)=>({machine:hex("m"+tag),board:hex("b"+tag),disk:hex("d"+tag)});
const T0=Date.UTC(2027,0,10,12,0,0);
function paired(id=user(),tag=String(n),now=T0){
  const {code}=hidra.createPairCode(id,now);
  const r=hidra.pair({code,hwid:hw(tag),device_name:"PC "+tag,app_version:"1.0.0",build_hash:hex("exe")},{now:now+1000});
  return {id,token:r.token,device:hidra.authDevice("Bearer "+r.token),r};
}
const beat=(d,seq,extra={},now=T0+5000)=>hidra.heartbeat(d,{seq,boot_id:"boot-aaaa-1111",state:"protegido",app_version:"1.0.0",
  services:[{name:"SysMain",running:true,start:"auto"},{name:"DiagTrack",running:false,start:"manual"}],game:{id:"superhero",running:true},...extra},{now});

test("código: 8 letras, uso único, vence em 10 minutos e aceita traço/minúsculas",()=>{
  const id=user();
  const {code,expiresAt}=hidra.createPairCode(id,T0);
  assert.match(code,/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(expiresAt,T0+10*60*1000);
  assert.equal(hidra.normalizeCode(code.toLowerCase().replace("-"," ")),code.replace("-",""));
  const r=hidra.pair({code:code.toLowerCase(),hwid:hw("a"),device_name:"PC",app_version:"1.0.0"},{now:T0+1000});
  assert.match(r.token,/^[a-f0-9]{64}$/);
  assert.equal(r.player.discord_id,id);
  assert.ok(r.policy.required_services.length===8);
  assert.throws(()=>hidra.pair({code,hwid:hw("a"),app_version:"1.0.0"},{now:T0+2000}),e=>e.code==="invalid_code","uso único");
  const late=hidra.createPairCode(id,T0);
  assert.throws(()=>hidra.pair({code:late.code,hwid:hw("a"),app_version:"1.0.0"},{now:T0+11*60*1000}),e=>e.code==="invalid_code","vencido");
});

test("código novo invalida o anterior; limite por hora; versão velha recusada",()=>{
  const id=user();
  const a=hidra.createPairCode(id,T0),b=hidra.createPairCode(id,T0+1);
  assert.throws(()=>hidra.pair({code:a.code,hwid:hw("x"),app_version:"1.0.0"},{now:T0+2}),e=>e.code==="invalid_code");
  assert.throws(()=>hidra.pair({code:b.code,hwid:hw("x"),app_version:"0.9.9"},{now:T0+3}),e=>e.status===426);
  for(let i=0;i<4;i++)hidra.createPairCode(id,T0+10+i);
  assert.throws(()=>hidra.createPairCode(id,T0+20),e=>e.status===429);
  assert.ok(hidra.versionAtLeast("1.10.0","1.9.9")&&!hidra.versionAtLeast("1.0","1.0.1"));
});

test("token: só Bearer válido; desconectar pelo site derruba o app",()=>{
  const p=paired();
  assert.throws(()=>hidra.authDevice("Bearer "+"0".repeat(64)),e=>e.status===401);
  assert.throws(()=>hidra.authDevice("Basic abc"),e=>e.status===401);
  assert.equal(hidra.devicesFor(p.id).length,1);
  assert.ok(hidra.revokeDevice(p.id,p.device.id,{now:T0+9000}));
  assert.throws(()=>hidra.authDevice("Bearer "+p.token),e=>e.code==="revoked");
  // Guardamos só o hash do token.
  assert.equal(store.row("SELECT COUNT(*) n FROM hidra_devices WHERE token_hash=?",p.token).n,0);
});

test("mesmo PC pareado de novo substitui o aparelho antigo",()=>{
  const id=user();
  const first=paired(id,"same");
  const second=paired(id,"same",T0+60000);
  assert.throws(()=>hidra.authDevice("Bearer "+first.token),e=>e.code==="revoked");
  assert.equal(hidra.authDevice("Bearer "+second.token).id,second.device.id);
});

test("sinal: seq crescente por abertura do app, guarda jogo e serviços, devolve comando da staff",()=>{
  const p=paired();
  const r=beat(p.device,1);
  assert.equal(r.next_seconds,hidra.POLICY.heartbeat_seconds);
  assert.equal(r.command,null);
  const dev=()=>hidra.authDevice("Bearer "+p.token);
  assert.throws(()=>beat(dev(),1),e=>e.status===409,"seq repetido");
  hidra.requestCommand("admin",p.device.id,"print");
  assert.equal(beat(dev(),2).command,"print");
  // Nova abertura do app (boot_id novo) recomeça o seq.
  assert.equal(hidra.heartbeat(dev(),{seq:1,boot_id:"boot-bbbb-2222",app_version:"1.0.0"},{now:T0+6000}).command,null);
  const board=hidra.liveBoard({now:T0+7000}).devices.find(d=>d.id===p.device.id);
  assert.equal(board.online,true);
  assert.equal(board.game_id,null,"último sinal sem jogo aberto");
  assert.throws(()=>hidra.heartbeat(dev(),{seq:0,boot_id:"x"},{now:T0}),e=>e.status===400);
});

test("painel ao vivo: serviço desligado, alerta, sem sinal e fechou o app",()=>{
  const p=paired();
  beat(p.device,1);
  let d=hidra.liveBoard({now:T0+6000}).devices.find(x=>x.id===p.device.id);
  assert.equal(d.status,"servicos");
  assert.deepEqual(d.servicesOff,["DiagTrack"]);
  hidra.addFindings(p.device,{findings:[{code:"PROCESS_MATCH",severity:"high",label:"Cheat Engine",detail:"cheatengine.exe"}]},{now:T0+6000});
  d=hidra.liveBoard({now:T0+7000}).devices.find(x=>x.id===p.device.id);
  assert.equal(d.status,"alerta");
  assert.equal(d.open_alerts,1);
  d=hidra.liveBoard({now:T0+5000+hidra.ONLINE_MS+1}).devices.find(x=>x.id===p.device.id);
  assert.equal(d.status,"sem-sinal");
  hidra.stop(p.device,{now:T0+8000});
  d=hidra.liveBoard({now:T0+9000}).devices.find(x=>x.id===p.device.id);
  assert.equal(d.status,"fechou");
});

test("achados: códigos desconhecidos ignorados, repetidos somam, aparelho (cabo) aceito",()=>{
  const p=paired();
  const f={code:"DEVICE_MATCH",severity:"high",label:"Placa FPGA Xilinx (possível DMA)",detail:"PCI\\VEN_10EE&DEV_0666"};
  assert.equal(hidra.addFindings(p.device,{findings:[f,{code:"HACK_THE_PLANET",severity:"high"}]},{now:T0}).accepted,1);
  hidra.addFindings(p.device,{findings:[f]},{now:T0+60000});
  const rows=hidra.findings({status:"all",discordId:p.id});
  assert.equal(rows.length,1);
  assert.equal(rows[0].hits,2);
  // Depois de 30 min vira um alerta novo.
  hidra.addFindings(p.device,{findings:[f]},{now:T0+60000+31*60000});
  assert.equal(hidra.findings({status:"all",discordId:p.id}).length,2);
  assert.throws(()=>hidra.addFindings(p.device,{findings:Array(51).fill(f)}),e=>e.status===400);
  hidra.decideFinding("admin",rows[0].id,"dismiss",{note:"Arduino do volante"});
  assert.equal(hidra.findings({status:"dismissed",discordId:p.id}).length,1);
  assert.throws(()=>hidra.decideFinding("admin",rows[0].id,"apagar"),e=>e.status===400);
});

test("print: só JPEG até 2 MB, guarda arquivo e respeita intervalo",()=>{
  const p=paired();
  const jpeg=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(500,7)]);
  const {id}=hidra.savePrint(p.device,jpeg,{reason:"periodico",now:T0});
  const file=hidra.printFile(id);
  assert.ok(file&&fs.readFileSync(file.full).equals(jpeg));
  assert.throws(()=>hidra.savePrint(p.device,jpeg,{reason:"periodico",now:T0+1000}),e=>e.status===429);
  assert.doesNotThrow(()=>hidra.savePrint(p.device,jpeg,{reason:"achado",now:T0+1000}),"print de achado não espera");
  assert.throws(()=>hidra.savePrint(p.device,Buffer.alloc(500,1),{now:T0+60000}),e=>e.code==="invalid_image");
  assert.throws(()=>hidra.savePrint(p.device,Buffer.alloc(hidra.PRINT_MAX_BYTES+1,0xFF),{now:T0+60000}),e=>e.status===413);
  // Limpeza de 7 dias apaga arquivo e registro.
  assert.ok(hidra.purgeOld(T0+8*86400000)>=2);
  assert.equal(hidra.printFile(id),null);
  assert.equal(fs.existsSync(file.full),false);
});

test("banimento: conta e máquina (2 de 3 componentes), outra conta no mesmo PC também cai; reversível",()=>{
  const p=paired(user(),"banido");
  hidra.ban("admin",p.id,"Cheat Engine aberto na final",{now:T0});
  assert.throws(()=>hidra.authDevice("Bearer "+p.token),e=>e.code==="banned");
  assert.throws(()=>hidra.createPairCode(p.id,T0+1),e=>e.code==="banned");
  // Conta nova, mesmo PC, só o disco trocado: 2 de 3 batem.
  const other=user();
  const {code}=hidra.createPairCode(other,T0+2);
  const spoofed={...hw("banido"),disk:hex("outro-disco")};
  assert.throws(()=>hidra.pair({code,hwid:spoofed,app_version:"1.0.0"},{now:T0+3}),e=>e.code==="banned");
  // Só 1 de 3 igual não basta (placa-mãe genérica pode repetir).
  const c2=hidra.createPairCode(other,T0+4);
  assert.doesNotThrow(()=>hidra.pair({code:c2.code,hwid:{machine:hex("novo"),board:hw("banido").board,disk:hex("novo-disco")},app_version:"1.0.0"},{now:T0+5}));
  assert.equal(hidra.bans().filter(b=>b.discord_id===p.id).length,1,"lista mostra a conta uma vez");
  assert.ok(hidra.liftBan("admin",p.id,{now:T0+6})>=2);
  assert.doesNotThrow(()=>hidra.authDevice("Bearer "+p.token));
  assert.throws(()=>hidra.ban("admin",p.id,"x"),e=>e.code==="invalid_reason");
});

test("campeonato: participantes = capitão + jogadores vinculados; quem não abriu o app aparece",()=>{
  const captain=user(),mate=user(),absent=user();
  const t=store.createTournament({guildId:"1",gameId:"superhero",ownerId:captain,title:"Copa Hidra",startsAt:new Date(T0+86400000).toISOString(),
    mode:"squad",teamSize:3,capacity:10,feeCents:0,rounds:1,vehicle:"Livre",first:"x",second:"x",mvp:"x",banner:null}).id;
  const rid=Number(store.run("INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status) VALUES(?,?,?,?,?)",t,captain,"Cap","Time H","confirmed").lastInsertRowid);
  store.run("INSERT INTO players(registration_id,game_name,discord_id) VALUES(?,?,?)",rid,"mate",mate);
  store.run("INSERT INTO players(registration_id,game_name,discord_id) VALUES(?,?,?)",rid,"ausente",absent);
  const ids=hidra.participants(t);
  assert.deepEqual(new Set(ids),new Set([captain,mate,absent]));
  paired(captain,"cap");paired(mate,"mate");
  const board=hidra.liveBoard({tournamentId:t,now:T0+2000});
  assert.deepEqual(new Set(board.devices.map(d=>d.discord_id)),new Set([captain,mate]));
  assert.deepEqual(board.missing.map(m=>m.discord_id),[absent]);
});

test("alerta grave novo avisa a staff no Discord (1 aviso por PC a cada 5 min); médio e repetido não avisam",async()=>{
  const sent=[];
  hidra.setNotifier(alert=>{sent.push(alert);return true;});
  try{
    const p=paired();
    hidra.addFindings(p.device,{findings:[{code:"SERVICE_STOPPED",severity:"medium",label:"SysMain",detail:"parado"}]},{now:T0});
    await new Promise(r=>setImmediate(r));
    assert.equal(sent.length,0,"médio não avisa");
    const grave={code:"DRIVER_MATCH",severity:"high",label:"Driver do Cheat Engine",detail:"dbk64.sys"};
    hidra.addFindings(p.device,{findings:[grave]},{now:T0+1000});
    await new Promise(r=>setImmediate(r));
    assert.equal(sent.length,1);
    assert.match(sent[0].title,/alerta grave/);
    assert.ok(sent[0].fields.some(([k,v])=>k==="Driver do Cheat Engine"&&v==="dbk64.sys"));
    hidra.addFindings(p.device,{findings:[{...grave,detail:"outro.sys"}]},{now:T0+2000});
    await new Promise(r=>setImmediate(r));
    assert.equal(sent.length,1,"segura 5 minutos por PC");
    hidra.addFindings(p.device,{findings:[{...grave,detail:"terceiro.sys"}]},{now:T0+6*60000});
    await new Promise(r=>setImmediate(r));
    assert.equal(sent.length,2);
  }finally{hidra.setNotifier(null);}
});

test("app que manda state 'parado' antes da 1ª varredura continua conectado; só /sair desconecta",()=>{
  const p=paired();
  hidra.heartbeat(p.device,{seq:1,boot_id:"boot-parado-0001",state:"parado",app_version:"1.0.0"},{now:T0});
  let d=hidra.liveBoard({now:T0+1000}).devices.find(x=>x.id===p.device.id);
  assert.equal(d.online,true);
  hidra.stop(p.device,{now:T0+2000});
  d=hidra.liveBoard({now:T0+3000}).devices.find(x=>x.id===p.device.id);
  assert.equal(d.status,"fechou");
  // Reabriu o app: o sinal novo limpa o "fechou".
  hidra.heartbeat(hidra.authDevice("Bearer "+p.token),{seq:1,boot_id:"boot-parado-0002",state:"protegido",app_version:"1.0.0"},{now:T0+4000});
  d=hidra.liveBoard({now:T0+5000}).devices.find(x=>x.id===p.device.id);
  assert.equal(d.online,true);
});

test("vários monitores: o sinal guarda quantos são, o print aceita até 3 MB e registra os monitores",()=>{
  const p=paired();
  hidra.heartbeat(p.device,{seq:1,boot_id:"boot-mon-0001",app_version:"1.0.0",monitors:3},{now:T0});
  assert.equal(hidra.liveBoard({now:T0+1000}).devices.find(x=>x.id===p.device.id).monitors,3);
  const big=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(2.5*1024*1024,1)]);
  const {id}=hidra.savePrint(p.device,big,{reason:"pedido",monitors:3,now:T0+2000});
  assert.equal(store.row("SELECT monitors FROM hidra_prints WHERE id=?",id).monitors,3);
  // Sinal sem o campo (app antigo) não apaga a contagem.
  hidra.heartbeat(hidra.authDevice("Bearer "+p.token),{seq:2,boot_id:"boot-mon-0001",app_version:"1.0.0"},{now:T0+3000});
  assert.equal(hidra.liveBoard({now:T0+3500}).devices.find(x=>x.id===p.device.id).monitors,3);
});

test("segurança: app que não é o oficial, sinal de outro PC e Hidra derrubado com o jogo aberto",()=>{
  const p=paired(user(),"seg");
  hidra.rememberBuilds([hex("oficial-1.1.0")]);
  const beat=(seq,extra)=>hidra.heartbeat(hidra.authDevice("Bearer "+p.token),{seq,boot_id:"boot-seg-00001",app_version:"1.1.0",...extra},{now:T0+seq*1000});
  beat(1,{build_hash:hex("oficial-1.1.0"),hwid:hw("seg")});
  assert.equal(hidra.findings({status:"all",discordId:p.id}).length,0,"oficial e mesmo PC: nada");
  beat(2,{build_hash:hex("modificado"),hwid:hw("seg")});
  assert.ok(hidra.findings({status:"all",discordId:p.id}).some(f=>f.code==="APP_UNOFFICIAL"&&f.severity==="high"));
  beat(3,{build_hash:hex("oficial-1.1.0"),hwid:{machine:hex("outro"),board:hex("outra-placa"),disk:hw("seg").disk}});
  assert.ok(hidra.findings({status:"all",discordId:p.id}).some(f=>f.code==="DEVICE_MISMATCH"),"2 de 3 peças diferentes");
  // Jogo aberto e o app some: vigia acusa uma vez.
  beat(4,{build_hash:hex("oficial-1.1.0"),game:{id:"valorant",running:true}});
  const silent=()=>hidra.findings({status:"all",discordId:p.id}).filter(f=>f.code==="APP_SILENT_IN_GAME");
  hidra.watchdog(T0+4000+20000);
  assert.equal(silent().length,0,"ainda dentro dos 45 s");
  hidra.watchdog(T0+4000+60000);
  hidra.watchdog(T0+4000+90000);
  assert.equal(silent().length,1,"acusa uma vez, sem repetir");
  assert.match(silent()[0].detail,/VALORANT/);
  // Fechou pelo menu com o jogo aberto: médio.
  const q=paired(user(),"seg2");
  hidra.heartbeat(q.device,{seq:1,boot_id:"boot-seg-00002",app_version:"1.1.0",game:{id:"fortnite",running:true}},{now:T0});
  hidra.stop(hidra.authDevice("Bearer "+q.token),{now:T0+1000});
  hidra.watchdog(T0+60000);
  assert.ok(hidra.findings({status:"all",discordId:q.id}).some(f=>f.code==="APP_CLOSED_IN_GAME"&&f.severity==="medium"));
});

test("limpar histórico de um jogador só apaga o dele",()=>{
  const a=paired(user(),"wa"),b=paired(user(),"wb");
  for(const p of [a,b])hidra.addFindings(p.device,{findings:[{code:"PROCESS_MATCH",severity:"high",label:"X",detail:"x.exe"}]},{now:T0});
  const counts=hidra.wipePlayer("admin",a.id);
  assert.equal(counts.findings,1);
  assert.equal(hidra.findings({status:"all",discordId:a.id}).length,0);
  assert.equal(hidra.findings({status:"all",discordId:b.id}).length,1,"o outro jogador continua");
  assert.ok(hidra.authDevice("Bearer "+a.token),"PC continua conectado");
  assert.throws(()=>hidra.wipePlayer("admin","abc"),/Conta inválida/);
});
