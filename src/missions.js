"use strict";
/*
 * Missões e passe da temporada (dono, 2026-12-06). Fica em Meu perfil › Missões.
 *
 * XP = campeonatos jogados × XP_CAMPEONATO (valor fixo, ganhando ou perdendo)
 *    + XP das missões que a pessoa resgatou.
 * Cada degrau do passe tem um prêmio: visual (libera em Aparência), cargo no Discord ou Box (src/boxes.js).
 *
 * Só conta o que o site consegue conferir sozinho: campeonatos, perfil, guilda, @, aparência.
 * Os resgates ficam na tabela mission_claims (criada aqui, como player_handle_history).
 */
const store=require("./store");
const community=require("./community");
const hubData=require("./player-hub");

const XP_CAMPEONATO=100;
const ID=/^\d{16,22}$/;

/*
 * Passe da temporada (dono, 2 Jan 2027): o que sai na Box não sai aqui. A trilha grátis ficou com 5 visuais, os cargos do
 * Discord e Box nos outros níveis; cupom, vale e dias de HIDRA saem só das Box (src/boxes.js).
 * look = item de Aparência que libera; box = Box que a pessoa ganha ao chegar no nível (boxes.conferir entrega).
 */
const BOX=Object.freeze({comum:"Box básica",rara:"Box rara",epica:"Box épica"});
const caixa=(n,xp,box,mais={})=>({n,...(xp==null?{}:{xp}),tipo:"Box",premio:BOX[box]+(mais.cargo?` + cargo ${mais.cargo} no Discord`:""),box,...mais});
const NIVEIS=Object.freeze([
  {n:1,xp:0,tipo:"Moldura",premio:"Moldura Neon roxo",look:{moldura:"neon"}},
  caixa(3,200,"comum"),caixa(5,400,"comum"),caixa(7,700,"comum"),caixa(10,1000,"comum"),caixa(12,1350,"comum"),
  caixa(15,1800,"comum",{cargo:"Veterano"}),
  caixa(17,2200,"comum"),caixa(20,2800,"comum"),caixa(22,3200,"comum"),caixa(25,4000,"comum"),caixa(27,4500,"comum"),
  {n:30,xp:5500,tipo:"Moldura",premio:"Moldura Buraco negro",look:{moldura:"buraco"}},
  caixa(33,6300,"comum"),
  {n:35,xp:7000,tipo:"Nome",premio:"Nome com Brilho",look:{efeito:"brilho"}},
  caixa(38,8000,"comum"),
  {n:40,xp:8800,tipo:"Fundo",premio:"Fundo Synthwave + cargo Mestre no Discord",look:{fundo:"synthwave"},cargo:"Mestre"},
  caixa(43,9800,"comum"),
  {n:45,xp:10800,tipo:"Nome",premio:"Nome Animado",look:{efeito:"animado"}},
  caixa(50,13000,"rara",{cargo:"Lenda"}),
]);
/** Visuais que a trilha grátis dava até 2 Jan 2027: quem já tinha chegado no nível continua com eles (garantir()). */
const ANTES=Object.freeze([[3,{fundo:"cristais"}],[5,{efeito:"roxo"}],[12,{moldura:"gelo"}],[15,{fundo:"meteoros"}],[17,{efeito:"gelo"}],
  [22,{fundo:"chuva"}],[25,{moldura:"fogo",efeito:"fogo"}],[33,{fundo:"orbita"}],[50,{moldura:"coroa"}]]);
/*
 * Passe Elite (dono, 2 Jan 2027): mensal, pago com o saldo da carteira. Dá por 30 dias: 10 Sem Taxa (src/sem-taxa.js),
 * selo de verificado (src/selo.js), 2 Box básicas por dia, Box em cada partida da fila e as outras Box com o saldo
 * (src/boxes.js). Também abre a trilha de baixo do passe. O que a pessoa ganhou fica com ela mesmo sem renovar.
 */
