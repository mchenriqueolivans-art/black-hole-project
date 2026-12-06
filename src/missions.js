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
  {n:1,xp:0,tipo:"Moldura",premio:"Moldura Neon roxo",look:{moldura:"neon"}},
  {n:5,xp:400,tipo:"Nome",premio:"Nome em gradiente roxo",look:{efeito:"roxo"}},
  {n:10,xp:1000,tipo:"Cupom",premio:"15% de desconto na loja"},
  {n:15,xp:1800,tipo:"Fundo",premio:"Fundo Meteoros + cargo Veterano no Discord",look:{fundo:"meteoros"}},
  {n:20,xp:2800,tipo:"Hermes",premio:"7 dias de Hermes Optimizer"},
  {n:25,xp:4000,tipo:"Fogo",premio:"Moldura Fogo + nome em gradiente fogo",look:{moldura:"fogo",efeito:"fogo"}},
  {n:30,xp:5500,tipo:"Vale",premio:"Vale-inscrição + moldura Buraco negro",look:{moldura:"buraco"}},
]);

const hoje=()=>new Date().toISOString().slice(0,10);
/** Semana ISO (segunda a domingo): "2026-W49". */
function semana(d=new Date()){
  const t=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));
  const dia=t.getUTCDay()||7;
  t.setUTCDate(t.getUTCDate()+4-dia);
  const ano=new Date(Date.UTC(t.getUTCFullYear(),0,1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t-ano)/864e5+1)/7)).padStart(2,"0")}`;
}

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
 * Missões. tipo: diaria (renova todo dia), semanal (toda segunda) ou unica (uma vez só).
 * progresso(ctx) devolve [feito,total].
 */
const MISSOES=Object.freeze([
  {id:"entrar",tipo:"diaria",nome:"Entrar no site",desc:"Abra o site hoje.",xp:20,progresso:()=>[1,1]},
  {id:"jogar_hoje",tipo:"diaria",nome:"Jogar 1 campeonato hoje",desc:"Qualquer campeonato do site que termine hoje.",xp:80,
    progresso:c=>[Math.min(1,c.camps.filter(x=>diaDe(x)===c.hoje).length),1]},
  {id:"jogar_semana",tipo:"semanal",nome:"Jogar 3 campeonatos na semana",desc:"De segunda a domingo.",xp:250,
    progresso:c=>[Math.min(3,c.camps.filter(x=>diaDe(x)>=c.inicioSemana).length),3]},
  {id:"handle",tipo:"unica",nome:"Escolher o seu @",desc:"Sua página de links /@nick.",xp:50,progresso:c=>[c.hub.handle?1:0,1]},
  {id:"guilda",tipo:"unica",nome:"Entrar numa guilda",desc:"Crie uma ou aceite um convite.",xp:100,progresso:c=>[c.guildas>0?1:0,1]},
  {id:"perfil",tipo:"unica",nome:"Completar o perfil",desc:"Bio, nascimento, aparelho, país e estado.",xp:150,progresso:c=>[c.medalha("perfil")?1:0,1]},
  {id:"setup",tipo:"unica",nome:"Mostrar o setup",desc:"Pelo menos um item do setup em Configurações.",xp:100,progresso:c=>[c.medalha("setup")?1:0,1]},
  {id:"aparencia",tipo:"unica",nome:"Personalizar o perfil",desc:"Troque o fundo, a moldura ou o nome em Aparência.",xp:50,
    progresso:c=>[c.hub.look.fundo!=="padrao"||c.hub.look.moldura!=="nenhuma"||c.hub.look.efeito!=="padrao"?1:0,1]},
  {id:"primeiro_camp",tipo:"unica",nome:"Jogar o primeiro campeonato",desc:"Todo campeonato vale XP fixo, ganhando ou perdendo.",xp:100,
    progresso:c=>[Math.min(1,c.camps.length),1]},
]);
const periodoDe=(m,agora=new Date())=>m.tipo==="diaria"?agora.toISOString().slice(0,10):m.tipo==="semanal"?semana(agora):"sempre";

/** Segunda-feira da semana atual (AAAA-MM-DD), para contar campeonatos da semana. */
function inicioDaSemana(d=new Date()){
  const t=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));
  t.setUTCDate(t.getUTCDate()-((t.getUTCDay()||7)-1));
  return t.toISOString().slice(0,10);
}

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
  const ctx={camps,hoje:hoje(),inicioSemana:inicioDaSemana(),hub:hubData.hub(discordId),
    guildas:community.guildsFor(discordId).length,medalha:id=>Boolean(medalhas.find(a=>a.id===id&&a.unlocked))};
  const resgates=store.all("SELECT mission_id,periodo,xp FROM mission_claims WHERE discord_id=?",String(discordId));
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
  return {xp,xpCamps,xpMissoes,campeonatos:camps.length,nivel:atual.n,atual,proximo,
    falta:proximo?proximo.xp-xp:0,pct:proximo?Math.round((xp-atual.xp)/(proximo.xp-atual.xp)*100):100,
    missoes,prontas:missoes.filter(m=>m.pronta).length,passe,xpCampeonato:XP_CAMPEONATO};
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

/** Itens de Aparência que o passe tranca: {fundo:{meteoros:15},...}. O resto é livre. */
const TRANCADOS=(()=>{
  const out={fundo:{},moldura:{},efeito:{}};
  for(const d of NIVEIS)for(const [k,v] of Object.entries(d.look||{}))if(d.n>1)out[k][v]=d.n;
  return out;
})();
/** Nível que libera um item de Aparência (0 = livre). */
const nivelPedido=(campo,id)=>(TRANCADOS[campo]||{})[id]||0;
/** Nível da pessoa (rápido o bastante para a página de Aparência). */
function nivelAtual(discordId){const p=painel(discordId);return p?p.nivel:1;}

module.exports={XP_CAMPEONATO,NIVEIS,MISSOES,painel,resumo,resgatar,nivelPedido,nivelAtual,semana,TRANCADOS};
