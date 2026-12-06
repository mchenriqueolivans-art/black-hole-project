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

// ---- 3. painel do Hidra: menos leituras por página -------------------------------------------------------
const OLD_PLAYERS_SQL=`SELECT d.discord_id,a.display_name,a.username,
      COUNT(DISTINCT COALESCE(NULLIF(d.hw_machine,''),NULLIF(d.hw_board,''),'dev:'||d.id)) pcs,MAX(d.last_seen) last_seen,
      MAX(CASE WHEN d.revoked_at IS NULL AND d.stopped_at IS NULL AND d.last_seen>? THEN 1 ELSE 0 END) online,
      (SELECT COUNT(*) FROM hidra_findings f WHERE f.discord_id=d.discord_id AND f.status='open' AND f.severity IN ('medium','high')) alerts,
      (SELECT COUNT(*) FROM hidra_reports r WHERE r.discord_id=d.discord_id) reports,
      (SELECT COUNT(*) FROM hidra_prints p WHERE p.discord_id=d.discord_id) prints,
      EXISTS(SELECT 1 FROM hidra_bans b WHERE b.discord_id=d.discord_id AND b.kind='account' AND b.lifted_at IS NULL) banned
    FROM hidra_devices d LEFT JOIN user_accounts a ON a.discord_id=d.discord_id
    WHERE (?='%%' OR a.display_name LIKE ? OR a.username LIKE ? OR d.discord_id LIKE ? OR d.device_name LIKE ?)
    GROUP BY d.discord_id ORDER BY online DESC,alerts DESC,last_seen DESC LIMIT ?`;
let hidraSeq=0;
function hidraDevice(discordId,{name="PC",lastSeen=Date.now(),machine=""}={}){
  hidraSeq++;
  return Number(store.run(`INSERT INTO hidra_devices(discord_id,token_hash,device_name,app_version,created_at,last_seen,hw_machine)
    VALUES(?,?,?,?,?,?,?)`,discordId,"opt-tok-"+hidraSeq,name,"1.16.1",lastSeen,lastSeen,machine||"m"+hidraSeq).lastInsertRowid);
}
function hidraFinding(deviceId,discordId,status,severity,lastSeen){
  hidraSeq++;
  store.run(`INSERT INTO hidra_findings(device_id,discord_id,code,severity,label,detail,dedupe_key,first_seen,last_seen,status)
    VALUES(?,?,?,?,?,?,?,?,?,?)`,deviceId,discordId,"X",severity,"teste","",""+hidraSeq,lastSeen,lastSeen,status);
}
test("lista de jogadores do Hidra: mesma resposta da consulta antiga, alertas contados de uma vez",()=>{
  const hidra=require("../src/hidra-ac");
  const now=Date.now();
  const ids=["4100000000000000001","4100000000000000002","4100000000000000003","4100000000000000004"];
  for(const [i,id] of ids.entries())community.syncDiscordProfile({id,username:"jog"+i,global_name:"Jogador "+i,avatar:null});
  const d1=hidraDevice(ids[0],{lastSeen:now-1000}),d1b=hidraDevice(ids[0],{lastSeen:now-999999});
  const d2=hidraDevice(ids[1],{lastSeen:now-5000}),d3=hidraDevice(ids[2],{lastSeen:now-999999});
  hidraDevice(ids[3],{lastSeen:now-1000});
  // conta 1: 2 abertos médios/graves (em 2 PCs) + 1 leve aberto + 1 grave dispensado = 2
  hidraFinding(d1,ids[0],"open","high",now);hidraFinding(d1b,ids[0],"open","medium",now);
  hidraFinding(d1,ids[0],"open","low",now);hidraFinding(d1,ids[0],"dismissed","high",now);
  // conta 2: 3 abertos; conta 3: só confirmados e info
  for(let i=0;i<3;i++)hidraFinding(d2,ids[1],"open","medium",now);
  hidraFinding(d3,ids[2],"confirmed","high",now);hidraFinding(d3,ids[2],"open","info",now);
  const ONLINE=hidra.ONLINE_MS;
  for(const q of ["","Jogador 1","jog0","4100000000000000003","nada"]){
    const term="%"+q+"%";
    const old=store.all(OLD_PLAYERS_SQL,now-ONLINE,term,term,term,term,term,500)
      .map(p=>({...p,name:p.display_name||p.username||"Jogador",online:Boolean(p.online),banned:Boolean(p.banned)}));
    assert.deepEqual(hidra.players({q,now}),old,"busca '"+q+"'");
  }
  const byId=Object.fromEntries(hidra.players({now}).map(p=>[p.discord_id,p]));
  assert.equal(byId[ids[0]].alerts,2);assert.equal(byId[ids[1]].alerts,3);
  assert.equal(byId[ids[2]].alerts,0);assert.equal(byId[ids[3]].alerts,0);
  assert.equal(byId[ids[0]].pcs,2);
});

