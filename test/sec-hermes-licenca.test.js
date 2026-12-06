"use strict";
// Segurança (2026-12-06): item 34 (MachineGuid novo não pode ganhar recibo sem gastar a troca de PC) e item 35
// (recibo de 24 h nos 7 dias de arrependimento, para o reembolso não deixar o app aberto offline por mais uma semana).
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-sec-hermes-lic-"));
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
const {privateKey}=crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
process.env.HERMES_LICENSE_KEY=privateKey.export({type:"pkcs8",format:"der"}).toString("base64");

const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const lic=require("../src/hermes-licenca");
const {createHttp}=require("../src/http");

const DAY=86400000;
const hx=s=>crypto.createHash("sha256").update(s).digest("hex");
const PC1={machine:hx("m1"),board:hx("b1"),disk:hx("d1"),cpu:hx("cpu"),gpu:hx("gpu")};
let server,base;
function user(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});return id;}
function buy(id,slug){const o=licensing.createOrder(id,slug);licensing.confirmOrderPayment(o.id,"mp-"+slug+"-"+o.id);return o.id;}
const post=(url,body,token)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
const device=id=>store.row("SELECT * FROM hermes_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1",id);
const span=r=>Date.parse(r.expiresAtUtc)-Date.parse(r.issuedAtUtc);

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

// ---- item 34 ----------------------------------------------------------------------------------------------
test("34: MachineGuid de outro PC com placa e disco deste gasta a troca de 30 dias; o PC original não volta na hora",async()=>{
  const id=user("2222222222222222222","Ana");buy(id,"hermes-3-meses");
  const first=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(id),pc:PC1,nome_pc:"PC1"})).json();
  assert.ok(first.token);
  assert.equal(store.row("SELECT last_swap_at FROM hermes_accounts WHERE discord_id=?",id)?.last_swap_at||0,0,"primeira ativação não é troca");

  // PC2 manda o MachineGuid dele com a placa-mãe e o disco do PC1.
  const forged={...PC1,machine:hx("m2")};
  const r=await post("/api/hermes/ativar",{codigo:lic.createLoginCode(id),pc:forged});
  assert.equal(r.status,200,"uma vez passa (é o caso do Windows reinstalado)");
  const body=await r.json();
  assert.equal(body.recibo.machineId,forged.machine);
  assert.ok(Number(store.row("SELECT last_swap_at FROM hermes_accounts WHERE discord_id=?",id).last_swap_at)>0,"mas grava a troca");
  assert.ok(store.row("SELECT 1 AS ok FROM audit_logs WHERE event='hermes.pc_mudou' AND metadata LIKE ?","id:"+id+" %"),"e deixa auditoria");

  const back=await post("/api/hermes/ativar",{codigo:lic.createLoginCode(id),pc:PC1});
  assert.equal(back.status,409,"voltar ao MachineGuid do PC1 dentro de 30 dias é recusado");
  const why=await back.json();
  assert.equal(why.erro,"outro_pc");assert.equal(why.pode_trocar,false);assert.ok(why.troca_em);
  const third=await post("/api/hermes/ativar",{codigo:lic.createLoginCode(id),pc:{...PC1,machine:hx("m3")}});
  assert.equal(third.status,409,"nem um terceiro MachineGuid");
  assert.equal(device(id).hw_machine,forged.machine,"o aparelho gravado não mudou com as recusas");
});

