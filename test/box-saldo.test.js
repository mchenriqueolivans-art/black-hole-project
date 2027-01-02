"use strict";
// Passe mensal, Sem Taxa e Box com o saldo (dono, 2 Jan 2027). Aqui tudo mexe com dinheiro: cada teste confere que
// nada é cobrado duas vezes, que o prêmio mostrado é o que sai e que um estorno desfaz tudo.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-boxsaldo-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
delete process.env.BH_PAGAMENTO_SIMULADO;
const store=require("../src/store");
const community=require("../src/community");
const referrals=require("../src/referrals");
const pv=require("../src/partida-valendo");
const boxes=require("../src/boxes");
const st=require("../src/sem-taxa");
const missions=require("../src/missions");
const hub=require("../src/player-hub");
const wallet=require("../src/wallet");
missions.prepara();

let n=0;
function user(saldo=0,elite=false){
  const id=String(980000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"bs"+n,global_name:"Saldo "+n});
  const total=saldo+(elite?missions.ELITE_PRECO:0);
  if(total)store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'),datetime('now','-30 days'))",id,total);
  if(elite)missions.comprarElite(id);
  return id;
}
const bal=id=>referrals.balance(id).available;
const compra=(id,r,{pedido="pedido-"+(++n),visto=boxes.proximo(id,r).chave}={})=>boxes.comprar(id,r,{pedido,visto});
/** Dois jogadores sozinhos acham partida na fila. */
function acha(a,b,{valor="5",semA=false,semB=false}={}){
  pv.montarSquad(a,{gameId:"el-rush",porTime:1,valor,semTaxa:semA});pv.montarSquad(b,{gameId:"el-rush",porTime:1,valor,semTaxa:semB});
  return store.row("SELECT p.* FROM pv_partidas p JOIN pv_jogadores j ON j.partida_id=p.id WHERE j.discord_id=? ORDER BY p.id DESC LIMIT 1",a);
}
const ladoDe=(p,id)=>store.row("SELECT lado v FROM pv_jogadores WHERE partida_id=? AND discord_id=?",p.id,id).v;
function vence(p,id){for(const j of store.all("SELECT discord_id FROM pv_jogadores WHERE partida_id=? AND capitao=1",p.id))pv.reportar(j.discord_id,p.id,ladoDe(p,id));return pv.partida(p.id);}

test("Box com o saldo: cobra uma vez, entrega o prêmio mostrado e o mesmo clique repetido não cobra de novo",()=>{
  const id=user(2000,true),antes=boxes.proximo(id,"rara");
  assert.equal(bal(id),2000);
  const um=compra(id,"rara",{pedido:"clique-um-aqui"});
  assert.equal(boxes.chaveDe(um.premio),antes.chave,"sai o que a tela mostrou");assert.equal(bal(id),1500);
  for(let i=0;i<10;i++){const r=compra(id,"rara",{pedido:"clique-um-aqui",visto:antes.chave});assert.equal(r.id,um.id);assert.equal(r.repetida,true);}
  assert.equal(bal(id),1500);assert.equal(store.row("SELECT COUNT(*) v FROM box_compras WHERE discord_id=?",id).v,1);
});

test("prêmio que mudou, saldo curto, raridade que não vende: nada é cobrado e nada abre",()=>{
  const id=user(300,true),visto=boxes.proximo(id,"comum").chave;
  assert.throws(()=>compra(id,"rara"),/Saldo insuficiente/);
  assert.throws(()=>compra(id,"comum",{visto:"look:fundo:ouro"}),/mudou/);
  assert.throws(()=>compra(id,"comum",{pedido:"x"}),/Recarregue/);
  assert.throws(()=>compra(id,"singularidade",{visto:"x"}),/não é vendida/);assert.throws(()=>compra(id,"lendaria"),/Saldo insuficiente/);assert.throws(()=>boxes.comprar(id,"__proto__",{pedido:"12345678",visto:""}),/não é vendida/);
  assert.equal(bal(id),300);
  assert.equal(store.row("SELECT COUNT(*) v FROM boxes WHERE discord_id=? AND motivo LIKE 'compra:%'",id).v,0);
  assert.equal(visto,boxes.proximo(id,"comum").chave);
});

test("Box comprada nunca dá vale, teste do Security nem HIDRA de 15 ou 30 dias; acabou o que vende, não cobra",()=>{
  const id=user(100000,true),tipos=new Set();let dias=0;
  for(const r of ["rara","epica"])for(let i=0;i<20;i++){
    if(!boxes.proximo(id,r).premio)break;
    const p=compra(id,r).premio;tipos.add(p.tipo);if(p.tipo==="hidra"){dias+=p.valor;assert.ok(p.valor<=7);}
  }
  assert.deepEqual([...tipos].sort(),["cupom","hidra","look"]);assert.ok(dias<=7);
  assert.equal(boxes.proximo(id,"epica").premio,null);const s=bal(id);
  assert.throws(()=>boxes.comprar(id,"epica",{pedido:"mais-uma-epica",visto:""}),/já tem tudo/);assert.equal(bal(id),s);
});

