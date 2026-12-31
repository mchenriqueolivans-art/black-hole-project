"use strict";
// Avisos do launcher (dono, 30 Dez 2026): fila encontrada e quem venceu a diária.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-av-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store"),community=require("../src/community"),di=require("../src/diario"),pv=require("../src/partida-valendo"),av=require("../src/avisos-launcher");
const J="el-rush";let n=0;
const user=()=>{const id=String(960000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"av"+n,global_name:"Aviso "+n});return id;};
const as=(dia,h,m=0)=>{di.relogio.agora=()=>Date.UTC(2027,0,dia,h+3,m);av._test.guardado.clear();};
const VALOR="5";
let g=0;const time=nome=>{const r=[user(),user(),user(),user()],id=community.createGuild(r[0],"Casa "+(++g),"C"+g,"",J).guild.id;
  for(const u of r.slice(1))store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",id,u);
  di.criarSquad(r[0],{gameId:J,nome});r.slice(1).forEach(u=>di.puxar(r[0],u));return r;};
const lanca=(p,t)=>di.lancarVencedor("m",p.id,di.inscritos(p.id).find(i=>i.squad_id===di.squadDe(t[0]).id).id);

test("fila encontrada: avisa os dois lados; quem já pagou, só no primeiro minuto; na busca pergunta mais rápido",()=>{
  as(1,12);const [a,b,c]=[user(),user(),user()];
  for(const u of [a])store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,5000,'approved',CURRENT_TIMESTAMP)",u);
  const busca=u=>pv.montarSquad(u,{gameId:J,porTime:1,valor:VALOR});
  assert.deepEqual(av.para(a,J),{avisos:[],em:30});busca(a);assert.deepEqual(av.para(a,J),{avisos:[],em:5});busca(b);
  for(const u of [a,b]){const x=av.para(u,J).avisos;assert.equal(x.length,1);assert.equal(x[0].tipo,"fila");assert.match(x[0].texto,u===a?/já está paga/:/por jogador\. Você tem 5 minutos/);assert.equal(x[0].url,"/jogo/el-rush/valendo");}
  assert.equal(av.para(a,J).avisos[0].id,av.para(b,"valorant").avisos[0].id,"a fila avisa em qualquer jogo escolhido");
  assert.deepEqual(av.para(c,J).avisos,[]);const p=pv.ativaDe(a);store.run("UPDATE pv_partidas SET criado_em=datetime('now','-2 minutes') WHERE id=?",p.id);assert.deepEqual(av.para(a,J).avisos,[]);assert.equal(av.para(b,J).avisos.length,1);
  store.run("UPDATE pv_partidas SET prazo_pagar=datetime('now','-1 minutes') WHERE id=?",p.id);assert.deepEqual(av.para(b,J).avisos,[]);
});
test("diária: avisa todo mundo só quando o dia acaba, uma vez por resultado, e some no dia seguinte",()=>{
  as(5,12);di.definirDias("m",J,["2027-01-05","2027-01-06"]);const a=time("Os Crias"),b=time("Nova Era"),x=user(),ler=(j=J)=>av.para(x,j).avisos;
  const roda=(dia,ordem)=>{as(dia,12);const ps=di.partidasDoDia(J);for(const t of [a,b])di.inscrever(t[0],ps.slice(0,ordem.length).map(p=>p.id));ordem.forEach((t,i)=>{as(dia,Number(di.HORAS[i].slice(0,2)),30);lanca(ps[i],t);});return ps;};
  const ps=roda(5,[a,a,b]);assert.deepEqual(ler(),[],"ainda tem horário hoje");
  as(5,22,1);const [v]=ler();assert.equal(v.titulo,"Os Crias");assert.match(v.texto,/^Venceu a diária de hoje com 2 vitórias e ganhou R\$\s40\.$/);assert.equal(v.botao,"VER");assert.equal(v.url,"/jogo/el-rush/diario?ver=final&dia=1");assert.match(v.logo,/^\/conta\/avisos-logo\/\d+\.png$/);
  assert.deepEqual(ler("valorant"),[]);assert.deepEqual(ler("__proto__"),[]);
  di.corrigir("m",ps[0].id);as(5,22,2);assert.deepEqual(ler(),[],"corrigindo: espera o resultado novo");lanca(ps[0],b);as(5,22,3);
  assert.equal(ler()[0].titulo,"Nova Era");assert.notEqual(ler()[0].id,v.id,"resultado corrigido avisa de novo");
  as(6,5);assert.deepEqual(ler(),[]);roda(6,[a,a]);as(6,23);
  const [t]=ler();assert.match(t.titulo,/^(Os Crias|Nova Era)/);assert.match(t.texto,/a diária com 3 vitórias e ganhou R\$\s60/,"no último dia vale a soma");assert.equal(t.url,"/jogo/el-rush/diario?ver=final");
});
test("logo da guilda vencedora sai em PNG, mesmo sem imagem enviada; guilda que não existe não quebra",async()=>{
  const [l]=time("Com sigla"),id=store.row("SELECT guild_id g FROM esports_guild_members WHERE discord_id=?",l).g;
  const png=await av.logo(id);assert.equal(png.subarray(1,4).toString(),"PNG");assert.equal(await av.logo(id),png,"fica guardada");assert.equal(await av.logo(999999),null);
});
