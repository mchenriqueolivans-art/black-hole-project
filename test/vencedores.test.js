"use strict";
/* Vencedores do último campeonato na tela inicial do launcher (dono, 19 Dez 2026). */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-venc-")),"v.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.WALLET_PIX_IDS="*";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const C=require("../src/criar-campeonato");
const V=require("../src/vencedores");
const {createHttp}=require("../src/http");

let server,base,n=0;
function signIn(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,false);return {id,cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const post=(url,fields,s)=>{const body=new URLSearchParams({csrf:s.csrf});for(const [k,v] of Object.entries(fields))for(const x of [].concat(v))body.append(k,x);
  return fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:s.cookie,"Content-Type":"application/x-www-form-urlencoded"},body});};
const acao=(s,f)=>post("/hidra/controle/acao",f,s);
const futuro=(d=3)=>{const x=new Date(Date.now()+d*86400000);const p=k=>String(k).padStart(2,"0");return x.getUTCFullYear()+"-"+p(x.getUTCMonth()+1)+"-"+p(x.getUTCDate())+"T12:00";};
const time=(id,nome)=>store.register({tournamentId:id,discordId:String(5900000000000000000n+BigInt(++n)),teamName:nome,captain:"Cap "+nome,players:"Cap "+nome}).registration;
async function campeonato(s,title){
  const o=licensing.createOrder(s.id,C.SLUG);licensing.confirmOrderPayment(o.id,"teste-"+o.id);
  const r=await post("/criar",{title,game:"free-fire",formato:"pontos",modo:"squad4",capacity:"16",rounds:"1",fee:"0",first:"R$ 100",second:"",third:"",mvp:"",
    dia:[futuro(3)],dia_quedas:["1"],resultado:"manual",anticheat:"sem"},s);
  assert.equal(r.status,200);
  const id=store.row("SELECT tournament_id id FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id DESC",s.id).id;
  await acao(s,{acao:"camp-publicar",id:String(id),aba:"resumo"});
  return id;
}
async function terminar(s,id,nomes){
  const regs=nomes.map(x=>time(id,x));
  const f={acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",q:"1"};
  regs.forEach((r,i)=>{f["pos_"+r.id]=String(i+1);f["kills_"+r.id]=String(5-i);});
  await acao(s,f);
  const r=await acao(s,{acao:"camp-encerrar",id:String(id),aba:"resumo",ack:"yes"});
  assert.match(new URL(r.headers.get("location"),"http://x").searchParams.get("ok")||"",/pódio/);
}
const ler=async()=>{V.limparCache();const r=await fetch(base+"/launcher/vencedores.json");assert.equal(r.status,200);return {r,j:await r.json()};};

test.before(async()=>{server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;});
test.after(()=>server.close());

test("sem campeão ainda: null, aberto a visitante, só GET",async()=>{
  const {r,j}=await ler();
  assert.equal(j.vencedores,null);
  assert.match(r.headers.get("cache-control")||"",/max-age=60/);
  assert.equal((await fetch(base+"/launcher/vencedores.json",{method:"POST"})).status,405);
});

test("campeonato terminado: campeão, pódio e jogadores; modo teste e cancelado não entram",async()=>{
  const s=signIn("2222222222222227701","Org Vencedores");
  const id=await campeonato(s,"Copa dos Campeões");
  // Com 3 times não aparece (mínimo de 4 para campeonato de jogador; rodada 19 Dez 2026).
  const pouco=await campeonato(signIn("2222222222222227709","Org Pouco"),"Copa de Três");
  await terminar(signIn("2222222222222227709","Org Pouco"),pouco,["Um","Dois","Tres"]);
  assert.equal((await ler()).j.vencedores,null,"3 times: não vira último campeão");
  await terminar(s,id,["Alfa <b>","Bravo","Charlie","Delta"]);
  let {j}=await ler();
  const v=j.vencedores;
  assert.equal(v.id,id);assert.equal(v.titulo,"Copa dos Campeões");assert.equal(v.link,"/torneio/"+id);
  assert.equal(v.campeao.time,"Alfa <b>","o JSON leva o texto puro; quem mostra escapa");
  assert.deepEqual(v.podio.map(x=>x.time),["Alfa <b>","Bravo","Charlie"],"pódio = 3 primeiros");
  assert.ok(v.campeao.jogadores.length>=1);assert.equal(v.campeao.jogadores[0].nome,"Cap Alfa <b>");
  assert.match(v.data,/^\d{1,2} (Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov|Dez)$/);
  assert.equal(v.mvp,null,"sem abates por jogador: nada de MVP inventado");
  assert.doesNotMatch(JSON.stringify(j),/\d{17,20}/,"nenhum id do Discord sai");
  // Um campeonato em modo teste que termina depois não toma o lugar.
  const s2=signIn("2222222222222227702","Org Teste");
  const id2=await campeonato(s2,"Copa de Teste");
  store.setTestMode(id2,true,s2.id);
  await terminar(s2,id2,["Delta"]);
  ({j}=await ler());
  assert.equal(j.vencedores.id,id,"modo teste não aparece");
  // Com abates por jogador, o MVP é quem mais matou.
  const p=store.row("SELECT p.id FROM players p JOIN registrations r ON r.id=p.registration_id WHERE r.tournament_id=? AND r.team_name=?",id,"Bravo");
  const m=store.row("SELECT id FROM matches WHERE tournament_id=? AND registration_id=(SELECT registration_id FROM players WHERE id=?)",id,p.id);
  store.run("INSERT INTO player_match_stats(match_id,player_id,kills,deaths) VALUES(?,?,?,?)",m.id,p.id,9,1);
  store.archiveTournament(id);
  ({j}=await ler());
  assert.equal(j.vencedores.mvp.nome,"Cap Bravo");assert.equal(j.vencedores.mvp.kills,9);assert.equal(j.vencedores.mvp.time,"Bravo");
});

test("só campeonato real vira banner: do site com 2 times não entra; foto só do perfil do jogador",async()=>{
  // Campeonato do site (não é de jogador) com 2 times, mais novo que o último: não toma o lugar (dono, 19 Dez 2026).
  const antes=(await ler()).j.vencedores;
  const t=999001;
  store.run("INSERT INTO tournament_archive(tournament_id,game_id,title,starts_at,finished_at,total_teams,champion_team) VALUES(?,?,?,?,?,?,?)",
    t,"valorant","Copa de Dois","2099-01-01T00:00:00Z","2099-01-02T00:00:00Z",2,"Dupla");
  const {j}=await ler();
  assert.notEqual(j.vencedores&&j.vencedores.id,Number(t),"2 times: continua o banner anterior");
  assert.equal(j.vencedores&&j.vencedores.id,antes&&antes.id,"fica o último campeão de verdade");
  // Jogador sem foto de perfil: sem foto (nada de avatar do Discord ampliado).
  assert.ok(antes.campeao.jogadores.every(p=>p.foto===null||String(p.foto).startsWith("/launcher/foto/")),"só foto do perfil");
});

test("apagar o campeonato depois de começar fecha os times e as inscrições, e ele não vira vencedor",async()=>{
  const s=signIn("2222222222222227703","Org Apaga");
  const id=await campeonato(s,"Copa Apagada");
  const a=time(id,"Eco"),b=time(id,"Fox");
  const room=store.run("INSERT INTO squad_rooms(tournament_id,captain_id,name,code,status) VALUES(?,?,?,?,?)",id,s.id,"Eco","APAGA001","confirmed").lastInsertRowid;
  await acao(s,{acao:"camp-lancar",id:String(id),aba:"pontuacao",round:"1",q:"1",["pos_"+a.id]:"1",["pos_"+b.id]:"2"});
  assert.equal(store.tournament(id).status,"closed","começou");
  const r=await acao(s,{acao:"camp-apagar",id:String(id),aba:"resumo",confirma:"APAGAR"});
  assert.match(new URL(r.headers.get("location"),"http://x").searchParams.get("ok")||"",/apagado/);
  assert.equal(store.tournament(id).status,"cancelled");
  assert.deepEqual(store.all("SELECT DISTINCT status FROM registrations WHERE tournament_id=?",id).map(x=>x.status),["cancelled"]);
  assert.equal(store.row("SELECT status FROM squad_rooms WHERE id=?",room).status,"cancelled");
  const {j}=await ler();
  assert.notEqual(j.vencedores&&j.vencedores.id,id);
});

test("foto do jogador em JPG para o launcher: só foto de perfil, nada de caminho estranho",async()=>{
  const id="2222222222222227799",nome=id+"-"+"b".repeat(32);
  const dir=path.join(path.dirname(process.env.DB_PATH),"uploads","jogadores");fs.mkdirSync(dir,{recursive:true});
  fs.copyFileSync(path.join(__dirname,"..","web","images","heroi-free-fire.webp"),path.join(dir,nome+".webp"));
  let r=await fetch(base+"/launcher/foto/"+nome+".jpg");
  assert.equal(r.status,404,"arquivo solto, sem perfil: não serve");
  signIn(id,"Foto");store.run("INSERT INTO player_profiles(discord_id,game_id,nickname,photo_url) VALUES(?,?,?,?)",id,"free-fire","Foto","/uploads/jogadores/"+nome+".webp");
  r=await fetch(base+"/launcher/foto/"+nome+".jpg");
  assert.equal(r.status,200);assert.equal(r.headers.get("content-type"),"image/jpeg");
  const buf=Buffer.from(await r.arrayBuffer());assert.equal(buf[0],0xff);assert.equal(buf[1],0xd8,"é JPG de verdade");
  for(const ruim of ["/launcher/foto/..%2f..%2fv.sqlite","/launcher/foto/"+nome+".webp","/launcher/foto/1-"+"b".repeat(32)+".jpg"])
    assert.equal((await fetch(base+ruim)).status,404,ruim);
});