test("painel do Hidra: selo de Alertas sem buscar a lista e Ao vivo lê o quadro uma vez",async()=>{
  const {once}=require("node:events");
  const hidra=require("../src/hidra-ac");
  const access=require("../src/hidra-acesso");
  if(access._teste?.definir)access._teste.definir(()=>true);
  process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
  const {createHttp}=require("../src/http");
  const server=createHttp();if(!server.listening)await once(server,"listening");
  try{
    const org="1005627760485597236";
    community.syncDiscordProfile({id:org,username:"dono",global_name:"Dono",avatar:null});
    const s=community.newSession(org,true);
    const get=url=>fetch("http://127.0.0.1:"+server.address().port+url,{redirect:"manual",headers:{Cookie:"winnerscup_session="+s.token}});
    const calls={findings:0,liveBoard:0};
    const orig={findings:hidra.findings,liveBoard:hidra.liveBoard};
    hidra.findings=(...a)=>{calls.findings++;return orig.findings(...a);};
    hidra.liveBoard=(...a)=>{calls.liveBoard++;return orig.liveBoard(...a);};
    try{
      const open=hidra.countOpenAlerts();
      assert.ok(open>=5,"alertas abertos do teste anterior");
      const res=await get("/admin/hidra");
      assert.equal(res.status,200);
      const html=await res.text();
      assert.equal(calls.findings,0,"o Ao vivo não busca a lista de alertas");
      assert.equal(calls.liveBoard,1,"um quadro por página");
      // A conta do card "Teste de menu" continua a mesma de antes (todos os PCs conectados, sem filtro).
      const online=orig.liveBoard({}).devices.filter(d=>d.online).length;
      assert.ok(online>=1);
      assert.ok(html.includes(`<span class="bh-hd-ctl-count">${online===1?"1 PC conectado":online+" PCs conectados"}</span>`),"conta do teste de menu");
      calls.findings=0;calls.liveBoard=0;
      const telas=await get("/admin/hidra?aba=telas");
      assert.equal(telas.status,200);await telas.text();
      assert.equal(calls.findings,0,"as Telas não buscam a lista de alertas");
      const alertas=await (await get("/admin/hidra?aba=alertas")).text();
      // Selo do menu com a contagem real (antes vinha do tamanho da lista, que parava em 200).
      for(const page of [html,alertas]){
        assert.ok(page.includes(`aria-label="Alertas (${open})"`),"selo da aba Alertas com a contagem");
        assert.ok(page.includes(`<em class="bh-adm-nav-badge">${open}</em>`),"número do selo");
      }
    }finally{Object.assign(hidra,orig);}
  }finally{server.close();}
});