const TEMPORADA="t1";
const ELITE_PRECO=2990;
const ELITE_DIAS=30;
const ELITE_RENOVA_DIAS=7;      // dá para renovar nos últimos 7 dias: o novo mês começa quando o atual acaba
const ELITE=Object.freeze([
  {n:1,tipo:"Nome",premio:"Nome Galáxia",look:{efeito:"galaxia"}},
  caixa(3,null,"comum"),caixa(5,null,"rara"),caixa(7,null,"comum"),caixa(10,null,"rara"),
  {n:12,tipo:"Nome",premio:"Nome Ouro",look:{efeito:"ouro"}},
  caixa(15,null,"rara"),caixa(17,null,"comum"),caixa(20,null,"epica"),caixa(22,null,"rara"),
  {n:25,tipo:"Fundo",premio:"Fundo Supernova",look:{fundo:"supernova"}},
  caixa(27,null,"rara"),
  {n:30,tipo:"Moldura",premio:"Moldura Diamante",look:{moldura:"diamante"}},
  caixa(33,null,"rara"),caixa(35,null,"epica"),caixa(38,null,"rara"),
  caixa(40,null,"rara",{cargo:"Elite"}),
  {n:43,tipo:"Moldura",premio:"Moldura Supernova",look:{moldura:"supernova"}},
  caixa(45,null,"rara"),
  {n:50,tipo:"Fundo",premio:"Fundo Singularidade",look:{fundo:"singularidade"}},
].map(d=>Object.freeze({...d,xp:NIVEIS.find(x=>x.n===d.n).xp})));

// Dia e semana no horário de Brasília (a meia-noite do jogador, não a de Londres).
const FUSO="America/Sao_Paulo";
const diaSP=(d=new Date())=>d.toLocaleDateString("sv-SE",{timeZone:FUSO});
const hoje=()=>diaSP();
/** Segunda-feira da semana atual (AAAA-MM-DD, Brasília). */
function inicioDaSemana(d=new Date()){
  const [y,m,dd]=diaSP(d).split("-").map(Number);
  const t=new Date(Date.UTC(y,m-1,dd));
  t.setUTCDate(t.getUTCDate()-((t.getUTCDay()||7)-1));
  return t.toISOString().slice(0,10);
}
/** Semana pelo dia da segunda-feira: "S2026-11-30". */
const semana=(d=new Date())=>"S"+inicioDaSemana(d);

let pronto=false;
function tabela(){
  if(pronto)return;
  store.run(`CREATE TABLE IF NOT EXISTS mission_claims(
    discord_id TEXT NOT NULL,
    mission_id TEXT NOT NULL,
    periodo TEXT NOT NULL,
    xp INTEGER NOT NULL,
    claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(discord_id,mission_id,periodo))`);
  pronto=true;
}

/** Campeonatos que a pessoa de fato jogou (encerrados ou já no histórico leve). */
function jogados(discordId){
  return community.championshipsFor(discordId).filter(c=>c.archive||c.placement!==null||c.status==="finished"||c.status==="closed");
}
const diaDe=c=>String(c.starts_at||"").slice(0,10);

/*
 * Missões (dono, 2026-12-06): 5 diárias, 5 semanais (mais difíceis) e as únicas.
 * tipo: diaria (renova todo dia), semanal (toda segunda) ou unica (uma vez só).
 * progresso(ctx) devolve [feito,total]. Abates e colocação vêm do histórico do campeonato.
 */