test("cada Box soma a anterior sem repetir, e a Lendária junta as três",()=>{
  const de=id=>boxes.RARIDADES.find(r=>r.id===id),chaves=r=>r.premios.map(boxes.chaveDe),visuais=r=>r.premios.filter(p=>p.tipo==="look").map(boxes.chaveDe);
  for(const r of boxes.RARIDADES){const v=visuais(r);assert.equal(new Set(v).size,v.length,r.nome+" repete visual");}
  for(const [cima,baixo] of [["rara","comum"],["epica","rara"],["lendaria","comum"],["lendaria","rara"],["lendaria","epica"]])
    for(const p of de(baixo).proprios)if(p.tipo==="look"||p.tipo==="hidra")assert.ok(chaves(de(cima)).includes(boxes.chaveDe(p)),`${cima} sem ${boxes.chaveDe(p)}`);
  const kits=de("lendaria").premios.flatMap((p,i)=>p.tipo==="kit"?[i]:[]);
  assert.deepEqual(kits,[6,13,20],"os conjuntos ficam espaçados");assert.equal(new Set(chaves(de("lendaria")).filter(k=>k.startsWith("kit"))).size,3,"cada conjunto tem a sua chave");
});

test("Lendária por R$ 34,10: passa pelos prêmios das outras, sem vale, e 1 ano de HIDRA sai uma vez por mês no site",()=>{
  const um=user(200000,true),dois=user(200000,true);let anos=0;
  for(const id of [um,dois]){
    const s=bal(id),vistos=[];let n=0,dias=0;
    for(;n<40&&boxes.proximo(id,"lendaria").premio;n++){
      const antes=boxes.proximo(id,"lendaria").chave,p=compra(id,"lendaria").premio;
      assert.equal(boxes.chaveDe(p),antes);vistos.push(p);
      for(const i of p.itens||[p]){assert.ok(!["vale","anticheat","xp"].includes(i.tipo),"saiu "+i.tipo);if(i.tipo==="hidra"&&i.valor===365)anos++;}
      if(p.tipo==="hidra"&&p.valor<=7)dias+=p.valor;
    }
    assert.equal(s-bal(id),n*3410);assert.equal(vistos.findIndex(p=>p.tipo==="kit"),6,"conta nova: o primeiro conjunto é a sétima Box");assert.ok(dias<=7);
    assert.throws(()=>boxes.comprar(id,"lendaria",{pedido:"lendaria-a-mais",visto:""}),/já tem tudo/);
  }
  assert.equal(anos,boxes.TETO_HIDRA_ANO);assert.ok(boxes.caixa().vendido>0);
  const linha=boxes.porJogador().find(r=>r.discord_id===um);assert.ok(Number(linha.lendaria)>7);
});

test("Lendária entregue pela organização dá conjunto na hora, e estorno da comprada tira tudo o que veio",()=>{
  const id=user();boxes.entregar("1",id,"lendaria");
  const b=store.row("SELECT id FROM boxes WHERE discord_id=? AND raridade='lendaria'",id);assert.equal(boxes.abrir(id,b.id).premio.tipo,"kit");
  const c=user(0,true);for(let i=0;i<6;i++)store.run("INSERT INTO boxes(discord_id,raridade,motivo,ganha_em,aberta_em,aberta_mes,premio_tipo,premio_valor,premio) VALUES(?,'lendaria',?,1,1,'2026-01','xp',1,'{\"tipo\":\"xp\",\"valor\":1}')",c,"teste:"+i);
  const d=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,3410,'approved',datetime('now','-1 minutes'),datetime('now','-1 minutes'))",c).lastInsertRowid);
  const p=compra(c,"lendaria").premio;assert.equal(p.tipo,"kit");for(const i of p.itens)if(i.campo)assert.ok(store.row("SELECT 1 x FROM itens_conta WHERE discord_id=? AND campo=? AND item=?",c,i.campo,i.item));
  store.run("UPDATE wallet_deposits SET status='reversed' WHERE id=?",d);
  store.tx(()=>boxes.estornarCompras(store.row("SELECT * FROM wallet_deposits WHERE id=?",d),()=>bal(c)>=0));
  assert.equal(bal(c),0);assert.equal(store.row("SELECT COUNT(*) v FROM itens_conta WHERE discord_id=?",c).v,0);
});