// ---- 4. limpezas do Hidra numa transação só ---------------------------------------------------------------
/** Conta transações abertas por store.tx e confere que os DELETEs da limpeza rodam dentro de uma. */
function watchTx(fn,deleteSql){
  const orig={tx:store.tx,run:store.run};let open=0,txs=0,outside=0,inside=0;
  store.tx=cb=>{txs++;open++;try{return orig.tx(cb);}finally{open--;}};
  store.run=(sql,...a)=>{if(sql===deleteSql){if(open)inside++;else outside++;}return orig.run(sql,...a);};
  try{return {result:fn(),txs,inside,outside};}finally{Object.assign(store,orig);}
}
test("limpeza de prints: apaga linhas e arquivos vencidos numa transação; prova de banido fica",()=>{
  const hidra=require("../src/hidra-ac");
  const now=Date.now(),old=now-8*86400000;
  const who="4200000000000000001",banned="4200000000000000002";
  const dev=hidraDevice(who),devB=hidraDevice(banned);
  store.run("INSERT INTO hidra_bans(kind,discord_id,reason,created_by,created_at) VALUES('account',?,?,?,?)",banned,"teste","t",now);
  const dir=hidra.printsDir();fs.mkdirSync(dir,{recursive:true});
  const add=(device,discordId,at,tag)=>{const file=`opt-${tag}.jpg`;fs.writeFileSync(path.join(dir,file),"x");
    return Number(store.run("INSERT INTO hidra_prints(device_id,discord_id,file,bytes,reason,created_at) VALUES(?,?,?,?,?,?)",device,discordId,file,1,"periodico",at).lastInsertRowid);};
  const gone=[add(dev,who,old,"v1"),add(dev,who,old,"v2"),add(dev,who,old,"v3")];
  const keepBanned=add(devB,banned,old,"ban"),keepFresh=add(dev,who,now,"novo");
  // Arquivo que já sumiu do disco: a linha sai igual (o unlink falha calado).
  fs.rmSync(path.join(dir,"opt-v3.jpg"));
  const w=watchTx(()=>hidra.purgeOld(now),"DELETE FROM hidra_prints WHERE id=?");
  assert.equal(w.result,3);
  assert.equal(w.inside,3,"os 3 DELETEs dentro da transação");
  assert.equal(w.outside,0);
  assert.ok(w.txs>=1);
  for(const id of gone)assert.equal(store.row("SELECT id FROM hidra_prints WHERE id=?",id),undefined);
  for(const t of ["v1","v2","v3"])assert.equal(fs.existsSync(path.join(dir,`opt-${t}.jpg`)),false);
  assert.ok(store.row("SELECT id FROM hidra_prints WHERE id=?",keepBanned),"prova de conta banida não vence");
  assert.ok(store.row("SELECT id FROM hidra_prints WHERE id=?",keepFresh));
  assert.ok(fs.existsSync(path.join(dir,"opt-ban.jpg"))&&fs.existsSync(path.join(dir,"opt-novo.jpg")));
  // Linha cujo arquivo sumiu (queda no meio de uma limpeza): a tela da staff só não mostra.
  fs.rmSync(path.join(dir,"opt-novo.jpg"));
  assert.equal(hidra.printFile(keepFresh),null);
  assert.equal(hidra.readPrint(keepFresh),null);
});
test("limpeza de telagens: apaga linhas e arquivos vencidos numa transação; prova de banido fica",()=>{
  const tel=require("../src/hidra-telagem");
  const now=Date.now(),old=now-30*86400000;
  const who="4200000000000000003",banned="4200000000000000002";
  const dev=hidraDevice(who),devB=hidraDevice(banned);
  const dir=tel.dir();fs.mkdirSync(dir,{recursive:true});
  const add=(device,discordId,at,tag)=>{const file=`opt-${tag}.json.gz`;fs.writeFileSync(path.join(dir,file),"x");
    return Number(store.run("INSERT INTO hidra_reports(device_id,discord_id,file,bytes,created_at) VALUES(?,?,?,?,?)",device,discordId,file,1,at).lastInsertRowid);};
  const gone=[add(dev,who,old,"r1"),add(dev,who,old,"r2")];
  const keepBanned=add(devB,banned,old,"rban"),keepFresh=add(dev,who,now,"rnovo");
  const w=watchTx(()=>tel.purgeOld(now),"DELETE FROM hidra_reports WHERE id=?");
  assert.equal(w.result,2);
  assert.equal(w.inside,2);assert.equal(w.outside,0);assert.equal(w.txs,1);
  for(const id of gone)assert.equal(store.row("SELECT id FROM hidra_reports WHERE id=?",id),undefined);
  assert.equal(fs.existsSync(path.join(dir,"opt-r1.json.gz")),false);
  assert.ok(store.row("SELECT id FROM hidra_reports WHERE id=?",keepBanned));
  assert.ok(store.row("SELECT id FROM hidra_reports WHERE id=?",keepFresh));
  // Telagem sem o arquivo: loadReport devolve null (a próxima limpeza tira a linha).
  fs.rmSync(path.join(dir,"opt-rnovo.json.gz"));
  assert.equal(tel.loadReport(keepFresh),null);
});