const kills=c=>Number(c.archive&&c.archive.kills)||0;
const pos=c=>c.placement||(c.archive&&c.archive.teamPosition)||null;
const MISSOES=Object.freeze([
  {id:"entrar",tipo:"diaria",nome:"Entrar no site",desc:"Abra o site hoje.",xp:20,progresso:()=>[1,1]},
  {id:"jogar_hoje",tipo:"diaria",nome:"Jogar 1 campeonato",desc:"Qualquer campeonato do site, hoje.",xp:80,
    progresso:c=>[Math.min(1,c.campsHoje.length),1]},
  {id:"abates_hoje",tipo:"diaria",nome:"Fazer 10 abates num campeonato",desc:"Num campeonato só, hoje.",xp:120,
    progresso:c=>[Math.min(10,Math.max(0,...c.campsHoje.map(kills))),10]},
  {id:"top3_hoje",tipo:"diaria",nome:"Terminar no top 3 de um campeonato",desc:"Seu time entre os 3 primeiros, hoje.",xp:150,
    progresso:c=>[c.campsHoje.some(x=>pos(x)&&pos(x)<=3)?1:0,1]},
  {id:"hidra_hoje",tipo:"diaria",nome:"Jogar com o Hidra ligado",desc:"O anti-cheat aberto no PC hoje.",xp:80,progresso:c=>[c.hidraHoje?1:0,1]},
  {id:"cinco_semana",tipo:"semanal",nome:"Jogar 5 campeonatos",desc:"De segunda a domingo.",xp:300,progresso:c=>[Math.min(5,c.campsSemana.length),5]},
  {id:"vencer_semana",tipo:"semanal",nome:"Vencer 1 campeonato",desc:"Seu time campeão nesta semana.",xp:500,
    progresso:c=>[c.campsSemana.some(x=>x.result==="campeao"||pos(x)===1)?1:0,1]},
  {id:"abates_semana",tipo:"semanal",nome:"Fazer 50 abates na semana",desc:"Somando todos os campeonatos da semana.",xp:350,
    progresso:c=>[Math.min(50,c.campsSemana.reduce((s,x)=>s+kills(x),0)),50]},
  {id:"guilda_semana",tipo:"semanal",nome:"Jogar 3 campeonatos pela guilda",desc:"Com o time da sua guilda.",xp:300,
    progresso:c=>[Math.min(3,c.campsSemana.filter(x=>x.archive&&x.archive.guildId).length),3]},
  {id:"diarias_semana",tipo:"semanal",nome:"Completar as diárias em 5 dias",desc:"Resgatar as 5 diárias no mesmo dia, 5 dias da semana.",xp:400,
    progresso:c=>[Math.min(5,c.diasCompletos),5]},
  {id:"handle",tipo:"unica",nome:"Escolher o seu @",desc:"Sua página de links /@nick.",xp:50,progresso:c=>[c.hub.handle?1:0,1]},
  {id:"guilda",tipo:"unica",nome:"Entrar numa guilda",desc:"Crie uma ou aceite um convite.",xp:100,progresso:c=>[c.guildas>0?1:0,1]},
  {id:"perfil",tipo:"unica",nome:"Completar o perfil",desc:"Bio, nascimento, aparelho, país e estado.",xp:150,progresso:c=>[c.medalha("perfil")?1:0,1]},
  {id:"setup",tipo:"unica",nome:"Mostrar o setup",desc:"Pelo menos um item do setup em Configurações.",xp:100,progresso:c=>[c.medalha("setup")?1:0,1]},
  {id:"aparencia",tipo:"unica",nome:"Personalizar o perfil",desc:"Troque o fundo, a moldura ou o nome em Aparência.",xp:50,
    progresso:c=>[c.hub.look.fundo!=="padrao"||c.hub.look.moldura!=="nenhuma"||c.hub.look.efeito!=="padrao"?1:0,1]},
  {id:"primeiro_camp",tipo:"unica",nome:"Jogar o primeiro campeonato",desc:"Todo campeonato vale XP fixo, ganhando ou perdendo.",xp:100,
    progresso:c=>[Math.min(1,c.camps.length),1]},
]);
const DIARIAS=MISSOES.filter(m=>m.tipo==="diaria").map(m=>m.id);
const periodoDe=(m,agora=new Date())=>m.tipo==="diaria"?diaSP(agora):m.tipo==="semanal"?semana(agora):"sempre";

function nivelDe(xp){
  let atual=NIVEIS[0];
  for(const d of NIVEIS)if(xp>=d.xp)atual=d;
  const proximo=NIVEIS.find(d=>d.xp>xp)||null;
  return {atual,proximo};
}