test("grátis do dia: 1 para todos, 2 com o passe, e volta no outro dia",()=>{
  const a=user(),b=user(0,true),t=Date.now();
  assert.equal(boxes.paraAbrir(a),1);boxes.abrirGratis(a,t);assert.equal(boxes.paraAbrir(a),0);
  assert.throws(()=>boxes.abrirGratis(a,t),/Amanhã/);
  boxes.abrirGratis(b,t);boxes.abrirGratis(b,t);assert.throws(()=>boxes.abrirGratis(b,t),/Amanhã/);
  boxes.abrirGratis(a,t+864e5);
  assert.ok(boxes.RARIDADES[0].premios.every(p=>p.tipo!=="hidra"&&p.tipo!=="vale"),"a básica não dá HIDRA nem vale");
});

test("Sem Taxa: só gasta quando ganha, o vencedor leva o pote inteiro e o site não cobra a taxa",()=>{
  const a=user(5000,true),b=user(5000),p=acha(a,b,{semA:true});
  const pote=pv.ver?1000:1000,s=bal(a);
  vence(p,a);const f=pv.partida(p.id);
  assert.equal(f.status,"finalizada");assert.equal(f.taxa_cents,0);assert.ok(f.sem_taxa_cents>0);
  assert.equal(bal(a)-s,pote);assert.equal(st.livres(a),9);
  // Perdeu: continua com ela, e a taxa normal é do site.
  const q=acha(a,b,{semA:true});vence(q,b);const g=pv.partida(q.id);
  assert.equal(st.livres(a),9);assert.ok(g.taxa_cents>0);assert.equal(g.sem_taxa_cents,0);
});

test("Sem Taxa não liga sem ter, acima de R$ 10, nem gasta duas vezes",()=>{
  const a=user(20000,true),b=user(20000);
  pv.montarSquad(b,{gameId:"el-rush",porTime:2,valor:"5"});assert.throws(()=>pv.usarSemTaxa(b,true),/não tem Sem Taxa/);pv.sairSquad(b);
  pv.montarSquad(a,{gameId:"el-rush",porTime:2,valor:"20"});assert.throws(()=>pv.usarSemTaxa(a,true),/até/);pv.sairSquad(a);
  const p=acha(a,b,{semA:true}),j=store.row("SELECT id FROM pv_jogadores WHERE partida_id=? AND discord_id=?",p.id,a).id;
  vence(p,a);assert.equal(st.livres(a),9);
  assert.throws(()=>st.gastar(a,j,10,Date.now()),"a mesma vaga não recebe outro");
  const v=store.row("SELECT id FROM sem_taxa WHERE usado_ref=?",j).id;
  assert.throws(()=>store.run("UPDATE sem_taxa SET usado_ref=NULL WHERE id=?",v),/ja usado/);
});

test("estorno de quem pagou uma partida Sem Taxa: o vencedor devolve só o que ganhou e o site não fica no negativo",()=>{
  const a=user(5000,true),b=user(0);
  const d=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,500,'approved',datetime('now','-1 hours'),datetime('now','-1 hours'))",b).lastInsertRowid);
  const p=acha(a,b,{semA:true}),antes=bal(a);vence(p,a);
  assert.equal(bal(a),antes+1000);
  store.run("UPDATE wallet_deposits SET status='reversed' WHERE id=?",d);
  store.tx(()=>pv.estornarPremios(store.row("SELECT * FROM wallet_deposits WHERE id=?",d)));
  assert.equal(bal(a),antes+500,"volta a parte inteira do outro: o vencedor tinha recebido ela sem taxa");
  assert.equal(pv.partida(p.id).taxa_cents,0);assert.ok(bal(b)>=0);
});

test("Box por partida: só Elite, perdeu dá a básica, ganhou dá uma sorteada, no máximo 5 por dia",()=>{
  const a=user(50000,true),b=user(50000,true),c=user(50000);
  const p=acha(a,b);vence(p,a);
  assert.equal(boxes.daPartidaDe(b,p.id).raridade,"comum");assert.ok(["comum","rara","epica"].includes(boxes.daPartidaDe(a,p.id).raridade));
  const q=acha(a,c);vence(q,c);assert.equal(boxes.daPartidaDe(c,q.id),null,"sem passe não ganha");
  for(let i=0;i<6;i++)vence(acha(a,c),a);
  assert.equal(store.row("SELECT COUNT(*) v FROM boxes WHERE discord_id=? AND motivo LIKE 'partida:%'",a).v,boxes.PARTIDAS_DIA);
  assert.deepEqual([0,2,3,24,25,99].map(boxes.sortear),["epica","epica","rara","rara","comum","comum"]);
  assert.equal(boxes.CHANCE.reduce((t,[,v])=>t+v,0),100);
});

