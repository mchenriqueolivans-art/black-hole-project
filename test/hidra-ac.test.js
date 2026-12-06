"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0"; // testes antigos usam apps 1.0–1.8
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
  const jpeg=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(500,7),Buffer.from([0xFF,0xD9])]);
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
  const big=Buffer.concat([Buffer.from([0xFF,0xD8,0xFF,0xE0]),Buffer.alloc(2.5*1024*1024,1),Buffer.from([0xFF,0xD9])]);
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
  // Os alertas graves acima deixaram a conta Suspeita e ligaram a análise sozinha (Frente 2); aqui o teste é da
  // queda comum (fora da análise), então ela é encerrada antes.
  assert.equal(hidra.reviewOf(p.id,T0+3000)?.by,hidra.AUTO_REVIEW_BY);
  hidra.stopReview("admin",p.id,{now:T0+3500});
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
  hidra.heartbeat(q.device,{seq:1,boot_id:"boot-seg-00002",app_version:"1.1.0",build_hash:hex("oficial-1.1.0"),game:{id:"fortnite",running:true}},{now:T0});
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

// ---- v1.11 (dono, 2026-12-02): bypass de "puxar a tomada / cabo USB que limpa tudo" ----------------
const dev=p=>hidra.authDevice("Bearer "+p.token);
const BUILD19=hex("oficial-1.9.0");
// O app oficial sempre manda a impressão digital (sem ela vira APP_UNOFFICIAL quando há versão publicada).
const sig11=(p,seq,boot,now,extra={})=>{
  if(!hidra.officialBuilds().has(BUILD19))hidra.rememberBuilds([...hidra.officialBuilds(),BUILD19]);
  return hidra.heartbeat(dev(p),{seq,boot_id:boot,app_version:"1.9.0",state:"protegido",build_hash:BUILD19,...extra},{now});
};
const codes=id=>hidra.findings({status:"all",discordId:id});
const iso=ms=>new Date(ms).toISOString();

test("v1.11 análise: botão abre 30 min, comando da staff abre 20, banimento põe os outros PCs 15 min; o sinal avisa o app",()=>{
  const a=paired(user(),"rv-a"),b=paired(user(),"rv-b"),c=paired(user(),"rv-c");
  sig11(a,1,"boot-rv-a-0001",T0);sig11(b,1,"boot-rv-b-0001",T0);sig11(c,1,"boot-rv-c-0001",T0);
  assert.equal(sig11(a,2,"boot-rv-a-0001",T0+1000).review,undefined,"sem análise: nada no sinal");
  const until=hidra.startReview("admin",a.id,{now:T0+2000});
  assert.equal(until,T0+2000+30*60000);
  assert.equal(sig11(a,3,"boot-rv-a-0001",T0+3000).review,true,"em análise: o app aperta a vigia");
  assert.equal(hidra.reviewOf(a.id,T0+3000).until,until);
  assert.ok(!hidra.reviewOf(a.id,until+1),"passou dos 30 min: acabou sozinha");
  hidra.stopReview("admin",a.id,{now:T0+4000});
  assert.equal(sig11(a,4,"boot-rv-a-0001",T0+5000).review,undefined,"encerrada pela staff");
  hidra.requestCommand("admin",b.device.id,"print",{now:T0+6000});
  assert.equal(hidra.reviewOf(b.id,T0+7000).until,T0+6000+20*60000,"comando da staff = 20 min de análise");
  hidra.ban("admin",c.id,"Aimbot",{now:T0+8000});
  assert.equal(hidra.reviewOf(a.id,T0+9000)?.by,"banimento","banimento põe os outros PCs conectados em análise");
  assert.equal(hidra.reviewOf(b.id,T0+9000).until,T0+6000+20*60000,"nunca encurta uma análise já aberta");
  assert.ok(!hidra.reviewOf(c.id,T0+9000),"o PC do banido não");
  assert.throws(()=>hidra.startReview("admin","abc"),/Conta inválida/);
  assert.throws(()=>hidra.startReview("admin",user()),e=>e.status===404,"conta sem PC");
});

