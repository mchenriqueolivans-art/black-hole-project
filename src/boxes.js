"use strict";
/*
 * Box da BLACK HOLE (regras do dono, 2 Jan 2027). Como a pessoa consegue uma:
 *   grátis         qualquer conta pega 1 básica por dia; com o Passe Elite, 2
 *   partida        Passe Elite, na fila: perdeu = 1 básica; ganhou = 1 Box sorteada (CHANCE). Até PARTIDAS_DIA por dia
 *   passe          níveis da trilha grátis e da trilha Elite (src/missions.js, campo box)
 *   saldo          Passe Elite: abre Básica, Rara, Épica ou Lendária com o saldo da carteira (PRECO)
 *   temporada      Lendária e Singularidade: a organização entrega; aqui a Lendária dá sempre um dos conjuntos dela
 *
 * O PRÊMIO não é sorteado: segue a ordem da lista da raridade, e o que a pessoa já tem é pulado. Quem paga vê o prêmio
 * ANTES de confirmar (proximo()), e a compra só passa se ele ainda for o mesmo: não existe caixa paga às cegas
 * (Lei 15.211/2025 e Lei 5.768/1971). A fita girando na tela é só a animação.
 *
 * O dinheiro das Box não é lucro do site: fica separado em box_compras, e /admin/boxes mostra quanto cada conta gastou,
 * quanto já pode ser entregue e o que já foi (box_entregas). Nada disso aparece para o jogador.
 *
 * Cada Box soma os visuais e os dias de HIDRA da Box anterior (HERDA; dono, 2 Jan 2027): mais prêmios na lista, e os que
 * custam dinheiro saem mais espaçados. Vale, cupom e XP não sobem, para não repetir o que a Box de cima já tem. A Lendária
 * soma as três: quem paga passa pelos prêmios delas até chegar em cada conjunto.
 *
 * HIDRA Optimizer é bônus, não brinde: nada na básica; os prêmios de até TETO_HIDRA_CONTA dias somam no máximo isso por
 * conta no mês, juntando todas as Box; 15 e 30 dias só na épica que não foi comprada e na Lendária, com quantidade por mês
 * no site todo; o conjunto com 1 ano sai por compra no máximo TETO_HIDRA_ANO vez por mês. Box comprada também não dá vale
 * (nem dentro de conjunto: daCompra) nem teste do HIDRA Security.
 */
const crypto=require("node:crypto");
const store=require("./store");
const vales=require("./vales");

const DIA=864e5;
const ID=/^\d{16,22}$/;
const PRECO=Object.freeze({comum:200,rara:500,epica:1500,lendaria:3410});       // centavos
const CHANCE=Object.freeze([["epica",3],["rara",22],["comum",75]]); // vitória na fila, em %
const PARTIDAS_DIA=5;           // Box por partida, por conta, no dia
const GRATIS_DIA=1,GRATIS_DIA_ELITE=2;
const LIBERA_DIAS=7;            // o depósito ainda pode ser contestado: só depois disso o valor conta como livre para entregar
const TETO_HIDRA_CONTA=7;       // dias de HIDRA por conta no mês, somando os prêmios pequenos de todas as Box
const TETO_HIDRA_GRANDE=5;      // prêmios de 15 ou 30 dias no mês, no site todo
const TETO_HIDRA_ANO=1;         // Lendária comprada que dá 1 ano de HIDRA, no mês, no site todo
const CUPOM_DIAS=30;

const look=(campo,item,nome)=>({tipo:"look",campo,item,t:{fundo:"Fundo",moldura:"Moldura",efeito:"Nome",titulo:"Título"}[campo],n:nome});
const hidra=dias=>({tipo:"hidra",valor:dias,t:"HIDRA Optimizer",n:dias===1?"1 dia":dias===365?"1 ano":`${dias} dias`});
const cupom=pct=>({tipo:"cupom",valor:pct,t:"Cupom da loja",n:`${pct}% de desconto`});
const vale=cents=>({tipo:"vale",valor:cents,t:"Vale-inscrição",n:`R$ ${cents/100}`});
const xp=n=>({tipo:"xp",valor:n,t:"XP do passe",n:`+${n} XP`});
const anticheat=dias=>({tipo:"anticheat",valor:dias,t:"HIDRA Security",n:`${dias} dias de teste`});
const SEMPRE=Object.freeze({tipo:"hidra",valor:0,sempre:true,t:"HIDRA Optimizer",n:"Permanente"});

