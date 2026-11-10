"use strict";
// Renderizações estáticas com equipes fictícias, sem acesso a Discord nem a Mercado Pago.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"winners-preview-"));
process.env.DB_PATH=path.join(temp,"preview.sqlite");
process.env.DISCORD_GUILD_ID="guild-preview";
process.env.BRAND_NAME="BLACK HOLE CUP";
process.env.BRAND_SUBTITLE="Black Hole Esports";
const store=require("../src/store");
const view=require("../web/views");
const t=store.createTournament({guildId:"guild-preview",ownerId:"admin",title:"BLACK HOLE CUP • Edição VOID",startsAt:"2027-01-10T19:30:00.000Z",
  mode:"squad",teamSize:4,capacity:16,feeCents:500,rounds:3,vehicle:"Kuruma",first:"R$ 400",second:"R$ 150",mvp:"Gift Card"});
store.updateStatus(t.id,"open","admin");
const teamData=[
  ["BLACK HOLE","Nova","Nova\nSpecter\nEclipse\nVoid"],
  ["PHOENIX","Ares","Ares\nBlaze\nRaven\nKael"],
  ["NIGHT RAIDERS","Ghost","Ghost\nVex\nLuna\nHawk"],
  ["STORM ELITE","Raio","Raio\nAiko\nYuri\nKryos"],
  ["VORTEX","Echo","Echo\nFrost\nMira\nHades"],
  ["ORBITAL","Atlas","Atlas\nKira\nNox\nNero"],
  ["VOID","Umbra","Umbra\nNexus\nFallen\nAsh"],
  ["ORBIT","Ceres","Ceres\nNebula\nNyx\nSol"],
  ["ECLIPSE","Nova","Nova\nZenith\nSora\nNyro"],
  ["WOLVES","Aron","Aron\nMisha\nLince\nKai"],
  ["VANGUARD","Vega","Vega\nDrake\nIris\nRina"]
];
const resultData=[[2,14,1,17],[1,18,2,10],[3,11,5,12],[6,9,4,9],[4,13,3,8],[5,7,6,11],[7,12,8,9],[8,11,7,14],[9,7,9,8],[10,6,10,10],[11,5,11,6]];
const registered=[];
for(const [index,team] of teamData.entries()) {
  const r=store.register({tournamentId:t.id,discordId:String(10000+index),teamName:team[0],captain:team[1],players:team[2]}).registration;
  const payment={id:1000000+index,external_reference:`wc-reg-${r.id}`,transaction_amount:5,currency_id:"BRL",live_mode:true,status:"approved"};
  store.applyVerifiedPayment(payment);
  registered.push(r);
}
for(const [idx,reg] of registered.entries()) {
  const [place1,kills1,place2,kills2]=resultData[idx];
  store.result(t.id,reg.id,1,place1,kills1,"demo",(idx+1)%4);
  store.result(t.id,reg.id,2,place2,kills2,"demo",(idx+2)%4,idx===0?2:0);
  const thirdPlaces=[1,4,3,2,6,5,7,8,9,10,11];
  const thirdKills=[17,13,12,11,10,8,8,9,7,6,4];
  store.result(t.id,reg.id,3,thirdPlaces[idx],thirdKills[idx],"demo",idx%4);
}
store.editScoring(t.id,{killPoints:2,deathPenalty:1,placements:"1:15\n2:12\n3:9\n4:6\n5:4\n6:2\n7:1"},"demo");
// Exemplo de estatística individual: a soma dos jogadores vira o resultado oficial da queda.
const players=store.playersForRegistration(registered[0].id);
store.setPlayerResult(t.id,registered[0].id,1,players[0].id,2,0,"demo",true);
store.setPlayerResult(t.id,registered[0].id,1,players[1].id,1,1,"demo");
store.setPlayerResult(t.id,registered[0].id,1,players[2].id,1,0,"demo");
// Demonstração homologada — nunca utiliza credenciais ou dinheiro reais.
store.updateStatus(t.id,'closed','demo');
for(let round=1;round<=3;round++) {
  store.editRound(t.id,round,{label:`Queda ${round}`,mapName:round===1?'Galata':round===2?'Orion':'Void Arena',status:'finished'},'demo');
  store.publishRound(t.id,round,'demo');
}
store.publishFinal(t.id,'demo');
const blackHoleFinal=require('../web/final');
const css=fs.readFileSync(path.join(__dirname,"../web/style.css"),"utf8");
const demos=[
  ["PREVIA-01-CAMPEONATOS.html",view.home()],
  ["PREVIA-02-EQUIPES-E-CLASSIFICACAO.html",view.eventDetails(store.tournament(t.id))],
  ["PREVIA-03-PAINEL-ADMIN.html",view.admin({username:"Organização",csrf:"".padStart(64,"a")})],
  ["PREVIA-04-GESTAO-DO-EVENTO.html",view.manageEvent(store.tournament(t.id),{username:"Organização",csrf:"".padStart(64,"a")})],
  ["PREVIA-05-PLACAR-POR-QUEDAS.html",view.scorePublic(store.tournament(t.id))],
  ["PREVIA-06-EDITAR-PONTUACAO.html",view.scoreAdmin(store.tournament(t.id),{username:"Organização",csrf:"".padStart(64,"a")},1)],
  ["PREVIA-07-RESULTADO-OFICIAL.html",blackHoleFinal.resultPage(store.finalReport(t.id))],
  ["PREVIA-08-RESULTADO-DA-QUEDA.html",blackHoleFinal.resultPage(store.roundReport(t.id,1))],
  ["PREVIA-09-VISUALIZACAO-ADMIN.html",blackHoleFinal.resultPage(store.finalReport(t.id),{preview:true})]
];
for(const [name,document] of demos) {
  const finalCss=fs.readFileSync(path.join(__dirname,"../web/final.css"),"utf8");
  const script=fs.readFileSync(path.join(__dirname,"../web/scoreboard-client.js"),"utf8");
  const out=document.replace('<link rel="stylesheet" href="/style.css">',`<style>${css}</style>`)
    .replace('<link rel="stylesheet" href="/final.css">',`<style>${finalCss}</style>`)
    .replace('<script src="/scoreboard-client.js" defer></script>',`<script>${script}</script>`)
    .replace('</head>','<meta name="robots" content="noindex"><style>body:before{content:"DEMONSTRAÇÃO — DADOS FICTÍCIOS";display:block;text-align:center;padding:5px;background:#644121;color:#ffe0af;font-size:11px;letter-spacing:1px}</style></head>');
  fs.writeFileSync(path.join(__dirname,"..",name),out,"utf8");
  console.log("Gerado:",name);
}
store.db.close();fs.rmSync(temp,{recursive:true,force:true});