test("v1.11 vigia: Hidra caído durante a análise é grave mesmo sem jogo; fechar pelo menu na análise também",()=>{
  const p=paired(user(),"rv-w");
  sig11(p,1,"boot-rv-w-0001",T0);
  hidra.startReview("admin",p.id,{now:T0+1000});
  sig11(p,2,"boot-rv-w-0001",T0+2000);
  hidra.watchdog(T0+2000+20000);
  assert.ok(!codes(p.id).some(f=>f.code==="APP_SILENT_IN_REVIEW"),"ainda dentro dos 45 s");
  hidra.watchdog(T0+2000+60000);hidra.watchdog(T0+2000+120000);
  const silent=codes(p.id).filter(f=>f.code==="APP_SILENT_IN_REVIEW");
  assert.equal(silent.length,1,"acusa uma vez");
  assert.equal(silent[0].severity,"high");
  // Volta e cai de novo: é outra queda, acusa de novo.
  sig11(p,3,"boot-rv-w-0001",T0+200000);
  hidra.watchdog(T0+200000+60000);
  assert.equal(codes(p.id).filter(f=>f.code==="APP_SILENT_IN_REVIEW").length,2,"cada queda acusa uma vez");
  // Fechar pelo menu durante a análise.
  const q=paired(user(),"rv-s");
  sig11(q,1,"boot-rv-s-0001",T0,{game:{id:"fortnite",running:true}});
  hidra.startReview("admin",q.id,{now:T0+500});
  hidra.stop(dev(q),{now:T0+1000});
  hidra.watchdog(T0+60000);
  const f=codes(q.id);
  assert.ok(f.some(x=>x.code==="APP_CLOSED_IN_REVIEW"&&x.severity==="high"&&/Fortnite/.test(x.detail)));
  assert.ok(!f.some(x=>x.code==="APP_CLOSED_IN_GAME"),"não repete como 'fechou com o jogo'");
  // Sem análise nem jogo: o vigia não acusa nada.
  const r=paired(user(),"rv-n");
  sig11(r,1,"boot-rv-n-0001",T0);
  hidra.watchdog(T0+60000);
  assert.equal(codes(r.id).length,0);
});

test("v1.11 sessão anterior: encerrado à força, tomada puxada com cabo USB antes, diário apagado, travou, desligou",()=>{
  // Encerrado à força com o jogo aberto (o vigia já tinha apagado game_id: game_seen_at lembra).
  const k=paired(user(),"pr-k");
  sig11(k,1,"boot-pr-k-0001",T0,{game:{id:"superhero",running:true}});
  hidra.watchdog(T0+60000);
  sig11(k,1,"boot-pr-k-0002",T0+120000,{prev_run:{boot_id:"boot-pr-k-0001",ended:"killed",last_beat_at:iso(T0)}});
  const killed=codes(k.id).find(f=>f.code==="APP_KILLED");
  assert.equal(killed?.severity,"high","com o jogo aberto: grave");
  assert.match(killed.detail,/jogo aberto/);
  // Encerrado à força fora do jogo: médio.
  const m=paired(user(),"pr-m");
  sig11(m,1,"boot-pr-m-0001",T0);
  sig11(m,1,"boot-pr-m-0002",T0+300000,{prev_run:{boot_id:"boot-pr-m-0001",ended:"killed",last_beat_at:iso(T0)}});
  assert.equal(codes(m.id).find(f=>f.code==="APP_KILLED")?.severity,"medium");
  // Tomada puxada durante a análise, com um pendrive removido 5 s antes do último registro.
  const w=paired(user(),"pr-w");
  sig11(w,1,"boot-pr-w-0001",T0);
  hidra.startReview("admin",w.id,{now:T0+1000});
  sig11(w,2,"boot-pr-w-0001",T0+10000);
  sig11(w,1,"boot-pr-w-0002",T0+600000,{prev_run:{boot_id:"boot-pr-w-0001",ended:"power",last_beat_at:iso(T0+12000),
    usb:[{at:iso(T0+7000),name:"SanDisk Cruzer",id:"USB\\VID_0781&PID_5567\\123"},{at:iso(T0-3600000),name:"Velho",id:"x"}]}});
  const wf=codes(w.id);
  assert.equal(wf.find(f=>f.code==="PC_POWER_CUT")?.severity,"high","tomada na análise: grave");
  const usb=wf.find(f=>f.code==="USB_PANIC");
  assert.equal(usb?.severity,"high");
  assert.match(usb.detail,/SanDisk Cruzer/);
  assert.doesNotMatch(usb.detail,/Velho/,"remoção antiga não conta");
  // Queda de energia sem jogo nem análise: leve (acontece).
  const e=paired(user(),"pr-e");
  sig11(e,1,"boot-pr-e-0001",T0);
  sig11(e,1,"boot-pr-e-0002",T0+600000,{prev_run:{boot_id:"boot-pr-e-0001",ended:"power",last_beat_at:iso(T0)}});
  assert.equal(codes(e.id).find(f=>f.code==="PC_POWER_CUT")?.severity,"low");
  // Diário apagado (o token ficou, o diário sumiu) ou trocado.
  const t=paired(user(),"pr-t");
  sig11(t,1,"boot-pr-t-0001",T0,{game:{id:"superhero",running:true}});
  sig11(t,1,"boot-pr-t-0002",T0+300000,{prev_run:{missing:true}});
  assert.equal(codes(t.id).find(f=>f.code==="APP_TRACE_MISSING")?.severity,"high");
  const x=paired(user(),"pr-x");
  sig11(x,1,"boot-pr-x-0001",T0);
  sig11(x,1,"boot-pr-x-0002",T0+300000,{prev_run:{boot_id:"boot-outro-9999",ended:"clean",reason:"sair"}});
  assert.equal(codes(x.id).find(f=>f.code==="APP_TRACE_MISSING")?.severity,"medium","diário de outra sessão");
  // Travou (erro do app): informativo.
  const c=paired(user(),"pr-c");
  sig11(c,1,"boot-pr-c-0001",T0);
  sig11(c,1,"boot-pr-c-0002",T0+300000,{prev_run:{boot_id:"boot-pr-c-0001",ended:"crash",last_beat_at:iso(T0)}});
  assert.equal(codes(c.id).find(f=>f.code==="APP_CRASHED")?.severity,"info");
  // Desligou pelo Windows sem jogo: nada; desligado por script: leve.
  const s=paired(user(),"pr-s");
  sig11(s,1,"boot-pr-s-0001",T0);
  sig11(s,1,"boot-pr-s-0002",T0+300000,{prev_run:{boot_id:"boot-pr-s-0001",ended:"shutdown",by:"C:\\Windows\\Explorer.EXE (PC)",kind:"desligar"}});
  assert.equal(codes(s.id).length,0,"desligamento normal fora do jogo não é aviso");
  sig11(s,1,"boot-pr-s-0003",T0+900000,{prev_run:{boot_id:"boot-pr-s-0002",ended:"shutdown",by:"C:\\Windows\\System32\\shutdown.exe (PC)",kind:"desligar"}});
  const sd=codes(s.id).find(f=>f.code==="PC_SHUTDOWN");
  assert.equal(sd?.severity,"low");
  assert.match(sd.detail,/script/);
  assert.ok(hidra.scriptedShutdown("D:\\Coisas\\panico.exe")&&!hidra.scriptedShutdown("C:\\Windows\\System32\\winlogon.exe"));
});

