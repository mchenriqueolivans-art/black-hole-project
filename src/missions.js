"use strict";
/*
 * Missões e passe da temporada (dono, 2026-12-06). Fica em Meu perfil › Missões.
 *
 * XP = campeonatos jogados × XP_CAMPEONATO (valor fixo, ganhando ou perdendo)
 *    + XP das missões que a pessoa resgatou.
 * O passe sobe de 5 em 5 níveis; cada degrau tem um prêmio. Os prêmios de visual (fundo, moldura,
 * efeito do nome) liberam a opção em Aparência; os outros (cupom, Hermes, cargo, vale) aparecem
 * como ganhos e serão entregues por Meus prêmios.
 *
 * Só conta o que o site consegue conferir sozinho: campeonatos, perfil, guilda, @, aparência.
 * Os resgates ficam na tabela mission_claims (criada aqui, como player_handle_history).
 */
const store=require("./store");
const community=require("./community");
const hubData=require("./player-hub");

const XP_CAMPEONATO=100;
const ID=/^\d{16,22}$/;

/** Degraus do passe: nível, XP total pedido e o prêmio. look = item de Aparência que libera. */
const NIVEIS=Object.freeze([
  // Trilha grátis da temporada 1 (dono, 2026-12-11: 20 prêmios, do nível 1 ao 50).
  {n:1,xp:0,tipo:"Moldura",premio:"Moldura Neon roxo",look:{moldura:"neon"}},
  {n:3,xp:200,tipo:"Fundo",premio:"Fundo Cristais",look:{fundo:"cristais"}},
  {n:5,xp:400,tipo:"Nome",premio:"Nome em gradiente roxo",look:{efeito:"roxo"}},
  {n:7,xp:700,tipo:"Cupom",premio:"5% de desconto na loja",cupom:"5%"},
  {n:10,xp:1000,tipo:"Cupom",premio:"15% de desconto na loja",cupom:"15%"},
  {n:12,xp:1350,tipo:"Moldura",premio:"Moldura Gelo",look:{moldura:"gelo"}},
  {n:15,xp:1800,tipo:"Fundo",premio:"Fundo Meteoros + cargo Veterano no Discord",look:{fundo:"meteoros"},cargo:"Veterano"},
  {n:17,xp:2200,tipo:"Nome",premio:"Nome em gradiente gelo",look:{efeito:"gelo"}},
  {n:20,xp:2800,tipo:"HIDRA",premio:"7 dias de HIDRA Optimizer",hermes:"7 dias"},
  {n:22,xp:3200,tipo:"Fundo",premio:"Fundo Chuva digital",look:{fundo:"chuva"}},
  {n:25,xp:4000,tipo:"Fogo",premio:"Moldura Fogo + nome em gradiente fogo",look:{moldura:"fogo",efeito:"fogo"}},
  {n:27,xp:4500,tipo:"Cupom",premio:"20% de desconto na loja",cupom:"20%"},
  {n:30,xp:5500,tipo:"Vale",premio:"Vale-inscrição + moldura Buraco negro",look:{moldura:"buraco"}},
  {n:33,xp:6300,tipo:"Fundo",premio:"Fundo Órbita",look:{fundo:"orbita"}},
  {n:35,xp:7000,tipo:"Nome",premio:"Nome com Brilho",look:{efeito:"brilho"}},
  {n:38,xp:8000,tipo:"HIDRA",premio:"15 dias de HIDRA Optimizer",hermes:"15 dias"},
  {n:40,xp:8800,tipo:"Fundo",premio:"Fundo Synthwave + cargo Mestre no Discord",look:{fundo:"synthwave"},cargo:"Mestre"},
  {n:43,xp:9800,tipo:"Vale",premio:"2 vales-inscrição",vale:"x2"},
  {n:45,xp:10800,tipo:"Nome",premio:"Nome Animado",look:{efeito:"animado"}},
  {n:50,xp:13000,tipo:"Lenda",premio:"Moldura Coroa lendária + cargo Lenda no Discord",look:{moldura:"coroa"},cargo:"Lenda"},
]);
/*
 * Passe Elite (dono, 2026-12-11): trilha dourada paralela, comprada com o saldo da carteira, uma vez por
 * temporada. Os prêmios saem no mesmo nível da trilha grátis (um em cada um dos 20 níveis), só para quem tem o Elite. Os visuais são
 * itens que fora daqui só saem nos Airdrops da loja.
 */
