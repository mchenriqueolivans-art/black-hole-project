"use strict";
/*
 * Box da BLACK HOLE (dono, 2 Jan 2027). A Box se GANHA jogando, nunca se compra: caixa paga com prêmio surpresa é
 * proibida onde menor pode entrar (Lei 15.211/2025) e sorteio de prêmio pede autorização (Lei 5.768/1971).
 * Por isso também não tem sorteio: o prêmio segue a ordem da lista da raridade (a 1ª Box rara da conta dá o 1º prêmio da
 * lista, a 2ª o 2º...). O que a pessoa já tem, o que bateu no limite ou o vale sem dinheiro no fundo é pulado.
 * A fita girando na tela é só a animação.
 *
 * Como ganha (só conta o que o site confere sozinho; o treino de mira roda no PC do jogador e pode ser forjado):
 *   comum          3 missões diárias resgatadas no mesmo dia
 *   rara           7 dias seguidos ganhando a comum
 *   épica          20 dias no mesmo mês ganhando a comum
 *   lendária       a organização entrega a quem ficou no topo da temporada
 *   singularidade  a organização entrega ao campeão da temporada (uma por temporada)
 *
 * HIDRA Optimizer é bônus, não brinde (dono: "toma cuidado para não entregar muito fácil"): nas Box baixas sai de 1 a 7
 * dias, com teto de dias por conta no mês; 15 e 30 dias têm quantidade por mês no site todo.
 */
const store=require("./store");
const vales=require("./vales");

const DIA=864e5;
const ID=/^\d{16,22}$/;
const MISSOES_POR_DIA=3,DIAS_SEGUIDOS=7,DIAS_NO_MES=20;
const TETO_HIDRA_CONTA=7;       // dias de HIDRA por conta no mês, somando comum e rara
const TETO_HIDRA_GRANDE=5;      // prêmios de 15 ou 30 dias no mês, no site todo
const CUPOM_DIAS=30;

const look=(campo,item,nome)=>({tipo:"look",campo,item,t:{fundo:"Fundo",moldura:"Moldura",efeito:"Nome"}[campo],n:nome});
const hidra=dias=>({tipo:"hidra",valor:dias,t:"HIDRA Optimizer",n:dias===1?"1 dia":dias===365?"1 ano":`${dias} dias`});
const cupom=pct=>({tipo:"cupom",valor:pct,t:"Cupom da loja",n:`${pct}% de desconto`});
const vale=cents=>({tipo:"vale",valor:cents,t:"Vale-inscrição",n:`R$ ${cents/100}`});
const xp=n=>({tipo:"xp",valor:n,t:"XP do passe",n:`+${n} XP`});
const anticheat=dias=>({tipo:"anticheat",valor:dias,t:"HIDRA Security",n:`${dias} dias de teste`});
const SEMPRE=Object.freeze({tipo:"hidra",valor:0,sempre:true,t:"HIDRA Optimizer",n:"Permanente"});

/** Raridades, da mais comum para a mais rara. premios = a ordem em que saem. xp = o que sai quando nada mais cabe. */
const RARIDADES=Object.freeze([
  {id:"comum",nome:"Comum",como:`Resgate ${MISSOES_POR_DIA} missões diárias no mesmo dia`,xp:40,premios:[
    look("fundo","cristais","Cristais"),cupom(5),look("efeito","roxo","Gradiente roxo"),hidra(1),look("moldura","gelo","Gelo"),xp(40),
    look("fundo","meteoros","Meteoros"),look("efeito","gelo","Gradiente gelo"),hidra(1),look("fundo","chuva","Chuva digital"),cupom(5),xp(60)]},
  {id:"rara",nome:"Rara",como:`Ganhe a Comum ${DIAS_SEGUIDOS} dias seguidos`,xp:150,premios:[
    look("moldura","fogo","Fogo"),vale(200),look("efeito","fogo","Gradiente fogo"),hidra(3),look("fundo","orbita","Órbita"),cupom(10),
    look("moldura","glitch","Glitch"),vale(200),look("efeito","neon","Neon pulsante"),hidra(7)]},
  {id:"epica",nome:"Épica",como:`Ganhe a Comum em ${DIAS_NO_MES} dias do mesmo mês`,xp:500,premios:[
    vale(500),look("fundo","aurora","Aurora cósmica"),anticheat(10),look("moldura","anel","Anel orbital"),hidra(15),
    look("efeito","arcoiris","Arco-íris"),vale(500),look("fundo","hiperespaco","Hiperespaço"),hidra(30)]},
  {id:"lendaria",nome:"Lendária",como:"Fique no topo da temporada",manual:true,xp:1500,premios:[
    vale(2000),look("moldura","coroa","Coroa lendária"),look("fundo","ouro","Chuva de ouro"),hidra(365)]},
  {id:"singularidade",nome:"Singularidade",como:"Seja o campeão da temporada",manual:true,xp:5000,premios:[SEMPRE]},
].map(r=>Object.freeze({...r,premios:Object.freeze(r.premios)})));
const POR_ID=new Map(RARIDADES.map(r=>[r.id,r]));