test("34: renovar e baixar exigem o MESMO MachineGuid; o MachineGuid gravado não muda ao renovar",async()=>{
  const id=user("4444444444444444444","Bia");buy(id,"hermes-3-meses");
  const s=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(id),pc:PC1})).json();

  const other=await post("/api/hermes/renovar",{pc:{...PC1,machine:hx("outro")}},s.token);
  assert.equal(other.status,409,"MachineGuid diferente não renova, mesmo com placa e disco iguais");
  assert.equal((await other.json()).erro,"outro_pc");
  assert.equal((await post("/api/hermes/atualizacao/baixar",{pc:{...PC1,machine:hx("outro")}},s.token)).status,409,"nem baixa a atualização");
  assert.equal((await post("/api/hermes/atualizacao/baixar",{pc:PC1},s.token)).status,404,"o PC certo passa do crivo (sem pacote publicado)");

  const moved=await post("/api/hermes/renovar",{pc:{...PC1,disk:hx("disco de outro PC")}},s.token);
  assert.equal(moved.status,200,"mesmo MachineGuid e mesma placa-mãe: o mesmo PC");
  assert.equal((await moved.json()).recibo.machineId,PC1.machine);
  const row=device(id);
  assert.equal(row.hw_machine,PC1.machine);assert.equal(row.hw_board,PC1.board);
  assert.equal(row.hw_disk,hx("disco de outro PC"),"rodada 2: o disco novo passa a ser o gravado");
  assert.equal((await post("/api/hermes/renovar",{pc:PC1},s.token)).status,200,"o PC original segue renovando");
});

test("rodada 2, item 17: SSD clonado e depois placa-mãe trocada, com o mesmo Windows, continuam renovando; peça vazia não apaga a gravada",async()=>{
  const id=user("4545454545454545454","Edu");buy(id,"hermes-3-meses");
  const s=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(id),pc:PC1})).json();
  const ssd={...PC1,disk:hx("ssd novo")};
  assert.equal((await post("/api/hermes/renovar",{pc:ssd},s.token)).status,200,"SSD clonado: mesmo MachineGuid e placa");
  assert.equal(device(id).hw_disk,ssd.disk);
  const board={...ssd,board:hx("placa nova")};
  assert.equal((await post("/api/hermes/renovar",{pc:board},s.token)).status,200,"placa trocada depois: mesmo MachineGuid e disco já gravado");
  assert.equal(device(id).hw_board,board.board);
  // Leitura do Windows que falhou (peça vazia): o valor gravado continua.
  assert.equal((await post("/api/hermes/renovar",{pc:{...board,disk:""}},s.token)).status,200);
  const row=device(id);
  assert.equal(row.hw_disk,ssd.disk,"disco vazio não sobrescreve");
  assert.equal(row.hw_board,board.board);
  assert.equal(row.hw_machine,PC1.machine,"o MachineGuid continua o do login");
});