const selo=item=>({tipo:"selo",campo:"verificado",item,t:"Selo de verificado",n:item==="sempre"?"Para sempre":`${item} dias`});
/** Conjunto: tudo junto na mesma Box. O primeiro item dá nome e imagem a ele; valor = dias de HIDRA que vêm junto. */
const kit=(...itens)=>({tipo:"kit",valor:itens.reduce((n,p)=>n+(p.tipo==="hidra"&&!p.sempre?p.valor:0),0),t:itens[0].t,n:itens[0].n,itens});

const HERDA=Object.freeze({rara:["comum"],epica:["rara"],lendaria:["epica","rara","comum"]});
/** Um de cada lista por vez, na ordem; o que sobra da maior vai no fim. */
const intercala=(...listas)=>Array.from({length:Math.max(0,...listas.map(l=>l.length))},(_,i)=>listas.map(l=>l[i])).flat().filter(Boolean);
/** Junta os próprios com os herdados. Poucos próprios (Lendária): antes de cada um vem um bloco igual de herdados. */
function monta(proprios,herdados){
  const bloco=Math.floor(herdados.length/proprios.length);
  return bloco<2?intercala(proprios,herdados):[...proprios.flatMap((p,i)=>[...herdados.slice(i*bloco,(i+1)*bloco),p]),...herdados.slice(proprios.length*bloco)];
}
/**
 * Raridades, da mais comum para a mais rara. Aqui embaixo só os prêmios próprios de cada uma, na ordem em que saem; a
 * lista final (premios) junta os herdados. xp = o que sai quando nada mais cabe.
 */
const RARIDADES=Object.freeze([
  {id:"comum",nome:"Básica",como:"Uma grátis por dia, duas com o Passe Elite",xp:40,premios:[
    look("fundo","cristais","Cristais"),cupom(5),look("efeito","roxo","Gradiente roxo"),look("moldura","gelo","Gelo"),xp(40),
    look("fundo","meteoros","Meteoros"),look("efeito","gelo","Gradiente gelo"),cupom(5),look("fundo","chuva","Chuva digital"),xp(60)]},
  {id:"rara",nome:"Rara",como:"Ganhe na fila ou suba o passe",xp:150,premios:[
    look("moldura","fogo","Fogo"),vale(200),look("efeito","fogo","Gradiente fogo"),hidra(3),look("fundo","orbita","Órbita"),cupom(10),
    look("moldura","glitch","Glitch"),vale(200),look("efeito","neon","Neon pulsante"),hidra(7)]},
  {id:"epica",nome:"Épica",como:"Ganhe na fila ou chegue ao nível 20 do Passe Elite",xp:500,premios:[
    vale(500),look("fundo","aurora","Aurora cósmica"),anticheat(10),look("moldura","anel","Anel orbital"),hidra(15),
    look("efeito","arcoiris","Arco-íris"),vale(500),look("fundo","hiperespaco","Hiperespaço"),look("moldura","coroa","Coroa lendária"),hidra(30)]},
  {id:"lendaria",nome:"Lendária",como:"Abra com o saldo ou fique no topo da temporada",manual:true,xp:1500,premios:[
    kit(look("moldura","dragao","Dragão do vazio"),look("titulo","vazio","Vazio"),selo("30"),look("fundo","ouro","Chuva de prata")),
    kit(look("moldura","cristal","Cristal negro"),selo("30"),vale(2000)),
    kit(look("moldura","estilhaco","Coroa quebrada"),selo("30"),hidra(365))]},
  {id:"singularidade",nome:"Singularidade",como:"Seja o campeão da temporada",manual:true,xp:5000,premios:[
    kit(look("moldura","horizonte","Horizonte de eventos"),look("titulo","antimateria","Antimatéria"),selo("sempre"),SEMPRE)]},
].map((r,_,todas)=>{
  const de=HERDA[r.id]||[],proprios=r.premios,herdados=intercala(...de.map(id=>todas.find(x=>x.id===id).premios.filter(p=>p.tipo==="look"||p.tipo==="hidra")));
  return Object.freeze({...r,preco:PRECO[r.id]||0,proprios:Object.freeze(proprios),herdados:Object.freeze(herdados),de:Object.freeze(de),premios:Object.freeze(monta(proprios,herdados))});
}));
const POR_ID=new Map(RARIDADES.map(r=>[r.id,r]));

function fail(message,status=400){const e=new Error(message);e.expose=true;e.status=status;throw e;}
const mesDe=now=>new Date(now).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}).slice(0,7);