test("v1.11 sessão anterior: sem aviso quando fechou pelo menu, app antigo ou sessão sem diário",()=>{
  const a=paired(user(),"pr-ok");
  sig11(a,1,"boot-pr-ok-001",T0,{game:{id:"superhero",running:true}});
  hidra.stop(dev(a),{now:T0+1000});
  sig11(a,1,"boot-pr-ok-002",T0+300000,{prev_run:{boot_id:"boot-pr-ok-001",ended:"killed"}});
  assert.ok(!codes(a.id).some(f=>f.code==="APP_KILLED"),"o 'sair' chegou: a sessão fechou certo");
  const b=paired(user(),"pr-old");
  sig11(b,1,"boot-pr-old-01",T0,{app_version:"1.8.0"});
  sig11(b,1,"boot-pr-old-02",T0+300000,{prev_run:{missing:true}});
  assert.equal(codes(b.id).length,0,"a sessão anterior era do app 1.8.0 (sem diário): não acusa sumiço");
  const c=paired(user(),"pr-none");
  sig11(c,1,"boot-pr-none-1",T0);
  sig11(c,1,"boot-pr-none-2",T0+300000);
  assert.equal(codes(c.id).length,0,"sem prev_run (app antigo): nada");
});

test("v1.11 limpeza durante a análise vira grave; antes dela não muda",()=>{
  const p=paired(user(),"cl");
  sig11(p,1,"boot-cl-000001",T0);
  const from=T0+10*60000;
  hidra.startReview("admin",p.id,{now:from});
  const short=ms=>new Date(ms).toISOString().slice(0,16).replace("T"," ")+"Z";
  const add=f=>hidra.addFindings(dev(p),{findings:[f]},{now:from+5*60000});
  add({code:"EVENTLOG_CLEARED",severity:"high",label:"Log do Windows limpo",detail:`evento 104 em System, ${short(from+2*60000)}: log System limpo`});
  add({code:"EVENTLOG_CLEARED",severity:"high",label:"Log do Windows limpo",detail:`evento 104 em System, ${short(T0)}: log Application limpo`});
  add({code:"PROCESS_MATCH",severity:"medium",label:"fsutil (pode apagar o diário USN)",detail:"fsutil.exe (pid 4242)"});
  add({code:"PREFETCH_MATCH",severity:"medium",label:"wevtutil (pode apagar registros)",detail:`WEVTUTIL.EXE-1234.pf (última execução ${short(from+3*60000)})`});
  add({code:"CLEANUP_BURST",severity:"medium",label:"Prefetch sendo apagado",detail:"38 arquivos .pf apagados em 10 s"});
  add({code:"PROCESS_MATCH",severity:"high",label:"Cheat Engine",detail:"cheatengine.exe"});
  const f=codes(p.id);
  const during=f.filter(x=>/^Durante a análise/.test(x.label));
  assert.equal(during.length,3,"log limpo na análise, wevtutil rodado na análise e limpeza agora");
  assert.ok(during.every(x=>x.severity==="high"&&/durante a análise da staff/.test(x.detail)));
  assert.ok(f.some(x=>x.code==="EVENTLOG_CLEARED"&&/Application/.test(x.detail)&&x.label==="Log do Windows limpo"),"limpeza de antes da análise fica como estava");
  assert.ok(f.some(x=>x.code==="PROCESS_MATCH"&&x.label==="fsutil (pode apagar o diário USN)"),"sem hora no detalhe e não é transição: não muda");
  assert.ok(f.some(x=>x.label==="Cheat Engine"),"não é limpeza: não muda");
  // Prefetch vazio: só pesa se apareceu pela primeira vez dentro da análise.
  const q=paired(user(),"cl2");
  sig11(q,1,"boot-cl-000002",T0);
  hidra.addFindings(dev(q),{findings:[{code:"PREFETCH_EMPTY",severity:"medium",label:"Prefetch quase vazio",detail:"3 arquivo(s) .pf"}]},{now:T0+1000});
  hidra.startReview("admin",q.id,{now:T0+60000});
  hidra.addFindings(dev(q),{findings:[{code:"PREFETCH_EMPTY",severity:"medium",label:"Prefetch quase vazio",detail:"2 arquivo(s) .pf"}]},{now:T0+120000});
  assert.ok(!codes(q.id).some(x=>/^Durante/.test(x.label)),"já estava vazio antes da análise");
  const r=paired(user(),"cl3");
  sig11(r,1,"boot-cl-000003",T0);
  hidra.startReview("admin",r.id,{now:T0+60000});
  hidra.addFindings(dev(r),{findings:[{code:"PREFETCH_EMPTY",severity:"medium",label:"Prefetch quase vazio",detail:"0 arquivo(s) .pf"}]},{now:T0+120000});
  assert.ok(codes(r.id).some(x=>x.code==="PREFETCH_EMPTY"&&x.severity==="high"),"esvaziou durante a análise");
});