// ---- 5. comandos preparados guardados (store.row/all/run) -------------------------------------------------
test("store reaproveita o comando preparado e não vaza parâmetro de uma chamada para a outra",()=>{
  const orig=store.db.prepare;let prepares=0;
  store.db.prepare=function(sql){prepares++;return orig.call(store.db,sql);};
  try{
    const sql="SELECT ? AS a, ? AS b, 'opt-cache-1' AS tag";
    assert.deepEqual({...store.row(sql,1,2)},{a:1,b:2,tag:"opt-cache-1"});
    // Menos argumentos na 2ª chamada: o parâmetro que faltou vem NULL, nunca o valor da chamada anterior.
    assert.deepEqual({...store.row(sql,3)},{a:3,b:null,tag:"opt-cache-1"});
    assert.deepEqual(store.all(sql,5,6).map(r=>({...r})),[{a:5,b:6,tag:"opt-cache-1"}]);
    assert.equal(prepares,1,"mesmo texto de SQL = um prepare só");
    // Erro no meio (restrição) não estraga o comando guardado.
    store.run("CREATE TABLE IF NOT EXISTS opt_cache_t(id INTEGER PRIMARY KEY, v TEXT NOT NULL)");
    const ins="INSERT INTO opt_cache_t(id,v) VALUES(?,?)";
    store.run(ins,1,"um");
    assert.throws(()=>store.run(ins,1,"repetido"),/UNIQUE|constraint/i);
    assert.throws(()=>store.run(ins,2,null),/NOT NULL|constraint/i);
    store.run(ins,2,"dois");
    assert.deepEqual(store.all("SELECT id,v FROM opt_cache_t ORDER BY id").map(r=>({...r})),[{id:1,v:"um"},{id:2,v:"dois"}]);
    // Coluna nova depois do comando guardado: o SQLite prepara de novo sozinho e a coluna aparece.
    const sel="SELECT * FROM opt_cache_t WHERE id=?";
    assert.deepEqual(Object.keys(store.row(sel,1)),["id","v"]);
    store.run("ALTER TABLE opt_cache_t ADD COLUMN extra TEXT NOT NULL DEFAULT 'x'");
    assert.deepEqual({...store.row(sel,1)},{id:1,v:"um",extra:"x"});
    // Dentro de transação desfeita, o comando guardado continua valendo.
    assert.throws(()=>store.tx(()=>{store.run(ins,3,"tres");throw new Error("desfaz");}),/desfaz/);
    assert.equal(store.row(sel,3),undefined);
    store.run(ins,3,"tres");
    assert.equal(store.row(sel,3).v,"tres");
  }finally{store.db.prepare=orig;store.run("DROP TABLE IF EXISTS opt_cache_t");}
});
test("cache de comandos tem teto (SQL montado com IN (?,?,...) não cresce sem fim)",()=>{
  for(let n=1;n<=store.STMT_CACHE_MAX+150;n++){
    const marks=Array(n%40+1).fill("?").join(",");
    store.row(`SELECT ${n} AS n WHERE 1 IN (${marks})`,...Array(n%40+1).fill(1));
  }
  assert.ok(store.statementCacheSize()<=store.STMT_CACHE_MAX,"tamanho "+store.statementCacheSize());
  // Ainda funciona depois de jogar fora os antigos (o mais antigo é preparado de novo).
  assert.equal(store.row("SELECT 1 AS n WHERE 1 IN (?,?)",1,1).n,1);
});