/* ---------------- ganhar ---------------- */
const diaDe=now=>new Date(now).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
const temElite=(id,now)=>require("./missions").elite(id,now);
/** Contas que abrem qualquer Box de graça, quando quiserem (dono, 2 Jan 2027: ele e o L4). Env BOX_LIVRE_IDS="id,id". */
const livre=id=>String(process.env.BOX_LIVRE_IDS||"").split(/[\s,;]+/).includes(String(id||""))&&ID.test(String(id||""));
/** motivo é único por conta: conferir de novo nunca cria outra Box. */
const criar=(discordId,raridade,motivo,now)=>Number(store.run("INSERT OR IGNORE INTO boxes(discord_id,raridade,motivo,ganha_em) VALUES(?,?,?,?)",String(discordId),raridade,motivo,now).changes);
/** Entrega as Box dos níveis do passe que a conta já alcançou. Pode rodar quantas vezes quiser. */
function conferir(discordId,now=Date.now()){
  const id=String(discordId||"");
  if(!ID.test(id))return 0;
  const M=require("./missions"),p=M.painel(id);
  if(!p)return 0;
  const tem=new Set(store.all("SELECT motivo FROM boxes WHERE discord_id=? AND motivo LIKE 'passe:%'",id).map(r=>r.motivo)),faltam=[];
  const olha=(trilha,nome)=>{for(const d of trilha)if(d.box&&p.xp>=d.xp){const m=`passe:${M.TEMPORADA}:${nome}:${d.n}`;if(!tem.has(m))faltam.push([d.box,m]);}};
  olha(M.NIVEIS,"gratis");
  if(p.elite.tem)olha(M.ELITE,"elite");
  return faltam.length?store.tx(()=>faltam.reduce((n,[raridade,motivo])=>n+criar(id,raridade,motivo,now),0)):0;
}
/** Box grátis do dia: {pode, total, usadas}. */
function gratis(discordId,now=Date.now()){
  const id=String(discordId),dia=diaDe(now),total=temElite(id,now)?GRATIS_DIA_ELITE:GRATIS_DIA;
  const usadas=Number(store.row("SELECT COUNT(*) v FROM boxes WHERE discord_id=? AND motivo IN (?,?)",id,`gratis:${dia}:1`,`gratis:${dia}:2`).v);
  return {total,usadas:Math.min(usadas,total),pode:Math.max(0,total-usadas)};
}
/** Pega a Box grátis de hoje e já abre: uma transação só. */
function abrirGratis(discordId,now=Date.now()){
  const id=String(discordId||"");
  if(!ID.test(id)||!require("./community").account(id))fail("Conta não encontrada.",404);
  return store.tx(()=>{
    const g=gratis(id,now);
    if(!g.pode)fail(g.total>1?"Você já abriu as 2 Box grátis de hoje. Amanhã tem mais.":"Você já abriu a Box grátis de hoje. Amanhã tem outra.",409);
    const motivo=`gratis:${diaDe(now)}:${g.usadas+1}`;
    if(!criar(id,"comum",motivo,now))fail("Você já abriu a Box grátis de hoje. Amanhã tem outra.",409);
    return abrir(id,store.row("SELECT id FROM boxes WHERE discord_id=? AND motivo=?",id,motivo).id,now);
  });
}
/** Box de uma vitória na fila. */
function sortear(n=crypto.randomInt(100)){
  let ate=0;
  for(const [raridade,pct] of CHANCE){ate+=pct;if(n<ate)return raridade;}
  return "comum";
}
/** Fim de partida da fila: cada jogador com o Passe Elite ganha a sua (motivo único por partida). Chamada por pagarVencedor. */
function daPartida(partidaId,jogadores,ladoVencedor,now=Date.now()){
  const hoje=Date.parse(diaDe(now)+"T00:00:00-03:00");let n=0;
  for(const j of jogadores){
    const id=String(j.discord_id);
    if(!temElite(id,now))continue;
    if(Number(store.row("SELECT COUNT(*) v FROM boxes WHERE discord_id=? AND motivo LIKE 'partida:%' AND ganha_em>=?",id,hoje).v)>=PARTIDAS_DIA)continue;
    n+=criar(id,Number(j.lado)===Number(ladoVencedor)?sortear():"comum","partida:"+Number(partidaId),now);
  }
  return n;
}
/** Box que a conta ganhou nesta partida (a tela de fim de partida mostra). */
function daPartidaDe(discordId,partidaId){
  const b=store.row("SELECT * FROM boxes WHERE discord_id=? AND motivo=?",String(discordId),"partida:"+Number(partidaId));
  return b?verBox(b):null;
}
/** Lendária e Singularidade: só a organização entrega, uma por conta na temporada (Singularidade: uma na temporada). */
function entregar(adminId,discordId,raridade,now=Date.now()){
  const id=String(discordId||"").trim(),r=POR_ID.get(String(raridade));
  if(!r||!r.manual)fail("Escolha Lendária ou Singularidade.");
  if(!ID.test(id)||!require("./community").account(id))fail("Essa conta não existe no site. Confira o ID do Discord.");
  const motivo=`temporada:${require("./missions").TEMPORADA}:${r.id}`;
  return store.tx(()=>{
    if(r.id==="singularidade"&&store.row("SELECT 1 x FROM boxes WHERE raridade='singularidade' AND motivo=?",motivo))fail("A Singularidade desta temporada já foi entregue.",409);
    if(!criar(id,r.id,motivo,now))fail("Essa conta já recebeu essa Box nesta temporada.",409);
    const box=store.row("SELECT id FROM boxes WHERE discord_id=? AND motivo=?",id,motivo);
    store.audit("box.entregue",box.id,String(adminId),JSON.stringify({para:id,raridade:r.id}));
    return Number(box.id);
  });
}