function fail(message,status=400){const e=new Error(message);e.expose=true;e.status=status;throw e;}
const mesDe=now=>new Date(now).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}).slice(0,7);

/* ---------------- ganhar ---------------- */
/** Dia (AAAA-MM-DD, Brasília) em que as Box entraram no ar: missão de antes não conta. */
function inicio(){
  const r=store.row("SELECT applied_at FROM schema_migrations WHERE name='box_e_vale_inscricao'");
  return r?new Date(Date.parse(String(r.applied_at).replace(" ","T")+"Z")).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"}):"9999-12-31";
}
/** motivo é único por conta: conferir de novo nunca cria outra Box. */
const criar=(discordId,raridade,motivo,now)=>Number(store.run("INSERT OR IGNORE INTO boxes(discord_id,raridade,motivo,ganha_em) VALUES(?,?,?,?)",String(discordId),raridade,motivo,now).changes);
/** Confere o que a conta já fez e entrega as Box que faltam. Pode rodar quantas vezes quiser. */
function conferir(discordId,now=Date.now()){
  const id=String(discordId||"");
  if(!ID.test(id))return 0;
  require("./missions").prepara();
  const dias=store.all(`SELECT periodo d FROM mission_claims WHERE discord_id=? AND periodo GLOB '20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND periodo>=?
    GROUP BY periodo HAVING COUNT(*)>=? ORDER BY periodo`,id,inicio(),MISSOES_POR_DIA).map(r=>r.d);
  if(!dias.length)return 0;
  return store.tx(()=>{
    let novas=0,seguidos=0,antes=0;
    const meses=new Map();
    for(const d of dias){
      novas+=criar(id,"comum","dia:"+d,now);
      const t=Date.parse(d+"T00:00:00Z");
      seguidos=t-antes===DIA?seguidos+1:1;antes=t;
      if(seguidos===DIAS_SEGUIDOS){novas+=criar(id,"rara","seguidos:"+d,now);seguidos=0;antes=t;}
      const m=d.slice(0,7),n=(meses.get(m)||0)+1;meses.set(m,n);
      if(n===DIAS_NO_MES)novas+=criar(id,"epica","mes:"+m,now);
    }
    return novas;
  });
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
const diasHidraNoMes=(discordId,now)=>Number(store.row("SELECT COALESCE(SUM(premio_valor),0) v FROM boxes WHERE discord_id=? AND premio_tipo='hidra' AND raridade IN ('comum','rara') AND aberta_mes=?",String(discordId),mesDe(now)).v);
const grandesNoMes=now=>Number(store.row("SELECT COUNT(*) v FROM boxes WHERE premio_tipo='hidra' AND raridade='epica' AND aberta_mes=?",mesDe(now)).v);
const temHidraParaSempre=(id,now)=>{const H=require("./hermes-licenca");return Number(H.licenseOf(id,now).endsAt||0)>=H.LIFETIME_END;};
/** Esse prêmio pode sair agora para esta conta? */
function cabe(id,p,raridade,now){
  if(p.tipo==="look")return require("./missions").trava(id,p.campo,p.item)!==0;            // já tem: pula
  if(p.tipo==="vale")return vales.fundo(now).livre>=p.valor;
  if(p.tipo==="anticheat")return require("./hidra-painel").assinaturaAte(id)<now;          // teste é para quem não tem
  if(p.tipo==="hidra"){
    if(temHidraParaSempre(id,now))return false;
    if(raridade==="comum"||raridade==="rara")return diasHidraNoMes(id,now)+p.valor<=TETO_HIDRA_CONTA;
    if(raridade==="epica")return grandesNoMes(now)<TETO_HIDRA_GRANDE;
  }
  return true;
}
/** Próximo prêmio da lista que cabe. A posição anda uma casa por Box aberta da mesma raridade. */
function escolher(id,r,now){
  const ja=Number(store.row("SELECT COUNT(*) v FROM boxes WHERE discord_id=? AND raridade=? AND aberta_em IS NOT NULL",id,r.id).v);
  for(let i=0;i<r.premios.length;i++){const p=r.premios[(ja+i)%r.premios.length];if(cabe(id,p,r.id,now))return p;}
  return xp(r.xp);
}
function novoCupom(){
  const A="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",b=require("node:crypto").randomBytes(10);
  return "BOX"+[...b].map(x=>A[x%A.length]).join("");
}
function entregarPremio(id,boxId,p,now){
  const actor="box:"+boxId;
  if(p.tipo==="look")store.run("INSERT INTO itens_conta(discord_id,campo,item,box_id,criado_em) VALUES(?,?,?,?,?)",id,p.campo,p.item,boxId,now);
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
/**
 * Abre a Box. A marca de "aberta" e a entrega são uma transação só: clique duplo, duas abas ou o pedido repetido caem
 * na Box já aberta e recebem de volta o MESMO prêmio, sem entregar outra vez.
 */
function abrir(discordId,boxId,now=Date.now()){
  const id=String(discordId||"");
  const out=store.tx(()=>{
    const b=store.row("SELECT * FROM boxes WHERE id=? AND discord_id=?",Number(boxId)||0,id);
    if(!b)fail("Box não encontrada.",404);
    if(b.aberta_em)return {...verBox(b),repetida:true};
    const r=POR_ID.get(b.raridade),p=escolher(id,r,now);
    const ok=store.run("UPDATE boxes SET aberta_em=?,aberta_mes=?,premio_tipo=?,premio_valor=?,premio=? WHERE id=? AND aberta_em IS NULL",now,mesDe(now),p.tipo,Number(p.valor)||0,JSON.stringify(p),b.id);
    if(Number(ok.changes)!==1)fail("Essa Box já foi aberta.",409);
    entregarPremio(id,Number(b.id),p,now);
    store.audit("box.aberta",Number(b.id),id,JSON.stringify({raridade:b.raridade,tipo:p.tipo,valor:p.valor||p.item}));
    return verBox(store.row("SELECT * FROM boxes WHERE id=?",b.id));
  });
  require("./missions").limpaResumo(id);
  return out;
}

/* ---------------- telas ---------------- */
/** Quantas Box a conta tem para abrir (número do menu; só lê). */
const paraAbrir=id=>Number(store.row("SELECT COUNT(*) v FROM boxes WHERE discord_id=? AND aberta_em IS NULL",String(id)).v);
function verBox(b){
  const p=b.premio?JSON.parse(b.premio):null;
  return {id:Number(b.id),raridade:b.raridade,nome:POR_ID.get(b.raridade).nome,ganhaEm:Number(b.ganha_em),abertaEm:b.aberta_em?Number(b.aberta_em):null,premio:p};
}
/** Tudo da página da Box: fechadas, últimas abertas, vales, cupons e quanto falta para a próxima. */
function painel(discordId,now=Date.now()){
  const id=String(discordId);
  conferir(id,now);
  const hoje=new Date(now).toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
  const feitas=Number(store.row("SELECT COUNT(*) v FROM mission_claims WHERE discord_id=? AND periodo=?",id,hoje).v);
  const dias=store.all("SELECT substr(motivo,5) d FROM boxes WHERE discord_id=? AND motivo LIKE 'dia:%' ORDER BY motivo DESC LIMIT 40",id).map(x=>x.d);
  const ultimaRara=store.row("SELECT MAX(substr(motivo,10)) d FROM boxes WHERE discord_id=? AND motivo LIKE 'seguidos:%'",id)?.d||"";
  let seguidos=0,t=Date.parse(hoje+"T00:00:00Z");
  if(dias[0]!==hoje)t-=DIA;                                                                  // hoje ainda não acabou: a sequência segue viva
  for(const d of dias){if(d<=ultimaRara||Date.parse(d+"T00:00:00Z")!==t)break;seguidos++;t-=DIA;}
  return {
    fechadas:store.all("SELECT * FROM boxes WHERE discord_id=? AND aberta_em IS NULL ORDER BY ganha_em,id LIMIT 60",id).map(verBox),
    abertas:store.all("SELECT * FROM boxes WHERE discord_id=? AND aberta_em IS NOT NULL ORDER BY aberta_em DESC,id DESC LIMIT 12",id).map(verBox),
    vales:vales.livres(id,now),
    cupons:store.all("SELECT codigo,pct,expira_em FROM cupons_conta WHERE discord_id=? AND expira_em>? ORDER BY expira_em",id,now).filter(c=>!require("./afiliados-hh").cupomUsado(c.codigo,id)),
    progresso:{comum:[Math.min(feitas,MISSOES_POR_DIA),MISSOES_POR_DIA],rara:[seguidos,DIAS_SEGUIDOS],epica:[Math.min(dias.filter(d=>d.startsWith(hoje.slice(0,7))).length,DIAS_NO_MES),DIAS_NO_MES]}
  };
}

module.exports={paraAbrir,RARIDADES,TETO_HIDRA_CONTA,TETO_HIDRA_GRANDE,conferir,entregar,abrir,painel};