/** Tudo da página Missões: XP, nível, passe e missões com o estado de cada uma. */
function painel(discordId){
  if(!ID.test(String(discordId||"")))return null;
  tabela();
  const camps=jogados(discordId);
  const medalhas=hubData.achievementsFor(discordId);
  const dia=hoje(),seg=inicioDaSemana();
  const resgates=store.all("SELECT mission_id,periodo,xp,claimed_at FROM mission_claims WHERE discord_id=?",String(discordId));
  // Dias desta semana em que as 5 diárias foram resgatadas (conta pelos próprios resgates).
  const porDia={};
  for(const r of resgates)if(DIARIAS.includes(r.mission_id)&&r.periodo>=seg)(porDia[r.periodo]=porDia[r.periodo]||new Set()).add(r.mission_id);
  let hidraHoje=false;
  try{
    const ultimo=store.row("SELECT MAX(last_seen) t FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL",String(discordId));
    hidraHoje=Boolean(ultimo&&ultimo.t&&diaSP(new Date(Number(ultimo.t)))===dia);
  }catch{hidraHoje=false;}
  const ctx={camps,campsHoje:camps.filter(c=>diaDe(c)===dia),campsSemana:camps.filter(c=>diaDe(c)>=seg),hidraHoje,
    diasCompletos:Object.values(porDia).filter(set=>set.size>=DIARIAS.length).length,
    hub:hubData.hub(discordId),guildas:community.guildsFor(discordId).length,medalha:id=>Boolean(medalhas.find(a=>a.id===id&&a.unlocked))};
  const xpMissoes=resgates.reduce((s,r)=>s+Number(r.xp||0),0);
  const xpCamps=camps.length*XP_CAMPEONATO;
  const xp=xpMissoes+xpCamps;
  const {atual,proximo}=nivelDe(xp);
  const missoes=MISSOES.map(m=>{
    const [feito,total]=m.progresso(ctx);
    const periodo=periodoDe(m);
    const resgatada=resgates.some(r=>r.mission_id===m.id&&r.periodo===periodo);
    return {id:m.id,tipo:m.tipo,nome:m.nome,desc:m.desc,xp:m.xp,feito,total,resgatada,pronta:!resgatada&&feito>=total};
  });
  const passe=NIVEIS.map(d=>({...d,ganho:xp>=d.xp,falta:Math.max(0,d.xp-xp),campeonatos:Math.ceil(Math.max(0,d.xp-xp)/XP_CAMPEONATO)}));
  garantir(discordId,{xp,camps,resgates});
  const ate=eliteAte(discordId),temElite=ate>0;
  const trilhaElite=ELITE.map(d=>({...d,ganho:temElite&&xp>=d.xp,falta:Math.max(0,d.xp-xp)}));
  return {xp,xpCamps,xpMissoes,campeonatos:camps.length,nivel:atual.n,atual,proximo,
    falta:proximo?proximo.xp-xp:0,pct:proximo?Math.round((xp-atual.xp)/(proximo.xp-atual.xp)*100):100,
    missoes,prontas:missoes.filter(m=>m.pronta).length,passe,xpCampeonato:XP_CAMPEONATO,
    elite:{tem:temElite,ate,renova:temElite&&ate-Date.now()<=ELITE_RENOVA_DIAS*864e5,dias:ELITE_DIAS,preco:ELITE_PRECO,temporada:TEMPORADA,trilha:trilhaElite}};
}

/*
 * Resumo para o menu do topo (nível, XP que falta, missões prontas). O menu aparece em toda página,
 * então guarda por 20 s por conta; resgatar limpa na hora.
 */
const RESUMO_MS=20*1000;
const resumos=new Map();
function resumo(discordId){
  const id=String(discordId||"");
  const salvo=resumos.get(id);
  if(salvo&&Date.now()-salvo.em<RESUMO_MS)return salvo.r;
  const p=painel(id);
  const r=p?{nivel:p.nivel,xp:p.xp,falta:p.falta,proximo:p.proximo?p.proximo.n:null,prontas:p.prontas}:null;
  resumos.set(id,{em:Date.now(),r});
  if(resumos.size>5000)resumos.clear();
  return r;
}

function fail(message){const e=new Error(message);e.expose=true;return e;}
/** Resgata uma missão pronta. Devolve o XP ganho. */
function resgatar(discordId,missionId){
  const p=painel(discordId);
  if(!p)throw fail("Conta não encontrada.");
  const m=p.missoes.find(x=>x.id===String(missionId||""));
  if(!m)throw fail("Missão não encontrada.");
  if(m.resgatada)throw fail("Você já resgatou essa missão.");
  if(!m.pronta)throw fail("Essa missão ainda não terminou.");
  const def=MISSOES.find(x=>x.id===m.id);
  store.run("INSERT OR IGNORE INTO mission_claims(discord_id,mission_id,periodo,xp) VALUES(?,?,?,?)",String(discordId),m.id,periodoDe(def),m.xp);
  resumos.delete(String(discordId));
  return m.xp;
}