/* ---------------- abrir ---------------- */
const diasHidraNoMes=(discordId,now)=>Number(store.row("SELECT COALESCE(SUM(premio_valor),0) v FROM boxes WHERE discord_id=? AND premio_tipo='hidra' AND premio_valor<=? AND aberta_mes=?",String(discordId),TETO_HIDRA_CONTA,mesDe(now)).v);
const grandesNoMes=now=>Number(store.row("SELECT COUNT(*) v FROM boxes WHERE premio_tipo='hidra' AND premio_valor>? AND aberta_mes=?",TETO_HIDRA_CONTA,mesDe(now)).v);
const temHidraParaSempre=(id,now)=>{const H=require("./hermes-licenca");return Number(H.licenseOf(id,now).endsAt||0)>=H.LIFETIME_END;};
const temVisual=(id,campo,item)=>require("./player-hub").temItemDeCaixa(id,campo,item)||require("./missions").temNoPasse(id,campo,item);
const anosNoMes=now=>Number(store.row("SELECT COUNT(*) v FROM boxes WHERE premio_tipo='kit' AND premio_valor>=365 AND motivo LIKE 'compra:%' AND estornada_em IS NULL AND aberta_mes=?",mesDe(now)).v);
/** O conjunto como ele sai na Box comprada: sem o vale, que é dinheiro. */
const daCompra=p=>p.tipo==="kit"?kit(...p.itens.filter(i=>i.tipo!=="vale")):p;
/** Esse prêmio pode sair agora para esta conta? paga = Box aberta com o saldo. */
function cabe(id,p,raridade,now,paga=false){
  if(paga&&(p.tipo==="vale"||p.tipo==="anticheat"||p.tipo==="xp"))return false;
  if(paga&&p.tipo==="hidra"&&p.valor>TETO_HIDRA_CONTA&&raridade!=="lendaria")return false;
  if(paga&&p.tipo==="kit"&&p.valor>=365&&anosNoMes(now)>=TETO_HIDRA_ANO)return false;
  if(p.tipo==="kit")return !temVisual(id,p.itens[0].campo,p.itens[0].item);
  if(p.tipo==="look")return !temVisual(id,p.campo,p.item);                                 // já tem: pula
  if(p.tipo==="vale")return vales.fundo(now).livre>=p.valor;
  if(p.tipo==="anticheat")return require("./hidra-painel").assinaturaAte(id)<now;          // teste é para quem não tem
  if(p.tipo==="hidra"){
    if(temHidraParaSempre(id,now))return false;
    return p.valor<=TETO_HIDRA_CONTA?diasHidraNoMes(id,now)+p.valor<=TETO_HIDRA_CONTA:grandesNoMes(now)<TETO_HIDRA_GRANDE;
  }
  return true;
}
/**
 * Próximo prêmio da lista que cabe. A posição anda uma casa por Box aberta da mesma raridade. Paga sem prêmio = null.
 * A Lendária que a organização entrega é prêmio de temporada: só dá os conjuntos.
 */