test("app 1.10–1.14: códigos novos aceitos; Desconectar avisa a staff e o ban ainda chega pelo token antigo",()=>{
  const p=paired(user(),"desconecta");
  const novos=["CHEAT_PANEL","INPUT_SECOND_DEVICE","INPUT_REGULARITY","INPUT_DEVICE_CLONE","PCA_MATCH","PCA_DRIVER_BLOCKED","PCA_DISABLED",
    "AMCACHE_MATCH","EMULATOR_REG_CHANGED","FINGERPRINT_NEAR","EVIDENCE_COVERAGE","EVIDENCE_GAP"];
  const r=hidra.addFindings(p.device,{findings:novos.map((code,i)=>({code,severity:"medium",label:"teste "+i,detail:"d"+i}))},{now:T0});
  assert.equal(r.accepted,novos.length,"antes o site descartava todos estes");
  // "Desconectar este PC" no app: POST /api/ac/sair com motivo "desconectado".
  hidra.stop(p.device,{now:T0+1000,motivo:"desconectado"});
  const rows=hidra.findings({status:"all",discordId:p.id}).filter(f=>f.code==="APP_DISCONNECTED");
  assert.equal(rows.length,1);
  assert.equal(rows[0].severity,"medium");
  // Sair normal (fechar o app) não vira alerta de desconectar.
  hidra.stop(p.device,{now:T0+2000});
  assert.equal(hidra.findings({status:"all",discordId:p.id}).filter(f=>f.code==="APP_DISCONNECTED").length,1);
  // O token continua valendo (o app guarda como vigia) e, banido depois, a resposta é 403 banned -> tela de ban.
  assert.doesNotThrow(()=>hidra.authDevice("Bearer "+p.token));
  hidra.ban("admin",p.id,"Cheat depois de desconectar",{now:T0+3000});
  assert.throws(()=>hidra.authDevice("Bearer "+p.token),e=>e.code==="banned"&&e.status===403);
});