// ---- 6. painel do Hermes em lote ---------------------------------------------------------------------------
test("painel do Hermes lido em lote dá a mesma lista e a mesma contagem de licenças ativas",()=>{
  const lic=require("../src/hermes-licenca");
  const {config}=require("../src/config");
  const now=Date.now(),DAY=86400000;
  const sqlTime=ms=>new Date(ms).toISOString().slice(0,19).replace("T"," ");
  const pid=slug=>{store.run("INSERT OR IGNORE INTO products(slug,name,price_cents) VALUES(?,?,?)",slug,slug,100);return store.row("SELECT id FROM products WHERE slug=?",slug).id;};
  const p30=pid("hermes-30-dias"),p15=pid("hermes-15-dias"),other=pid("opt-outro-produto");
  const order=(who,product,status,paidMs)=>store.run("INSERT INTO orders(product_id,discord_id,status,price_cents,created_at,paid_at) VALUES(?,?,?,?,?,?)",
    product,who,status,100,sqlTime(paidMs-1000),status==="paid"?sqlTime(paidMs):null);
  const people=[];
  for(let i=0;i<12;i++){const id="430000000000000"+String(1000+i);people.push(id);community.syncDiscordProfile({id,username:"herm"+i,global_name:i%3?"Hermes "+i:null,avatar:null});}
  const [a,b,c,d,e,f,g,h,k]=people;
  order(a,p30,"paid",now-5*DAY);order(a,p15,"paid",now-2*DAY);            // ativa, somando 2 planos
  order(b,p30,"paid",now-40*DAY);                                          // vencida
  order(c,p30,"refunded",now-3*DAY);order(c,p30,"cancelled",now-2*DAY);    // reembolsada: sem plano
  order(d,p30,"paid",now-1*DAY);                                           // ativa, mas revogada abaixo
  order(e,other,"paid",now-1*DAY);                                         // produto que não é Hermes
  order(f,p15,"pending",now-1*DAY);                                        // pendente não conta
  store.run("INSERT INTO hermes_accounts(discord_id,granted_until,revoked_at,revoked_reason,updated_at) VALUES(?,?,?,?,?)",d,0,now,"teste",now);
  store.run("INSERT INTO hermes_accounts(discord_id,granted_until,updated_at) VALUES(?,?,?)",g,now+10*DAY,now); // dias dados
  store.run("INSERT INTO hermes_accounts(discord_id,granted_until,updated_at) VALUES(?,?,?)",h,now-10*DAY,now);  // dias vencidos
  const dev=(who,seen,revoked)=>store.run(`INSERT INTO hermes_devices(discord_id,hw_machine,label,created_at,last_seen_at,revoked_at) VALUES(?,?,?,?,?,?)`,who,"m-"+who+seen,"PC "+who.slice(-2),seen,seen,revoked?seen:null);
  dev(a,now-1000,false);dev(a,now-500,true);dev(b,now-9000,false);dev(k,now-3000,false);dev(k,now-2000,false);
  config.adminIds.add(k); // conta da equipe com PC
  store.audit("hermes.ativar",null,a,JSON.stringify({ip:"1.1.1.1",pc:"x"}));store.audit("hermes.ativar",null,a,JSON.stringify({ip:"2.2.2.2",pc:"x"}));
  try{
    // Como era antes: uma leitura por conta.
    const activeDevice=id=>store.row("SELECT * FROM hermes_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1",id);
    const oldList=({q=""}={})=>{
      const ids=new Set([
        ...store.all("SELECT DISTINCT o.discord_id AS id FROM orders o JOIN products p ON p.id=o.product_id WHERE p.slug LIKE 'hermes-%' AND o.status IN ('paid','refunded','cancelled')").map(r=>r.id),
        ...store.all("SELECT DISTINCT discord_id AS id FROM hermes_devices").map(r=>r.id),
        ...store.all("SELECT discord_id AS id FROM hermes_accounts").map(r=>r.id)].filter(id=>/^\d{16,22}$/.test(String(id||""))));
      const term=String(q||"").trim().toLowerCase();
      const recent=new Map();
      for(const x of store.all("SELECT actor,metadata FROM audit_logs WHERE event='hermes.ativar' AND created_at>=datetime('now','-7 days')")){
        const en=recent.get(x.actor)||{count:0,ips:new Set()};en.count++;try{const ip=JSON.parse(x.metadata).ip;if(ip)en.ips.add(String(ip));}catch{}recent.set(x.actor,en);}
      const rows=[];
      for(const id of ids){
        const who=lic.profile(id);
        if(term&&!id.includes(term)&&!who.nome.toLowerCase().includes(term)&&!who.usuario.toLowerCase().includes(term))continue;
        const act=recent.get(id);
        rows.push({id,who,license:lic.licenseOf(id,now),device:activeDevice(id),account:store.row("SELECT * FROM hermes_accounts WHERE discord_id=?",id),
          ativacoes_7d:act?act.count:0,ips_7d:act?act.ips.size:0,
          refunds:store.row("SELECT COUNT(*) AS n FROM orders o JOIN products p ON p.id=o.product_id WHERE o.discord_id=? AND p.slug LIKE 'hermes-%' AND o.status IN ('refunded','cancelled')",id).n});
      }
      rows.sort((x,y)=>Number(y.device?.last_seen_at||0)-Number(x.device?.last_seen_at||0)||x.who.nome.localeCompare(y.who.nome));
      return rows;
    };
    const plain=rows=>JSON.parse(JSON.stringify(rows));
    for(const q of ["","herm1","Hermes 2",a,"nada"])assert.deepEqual(plain(lic.adminList({q,now})),plain(oldList({q})),"busca '"+q+"'");
    const list=lic.adminList({now});
    const by=Object.fromEntries(list.map(r=>[r.id,r]));
    assert.equal(by[a].license.active,true);assert.equal(by[b].license.reason,"vencida");assert.equal(by[c].license.reason,"sem_plano");
    assert.equal(by[c].refunds,2);assert.equal(by[d].license.reason,"revogada");assert.equal(by[g].license.active,true);
    assert.equal(by[k].license.staff,true);assert.equal(by[k].device.last_seen_at,now-2000,"PC ativo mais novo");
    assert.equal(by[a].device.last_seen_at,now-1000,"PC revogado não conta");
    assert.equal(by[a].ativacoes_7d,2);assert.equal(by[a].ips_7d,2);
    assert.equal(by[e],undefined,"produto que não é Hermes não entra");assert.equal(by[f],undefined,"pedido pendente não entra");
    // Card do /admin: mesma conta de antes (ativas, sem a equipe).
    assert.equal(lic.activeCount(now),oldList().filter(r=>r.license.active&&!r.license.staff).length);
    assert.equal(lic.activeCount(now),list.filter(r=>r.license.active&&!r.license.staff).length);
    assert.ok(lic.activeCount(now)>=2);
  }finally{config.adminIds.delete(k);}
});