function escolher(id,r,now,paga=false,cheia=false){
  require("./missions").nivelAtual(id);                       // grava antes o que a conta já conquistou no passe
  const ja=Number(store.row("SELECT COUNT(*) v FROM boxes WHERE discord_id=? AND raridade=? AND aberta_em IS NOT NULL",id,r.id).v);
  const l=paga?r.premios.map(daCompra):r.manual&&!cheia?r.proprios:r.premios;   // cheia: Lendária da equipe segue a lista toda, com os prêmios das outras Box
  return l.map((_,i)=>l[(ja+i)%l.length]).find(p=>cabe(id,p,r.id,now,paga))||(paga?null:xp(r.xp));
}
/** Nome curto e único do prêmio: a tela manda de volta o que mostrou, e a compra confere. */
const chaveDe=p=>p?.tipo==="kit"?"kit:"+chaveDe(p.itens[0]):p?[p.tipo,p.campo||"",p.item||p.valor||""].join(":"):"";
function novoCupom(){
  const A="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",b=require("node:crypto").randomBytes(10);
  return "BOX"+[...b].map(x=>A[x%A.length]).join("");
}
function entregarPremio(id,boxId,p,now){
  const actor="box:"+boxId;
  if(p.tipo==="kit"){for(const item of p.itens)entregarDoKit(id,boxId,item,now);}
  else if(p.tipo==="look")store.run("INSERT INTO itens_conta(discord_id,campo,item,box_id,criado_em) VALUES(?,?,?,?,?)",id,p.campo,p.item,boxId,now);
  else if(p.tipo==="vale")vales.criar(id,p.valor,boxId,now);
  else if(p.tipo==="cupom"){
    const codigo=novoCupom();
    store.run("INSERT INTO cupons_conta(codigo,discord_id,pct,box_id,expira_em) VALUES(?,?,?,?,?)",codigo,id,p.valor,boxId,now+CUPOM_DIAS*DIA);
  }
  else if(p.tipo==="xp")store.run("INSERT INTO mission_claims(discord_id,mission_id,periodo,xp) VALUES(?,?,'box',?)",id,actor,p.valor);
  else if(p.tipo==="anticheat")require("./hidra-painel").darDias(id,p.valor,actor,now);
  else if(p.tipo==="hidra"){
    const H=require("./hermes-licenca");
    if(p.sempre)H.liberarParaSempre(id,now);   // os dias contam pela própria Box aberta (hermes-licenca.bonusOrders)
  }else fail("Prêmio desconhecido.",500);
}
/** Itens do conjunto: o que a conta já tem não vira erro, e o selo de 30 dias soma com o que ainda falta. */
function entregarDoKit(id,boxId,p,now){
  if(p.tipo==="selo"&&p.item!=="sempre"){
    const ate=Number(store.row("SELECT criado_em v FROM itens_conta WHERE discord_id=? AND campo='verificado' AND item=?",id,p.item)?.v||0)+Number(p.item)*DIA;
    store.run(`INSERT INTO itens_conta(discord_id,campo,item,box_id,criado_em) VALUES(?,?,?,?,?)
      ON CONFLICT(discord_id,campo,item) DO UPDATE SET box_id=excluded.box_id,criado_em=excluded.criado_em`,id,p.campo,p.item,boxId,Math.max(now,ate));
  }else if(p.tipo==="selo"||p.tipo==="look")store.run("INSERT OR IGNORE INTO itens_conta(discord_id,campo,item,box_id,criado_em) VALUES(?,?,?,?,?)",id,p.campo,p.item,boxId,now);
  else entregarPremio(id,boxId,p,now);
}
/**
 * Abre a Box. A marca de "aberta" e a entrega são uma transação só: clique duplo, duas abas ou o pedido repetido caem
 * na Box já aberta e recebem de volta o MESMO prêmio, sem entregar outra vez.
 */
function abrir(discordId,boxId,now=Date.now(),paga=false){
  const id=String(discordId||"");
  const out=store.tx(()=>{
    const b=store.row("SELECT * FROM boxes WHERE id=? AND discord_id=?",Number(boxId)||0,id);
    if(!b)fail("Box não encontrada.",404);
    if(b.aberta_em)return {...verBox(b),repetida:true};
    const r=POR_ID.get(b.raridade),p=escolher(id,r,now,paga,String(b.motivo).startsWith("staff:"));
    if(!p)fail("Você já tem tudo o que essa Box vende.",409);
    const ok=store.run("UPDATE boxes SET aberta_em=?,aberta_mes=?,premio_tipo=?,premio_valor=?,premio=? WHERE id=? AND aberta_em IS NULL",now,mesDe(now),p.tipo,Number(p.valor)||0,JSON.stringify(p),b.id);
    if(Number(ok.changes)!==1)fail("Essa Box já foi aberta.",409);
    entregarPremio(id,Number(b.id),p,now);
    store.audit("box.aberta",Number(b.id),id,JSON.stringify({raridade:b.raridade,tipo:p.tipo,valor:p.valor||p.item}));
    return verBox(store.row("SELECT * FROM boxes WHERE id=?",b.id));
  });
  require("./missions").limpaResumo(id);
  return out;
}

