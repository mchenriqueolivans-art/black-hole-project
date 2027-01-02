"use strict";
// Afiliados HH (Hermes + Hidra) e HERMES MAX (dono, 2026-12-06): código @discord, desconto, comissão a liberar.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-aff-"));
process.env.DB_PATH=path.join(temp,"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const affiliates=require("../src/afiliados-hh");
const hh=affiliates;

let n=0;
const user=(username)=>{const id="65000000000000"+(1000+(++n));community.syncDiscordProfile({id,username:username||"aff"+n,global_name:"Afiliado "+n});return id;};

test("código HH: vem do @ do Discord, normalizado, fixo e sem repetir",()=>{
  const a=user("Nick.Pro");
  assert.equal(affiliates.codeOf(a),"nick.pro");
  assert.equal(affiliates.codeOf(a),"nick.pro","não muda");
  const b=user("nick.pro ");
  assert.equal(affiliates.codeOf(b),"nick.pro2","colisão ganha número");
  assert.equal(affiliates.ownerOf("@NICK.PRO"),a);
  assert.equal(affiliates.ownerOf(" @nick.pro2"),b);
  assert.equal(affiliates.ownerOf("x"),null);
  assert.equal(affiliates.ownerOf("ninguem.aqui"),null);
  const c=user("!!");
  assert.match(affiliates.codeOf(c),/^afiliado\d+$/,"@ inválido usa o nome de exibição");
  const d="65000000000000"+(1000+(++n));community.syncDiscordProfile({id:d,username:"!!",global_name:"--"});
  assert.equal(affiliates.codeOf(d),"bh"+d.slice(-4),"sem nada aproveitável vira bh + dígitos");
});

test("banco novo já tem o HERMES MAX a R$ 600",()=>{
  const p=store.row("SELECT * FROM products WHERE slug='hermes-max'");
  assert.equal(p.price_cents,60000);
  assert.equal(p.name,"HIDRA MAX");
  assert.equal(p.active,1);
});

const lic=require("../src/hermes-licenca");
const DAY=86400000;
test("HERMES MAX: licença vitalícia, nunca vence",()=>{
  const now=Date.parse("2028-01-01T00:00:00Z");
  const r=lic.decideLicense({orders:[{slug:"hermes-max",paid_at:"2026-12-01 00:00:00"}],now});
  assert.equal(r.active,true);
  assert.equal(r.plan,"HIDRA MAX");
  assert.equal(r.endsAt,lic.LIFETIME_END);
  // Comprar 30 dias depois do MAX não encurta nada.
  const r2=lic.decideLicense({orders:[{slug:"hermes-max",paid_at:"2026-12-01 00:00:00"},{slug:"hermes-30-dias",paid_at:"2026-12-02 00:00:00"}],now});
  assert.equal(r2.endsAt,lic.LIFETIME_END);
});


const wallet=require("../src/wallet");
const referrals=require("../src/referrals");
const allowed=()=>true;
const fund=(id,cents)=>store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,?,'approved',datetime('now','-8 days'))",id,cents);
const commissions=id=>store.all("SELECT * FROM affiliate_commissions WHERE discord_id=? ORDER BY id",id);

test("compra com código: desconto por plano, comissão a liberar e +10 dias só na 1ª compra",()=>{
  const aff=user(),buyer=user();fund(buyer,100000);
  const code=hh.codeOf(aff);
  const q=hh.quote(buyer,"hermes-30-dias","@"+code.toUpperCase());
  assert.deepEqual([q.base,q.discountPct,q.price,q.affiliate,q.error],[3458,5,3286,aff,""]);
  const got=wallet.buyWithWallet(buyer,"hermes-30-dias",{allowed,code});
  assert.equal(got.amount,3286);assert.equal(got.discount,172);
  const [c1]=commissions(aff);
  assert.deepEqual([c1.product,c1.paid_cents,c1.rate_pct,c1.amount_cents,c1.bonus_days,c1.status],["hermes",3286,20,657,10,"a_liberar"]);
  assert.equal(store.row("SELECT affiliate_discord_id a,discount_cents d,price_cents p FROM orders WHERE id=?",c1.order_id).p,3286);
  wallet.buyWithWallet(buyer,"hermes-15-dias",{allowed,code});
  const c2=commissions(aff)[1];
  assert.deepEqual([c2.paid_cents,c2.amount_cents,c2.bonus_days],[2125,425,0],"15 dias (R$ 21,90): 3%; sem bônus na 2ª compra");
  assert.equal(hh.quote(buyer,"hermes-1-ano",code).price,27990-2239,"1 ano: 8%");
  assert.equal(referrals.balance(aff).available,0,"a liberar não entra no saldo");
});

