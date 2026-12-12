"use strict";
/*
 * Demonstra\u00e7\u00e3o da tela do campeonato (dono, 12 Dez 2026): /torneio/46/chave (e qualquer um com ?demo=1) mostra 5 guildas
 * fict\u00edcias com 4 jogadores e 3 quedas jogadas. Nada vai para o banco (n\u00e3o aparece em ranking, guildas
 * nem perfis); s\u00f3 serve para ver como as abas Quedas, Premia\u00e7\u00e3o e Times ficam com campeonato rodando.
 */
const GUILDS=[
  ["Void Reapers","VRP",["Kairo","Spectre","Nyx","Raze7","Volt"]],
  ["Nebula Kings","NBK",["Orion","Lynx","Vortex","Mika","Sable"]],
  ["Eclipse Squad","ECL",["Shade","Blitz","Tormenta","Zeno","Ravi"]],
  ["\u00d3rbita Zero","ORB",["Atlas","Fenix","Dusk","Kiro","Lumen"]],
  ["Supernova BR","SNV",["Nova","Ghost","Pulse","Draven","Iris"]],
  ["Quasar Esports","QSR",["Hex","Cobalto","Yuri","Mantis","Echo"]],
  ["Horizonte Negro","HZN",["Breu","Tit\u00e3","Faro","Kael","Sombra"]],
  ["Pulsar Gaming","PLS",["Neon","Rasgo","Vex","Juno","Trovao"]],
  ["Gal\u00e1xia 7","GX7",["Apex","Lince","Mori","Zion","Flare"]],
  ["Cometa Squad","CMT",["Riot","Cinza","Axel","Bento","Kenzo"]],
];
// Pontos por coloca\u00e7\u00e3o (1\u00ba ao 10\u00ba) + 1 por kill. Tudo fixo: a demo sai sempre igual.
const PLACE_PTS=[0,12,9,8,7,6,5,4,3,2,1];
const PLACES=[[2,1,4,3,6,5,8,7,10,9],[1,3,2,6,4,7,5,9,8,10],[3,2,1,5,7,4,9,6,10,8]];
const KILLS=PLACES.map((places,ri)=>places.map((p,gi)=>[0,1,2,3,4].map(pi=>(((gi+1)*(pi+3)*(ri+2)*37)%7)+((11-p)/4|0))));
function demoData(t){
  const teams=GUILDS.map(([name,tag,nicks],gi)=>({id:-(gi+1),name,captain:nicks[0],captainId:"",forming:false,
    guild:{id:0,name,tag,logo_url:""},kills:0,wins:0,points:0,
    players:nicks.map(n=>({name:n,discordId:"",kills:0,played:0,role:""}))}));
  const rounds=PLACES.map((places,ri)=>{
    const rows=teams.map((tm,gi)=>{
      const ks=KILLS[ri][gi],kills=ks.reduce((a,b)=>a+b,0),placement=places[gi],points=PLACE_PTS[placement]+kills;
      tm.kills+=kills;tm.points+=points;if(placement===1)tm.wins++;
      tm.players.forEach((p,pi)=>{p.kills+=ks[pi];p.played++;});
      return {team:tm,kills,placement,points,players:tm.players.map((p,pi)=>({name:p.name,discordId:"",kills:ks[pi]}))};
    }).sort((a,b)=>b.points-a.points||a.placement-b.placement);
    const top=rows.flatMap(r=>r.players.map(p=>({...p,team:r.team.name}))).sort((a,b)=>b.kills-a.kills)[0];
    return {no:ri+1,label:`Queda ${ri+1}`,map:"Livre",status:"done",rows,mvp:{name:top.name,team:top.team,kills:top.kills}};
  });
  teams.sort((a,b)=>b.points-a.points||b.kills-a.kills);
  const killer=teams.flatMap(tm=>tm.players.map(p=>({name:p.name,team:tm.name,kills:p.kills}))).sort((a,b)=>b.kills-a.kills)[0];
  return {t,rounds,teams,demo:true,
    summary:{teams:teams.length,confirmed:teams.length,forming:0,roundsDone:rounds.length,roundsTotal:rounds.length,
      kills:teams.reduce((a,tm)=>a+tm.kills,0),topKiller:killer}};
}
// Campeonatos de teste visual (dono, 12 Dez 2026: "s\u00f3 pra esse campeonato" = 46). Troca por CAMPEONATO_DEMO_IDS.
const demoIds=()=>new Set(String(process.env.CAMPEONATO_DEMO_IDS==null?"46":process.env.CAMPEONATO_DEMO_IDS).split(",").map(x=>Number(x.trim())).filter(Boolean));
const isDemo=(id,u)=>demoIds().has(Number(id))||Boolean(u&&u.searchParams&&u.searchParams.get("demo")==="1");
module.exports={demoData,isDemo};