/* ---------------- abrir com o saldo ---------------- */
/** O que sai se a conta pagar por esta Box agora, e por que não dá (motivo). */
function proximo(discordId,raridade,now=Date.now()){
  const id=String(discordId),r=POR_ID.get(String(raridade));
  if(!r||!r.preco)return null;
  const p=escolher(id,r,now,true);
  return {raridade:r.id,nome:r.nome,preco:r.preco,premio:p,chave:chaveDe(p)};
}
/**
 * Paga com o saldo e abre, numa transação só. pedido = código do clique (a tela gera): o mesmo pedido repetido devolve a
 * mesma Box. visto = chave do prêmio que a pessoa viu na tela: mudou, não cobra.
 */
function comprar(discordId,raridade,{pedido,visto},now=Date.now()){
  const id=String(discordId||""),r=POR_ID.get(String(raridade)),chave=String(pedido||"");
  if(!r||!r.preco)fail("Essa Box não é vendida.");
  if(!ID.test(id)||!require("./community").account(id))fail("Conta não encontrada.",404);
  if(!/^[A-Za-z0-9_-]{8,64}$/.test(chave))fail("Recarregue a página e tente de novo.");
  const referrals=require("./referrals");
  const out=store.tx(()=>{
    const antes=store.row("SELECT b.* FROM box_compras c JOIN boxes b ON b.id=c.box_id WHERE c.discord_id=? AND c.chave=?",id,chave);
    if(antes)return {...verBox(antes),repetida:true};
    const p=escolher(id,r,now,true);
    if(!p)fail(`Você já tem tudo o que a Box ${r.nome} vende.`,409);
    if(chaveDe(p)!==String(visto||""))fail(`O prêmio desta Box mudou: agora é ${p.t} ${p.n}. Confira e confirme de novo.`,409);
    if(referrals.balance(id).available<r.preco)fail(`Saldo insuficiente: a Box ${r.nome} custa ${referrals.money(r.preco)}. Deposite na carteira e tente de novo.`,402);
    criar(id,r.id,"compra:"+chave,now);
    const box=Number(store.row("SELECT id FROM boxes WHERE discord_id=? AND motivo=?",id,"compra:"+chave).id);
    const aberta=abrir(id,box,now,true);
    const compra=Number(store.run("INSERT INTO box_compras(discord_id,raridade,valor_cents,chave,box_id) VALUES(?,?,?,?,?)",id,r.id,r.preco,chave,box).lastInsertRowid);
    store.audit("box.compra",compra,id,JSON.stringify({box,raridade:r.id,valor_cents:r.preco,premio:chaveDe(p)}));
    return aberta;
  });
  return out;
}
/** Equipe (livre): abre qualquer raridade sem pagar e sem limite. pedido = código do clique: repetido devolve a mesma Box. */
function abrirLivre(discordId,raridade,{pedido}={},now=Date.now()){
  const id=String(discordId||""),r=POR_ID.get(String(raridade)),chave=String(pedido||"");
  if(!livre(id))fail("Só a equipe abre Box sem pagar.",403);
  if(!r)fail("Box não encontrada.",404);
  if(!/^[A-Za-z0-9_-]{8,64}$/.test(chave))fail("Recarregue a página e tente de novo.");
  return store.tx(()=>{
    const motivo="staff:"+chave;
    criar(id,r.id,motivo,now);
    const box=store.row("SELECT id FROM boxes WHERE discord_id=? AND motivo=?",id,motivo);
    store.audit("box.livre",Number(box.id),id,JSON.stringify({raridade:r.id}));
    return abrir(id,box.id,now);
  });
}
/**
 * Depósito estornado: as Box pagas depois dele voltam, da mais nova para a mais velha, até chega() dizer que o saldo
 * fechou. O que saiu delas sai da conta: visual, cupom e dias de HIDRA. Devolve os ids das compras desfeitas.
 */
function estornarCompras(dep,chega,now=Date.now()){
  const id=String(dep.discord_id),out=[],tirados=[];
  for(const c of store.all("SELECT * FROM box_compras WHERE discord_id=? AND reverted_at IS NULL AND criado_em>=COALESCE(?,criado_em) ORDER BY id DESC",id,dep.approved_at||null)){
    if(chega())break;
    store.run("UPDATE box_compras SET reverted_at=CURRENT_TIMESTAMP WHERE id=?",c.id);
    store.run("UPDATE boxes SET estornada_em=? WHERE id=?",now,c.box_id);
    tirados.push(...tirarPremios(id,c.box_id,now));
    store.audit("box.compra.estornada",Number(c.id),id,JSON.stringify({deposito:Number(dep.id)||0,valor_cents:Number(c.valor_cents)}));
    out.push(Number(c.id));
  }
  if(tirados.length)require("./player-hub").tirarVisuais(id,tirados);
  return out;
}

