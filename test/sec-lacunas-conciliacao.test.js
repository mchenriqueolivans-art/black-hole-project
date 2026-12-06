"use strict";
// Auditoria 2026-12-06 (B2): a conciliação (rede de segurança para pagamento cujo aviso do Mercado Pago se
// perdeu) não pode travar nas mesmas 50 inscrições paradas e deixar as novas sem conferência.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

const temp=fs.mkdtempSync(path.join(os.tmpdir(),"wc-sec-conciliacao-"));
process.env.DB_PATH=path.join(temp,"conciliacao.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.MP_COLLECTOR_ID="123456789";
process.env.MP_CREDENTIAL_MODE="production";
process.env.PUBLIC_BASE_URL="https://cup.example.com";

const store=require("../src/store");
const {createReconciler}=require("../src/reconciliation");
const DAY=86400000;

function paidTournament(title) {
  const t=store.createTournament({guildId:"guild-test",ownerId:"admin",title,startsAt:"2027-12-01T18:00:00.000Z",mode:"squad",teamSize:4,
    capacity:512,feeCents:1250,rounds:3,vehicle:"Livre",first:"Troféu",second:"Medalha",mvp:"MVP"});
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  return t;
}
let seq=0;
function insert(t,status,expiresAt) {
  seq++;
  return Number(store.run(`INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status,expires_at)
    VALUES(?,?,?,?,?,?)`,t.id,`cap-${seq}`,`Capitão ${seq}`,`TIME ${seq}`,status,expiresAt).lastInsertRowid);
}
function reset() {
  for(const table of ["payment_events","players","registrations"]) store.run(`DELETE FROM ${table}`);
  if(store.row("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='reconciliation_checks'")) store.run("DELETE FROM reconciliation_checks");
}
/** Mercado Pago de mentira: anota quais inscrições foram consultadas. */
function fakeMp(payments={}) {
  const seen=[];
  return {seen,
    searchByReference:async ref=>{const id=Number(String(ref).replace("wc-reg-",""));seen.push(id);return payments[id]?[{id:payments[id].id}]:[];},
    payment:async pid=>Object.values(payments).find(p=>p.id===pid)};
}
function approved(registrationId,overrides={}) {
  return {id:`9000${registrationId}`,external_reference:`wc-reg-${registrationId}`,status:"approved",status_detail:"accredited",currency_id:"BRL",
    transaction_amount:12.5,live_mode:true,collector_id:123456789,fee_details:[{type:"mercadopago_fee",amount:1.25}],
    transaction_details:{net_received_amount:11.25},...overrides};
}

test("60 'expired' paradas + 1 'pending' nova: a nova é conferida já na 1ª rodada",async()=>{
  reset();
  const t=paidTournament("Fila presa");
  const now=Date.now();
  // Checkout abandonado há muito tempo: fica 'expired' para sempre no banco.
  const old=Array.from({length:60},()=>insert(t,"expired",now-30*DAY));
  const fresh=insert(t,"pending",now+20*60000);
  const mp=fakeMp();
  const summary=await createReconciler({store,mp}).run();
  assert.ok(mp.seen.includes(fresh),"a inscrição nova foi conferida na 1ª rodada");
  assert.ok(!old.some(id=>mp.seen.includes(id)),"vencida há mais de 10 dias não ocupa mais a fila");
  assert.equal(summary.registrations,1);

  // Mesmo com 60 'expired' recentes (ainda podem receber Pix/boleto atrasado), a pendente vem primeiro.
  reset();
  const recent=Array.from({length:60},()=>insert(t,"expired",now-60*60000));
  const fresh2=insert(t,"pending",now+20*60000);
  const mp2=fakeMp();
  await createReconciler({store,mp:mp2}).run();
  assert.equal(mp2.seen[0],fresh2,"a pendente é a primeira da rodada");
  assert.equal(mp2.seen.length,50);
  assert.ok(recent.slice(0,49).every(id=>mp2.seen.includes(id)));
});

test("lista maior que o limite é percorrida inteira em rodadas seguidas, sem repetir antes de passar por todas",async()=>{
  reset();
  const t=paidTournament("Rodízio");
  const now=Date.now();
  const ids=Array.from({length:120},(_,i)=>insert(t,i%3===0?"review":"expired",now-(1+i)*60000));
  const mp=fakeMp();
  const reconcile=createReconciler({store,mp});
  const count=new Map(ids.map(id=>[id,0]));
  for(let round=1;round<=6;round++) {
    mp.seen.length=0;
    const summary=await reconcile.run({limit:50});
    assert.equal(summary.registrations,50);
    for(const id of mp.seen) count.set(id,count.get(id)+1);
    const values=[...count.values()];
    assert.ok(Math.max(...values)-Math.min(...values)<=1,`rodada ${round}: ninguém é conferido 2 vezes antes de todos 1 vez`);
    if(round===3) assert.ok(values.every(n=>n>=1),"em 3 rodadas de 50 as 120 foram conferidas");
  }
});

test("só o que ainda pode mudar entra: 'pending'/'expired' até 10 dias depois da reserva vencer, 'review' até 30",async()=>{
  reset();
  const t=paidTournament("Janela");
  const now=Date.now();
  // R3: 'review' ganhou 30 dias (estorno tardio de Pix aprovado em revisão); 'expired' segue com 10.
  const inside={pending:insert(t,"pending",now+10*60000),stale:insert(t,"pending",now-2*DAY),semReserva:insert(t,"pending",null),
    expired:insert(t,"expired",now-9*DAY),review:insert(t,"review",now-3*DAY),reviewTardia:insert(t,"review",now-20*DAY),
    reviewNoLimite:insert(t,"review",now-29*DAY)};
  const outside={expired:insert(t,"expired",now-11*DAY),expiredTardia:insert(t,"expired",now-20*DAY),
    pendingVelha:insert(t,"pending",now-11*DAY),review:insert(t,"review",now-40*DAY),reviewPassou:insert(t,"review",now-31*DAY),
    confirmed:insert(t,"confirmed",null),refunded:insert(t,"refunded",now-DAY),cancelled:insert(t,"cancelled",now-DAY)};
  const mp=fakeMp();
  await createReconciler({store,mp}).run();
  for(const [k,id] of Object.entries(inside)) assert.ok(mp.seen.includes(id),"confere "+k);
  for(const [k,id] of Object.entries(outside)) assert.ok(!mp.seen.includes(id),"não confere "+k);
});

test("o parâmetro tournamentId continua funcionando (só aquele campeonato, todas as pendências dele)",async()=>{
  reset();
  const a=paidTournament("Campeonato A"),b=paidTournament("Campeonato B");
  const now=Date.now();
  const mine=[insert(a,"pending",now+10*60000),insert(a,"expired",now-DAY),insert(a,"review",now-30*DAY)];
  const other=[insert(b,"pending",now+10*60000),insert(b,"expired",now-DAY)];
  insert(a,"confirmed",null);
  const mp=fakeMp();
  const summary=await createReconciler({store,mp}).run({tournamentId:a.id});
  assert.deepEqual([...mp.seen].sort((x,y)=>x-y),mine);
  assert.ok(!other.some(id=>mp.seen.includes(id)));
  assert.equal(summary.registrations,3);
});

test("nada muda no resultado de applyVerifiedPayment: confirma, avisa e manda pagamento atrasado para revisão",async()=>{
  reset();
  const t=paidTournament("Resultado");
  const now=Date.now();
  const pending=store.register({tournamentId:t.id,discordId:"cap-ok",teamName:"TIME OK",captain:"Capitão OK",players:"Capitão OK"}).registration;
  const late=insert(t,"expired",now-2*DAY);
  const broken=insert(t,"expired",now-DAY);
  const payments={[pending.id]:approved(pending.id),[late]:approved(late)};
  const mp=fakeMp(payments);
  const realSearch=mp.searchByReference;
  mp.searchByReference=async ref=>{if(ref===`wc-reg-${broken}`){mp.seen.push(broken);throw new Error("rede caiu");}return realSearch(ref);};
  const notified=[];
  const summary=await createReconciler({store,mp,notify:async r=>{notified.push(r);}}).run();
  assert.deepEqual(summary,{registrations:3,payments:2,confirmed:1,review:1,errors:1});
  assert.equal(store.registration(pending.id).status,"confirmed");
  assert.equal(store.registration(pending.id).payment_id,`9000${pending.id}`);
  assert.equal(store.registration(late).status,"review","pago depois de vencer: revisão do dono, como antes");
  // R3: a inscrição que a conferência levou para 'review' agora também avisa a staff (como o webhook).
  assert.deepEqual(notified.map(r=>[r.kind,r.registration.id]),[["confirmed",pending.id],["review",late]]);
  // "A que deu erro vai para o fim da fila" tem teste próprio abaixo (este passava até com a ordem por id).
});

// R3 (revisão): a conferência que levava a inscrição para 'review' não avisava ninguém (só 'confirmed'
// chamava notify). Agora avisa como o webhook, mas só quando a inscrição MUDA para 'review' nesta conferência.
test("conferência que leva a inscrição para 'review' avisa a staff uma vez; as voltas seguintes da fila não repetem",async()=>{
  reset();
  const t=paidTournament("Aviso de revisão");
  const now=Date.now();
  const late=insert(t,"expired",now-2*DAY);
  const mp=fakeMp({[late]:approved(late)});
  const notified=[];
  const reconcile=createReconciler({store,mp,notify:async r=>{notified.push(r);}});
  const first=await reconcile.run();
  assert.equal(first.review,1);
  assert.equal(store.registration(late).status,"review");
  assert.deepEqual(notified.map(r=>[r.kind,r.registration.id,r.registration.status,r.tournament.id]),[["review",late,"review",t.id]]);
  assert.equal(notified[0].reason,"late-or-duplicate","o aviso leva o motivo, como no webhook");
  for(let round=0;round<3;round++) {
    mp.seen.length=0;
    const again=await reconcile.run();
    assert.ok(mp.seen.includes(late),"segue na fila (ainda pode receber estorno)");
    assert.equal(again.review,1);
  }
  assert.equal(notified.length,1,"já estava em 'review': nenhum aviso novo a cada volta");
});

test("inscrição que já estava em 'review' não gera aviso; a pendente que vira 'review' gera",async()=>{
  reset();
  const t=paidTournament("Já em revisão");
  const now=Date.now();
  const already=insert(t,"review",now-DAY);
  // Pendente com a reserva vencida (o expirePending ainda não passou): o pagamento cai em revisão.
  const stale=insert(t,"pending",now-60*60000);
  const mp=fakeMp({[already]:approved(already),[stale]:approved(stale)});
  const notified=[];
  const summary=await createReconciler({store,mp,notify:async r=>{notified.push(r);}}).run();
  assert.equal(summary.review,2);
  assert.equal(store.registration(already).status,"review");
  assert.equal(store.registration(stale).status,"review");
  assert.deepEqual(notified.map(r=>[r.kind,r.registration.id]),[["review",stale]]);
});

test("'review' entre 10 e 30 dias gira na fila (a limpeza da tabela usa a mesma janela da escolha)",async()=>{
  reset();
  const t=paidTournament("Revisão tardia");
  const now=Date.now();
  const a=insert(t,"review",now-15*DAY),b=insert(t,"review",now-25*DAY);
  const mp=fakeMp();
  const reconcile=createReconciler({store,mp});
  const order=[];
  for(let round=0;round<4;round++) {
    mp.seen.length=0;
    await reconcile.run({limit:1});
    order.push(mp.seen[0]);
  }
  // Se a limpeza usasse 10 dias, a hora da conferência sumiria a cada rodada e a mesma voltaria sempre.
  assert.deepEqual(order,[a,b,a,b]);
  assert.equal(store.row("SELECT COUNT(*) n FROM reconciliation_checks").n,2,"as duas seguem anotadas");
});

// R3 (revisão): o teste antigo de "erro vai para o fim da fila" passava até com a ordem por id. Aqui a que dá
// erro tem o MENOR id: pela ordem antiga, ou se o erro não fosse anotado, ela voltaria sempre em primeiro.
test("inscrição cuja consulta dá erro vai para o fim da fila e as outras são conferidas nas rodadas seguintes",async()=>{
  reset();
  const t=paidTournament("Erro na fila");
  const now=Date.now();
  const broken=insert(t,"expired",now-DAY);
  const ok1=insert(t,"expired",now-DAY),ok2=insert(t,"expired",now-DAY);
  const mp=fakeMp();
  const realSearch=mp.searchByReference;
  mp.searchByReference=async ref=>{if(ref===`wc-reg-${broken}`){mp.seen.push(broken);throw new Error("rede caiu");}return realSearch(ref);};
  const reconcile=createReconciler({store,mp});
  const order=[],errors=[];
  for(let round=0;round<4;round++) {
    mp.seen.length=0;
    const summary=await reconcile.run({limit:1});
    order.push(mp.seen[0]);errors.push(summary.errors);
  }
  assert.deepEqual(order,[broken,ok1,ok2,broken],"erro vai para o fim; depois de passar por todas ela volta");
  assert.deepEqual(errors,[1,0,0,1]);
});

// R3 (revisão): a marca "tabela pronta" valia para o módulo inteiro; um 2º banco (ou a tabela apagada numa
// restauração) ficava sem a tabela e a conferência quebrava. Agora o CREATE TABLE IF NOT EXISTS roda a cada rodada.
test("tabela de conferências garantida em cada banco, a cada rodada",async()=>{
  reset();
  await createReconciler({store,mp:fakeMp()}).run(); // 1º banco: o de sempre
  const {DatabaseSync}=require("node:sqlite");
  const db=new DatabaseSync(":memory:");
  try{
    db.exec("CREATE TABLE registrations(id INTEGER PRIMARY KEY,tournament_id INTEGER,status TEXT,expires_at INTEGER)");
    const now=Date.now();
    db.prepare("INSERT INTO registrations(id,tournament_id,status,expires_at) VALUES(1,1,'expired',?),(2,1,'expired',?)").run(now-DAY,now-DAY);
    const other={run:(sql,...a)=>db.prepare(sql).run(...a),all:(sql,...a)=>db.prepare(sql).all(...a),applyVerifiedPayment:()=>({kind:"unchanged"})};
    const mp=fakeMp();
    const reconcile=createReconciler({store:other,mp});
    const order=[];
    for(let round=0;round<3;round++) {
      mp.seen.length=0;
      const summary=await reconcile.run({limit:1});
      assert.equal(summary.registrations,1);
      order.push(mp.seen[0]);
    }
    assert.deepEqual(order,[1,2,1],"a fila gira também no 2º banco");
    assert.equal(db.prepare("SELECT COUNT(*) n FROM reconciliation_checks").get().n,2);
    // Tabela apagada (ex.: banco restaurado de um backup antigo): a rodada seguinte cria de novo.
    db.exec("DROP TABLE reconciliation_checks");
    assert.equal((await reconcile.run({limit:1})).registrations,1);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM reconciliation_checks").get().n,1);
  }finally{db.close();}
  // E o 1º banco segue funcionando depois.
  assert.equal((await createReconciler({store,mp:fakeMp()}).run()).errors,0);
});