const TEMPORADA="t1";
const ELITE_PRECO=2490;
const ELITE=Object.freeze([
  {n:1,tipo:"Fundo",premio:"Fundo Aurora cósmica",look:{fundo:"aurora"}},
  {n:3,tipo:"Vale",premio:"Vale-inscrição de R$ 2",vale:"R$ 2"},
  {n:5,tipo:"Nome",premio:"Nome Neon pulsante",look:{efeito:"neon"}},
  {n:7,tipo:"HIDRA",premio:"3 dias de HIDRA Optimizer",hermes:"3 dias"},
  {n:10,tipo:"Cupom",premio:"25% de desconto na loja",cupom:"25%"},
  {n:12,tipo:"Nome",premio:"Nome Ouro",look:{efeito:"ouro"}},
  {n:15,tipo:"Moldura",premio:"Moldura Glitch",look:{moldura:"glitch"}},
  {n:17,tipo:"Cupom",premio:"10% de desconto na loja",cupom:"10%"},
  {n:20,tipo:"HIDRA",premio:"30 dias de HIDRA Optimizer",hermes:"30 dias"},
  {n:22,tipo:"Vale",premio:"Vale-inscrição de R$ 5",vale:"R$ 5"},
  {n:25,tipo:"Nome",premio:"Nome Arco-íris",look:{efeito:"arcoiris"}},
  {n:27,tipo:"HIDRA",premio:"7 dias de HIDRA Optimizer",hermes:"7 dias"},
  {n:30,tipo:"Moldura",premio:"Moldura Anel orbital + vale-inscrição",look:{moldura:"anel"}},
  {n:33,tipo:"Fundo",premio:"Fundo Chuva de ouro",look:{fundo:"ouro"}},
  {n:35,tipo:"Fundo",premio:"Fundo Hiperespaço",look:{fundo:"hiperespaco"}},
  {n:38,tipo:"Cupom",premio:"30% de desconto na loja",cupom:"30%"},
  {n:40,tipo:"Nome",premio:"Nome Galáxia + cargo Elite no Discord",look:{efeito:"galaxia"},cargo:"Elite"},
  {n:43,tipo:"Fundo",premio:"Fundo Supernova",look:{fundo:"supernova"}},
  {n:45,tipo:"Moldura",premio:"Moldura Diamante",look:{moldura:"diamante"}},
  {n:50,tipo:"Lenda",premio:"Fundo Singularidade + moldura Supernova",look:{fundo:"singularidade",moldura:"supernova"}},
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
  const resgates=store.all("SELECT mission_id,periodo,xp FROM mission_claims WHERE discord_id=?",String(discordId));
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
  const temElite=elite(discordId);
  const trilhaElite=ELITE.map(d=>({...d,ganho:temElite&&xp>=d.xp,falta:Math.max(0,d.xp-xp)}));
  return {xp,xpCamps,xpMissoes,campeonatos:camps.length,nivel:atual.n,atual,proximo,
    falta:proximo?proximo.xp-xp:0,pct:proximo?Math.round((xp-atual.xp)/(proximo.xp-atual.xp)*100):100,
    missoes,prontas:missoes.filter(m=>m.pronta).length,passe,xpCampeonato:XP_CAMPEONATO,
    elite:{tem:temElite,preco:ELITE_PRECO,temporada:TEMPORADA,trilha:trilhaElite}};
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

/** A pessoa tem o Passe Elite desta temporada (pago e não estornado)? */
function elite(discordId){
  try{return Boolean(store.row("SELECT 1 FROM passe_elite WHERE discord_id=? AND temporada=? AND reverted_at IS NULL",String(discordId),TEMPORADA));}
  catch{return false;}
}
/**
 * O que falta para usar um item de Aparência: 0 = pode usar; número = nível do passe;
 * "elite" = só com o Passe Elite; "caixa" = só nos Airdrops da loja.
 */
function trava(discordId,campo,id,{nivel=null,temElite=null}={}){
  const hub=require("./player-hub");
  if(hub.temItemDeCaixa(discordId,campo,id))return 0;          // ganhou numa Box: pode usar em qualquer nível
  const nv=nivel==null?nivelAtual(discordId):nivel;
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

/** Compra o Passe Elite com o saldo da carteira. Uma vez por temporada; tudo numa transação. */
function comprarElite(discordId){
  const referrals=require("./referrals");
  if(!ID.test(String(discordId||""))||!community.account(discordId))throw fail("Conta não encontrada.");
  return store.tx(()=>{
    if(elite(discordId))throw fail("Você já tem o Passe Elite desta temporada.");
    if(referrals.balance(String(discordId)).available<ELITE_PRECO)
      throw fail(`Saldo insuficiente: o Passe Elite custa ${referrals.money(ELITE_PRECO)}. Deposite pela carteira e tente de novo.`);
    const id=Number(store.run("INSERT INTO passe_elite(discord_id,temporada,amount_cents) VALUES(?,?,?)",String(discordId),TEMPORADA,ELITE_PRECO).lastInsertRowid);
    store.audit("passe.elite.compra",id,String(discordId),JSON.stringify({temporada:TEMPORADA,amount_cents:ELITE_PRECO}));
    referrals.syncPlayer(String(discordId)); // gasto no site: confere o bônus de quem convidou (21 Dez 2026)
    resumos.delete(String(discordId));
    return {id,amount:ELITE_PRECO};
  });
}

module.exports={prepara:tabela,limpaResumo:id=>resumos.delete(String(id)),ELITE,ELITE_PRECO,TEMPORADA,TRANCADOS_ELITE,elite,trava,comprarElite,XP_CAMPEONATO,NIVEIS,MISSOES,painel,resumo,resgatar,resgatarTodas,nivelPedido,nivelAtual,semana,TRANCADOS};