/** Tira da conta o que saiu de uma Box estornada. Devolve os visuais, para sair do perfil de quem estava usando. */
function tirarPremios(id,boxId,now){
  const itens=store.all("SELECT campo,item FROM itens_conta WHERE box_id=?",boxId);
  store.run("DELETE FROM itens_conta WHERE box_id=?",boxId);
  store.run("UPDATE cupons_conta SET expira_em=MIN(expira_em,?) WHERE box_id=?",now,boxId);
  store.run("UPDATE vales SET expira_em=MIN(expira_em,?) WHERE box_id=? AND usado_ref IS NULL",now,boxId);
  store.run("DELETE FROM mission_claims WHERE discord_id=? AND mission_id=? AND periodo='box'",id,"box:"+Number(boxId));
  const b=store.row("SELECT premio_tipo,premio_valor FROM boxes WHERE id=?",boxId);
  if(b?.premio_tipo==="anticheat")require("./hidra-painel").descontarDias(id,b.premio_valor,"box:"+Number(boxId),now);
  return itens;
}
/**
 * Passe Elite estornado: as Box que só ele dá (partida, segunda do dia e trilha Elite), ganhas desde o início daquele mês,
 * saem. Fechada some; aberta fica no histórico como estornada, sem o prêmio. Devolve os visuais tirados.
 */
function estornarDoElite(discordId,desde,now=Date.now()){
  const id=String(discordId),itens=[];
  for(const b of store.all(`SELECT id,aberta_em FROM boxes WHERE discord_id=? AND ganha_em>=? AND estornada_em IS NULL
      AND (motivo LIKE 'partida:%' OR motivo LIKE 'gratis:%:2' OR motivo LIKE 'passe:%:elite:%')`,id,Number(desde)||0)){
    if(!b.aberta_em){store.run("DELETE FROM boxes WHERE id=? AND aberta_em IS NULL",b.id);continue;}
    store.run("UPDATE boxes SET estornada_em=? WHERE id=?",now,b.id);
    itens.push(...tirarPremios(id,b.id,now));
  }
  return itens;
}

/* ---------------- organização ---------------- */
/** Dinheiro das Box: vendido, já livre (passou o prazo de contestação), entregue e quanto falta entregar. */
function caixa(){
  const v=(sql,...a)=>Number(store.row(sql,...a).v||0);
  const vendido=v("SELECT SUM(valor_cents) v FROM box_compras WHERE reverted_at IS NULL");
  const livre=v("SELECT SUM(valor_cents) v FROM box_compras WHERE reverted_at IS NULL AND criado_em<=datetime('now',?)",`-${LIBERA_DIAS} days`);
  const entregue=v("SELECT SUM(valor_cents) v FROM box_entregas WHERE desfeita_em IS NULL");
  return {vendido,livre,entregue,falta:Math.max(0,livre-entregue),esperando:vendido-livre,passou:Math.max(0,entregue-livre)};
}
/** Quanto cada conta gastou em Box, quem mais gastou primeiro. */
const porJogador=(limite=200)=>store.all(`SELECT c.discord_id,u.display_name,u.username,COUNT(*) n,SUM(c.valor_cents) total,MAX(c.criado_em) ultima,
    SUM(c.raridade='comum') comum,SUM(c.raridade='rara') rara,SUM(c.raridade='epica') epica,SUM(c.raridade='lendaria') lendaria
  FROM box_compras c LEFT JOIN user_accounts u ON u.discord_id=c.discord_id WHERE c.reverted_at IS NULL
  GROUP BY c.discord_id ORDER BY total DESC,ultima DESC LIMIT ?`,Number(limite));
/** Compras, da mais nova para a mais velha; de uma conta só quando vem o id. */
const compras=({discordId="",limite=100}={})=>store.all(`SELECT c.*,u.display_name,u.username,b.premio FROM box_compras c LEFT JOIN user_accounts u ON u.discord_id=c.discord_id
  LEFT JOIN boxes b ON b.id=c.box_id WHERE (?='' OR c.discord_id=?) ORDER BY c.id DESC LIMIT ?`,String(discordId),String(discordId),Number(limite)).map(c=>({...c,premio:c.premio?JSON.parse(c.premio):null}));