// ---- 9. convites de sala (migração 48) ----------------------------------------------------------------
test("convites de sala: expireInvites acha os vencidos pelo índice e vence na mesma ordem de antes",()=>{
  const squads=require("../src/squads");
  assert.ok(store.row("SELECT 1 x FROM sqlite_master WHERE type='index' AND name='squad_invites_due'"));
  const sql=inSource("src/squads.js",`SELECT i.id,i.from_id,i.to_id,r.name,r.status room_status FROM squad_invites i JOIN squad_rooms r ON r.id=i.room_id
    WHERE i.status='pending' AND i.expires_at<=? ORDER BY i.id`);
  const p=plan(sql,Date.now());
  assert.match(p,/SEARCH i USING INDEX squad_invites_due/,p);
  assert.doesNotMatch(p,/SCAN i\b/,p);
  // Sala já confirmada: o convite só vence (não vai para o chat), sem depender do social.
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:"1005627760485597236",title:"Copa Convites",gameId:"valorant",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  const room=Number(store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code,status) VALUES(?,?,?,?,'confirmed')",t.id,"cap9","Time 9","OPT9INV").lastInsertRowid);
  const now=Date.parse("2026-12-06T15:00:00Z");
  const add=(to,status,exp)=>Number(store.run("INSERT INTO squad_invites(room_id,from_id,to_id,status,created_at,expires_at) VALUES(?,?,?,?,?,?)",room,"cap9",to,status,now-60000,exp).lastInsertRowid);
  // Vencimentos fora da ordem dos ids: o índice devolve por expires_at, o ORDER BY mantém a ordem por id de antes.
  const a=add("p1","pending",now-1000),b=add("p2","pending",now-50000),c=add("p3","pending",now-20000);
  const notYet=add("p4","pending",now+60000),answered=add("p5","declined",now-90000);
  const updates=captureSql(()=>squads.expireInvites(now)).filter(([s])=>/^UPDATE squad_invites SET status='expired'/.test(s)).map(([,args])=>args[1]);
  assert.deepEqual(updates,[a,b,c]);
  const st=id=>store.row("SELECT status,in_chat FROM squad_invites WHERE id=?",id);
  for(const id of [a,b,c])assert.deepEqual({...st(id)},{status:"expired",in_chat:0});
  assert.equal(st(notYet).status,"pending");
  assert.equal(st(answered).status,"declined");
});