/** Resgata todas as missões prontas de uma vez. Devolve o XP somado. */
function resgatarTodas(discordId){
  const p=painel(discordId);
  if(!p)throw fail("Conta não encontrada.");
  let total=0;
  for(const m of p.missoes.filter(x=>x.pronta)){
    const def=MISSOES.find(x=>x.id===m.id);
    store.run("INSERT OR IGNORE INTO mission_claims(discord_id,mission_id,periodo,xp) VALUES(?,?,?,?)",String(discordId),m.id,periodoDe(def),m.xp);
    total+=m.xp;
  }
  resumos.delete(String(discordId));
  if(!total)throw fail("Nenhuma missão pronta para resgatar.");
  return total;
}

/** Itens de Aparência que o passe tranca: {fundo:{meteoros:15},...}. O resto é livre. */
const trancados=lista=>{
  const out={fundo:{},moldura:{},efeito:{}};
  for(const d of lista)for(const [k,v] of Object.entries(d.look||{}))if(d.n>1||lista===ELITE)out[k][v]=d.n;
  return out;
};
const TRANCADOS=trancados(NIVEIS);
const TRANCADOS_ELITE=trancados(ELITE);
/** Nível que libera um item de Aparência na trilha grátis (0 = livre). */
const nivelPedido=(campo,id)=>(TRANCADOS[campo]||{})[id]||0;
/** Nível da pessoa (rápido o bastante para a página de Aparência). */
function nivelAtual(discordId){const p=painel(discordId);return p?p.nivel:1;}

/** Até quando vai o Passe Elite da conta (ms), contando a renovação já paga. 0 = não tem agora. */
function eliteAte(discordId,now=Date.now()){
  const id=String(discordId);
  if(!store.row("SELECT 1 x FROM passe_elite WHERE discord_id=? AND reverted_at IS NULL AND inicio_em<=? AND fim_em>? LIMIT 1",id,now,now))return 0;
  return Number(store.row("SELECT MAX(fim_em) v FROM passe_elite WHERE discord_id=? AND reverted_at IS NULL",id).v);
}
/** A pessoa tem o Passe Elite agora (pago, não estornado e dentro dos 30 dias)? */
const elite=(discordId,now=Date.now())=>eliteAte(discordId,now)>0;

/** Visual que a conta já ganhou no passe e não perde mais. */
const temNoPasse=(discordId,campo,item)=>Boolean(store.row("SELECT 1 x FROM passe_itens WHERE discord_id=? AND campo=? AND item=?",String(discordId),String(campo),String(item)));
/**
 * Grava o que a conta já conquistou: uma vez, os visuais da trilha antiga (pelo XP que tinha quando ela mudou); e, com o
 * Elite ativo, os visuais do Elite dos níveis alcançados. Sem novidade, só lê.
 */
function garantir(discordId,{xp,camps,resgates},now=Date.now()){
  const id=String(discordId),tem=new Set(store.all("SELECT campo||':'||item k FROM passe_itens WHERE discord_id=?",id).map(r=>r.k)),novos=[];
  const poe=look=>{for(const [campo,item] of Object.entries(look||{}))if(!tem.has(campo+":"+item))novos.push([campo,item]);};
  if(!tem.has("_:corte")){
    const corte=String(store.row("SELECT applied_at v FROM schema_migrations WHERE version=90")?.v||"");
    const antes=camps.filter(c=>String(c.starts_at||"").replace("T"," ")<corte).length*XP_CAMPEONATO
      +resgates.filter(r=>String(r.claimed_at||"")<corte).reduce((t,r)=>t+Number(r.xp||0),0);
    for(const [n,look] of ANTES)if(antes>=NIVEIS.find(d=>d.n===n).xp)poe(look);
    novos.push(["_","corte"]);
  }
  if(elite(id,now))for(const d of ELITE)if(d.look&&xp>=d.xp)poe(d.look);
  for(const [campo,item] of novos)store.run("INSERT OR IGNORE INTO passe_itens(discord_id,campo,item,criado_em) VALUES(?,?,?,?)",id,campo,item,now);
}
/**
 * O que falta para usar um item de Aparência: 0 = pode usar; número = nível do passe;
 * "elite" = só com o Passe Elite; "caixa" = só sai nas Box.
 */