test("rodada 2, item 16: cada ativação fica na auditoria com o IP, e o /admin/hermes mostra a contagem de 7 dias",async()=>{
  const id=user("4646464646464646464","Fabi");buy(id,"hermes-3-meses");
  for(const ip of ["10.0.0.1","10.0.0.2","10.0.0.1","10.0.0.3"])
    lic.activate({codigo:lic.createLoginCode(id),pc:PC1,nome_pc:"PC da Fabi"},{ip});
  const logs=store.all("SELECT metadata FROM audit_logs WHERE event='hermes.ativar' AND actor=?",id);
  assert.equal(logs.length,4);
  assert.deepEqual(JSON.parse(logs[0].metadata),{ip:"10.0.0.1",pc:"PC da Fabi"});
  const row=lic.adminList({q:id}).find(r=>r.id===id);
  assert.equal(row.ativacoes_7d,4);
  assert.equal(row.ips_7d,3);
  // Ativação antiga não conta.
  store.run("UPDATE audit_logs SET created_at=datetime('now','-8 days') WHERE id=(SELECT MIN(id) FROM audit_logs WHERE event='hermes.ativar' AND actor=?)",id);
  assert.equal(lic.adminList({q:id}).find(r=>r.id===id).ativacoes_7d,3);
  const html=require("../web/components/hermes").adminPage({userId:"7777777777777777777",csrf:"a".repeat(64),isAdmin:true,name:"Staff"},{q:id});
  assert.match(html,/3 ativações em 7 dias, de 3 IPs \(conferir: pode ser a mesma licença em mais de um PC\)/);
  assert.match(html,/bh-hm-sub is-warn" data-hm-ativacoes="3"/);
});

test("34: Windows reinstalado entra pelo login (1 vez); depois de 30 dias pode de novo",()=>{
  const id=user("8888888888888888888","Carl");buy(id,"hermes-1-ano");
  const t0=Date.now();
  lic.activate({codigo:lic.createLoginCode(id,t0),pc:PC1},{now:t0});
  const a=lic.activate({codigo:lic.createLoginCode(id,t0+DAY),pc:{...PC1,machine:hx("win2")}},{now:t0+DAY});
  assert.equal(a.recibo.machineId,hx("win2"));
  assert.throws(()=>lic.activate({codigo:lic.createLoginCode(id,t0+10*DAY),pc:{...PC1,machine:hx("win3")}},{now:t0+10*DAY}),
    e=>e.code==="outro_pc"&&e.extra.pode_trocar===false);
  const later=t0+DAY+lic.SWAP_COOLDOWN+1000;
  assert.equal(lic.activate({codigo:lic.createLoginCode(id,later),pc:{...PC1,machine:hx("win3")}},{now:later}).recibo.machineId,hx("win3"));
  assert.equal(lic.activate({codigo:lic.createLoginCode(id,later),pc:{...PC1,machine:hx("win3")}},{now:later}).recibo.machineId,hx("win3"),
    "logar de novo no mesmo Windows não gasta nada");
});

// ---- item 35 ----------------------------------------------------------------------------------------------
test("35: nos 7 dias de arrependimento o recibo vale 24 h; depois volta a 7 dias; nunca passa do fim do plano",()=>{
  const t0=Date.parse("2026-12-01T00:00:00Z");
  const order=[{slug:"hermes-30-dias",paid_at:"2026-12-01 00:00:00"}];
  assert.equal(lic.decideLicense({orders:order,now:t0+2*DAY}).refundWindow,true);
  assert.equal(lic.decideLicense({orders:order,now:t0+7*DAY+1}).refundWindow,false);
  assert.equal(lic.decideLicense({orders:[...order,{slug:"hermes-15-dias",paid_at:"2026-12-20 00:00:00"}],now:t0+21*DAY}).refundWindow,true,
    "vale a compra paga mais recente");
  assert.equal(lic.decideLicense({orders:[{slug:"outro",paid_at:"2026-12-01 00:00:00"}],account:{granted_until:t0+9*DAY},now:t0+DAY}).refundWindow,false,
    "dias dados pela staff, sem compra recente do Hermes: recibo normal");

  const now=t0+3*DAY;
  const short=lic.issueReceipt("2222222222222222222",PC1.machine,lic.decideLicense({orders:order,now}),now);
  assert.equal(span(short),lic.SHORT_RECEIPT);
  const normal=lic.issueReceipt("2222222222222222222",PC1.machine,lic.decideLicense({orders:order,now:t0+8*DAY}),t0+8*DAY);
  assert.equal(span(normal),lic.RECEIPT_DAYS*DAY);
  const ending=lic.issueReceipt("2222222222222222222",PC1.machine,{active:true,endsAt:now+2*3600000,refundWindow:true},now);
  assert.equal(span(ending),2*3600000,"o menor entre 24 h e o fim do plano");
});

test("35: compra de agora pela API recebe recibo de 24 h; renovado 8 dias depois, 7 dias; reembolso derruba",async()=>{
  const id=user("9999999999999999999","Duda");
  const orderId=buy(id,"hermes-30-dias");
  const s=await (await post("/api/hermes/ativar",{codigo:lic.createLoginCode(id),pc:PC1})).json();
  assert.ok(span(s.recibo)<=DAY,"recibo curto logo depois da compra");
  const renewed=await (await post("/api/hermes/renovar",{pc:PC1},s.token)).json();
  assert.ok(span(renewed.recibo)<=DAY,"renovar dentro da janela também é curto");
  const auth="Bearer "+s.token;
  assert.equal(span(lic.renew(auth,{pc:PC1},{now:Date.now()+8*DAY}).recibo),lic.RECEIPT_DAYS*DAY,"fora da janela, 7 dias");
  licensing.revokeForOrder(orderId,"refund");
  assert.equal((await post("/api/hermes/renovar",{pc:PC1},s.token)).status,402);
});