// ---- 11. mapas em memória que só cresciam ---------------------------------------------------------------
test("online do chat: quem passou de 60 s sem sinal sai do mapa; quem está online continua online",()=>{
  const social=require("../src/social");
  const id=i=>String(10n**17n+BigInt(i));
  const T0=Date.now()+10*86400000; // relógio à frente: as entradas reais de outros testes já venceram
  social.touch(id(0),T0); // primeira varredura da janela
  for(let i=1;i<1000;i++)social.touch(id(i),T0+i);
  assert.equal(social._seenSize(),1000);
  social.touch(id(5000),T0+30000);
  assert.equal(social.isOnline(id(1),T0+59000),true);
  social.touch(id(5001),T0+61000); // passou ONLINE_MS desde a última varredura: limpa
  assert.equal(social._seenSize(),2,"os 1000 vencidos saem; ficam os 2 que estão online");
  assert.equal(social.isOnline(id(1),T0+61000),false,"igual a antes: 61 s sem sinal já era offline");
  assert.equal(social.isOnline(id(5000),T0+61000),true);
  assert.equal(social.isOnline(id(5001),T0+61000),true);
  social.touch("não-é-id",T0+999999);
  assert.equal(social._seenSize(),2,"id inválido continua sem efeito");
});

test("cargo do Hidra: resposta vencida sai do mapa; resposta valendo continua",()=>{
  const acesso=require("../src/hidra-acesso");
  const {lembrar,tamanho,CACHE_MS}=acesso._teste;
  const A0=Date.now()+10*86400000;
  lembrar("9000000000000000000",true,A0);
  for(let i=1;i<500;i++)lembrar(String(9000000000000000000n+BigInt(i)),i%2===0,A0+i);
  assert.equal(tamanho(),500);
  lembrar("9100000000000000000",false,A0+CACHE_MS-1); // ainda dentro da janela: não varre
  assert.equal(tamanho(),501);
  lembrar("9200000000000000000",true,A0+CACHE_MS+250); // venceram as gravadas de A0 até A0+250 (251)
  assert.equal(tamanho(),501-251+1,"só saem as que já tinham vencido (ate<=agora)");
  // A leitura continua sendo "vale enquanto ate>agora": a varredura só tira o que a leitura já ignorava.
  assert.ok(src("src/hidra-acesso.js").includes("if(salvo&&salvo.ate>Date.now()) return salvo.ok;"));
});

test("piloto do Hidra: marca de 30 min sai do mapa e a auditoria repete igual a antes",()=>{
  const ass=require("../src/hidra-assinaturas");
  const P=require("../src/hidra-piloto");
  const org="1005627760485597236";
  const crypto=require("node:crypto");
  const sha=s=>crypto.createHash("sha256").update("opt-held:"+s).digest("hex");
  const pid="4300000000000000001";
  const device={id:hidraDevice(pid),discord_id:pid};
  const hit=s=>({sha:sha(s),signer:"",detail:"C:\\Users\\x\\Downloads\\m"+s+".exe",sig:{auto_ban:1,label:"Mod "+s}});
  const audits=()=>store.row("SELECT COUNT(*) n FROM audit_logs WHERE event='hidra.autoban.held'").n;
  const H0=Date.now()+20*86400000,MIN=60000;
  P.start(org);
  try{
    const a0=audits();
    for(let i=0;i<300;i++)assert.equal(ass.autoBan(device,[hit(i)],H0+i),false,"piloto não bane");
    assert.equal(audits(),a0+300);
    assert.equal(ass._heldSize(),300);
    ass.autoBan(device,[hit(1)],H0+10*MIN);
    assert.equal(audits(),a0+300,"mesmo PC+arquivo em menos de 30 min: não repete a auditoria");
    ass.autoBan(device,[hit("novo")],H0+30*MIN+150); // varre: saem as marcas com 30 min ou mais
    assert.equal(audits(),a0+301);
    assert.equal(ass._heldSize(),1+(300-151),"marcas de H0..H0+150 venceram; as mais novas ficam");
    ass.autoBan(device,[hit(200)],H0+30*MIN+150);
    assert.equal(audits(),a0+301,"marca ainda valendo continua segurando");
    ass.autoBan(device,[hit(1)],H0+30*MIN+200);
    assert.equal(audits(),a0+302,"passou de 30 min: audita de novo, como antes");
  }finally{P.stop(org);}
});