function trava(discordId,campo,id,{nivel=null,temElite=null}={}){
  const hub=require("./player-hub");
  if(hub.temItemDeCaixa(discordId,campo,id))return 0;          // ganhou numa Box: pode usar em qualquer nível
  const nv=nivel==null?nivelAtual(discordId):nivel;            // painel() grava antes o que a conta já conquistou
  if(temNoPasse(discordId,campo,id))return 0;
  const gratis=nivelPedido(campo,id);
  if(gratis)return gratis>nv?gratis:0;
  const e=(TRANCADOS_ELITE[campo]||{})[id];
  if(e){
    if(!(temElite==null?elite(discordId):temElite))return "elite";
    return e>nv?e:0;
  }
  if(hub.soCaixa(campo,id))return "caixa";
  return 0;
}

/** Compra (ou renova) o Passe Elite com o saldo da carteira: 30 dias e 10 Sem Taxa; tudo numa transação. */
function comprarElite(discordId,now=Date.now()){
  const referrals=require("./referrals"),id=String(discordId||"");
  if(!ID.test(id)||!community.account(id))throw fail("Conta não encontrada.");
  const out=store.tx(()=>{
    const ate=eliteAte(id,now);
    // Clique duplo não compra dois meses: renovar só abre nos últimos dias do mês atual.
    if(ate-now>ELITE_RENOVA_DIAS*864e5)throw fail("Você já tem o Passe Elite. Dá para renovar nos últimos 7 dias.");
    if(referrals.balance(id).available<ELITE_PRECO)
      throw fail(`Saldo insuficiente: o Passe Elite custa ${referrals.money(ELITE_PRECO)}. Deposite pela carteira e tente de novo.`);
    const inicio=ate||now,fim=inicio+ELITE_DIAS*864e5;
    const passe=Number(store.run("INSERT INTO passe_elite(discord_id,temporada,amount_cents,inicio_em,fim_em) VALUES(?,?,?,?,?)",id,TEMPORADA,ELITE_PRECO,inicio,fim).lastInsertRowid);
    require("./sem-taxa").dar(id,passe,fim);
    store.audit("passe.elite.compra",passe,id,JSON.stringify({temporada:TEMPORADA,amount_cents:ELITE_PRECO,ate:fim}));
    referrals.syncPlayer(id); // gasto no site: confere o bônus de quem convidou (21 Dez 2026)
    return {id:passe,amount:ELITE_PRECO,ate:fim};
  });
  resumos.delete(id);
  return out;
}
/** Depósito estornado: o último mês pago depois dele volta, com tudo o que só ele deu: Sem Taxa que sobraram, visuais e Box. Devolve o id ou 0. */
function estornarElite(discordId,desde=null){
  const id=String(discordId),e=store.row("SELECT id,inicio_em FROM passe_elite WHERE discord_id=? AND reverted_at IS NULL AND created_at>=COALESCE(?,created_at) ORDER BY id DESC LIMIT 1",id,desde);
  if(!e)return 0;
  store.run("UPDATE passe_elite SET reverted_at=CURRENT_TIMESTAMP WHERE id=?",e.id);
  store.run("UPDATE sem_taxa SET cancelado_em=? WHERE passe_id=? AND usado_ref IS NULL",Date.now(),e.id);
  const inicio=Number(e.inicio_em)||0,itens=store.all("SELECT campo,item FROM passe_itens WHERE discord_id=? AND criado_em>=?",id,inicio).filter(i=>(TRANCADOS_ELITE[i.campo]||{})[i.item]);
  for(const i of itens)store.run("DELETE FROM passe_itens WHERE discord_id=? AND campo=? AND item=?",id,i.campo,i.item);
  itens.push(...require("./boxes").estornarDoElite(id,inicio));
  const hub=require("./player-hub"),sai=itens.filter(i=>!hub.temItemDeCaixa(id,i.campo,i.item)&&!temNoPasse(id,i.campo,i.item));
  if(sai.length)hub.tirarVisuais(id,sai);
  resumos.delete(id);
  return Number(e.id);
}

module.exports={prepara:tabela,limpaResumo:id=>resumos.delete(String(id)),ELITE,ELITE_PRECO,ELITE_DIAS,TEMPORADA,eliteAte,estornarElite,temNoPasse,TRANCADOS_ELITE,elite,trava,comprarElite,XP_CAMPEONATO,NIVEIS,MISSOES,painel,resumo,resgatar,resgatarTodas,nivelPedido,nivelAtual,semana,TRANCADOS};