const gastoDe=discordId=>{const r=store.row("SELECT COUNT(*) n,COALESCE(SUM(valor_cents),0) v FROM box_compras WHERE discord_id=? AND reverted_at IS NULL",String(discordId));return {n:Number(r.n),cents:Number(r.v)};};
const entregas=()=>store.all("SELECT e.*,u.display_name admin_nome FROM box_entregas e LEFT JOIN user_accounts u ON u.discord_id=e.admin_id ORDER BY e.id DESC LIMIT 100");
/** Registra uma entrega do dinheiro das Box. Não passa do que está livre. */
function registrarEntrega(adminId,{valorCents,para,comprovante}){
  const v=Math.trunc(Number(valorCents)),quem=String(para||"").trim().slice(0,80),link=String(comprovante||"").trim().slice(0,300);
  if(!(v>0))fail("Digite o valor entregue.");
  if(quem.length<2)fail("Diga para quem foi.");
  if(link&&!/^https:\/\/\S+$/.test(link))fail("O link do comprovante precisa começar com https://");
  return store.tx(()=>{
    const c=caixa();
    if(v>c.falta)fail(`Só tem ${require("./referrals").money(c.falta)} livre para entregar agora.`,409);
    const id=Number(store.run("INSERT INTO box_entregas(valor_cents,para,comprovante,admin_id) VALUES(?,?,?,?)",v,quem,link||null,String(adminId)).lastInsertRowid);
    store.audit("box.dinheiro.entregue",id,String(adminId),JSON.stringify({valor_cents:v,para:quem}));
    return id;
  });
}
function desfazerEntrega(adminId,entregaId){
  const r=store.run("UPDATE box_entregas SET desfeita_em=CURRENT_TIMESTAMP WHERE id=? AND desfeita_em IS NULL",Number(entregaId)||0);
  if(Number(r.changes)!==1)fail("Essa entrega não existe ou já foi desfeita.",404);
  store.audit("box.dinheiro.desfeita",Number(entregaId),String(adminId),"{}");
}

/* ---------------- telas ---------------- */
/** Quantas Box a conta pode abrir agora sem pagar: as guardadas e a grátis do dia (número do menu; só lê). */
const paraAbrir=(id,now=Date.now())=>Number(store.row("SELECT COUNT(*) v FROM boxes WHERE discord_id=? AND aberta_em IS NULL",String(id)).v)+gratis(id,now).pode;
const MOTIVO=m=>m.startsWith("partida:")?"Partida":m.startsWith("passe:")?`Passe, nível ${m.split(":")[3]}`:m.startsWith("gratis:")?"Grátis do dia":m.startsWith("temporada:")?"Temporada":m.startsWith("compra:")?"Saldo":m.startsWith("staff:")?"Equipe":"Missões";
function verBox(b){
  const p=b.premio?JSON.parse(b.premio):null;
  return {id:Number(b.id),raridade:b.raridade,nome:POR_ID.get(b.raridade).nome,ganhaEm:Number(b.ganha_em),abertaEm:b.aberta_em?Number(b.aberta_em):null,motivo:MOTIVO(String(b.motivo)),premio:p};
}
/** Tudo da página da Box: fechadas, grátis do dia, o que dá para abrir com o saldo, últimas abertas, vales e cupons. */
function painel(discordId,now=Date.now()){
  const id=String(discordId);
  conferir(id,now);
  const elite=temElite(id,now);
  return {
    elite,livre:livre(id),gratis:gratis(id,now),saldo:require("./referrals").balance(id).available,
    loja:RARIDADES.filter(r=>r.preco).map(r=>proximo(id,r.id,now)),
    fechadas:store.all("SELECT * FROM boxes WHERE discord_id=? AND aberta_em IS NULL ORDER BY ganha_em,id LIMIT 60",id).map(verBox),
    abertas:store.all("SELECT * FROM boxes WHERE discord_id=? AND aberta_em IS NOT NULL AND estornada_em IS NULL ORDER BY aberta_em DESC,id DESC LIMIT 12",id).map(verBox),
    vales:vales.livres(id,now),
    semTaxa:require("./sem-taxa").livres(id,now),
    cupons:store.all("SELECT codigo,pct,expira_em FROM cupons_conta WHERE discord_id=? AND expira_em>? ORDER BY expira_em",id,now).filter(c=>!require("./afiliados-hh").cupomUsado(c.codigo,id))
  };
}

module.exports={paraAbrir,RARIDADES,PRECO,CHANCE,PARTIDAS_DIA,LIBERA_DIAS,TETO_HIDRA_CONTA,TETO_HIDRA_GRANDE,TETO_HIDRA_ANO,estornarDoElite,conferir,entregar,abrir,gratis,abrirGratis,sortear,daPartida,daPartidaDe,
  proximo,comprar,abrirLivre,livre,chaveDe,estornarCompras,caixa,porJogador,compras,gastoDe,entregas,registrarEntrega,desfazerEntrega,painel};
