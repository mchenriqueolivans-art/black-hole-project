"use strict";
// Otimização do servidor e do SQLite (2026-12-06). Cada mudança tem aqui a prova de que o comportamento ficou
// igual e de que a consulta quente usa índice (EXPLAIN QUERY PLAN sem SCAN da tabela grande).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-opt-srv-"));
process.env.DB_PATH=path.join(temp,"o.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";

const community=require("../src/community"); // roda as migrações
const store=require("../src/store");
const root=path.resolve(__dirname,"..");
const src=f=>fs.readFileSync(path.join(root,f),"utf8").replace(/\r\n/g,"\n");
const plan=(sql,...args)=>store.all("EXPLAIN QUERY PLAN "+sql,...args).map(r=>r.detail).join(" | ");
/** A consulta precisa estar no código do jeito que o teste confere (se o código mudar, o teste avisa). */
function inSource(file,sql){assert.ok(src(file).includes(sql),`consulta não encontrada em ${file}: ${sql.slice(0,80)}`);return sql;}

// ---- 1. auditoria (migração 47) --------------------------------------------------------------------
test("migração 47 cria os dois índices da auditoria",()=>{
  const names=store.all("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='audit_logs'").map(r=>r.name);
  assert.ok(names.includes("audit_logs_event_time"));
  assert.ok(names.includes("audit_logs_entity_time"));
  assert.ok(store.row("SELECT 1 x FROM schema_migrations WHERE version=47"));
});

test("leituras quentes da auditoria usam índice, sem varrer a tabela",()=>{
  const hot=[
    // squads.cupStarted: a sala pergunta a cada 2 s se o campeonato começou.
    ["src/squads.js",`SELECT 1 x FROM audit_logs WHERE entity_id=? AND created_at>=? AND
      ((event='tournament.status' AND metadata LIKE '%=> open') OR (event='tournament.reopened' AND metadata LIKE '%inscricoes%')) LIMIT 1`,[1,"2026-12-01 00:00:00"]],
    // squads.healRoom
    ["src/squads.js","SELECT MAX(id) id FROM audit_logs WHERE event='registration.confirmed_by_admin' AND entity_id=?",[1]],
    ["src/squads.js",`SELECT 1 x FROM audit_logs WHERE entity_id=? AND id>? AND
        ((event='tournament.status' AND metadata LIKE '%=> open') OR (event='tournament.reopened' AND metadata LIKE '%inscricoes%')) LIMIT 1`,[1,1]],
    // cofre.payoutRisk
    ["src/cofre.js",`SELECT 1 x FROM audit_logs WHERE event='wallet.deposit.reversed' AND actor=?
    AND created_at>=datetime('now',?) LIMIT 1`,["1",`-90 days`]],
    // hermes-licenca.adminList (ativações da semana)
    ["src/hermes-licenca.js","SELECT actor,metadata FROM audit_logs WHERE event='hermes.ativar' AND created_at>=datetime('now','-7 days')",[]],
    // pedido de afiliado (limite de 10 min)
    ["src/account-http.js","SELECT 1 AS x FROM audit_logs WHERE event='affiliate.application' AND actor=? AND created_at>datetime('now','-10 minutes') LIMIT 1",["1"]],
    // reiniciar campeonato
    ["src/store.js","SELECT metadata FROM audit_logs WHERE event='tournament.rounds.trimmed' AND entity_id=? ORDER BY id DESC LIMIT 1",[1]],
    // relógio de 60 s: auditoria do Hidra zera à meia-noite
    ["src/hidra-ac.js","DELETE FROM audit_logs WHERE event>='hidra.' AND event<'hidra/' AND created_at<?",["2026-12-01 00:00:00"]],
  ];
  for(const [file,sql,args] of hot){
    const p=plan(inSource(file,sql),...args);
    assert.match(p,/USING (COVERING )?INDEX audit_logs_(event|entity)_time/,`${file}: ${p}`);
    assert.doesNotMatch(p,/SCAN audit_logs/,`${file}: ${p}`);
  }
});

test("auditoria do Hidra zera à meia-noite igual ao LIKE 'hidra.%' de antes",()=>{
  const hidra=require("../src/hidra-ac");
  const now=Date.parse("2026-12-06T15:00:00Z");
  const old="2026-12-05 10:00:00",fresh="2026-12-06 14:00:00";
  const events=["hidra.ban","hidra.view.player","hidra.command.print","hidra.","hidra","hidrax.ban","hidra/x","hidra-ban","wallet.deposit.reversed","cofre.saque.pago","xhidra.ban"];
  store.run("DELETE FROM audit_logs");
  for(const e of events){
    store.run("INSERT INTO audit_logs(event,actor,metadata,created_at) VALUES(?,?,?,?)",e,"t","",old);
    store.run("INSERT INTO audit_logs(event,actor,metadata,created_at) VALUES(?,?,?,?)",e,"t","",fresh);
  }
  const cut=new Date(hidra.lastMidnightBrt(now)).toISOString().slice(0,19).replace("T"," ");
  const expected=store.all("SELECT id FROM audit_logs WHERE NOT (event LIKE 'hidra.%' AND created_at<?) ORDER BY id",cut).map(r=>r.id);
  const gone=hidra.auditMidnight(now);
  assert.equal(gone,4,"hidra.ban, hidra.view.player, hidra.command.print e hidra. de ontem");
  assert.deepEqual(store.all("SELECT id FROM audit_logs ORDER BY id").map(r=>r.id),expected);
});

test("todo evento do Hidra na auditoria é gravado em minúsculas (a faixa da meia-noite depende disso)",()=>{
  const files=[];
  const walk=dir=>{for(const f of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,f.name);if(f.isDirectory())walk(p);else if(f.name.endsWith(".js"))files.push(p);}};
  walk(path.join(root,"src"));walk(path.join(root,"web"));
  let seen=0;
  for(const file of files){
    const text=fs.readFileSync(file,"utf8");
    // O evento é o 1º argumento de audit(...) e o 2º de auditView(session,...); o resto (quem fez) não importa.
    const eventArgs=[...text.matchAll(/\baudit\(\s*([^,]*?),/g),...text.matchAll(/\bauditView\([^,]*,\s*([^,]*?),/g)].map(m=>m[1]);
    for(const arg of eventArgs){
      for(const m of arg.matchAll(/["'`]([^"'`]*)["'`]/g)){
        if(!/^hidra/i.test(m[1]))continue;
        seen++;
        assert.ok(m[1].startsWith("hidra."),`${path.relative(root,file)}: evento "${m[1]}" fora do padrão hidra.* em minúsculas`);
      }
    }
  }
  assert.ok(seen>=30,"achou os eventos do Hidra ("+seen+")");
});

// ---- 2. Hidra por PC (migração 48) ---------------------------------------------------------------------
/** Roda fn guardando o SQL que ela manda para o banco (store.row/all/run), para conferir o plano de verdade. */
function captureSql(fn){
  const seen=[],orig={row:store.row,all:store.all,run:store.run};
  for(const k of Object.keys(orig))store[k]=(sql,...args)=>{seen.push([sql,args]);return orig[k](sql,...args);};
  try{fn();}finally{Object.assign(store,orig);}
  return seen;
}
test("migração 48: Ao vivo, Telas e envio de print leem por PC com índice",()=>{
  const hidra=require("../src/hidra-ac");
  const names=store.all("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name IN ('hidra_prints','hidra_findings')").map(r=>r.name);
  assert.ok(names.includes("hidra_prints_device"));
  assert.ok(names.includes("hidra_findings_device"));
  const sqls=captureSql(()=>{
    hidra.liveBoard({});
    hidra.latestScreens({});
    hidra.checkStorage({id:1,discord_id:"1"},1000,{now:Date.now()});
  });
  const live=sqls.find(([s])=>/open_alerts/.test(s));
  const p1=plan(live[0],...live[1]);
  assert.match(p1,/hidra_findings_device/,p1);
  assert.match(p1,/hidra_prints_device/,p1);
  assert.doesNotMatch(p1,/SCAN (f|p|hidra_prints|hidra_findings)\b(?! USING)/,p1);
  const wall=sqls.find(([s])=>/MAX\(id\) FROM hidra_prints GROUP BY device_id/.test(s));
  const p2=plan(wall[0],...wall[1]);
  assert.match(p2,/hidra_prints_device/,p2);
  assert.doesNotMatch(p2,/SCAN hidra_prints(?! USING)/,p2);
  const day=sqls.find(([s])=>/FROM hidra_prints WHERE created_at>\? AND device_id=\?/.test(s));
  const p3=plan(day[0],...day[1]);
  assert.match(p3,/hidra_prints_device/,p3);
  // Último print do PC (intervalo mínimo entre prints) também pelo índice novo.
  const p4=plan(inSource("src/hidra-ac.js","SELECT created_at FROM hidra_prints WHERE device_id=? ORDER BY id DESC LIMIT 1"),1);
  assert.match(p4,/hidra_prints_device/,p4);
  assert.doesNotMatch(p4,/TEMP B-TREE/,p4);
});