test("HERMES MAX com código: 5% de desconto e 15% de comissão",()=>{
  const aff=user(),buyer=user();fund(buyer,60000);
  wallet.buyWithWallet(buyer,"hermes-max",{allowed,code:hh.codeOf(aff)});
  const [c]=commissions(aff);
  assert.deepEqual([c.paid_cents,c.rate_pct,c.amount_cents],[57000,15,8550]);
});

test("próprio código não vale; código desconhecido compra sem desconto; sem código paga quem convidou",()=>{
  const me=user();fund(me,10000);
  assert.throws(()=>wallet.buyWithWallet(me,"hermes-30-dias",{allowed,code:hh.codeOf(me)}),/Este código é seu/);
  assert.equal(store.row("SELECT COUNT(*) n FROM orders WHERE discord_id=?",me).n,0,"nada gravado");
  assert.throws(()=>wallet.buyWithWallet(me,"hermes-30-dias",{allowed,code:"nao.existe"}),/Código não encontrado/);
  const inviter=user(),guest=user();fund(guest,10000);
  referrals.attachReferral(guest,referrals.inviteCode(inviter));
  const got=wallet.buyWithWallet(guest,"hermes-30-dias",{allowed});
  assert.equal(got.amount,3458,"sem código, sem desconto");
  const [c]=commissions(inviter);
  assert.deepEqual([c.paid_cents,c.amount_cents,c.bonus_days],[3458,691,10]);
  assert.equal(commissions(guest).length,0);
});

const licensing=require("../src/licensing");
test("liberação: depois de 7 dias cai no saldo e dá os 10 dias, uma vez só; reembolso antes cancela",()=>{
  const aff=user(),buyer=user(),other=user();fund(buyer,10000);fund(other,10000);
  const code=hh.codeOf(aff);
  wallet.buyWithWallet(buyer,"hermes-30-dias",{allowed,code});
  const refunded=wallet.buyWithWallet(other,"hermes-30-dias",{allowed,code});
  licensing.revokeForOrder(refunded.order,"reembolso");
  const now=Date.now();
  hh.settle(now);
  assert.equal(commissions(aff)[1].status,"cancelada","reembolso dentro dos 7 dias cancela");
  assert.equal(commissions(aff)[0].status,"a_liberar");
  let b=referrals.balance(aff);
  assert.equal(b.pending,657);assert.equal(b.available,0);
  hh.settle(now+8*DAY);hh.settle(now+9*DAY);
  b=referrals.balance(aff);
  assert.equal(commissions(aff)[0].status,"liberada");
  assert.equal(b.commissions,657);assert.equal(b.available,657);assert.equal(b.pending,0);
  const end=lic.licenseOf(aff,now).endsAt;
  assert.ok(Math.abs(end-(Date.now()+10*DAY))<120000,"10 dias de bônus contados da liberação, sem dobrar");
  const s=hh.summary(aff);
  assert.deepEqual([s.code,s.sales,s.released,s.pending,s.bonusDays],[code,1,657,0,10]);
});

test("venda do Hidra registrada pela staff: 30% a liberar; cancelar só antes de liberar",()=>{
  const aff=user();
  const id=hh.recordHidraSale({code:hh.codeOf(aff),amountCents:100000,buyerLabel:"Liga X",actor:"staff"});
  const c=store.row("SELECT * FROM affiliate_commissions WHERE id=?",id);
  assert.deepEqual([c.product,c.amount_cents,c.status,c.bonus_days,c.buyer_label],["hidra",30000,"a_liberar",0,"Liga X"]);
  assert.throws(()=>hh.recordHidraSale({code:"nao.existe",amountCents:1000,buyerLabel:"x",actor:"s"}),/Código não encontrado/);
  assert.throws(()=>hh.recordHidraSale({code:hh.codeOf(aff),amountCents:0,buyerLabel:"x",actor:"s"}),/Valor/);
  hh.cancel(id,"staff");
  assert.equal(store.row("SELECT status FROM affiliate_commissions WHERE id=?",id).status,"cancelada");
  const id2=hh.recordHidraSale({code:hh.codeOf(aff),amountCents:1000,buyerLabel:"Liga Y",actor:"staff"});
  hh.settle(Date.now()+8*DAY);
  assert.throws(()=>hh.cancel(id2,"staff"),/já foi liberada/);
});