test("depósito estornado: a Box paga com ele volta, o item sai da conta e de quem estava usando",()=>{
  const id=user(0,true);
  const d=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,500,'approved',datetime('now','-1 minutes'),datetime('now','-1 minutes'))",id).lastInsertRowid);
  const p=compra(id,"rara").premio;assert.equal(p.tipo,"look");hub.saveLook(id,{[p.campo]:p.item});assert.equal(hub.hub(id).look[p.campo],p.item);
  assert.equal(boxes.caixa().vendido>=500,true);const vendido=boxes.caixa().vendido;
  store.run("UPDATE wallet_deposits SET status='reversed' WHERE id=?",d);assert.ok(bal(id)<0);
  const out=store.tx(()=>boxes.estornarCompras(store.row("SELECT * FROM wallet_deposits WHERE id=?",d),()=>bal(id)>=0));
  assert.equal(out.length,1);assert.equal(bal(id),0);assert.equal(hub.temItemDeCaixa(id,p.campo,p.item),false);
  assert.notEqual(hub.hub(id).look[p.campo],p.item);assert.equal(boxes.caixa().vendido,vendido-500);
  assert.equal(missions.elite(id),true,"o passe pago com o depósito antigo continua");
  void wallet;
});

test("dinheiro das Box: separado, só libera depois do prazo e a entrega não passa do que está livre",()=>{
  const id=user(5000,true),c0=boxes.caixa();compra(id,"rara");compra(id,"comum");
  const c=boxes.caixa();assert.equal(c.vendido,c0.vendido+700);assert.equal(c.livre,c0.livre,"compra de hoje ainda espera");
  assert.throws(()=>boxes.registrarEntrega("1",{valorCents:c.falta+1,para:"Instituição"}),/livre para entregar/);
  store.run("UPDATE box_compras SET criado_em=datetime('now','-8 days') WHERE discord_id=?",id);
  assert.equal(boxes.caixa().livre,c0.livre+700);
  const e=boxes.registrarEntrega("1",{valorCents:700,para:"Instituição",comprovante:"https://exemplo.com/recibo.pdf"});
  assert.equal(boxes.caixa().entregue,c0.entregue+700);
  assert.throws(()=>boxes.registrarEntrega("1",{valorCents:100,para:"ab",comprovante:"javascript:alert(1)"}),/https/);
  boxes.desfazerEntrega("1",e);assert.throws(()=>boxes.desfazerEntrega("1",e),/já foi desfeita/);assert.equal(boxes.caixa().entregue,c0.entregue);
  assert.deepEqual(boxes.gastoDe(id),{n:2,cents:700});assert.equal(boxes.porJogador().find(x=>x.discord_id===id).total,700);
  assert.equal(referrals.siteSpent?Number(referrals.siteSpent(id))<=missions.ELITE_PRECO:true,true,"Box não conta como compra para bônus de convite");
});

test("sem o Passe Elite também compra com o saldo (dono, 2 Jan 2027)",()=>{
  const sem=user(1000);compra(sem,"comum");assert.equal(bal(sem),800);
});

test("equipe (BOX_LIVRE_IDS) abre qualquer Box de graça; quem não é da equipe não",()=>{
  const eq=user(0),outro=user(0);process.env.BOX_LIVRE_IDS=`${eq}, 123`;
  for(const r of boxes.RARIDADES){const b=boxes.abrirLivre(eq,r.id,{pedido:"livre-"+r.id+"-1"});assert.equal(b.raridade,r.id);}
  const a=boxes.abrirLivre(eq,"rara",{pedido:"mesmo-clique"}),b=boxes.abrirLivre(eq,"rara",{pedido:"mesmo-clique"});
  assert.equal(a.id,b.id,"o mesmo clique não abre duas");
  assert.equal(bal(eq),0,"não cobra nada");
  assert.throws(()=>boxes.abrirLivre(outro,"rara",{pedido:"tentativa-1"}),/equipe/);
  assert.equal(store.row("SELECT COUNT(*) v FROM box_compras WHERE discord_id=?",eq).v,0,"não entra como compra (dinheiro)");
  delete process.env.BOX_LIVRE_IDS;
});

test("Lendária aberta pela equipe segue a lista toda: prêmios das outras Box antes do conjunto (dono, 2 Jan 2027)",()=>{
  const eq=user(0);process.env.BOX_LIVRE_IDS=eq;
  const tipos=[];for(let i=0;i<7;i++)tipos.push(boxes.abrirLivre(eq,"lendaria",{pedido:"lend-eq-"+i}).premio.tipo);
  assert.notEqual(tipos[0],"kit","a primeira não é conjunto");
  assert.ok(tipos.slice(0,6).every(t=>t!=="kit"),"6 prêmios de outras Box antes");
  assert.equal(tipos[6],"kit","o conjunto vem na 7ª");
  delete process.env.BOX_LIVRE_IDS;
});