const {once}=require("node:events");
test("link /hh e loja: guarda o código, preenche o campo, mostra o MAX e a compra cobra com desconto",async()=>{
  const {createHttp}=require("../src/http");
  const server=createHttp();if(!server.listening)await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  try{
    const aff=user("streamer.top"),code=hh.codeOf(aff);
    let r=await fetch(base+"/hh/@"+code,{redirect:"manual"});
    assert.equal(r.status,302);assert.equal(r.headers.get("location"),"/otimizador");
    const set=r.headers.get("set-cookie")||"";
    assert.match(set,new RegExp("bh_hh="+code.replace(".","\.")));
    assert.match(set,/bh_ref=[A-Z0-9]{6}/,"visitor ganha também o convite do mesmo dono");
    r=await fetch(base+"/hh/"+code+"?ir=hidra",{redirect:"manual"});
    assert.equal(r.headers.get("location"),"/hidra");
    r=await fetch(base+"/hh/ninguem.aqui",{redirect:"manual"});
    assert.equal(r.status,302);assert.equal(r.headers.get("set-cookie"),null);
    const buyer=user();fund(buyer,10000);
    const s=community.newSession(buyer,false);
    const ck="winnerscup_session="+s.token+"; bh_hh="+code;
    const html=await (await fetch(base+"/loja",{headers:{Cookie:ck}})).text();
    assert.match(html,/Código <b>@/,"a loja avisa que o código vai pro checkout");
    const co=await (await fetch(base+"/loja/checkout?plano=hermes-30-dias",{headers:{Cookie:ck}})).text();
    assert.match(co,new RegExp(`name="codigo" value="${code.replace(".","\.")}"`),"checkout preenche o código do link");
    assert.match(co,/Desconto do código/);
    assert.match(co,/R\$\s?32,86/);
    assert.match(co,/action="\/loja\/carteira"/);
    assert.doesNotMatch(co,/ style="/);
    // Pagar pelo checkout volta para a tela de compra confirmada.
    const ok=await fetch(base+"/loja/carteira",{method:"POST",redirect:"manual",headers:{Cookie:ck,"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({csrf:s.csrf,slug:"hermes-15-dias",codigo:code,origem:"checkout"})});
    assert.match(ok.headers.get("location"),/^\/loja\/checkout\?plano=hermes-15-dias&codigo=.+&compra=ok$/);
    assert.match(await (await fetch(base+ok.headers.get("location"),{headers:{Cookie:ck}})).text(),/Compra confirmada/);
    const sem=await fetch(base+"/loja/carteira",{method:"POST",redirect:"manual",headers:{Cookie:ck,"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({csrf:s.csrf,slug:"hermes-max",origem:"checkout"})});
    assert.match(sem.headers.get("location"),/^\/loja\/checkout\?plano=hermes-max&erro=saldo$/,"sem saldo volta ao checkout com o aviso");
    assert.match(html,/href="\/loja\/checkout\?plano=hermes-max"/,"loja chama o MAX, sem preço");
    assert.match(co,/Mais escolhido/);
    assert.match(co,/Economize \d+%/);
    assert.match(html,/Tudo liberado\. Pra sempre\./);
    assert.doesNotMatch(html,/com código: R\$/);
    assert.doesNotMatch(html.replace(/<[^>]+>/g," "),/\bpena\b/i);
    r=await fetch(base+"/loja/carteira",{method:"POST",redirect:"manual",headers:{Cookie:ck,"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({csrf:s.csrf,slug:"hermes-30-dias",codigo:code})});
    assert.match(r.headers.get("location"),/compra=carteira/);
    assert.equal(store.row("SELECT price_cents p FROM orders WHERE discord_id=? ORDER BY id DESC",buyer).p,3286);
    r=await fetch(base+"/loja/carteira",{method:"POST",redirect:"manual",headers:{Cookie:ck,"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({csrf:s.csrf,slug:"hermes-30-dias",codigo:hh.codeOf(buyer)})});
    assert.match(r.headers.get("location"),/erro=codigo-seu/);
  }finally{server.close();}
});

test("revisão: cookie com o próprio código não vai para a loja",async()=>{
  const {createHttp}=require("../src/http");
  const server=createHttp();if(!server.listening)await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  try{
    const me=user("dono.link"),s=community.newSession(me,false);
    const r=await fetch(base+"/hh/"+hh.codeOf(me),{redirect:"manual",headers:{Cookie:"winnerscup_session="+s.token}});
    assert.doesNotMatch(r.headers.get("set-cookie")||"",/bh_hh=/,"abrir o próprio link não grava o código");
    const html=await (await fetch(base+"/loja/checkout",{headers:{Cookie:"winnerscup_session="+s.token+"; bh_hh="+hh.codeOf(me)}})).text();
    assert.match(html,/name="codigo" value=""/,"o checkout não preenche o próprio código");
  }finally{server.close();}
});

test("/afiliados: dock com 6 seções no mesmo desenho, código HH, a liberar e Como funciona",async()=>{
  const {createHttp}=require("../src/http");
  const server=createHttp();if(!server.listening)await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  try{
    const aff=user("painel.top"),buyer=user();fund(buyer,10000);
    wallet.buyWithWallet(buyer,"hermes-30-dias",{allowed,code:hh.codeOf(aff)});
    const s=community.newSession(aff,false);
    // Dono, 16 Dez 2026: quem ainda n\u00e3o aceitou abre direto no convite do HIDRA.
    const antes=await (await fetch(base+"/afiliados",{headers:{Cookie:"winnerscup_session="+s.token}})).text();
    assert.match(antes,/<div class="[^"]*" data-aff [^>]*data-aff-start="hh"/,"sem aceite, abre no convite do HIDRA");
    hh.acceptTerms(aff);
    const r=await fetch(base+"/afiliados",{headers:{Cookie:"winnerscup_session="+s.token}});
    assert.equal(r.status,200);
    const html=await r.text();
    assert.match(html,/<title>BLACK HOLE<\/title>/);
    assert.match(html,/<nav class="bh-aff-dock"/);
    // Dono, 16 Dez 2026: HIDRA Otimizador e HIDRA Security viram abas da pr\u00f3pria /afiliados.
    // Dono, 2 Jan 2027: todas as abas com o mesmo desenho; s\u00f3 a cor muda (data-cor).
    assert.doesNotMatch(html,/data-aff-start/,"quem j\u00e1 aceitou abre no Painel");
    const cores={painel:"ouro",hh:"verde",sec:"roxo",convite:"azul",movimentacoes:"prata",overlays:"rosa"};
    assert.deepEqual([...html.matchAll(/data-aff-tab="([^"]+)"/g)].map(m=>m[1]).sort(),Object.keys(cores).sort());
    for(const [id,cor] of Object.entries(cores)){
      assert.match(html,new RegExp(`<a href="#${id}" class="bh-aff-tab[^"]*" data-cor="${cor}" data-aff-tab="${id}"`),"aba na mesma p\u00e1gina: "+id);
      assert.match(html,new RegExp(`<section class="bh-aff-panel bh-af" id="${id}" data-aff-panel data-cor="${cor}"`),"painel existe: "+id);
    }
    assert.match(html,/value="[^"]*\/hh\/painel\.top"/);
    assert.match(html,/value="[^"]*\/hh\/painel\.top\?ir=security"/,"o link do Security leva o mesmo c\u00f3digo");
    assert.match(html,/@painel\.top/);
    const como=[...html.matchAll(/<button type="button" class="bh-(?:aff-howbtn|af-como)" data-bh-open="(aff-(?:hh-how|how-\d+))"/g)].map(m=>m[1]);
    assert.equal(como.length,5,"Como funciona abre janela em todas as abas, menos Overlays (em breve)");
    for(const id of como)assert.ok(html.includes(`<dialog class="bh-modal bh-aff-dialog bh-aff-info" id="${id}"`),"a janela existe: "+id);
    assert.match(html,/<small>A liberar<\/small><span class="bh-aff-money"><span data-money>R\$\s?6,57<\/span><span class="bh-aff-mask"[^>]*>R\$ ••••</);
    assert.match(html,/comprou o HIDRA/);
    assert.doesNotMatch(html,/data-aff-tab="configurar"/,"Configurar saiu da dock");
    assert.match(html,/class="bh-aff-chart"/,"gráfico de ganhos no Painel");
    const visit=await fetch(base+"/afiliados",{redirect:"manual"});
    assert.equal(visit.status,302);assert.match(visit.headers.get("location"),/^\/entrar/);
  }finally{server.close();}
});

const buyAt=(id,slug,whenMs)=>{const o=licensing.createOrder(id,slug);licensing.confirmOrderPayment(o.id,"t-"+o.id);
  store.run("UPDATE orders SET paid_at=? WHERE id=?",new Date(whenMs).toISOString().slice(0,19).replace("T"," "),o.id);return o.id;};
const releaseNow=aff=>store.run("UPDATE affiliate_commissions SET release_at=0 WHERE discord_id=? AND status='a_liberar'",aff);
test("revisão: bônus some se o afiliado reembolsa a própria compra e não some quando ele renova",()=>{
  const aff=user(),friend=user();fund(friend,10000);
  wallet.buyWithWallet(friend,"hermes-15-dias",{allowed,code:hh.codeOf(aff)});
  const year=buyAt(aff,"hermes-1-ano",Date.now());
  releaseNow(aff);hh.settle();
  const withBonus=lic.licenseOf(aff).endsAt;
  assert.ok(Math.abs(withBonus-(Date.now()+375*DAY))<180000,"1 ano + 10 dias");
  licensing.revokeForOrder(year,"reembolso");
  const after=lic.licenseOf(aff).endsAt;
  assert.ok(after<Date.now()+11*DAY,"reembolso derruba o ano; sobram só os 10 dias");
  buyAt(aff,"hermes-30-dias",Date.now());
  assert.ok(lic.licenseOf(aff).endsAt>=Date.now()+40*DAY-180000,"renovar soma aos 10 dias, não engole");
});

test("revisão: comissão liberada volta se o depósito/compra for estornado depois",()=>{
  const aff=user(),friend=user();fund(friend,10000);
  const got=wallet.buyWithWallet(friend,"hermes-30-dias",{allowed,code:hh.codeOf(aff)});
  releaseNow(aff);hh.settle();
  assert.equal(referrals.balance(aff).available,657);
  licensing.revokeForOrder(got.order,"estorno do depósito");
  const b=referrals.balance(aff);
  assert.equal(b.available,0,"a comissão sai do saldo");
  assert.equal(commissions(aff)[0].status,"estornada");
  assert.ok(lic.licenseOf(aff).endsAt<Date.now(),"e os 10 dias também");
});

test("revisão: MAX não ganha dias nem promessa de dias; 'dar dias' no MAX não passa do fim vitalício",()=>{
  const aff=user(),friend=user();fund(friend,10000);
  buyAt(aff,"hermes-max",Date.now());
  wallet.buyWithWallet(friend,"hermes-30-dias",{allowed,code:hh.codeOf(aff)});
  assert.equal(commissions(aff)[0].bonus_days,0);
  lic.adminAction("dias",aff,{days:7});
  assert.equal(lic.licenseOf(aff).endsAt,lic.LIFETIME_END);
  assert.ok(Number(store.row("SELECT granted_until g FROM hermes_accounts WHERE discord_id=?",aff).g)<=lic.LIFETIME_END);
});

test("cupom do suporte MENDINGODOSUPORTE2027: 5%, sem comiss\u00e3o de c\u00f3digo e 1 uso por conta",()=>{
  const buyer=user();fund(buyer,100000);
  const q=hh.quote(buyer,"hermes-30-dias"," mendingodosuporte2027 ");
  assert.deepEqual([q.base,q.discountPct,q.discount,q.price,q.affiliate,q.cupom,q.error],[3458,5,172,3286,null,true,""]);
  const got=wallet.buyWithWallet(buyer,"hermes-30-dias",{allowed,code:"MENDINGODOSUPORTE2027"});
  assert.equal(got.amount,3286);
  assert.equal(hh.quote(buyer,"hermes-15-dias","MENDINGODOSUPORTE2027").error,"Voc\u00ea j\u00e1 usou este cupom.");
  assert.throws(()=>wallet.buyWithWallet(buyer,"hermes-15-dias",{allowed,code:"MENDINGODOSUPORTE2027"}),/j\u00e1 usou este cupom/);
  const outro=user();fund(outro,100000);
  assert.equal(hh.quote(outro,"hermes-30-dias","MENDINGODOSUPORTE2027").price,3286,"outra conta ainda pode usar");
  assert.equal(hh.quote(outro,"hermes-30-dias","MENDINGODOSUPORTE202").error,"C\u00f3digo n\u00e3o encontrado.","cupom pela metade n\u00e3o vale");
});

test("bio do afiliado: os 2 botões no topo (Optimizer e Security), com o mesmo código",()=>{
  const a=user("biodois");
  const lp=require("../web/components/links-page");
  const before=lp.linksPage(community.account(a));
  assert.ok(!before.includes("/ir/security"),"sem os termos, sem botões");
  hh.acceptTerms(a);
  const html=lp.linksPage(community.account(a));
  const i1=html.indexOf("/ir/hidra"),i2=html.indexOf("/ir/security");
  assert.ok(i1>0&&i2>i1,"Optimizer primeiro, Security logo depois");
  assert.ok(html.includes("HIDRA Security com desconto")&&html.includes("is-sec"));
});
