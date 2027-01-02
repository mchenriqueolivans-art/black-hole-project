"use strict";
// Diário do El Rush (dono, 30 Dez 2026): o líder puxa a guilda sem aceite, seis horários grátis, sala 10 min antes, mediador lança o vencedor.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-di-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store"),community=require("../src/community"),referrals=require("../src/referrals"),di=require("../src/diario");
const view=require("../web/components/diario"),rota=require("../src/routes/diario");

const J="el-rush";let n=0,dia=10;
const user=()=>{const id=String(970000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"di"+n,global_name:"Rush "+n});return id;};
const as=(h,m=0,d=dia)=>{di.relogio.agora=()=>Date.UTC(2027,0,d,h+3,m);};
// Guilda do El Rush criada pelo caminho do site; os outros entram direto na tabela.
let gg=0;const guilda=(lider,gente)=>{const id=require("../src/community").createGuild(lider,"Guilda "+(++gg),"G"+gg,"",J).guild.id;
  for(const u of gente)store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'member')",id,u);return id;};
const time=(nome="Time "+n)=>{const r=[user(),user(),user(),user()];guilda(r[0],r.slice(1));di.criarSquad(r[0],{gameId:J,nome});r.slice(1).forEach(u=>di.puxar(r[0],u));return r;};
const ps=()=>di.partidasDoDia(J);
const bal=id=>referrals.balance(id);
const sess=id=>({userId:id,isAdmin:id===CHEFE,csrf:"c".repeat(64),username:"x"});
// O mediador marca os dias: aqui, k dias seguidos a partir de hoje.
const data=(i=0)=>new Date(Date.UTC(2027,0,dia+i)).toISOString().slice(0,10);
const marca=(k=1)=>di.definirDias("m",J,Array.from({length:k},(_,i)=>data(i)));
test.beforeEach(()=>{dia++;as(12);marca();});

test("seis horários por dia, sem repetir, e o dia só vira às 4h",()=>{
  assert.deepEqual(ps().map(p=>di.HORAS[p.numero-1]),["16:00","17:00","19:00","20:00","21:00","22:00"]);
  assert.equal(ps().length,6);const id=ps()[0].id;
  as(26);assert.equal(ps()[0].id,id,"às 2h ainda é o mesmo dia");
  as(28);assert.notEqual(ps()[0].id,id);
});
test("o líder puxa da guilda sem ninguém aceitar; só da guilda dele, até 4, e só ele manda",()=>{
  const l=user(),g=[user(),user(),user(),user()],fora=user();guilda(l,g);
  assert.throws(()=>di.puxar(l,g[0]),/Monte o seu time/);
  di.criarSquad(l,{gameId:J,nome:"Void Arena"});
  assert.throws(()=>di.puxar(l,fora),/da sua guilda/);
  di.puxar(l,g[0]);assert.equal(di.squadDe(g[0]).nome,"Void Arena","entrou na hora");
  assert.throws(()=>di.puxar(g[0],g[1]),/Só o líder/);assert.throws(()=>di.remover(g[0],l),/Só o líder/);assert.throws(()=>di.renomear(g[0],"Meu"),/Só o líder/);
  di.puxar(l,g[1]);di.puxar(l,g[2]);assert.throws(()=>di.puxar(l,g[3]),/completo/);
  di.remover(l,g[1]);assert.equal(di.squadDe(g[1]),null);di.puxar(l,g[3]);
  di.renomear(l,"Nova Era");assert.equal(di.squadDe(g[0]).nome,"Nova Era");
  assert.throws(()=>di.remover(l,l),/Escolha/);assert.throws(()=>di.renomear(l,"x"),/2 a 20/);assert.throws(()=>di.criarSquad(l,{gameId:"valorant",nome:"Time"}),/não existe/);
  di.sairSquad(l);assert.equal(di.squadDe(g[0]),null,"líder saindo desfaz o time");
  const so=user();di.criarSquad(so,{gameId:J,nome:"Sem guilda"});assert.deepEqual(di.daGuilda(so),{guilda:"",pessoas:[]});
});
test("time parado não prende ninguém; time com partida marcada prende",()=>{
  const l=user(),m=user(),g=[user(),user(),user(),user()];guilda(l,[m,...g]);
  di.criarSquad(m,{gameId:J,nome:"Primeiro"});di.puxar(m,g[0]);di.criarSquad(l,{gameId:J,nome:"Segundo"});
  assert.throws(()=>di.puxar(l,m),/outro time/,"não tira o líder de um time com gente");
  di.puxar(l,g[0]);assert.equal(di.squadDe(g[0]).nome,"Segundo");
  g.slice(1).forEach(x=>di.puxar(m,x));di.inscrever(m,ps()[0].id);
  assert.throws(()=>di.puxar(l,g[1]),/outro time/);
  as(20);assert.doesNotThrow(()=>di.puxar(l,g[1]),"a partida passou");
});
test("inscrição: um, vários ou todos; repetir não duplica; precisa de 4; é grátis",()=>{
  const [a]=time(),p=ps();
  assert.deepEqual(di.inscrever(a,[p[0].id]).dentro,["16:00"]);
  assert.equal(di.inscrever(a,p.map(x=>x.id)).dentro.length,5);
  assert.deepEqual(di.inscrever(a,p.map(x=>x.id)),{dentro:[],fora:[]});
  assert.equal(di.inscritos(p[0].id).length,1);assert.equal(bal(a).available,0);
  di.desinscrever(a,p[1].id);assert.equal(di.inscritos(p[1].id).length,0);
  const c=user(),amigo=user();guilda(c,[amigo]);di.criarSquad(c,{gameId:J,nome:"Falta gente"});
  assert.throws(()=>di.inscrever(c,p[0].id),/Faltam 3/);di.puxar(c,amigo);assert.throws(()=>di.inscrever(amigo,p[0].id),/Só o líder/);assert.throws(()=>di.inscrever(a,[]),/pelo menos um/);
});
test("cabem 12 squads; horário que começou não aceita; de outro dia também não",()=>{
  const p=ps()[0];for(let i=0;i<12;i++)di.inscrever(time()[0],p.id);
  const [x]=time();assert.throws(()=>di.inscrever(x,p.id),/lotado/);
  assert.deepEqual(di.inscrever(x,[p.id,ps()[1].id]),{dentro:["17:00"],fora:["16:00: lotado"]});
  as(17);assert.throws(()=>di.inscrever(time()[0],ps()[1].id),/já começou/);
  dia++;as(12);assert.throws(()=>di.inscrever(x,p.id),/não encontrado/);
});
test("quem sai tira o time só das partidas cuja sala não abriu; ninguém joga por dois times",()=>{
  const [a,b]=time(),p=ps();di.inscrever(a,[p[0].id,p[1].id]);
  as(15,55);assert.throws(()=>di.desinscrever(a,p[0].id),/já abriu/);
  di.sairSquad(b);
  assert.equal(di.inscritos(p[0].id).length,1);assert.equal(di.inscritos(p[1].id).length,0);
  const novos=[user(),user(),user()];guilda(b,novos);di.criarSquad(b,{gameId:J,nome:"Novo"});novos.forEach(x=>di.puxar(b,x));
  assert.throws(()=>di.inscrever(b,p[0].id),/outro time/);
});
test("sala: ID e senha só para inscrito e só com a sala aberta",()=>{
  const [a,a2]=time("Dentro"),[x]=time("Fora"),p=ps()[0];di.inscrever(a,p.id);di.definirSala("med",p.id,"48392017","7431");
  const html=id=>view.diarioPage(sess(id),di.ver(id,J));
  assert.equal(di.ver(a,J).tela,"");assert.ok(!html(a).includes("48392017"));
  assert.throws(()=>di.entramosNaSala(a,p.id),/não está aberta/);
  as(15,50);
  assert.equal(di.ver(a,J).tela,"sala");assert.ok(html(a).includes("48392017"));
  assert.equal(di.ver(x,J).tela,"");assert.ok(!html(x).includes("48392017"));
  assert.throws(()=>di.entramosNaSala(x,p.id),/não está nessa/);
  assert.throws(()=>di.entramosNaSala(a2,p.id),/Só o líder/);di.entramosNaSala(a,p.id);assert.equal(di.ver(a2,J).partida.naSala,true,"o líder confirma por todos");
  as(16,1);assert.equal(di.ver(a,J).tela,"valendo");assert.ok(!html(a).includes("48392017"));
});
test("mediador lança: R$ 20 divididos em 4, uma vez só, sacável; quem perdeu vê o campeão",()=>{
  const t=time("Alcateia"),[p2]=time("Nexus"),p=ps()[0];di.inscrever(t[0],p.id);di.inscrever(p2,p.id);
  const i=di.inscritos(p.id)[0].id;
  assert.throws(()=>di.lancarVencedor("med",p.id,i),/não começou/);
  as(16,20);assert.throws(()=>di.lancarVencedor("med",p.id,999999),/Escolha um squad/);
  di.lancarVencedor("med",p.id,i);
  for(const u of t){assert.equal(bal(u).available,500);assert.equal(bal(u).withdrawable,500);}
  assert.equal(bal(p2).available,0);
  assert.throws(()=>di.lancarVencedor("med",p.id,i),/já foi lançado/);assert.throws(()=>di.cancelar("med",p.id),/encerrada/);
  assert.equal(di.ver(t[1],J).partida.venceu,true);
  const v=di.ver(p2,J);assert.equal(v.partida.venceu,false);assert.match(view.diarioPage(sess(p2),v),/Alcateia/);
  di.viu(p2,p.id);assert.equal(di.ver(p2,J).tela,"");assert.equal(di.ver(t[0],J).tela,"resultado");
});
test("a próxima sala tem prioridade sobre a partida sem resultado; cancelada não prende ninguém",()=>{
  const [a]=time(),p=ps();di.inscrever(a,[p[0].id,p[1].id]);
  as(16,51);let v=di.ver(a,J);assert.equal(v.tela,"sala");assert.equal(v.partida.numero,2);
  as(17,5);assert.equal(di.ver(a,J).partida.numero,2);di.cancelar("med",p[1].id);assert.equal(di.ver(a,J).partida.numero,1);
  as(19,30);assert.equal(di.ver(a,J).tela,"","3 horas sem resultado: solta a tela");
});
test("acabou a partida: volta para a sala da próxima, travada até abrir; sem próxima, solta",()=>{
  const [a,a2]=time("Volta"),p=ps(),html=()=>view.diarioPage(sess(a),di.ver(a,J));di.inscrever(a,[p[0].id,p[1].id]);di.definirSala("m",p[1].id,"55667788","9911");
  assert.equal(di.ver(a,J).tela,"","antes da primeira partida não muda nada");
  store.run("INSERT INTO player_profiles(discord_id,game_id,nickname,ingame_id) VALUES(?,?,?,?)",a,J,"Voltz<b>","VTZ#BR1");
  as(16,5);assert.match(html(),/Voltz&lt;b&gt;[\s\S]*ID VTZ#BR1/,"o card do Perfil competitivo aparece");assert.match(html(),/diario-p4\.webp/,"sem foto no perfil: arte padrão do jogo");
  assert.match(html(),/Próxima partida em[\s\S]*A sala abre às 16:50/);assert.match(html(),/Sem classificação[\s\S]*Falta 1 partida/);
  di.lancarVencedor("m",p[0].id,di.inscritos(p[0].id)[0].id);assert.equal(di.ver(a,J).tela,"resultado");assert.match(html(),/data-di-auto/);
  {const r=di.ver(a,J),antes=di.versao(r);for(const j of r.partida.jogadores)j.online=!j.online;assert.equal(di.versao(r),antes,"online/offline não recarrega a tela");}
  di.viu(a,p[0].id);const v=di.ver(a,J);assert.equal(v.tela,"sala");assert.equal(v.partida.numero,2);assert.equal(v.partida.aberta,false);
  assert.match(html(),/Próxima sala/);assert.ok(!html().includes("55667788"),"ID só quando a sala abre");assert.throws(()=>di.entramosNaSala(a,p[1].id),/não está aberta/);
  as(16,50);assert.match(html(),/A sala abriu[\s\S]*55667788/);di.entramosNaSala(a,p[1].id);
  as(17,5);di.lancarVencedor("m",p[1].id,di.inscritos(p[1].id)[0].id);di.viu(a,p[1].id);assert.equal(di.ver(a,J).tela,"");assert.equal(di.ver(a2,J).tela,"resultado");
});
test("telas: nome perigoso sai escapado, sem estilo na página (CSP) e sem faixa de horários",()=>{
  const t=time("<b>&\"x"),p=ps(),g=user(),gx=user();guilda(g,[gx]);
  const todas=[];const tira=q=>todas.push(view.diarioPage(sess(t[0]),di.ver(t[0],J),q));
  tira();tira({ver:"horarios",erro:"<script>"});di.inscrever(t[0],p[0].id);tira({ver:"horarios"});
  todas.push(view.diarioPage(sess("1"),di.ver(user(),J),{ver:"horarios"}));assert.match(todas.at(-1),/Criar time/,"sem time, a tela de espera vem antes");
  di.criarSquad(g,{gameId:J,nome:"Dois"});todas.push(view.diarioPage(sess(g),di.ver(g,J),{ver:"time",puxar:true}));assert.match(todas.at(-1),/entra na hora[\s\S]*Puxar<\/button>/);tira({ver:"time"});assert.match(todas.at(-1),/class="xis"/);assert.match(todas.at(-1),/Confirmar time/);
  assert.ok(!view.diarioPage(sess(t[1]),di.ver(t[1],J),{ver:"time"}).includes('class="xis"'),"só o líder tem o X");
  as(15,55);tira();di.definirSala("m",p[0].id,"<i>1","2");tira();as(16,5);tira();di.lancarVencedor("m",p[0].id,di.inscritos(p[0].id)[0].id);tira();
  for(const x of todas){assert.ok(!/<b>&"x|<script>[^<]|<i>1/.test(x));assert.ok(!/ style="/.test(x));assert.ok(!/undefined|NaN|\[object/.test(x));}
  assert.match(todas.at(-1),/Vitória/);assert.ok(!todas.slice(-3).some(x=>x.includes("Horários de hoje")));
});
test("rotas: formulário inteiro, erro vira aviso e a versão muda quando a tela muda",()=>{
  const c=user(),g=[user(),user(),user()];guilda(c,g);let loc="";const post=(p,o,me=c)=>{const f=new URLSearchParams();for(const [k,v] of Object.entries(o))[].concat(v).forEach(x=>f.append(k,x));assert.equal(rota.post({},p,f,sess(me),{redirect:(_,l)=>{loc=l;}}),true);return decodeURIComponent(loc.replace(/\+/g," "));};
  const est=()=>{let j;rota.get({setHeader(){}},"/jogo/el-rush/diario/estado",new URL("https://x/"),sess(c),{json:(_,__,x)=>{j=x;}});return j;};
  assert.match(post("/diario/squad",{jogo:J,nome:"Los Crias"}),/ver=time.*puxar=1/,"criou o time: a lista da guilda abre sozinha");const v0=est().v;assert.equal(est().v,v0,"parada, não muda");
  assert.match(post("/diario/squad/puxar",{jogo:J,alvo:g[0]}),/puxar=1/,"falta gente: a lista fica aberta");post("/diario/squad/puxar",{jogo:J,alvo:g[1]});assert.ok(!post("/diario/squad/puxar",{jogo:J,alvo:g[2]}).includes("puxar=1"));
  assert.match(post("/diario/squad/puxar",{jogo:J,alvo:user()}),/erro=O time|erro=Só dá/);
  assert.notEqual(est().v,v0);
  assert.match(post("/diario/inscrever",{jogo:J,id:ps().map(p=>p.id)}),/16:00.*22:00/);
  assert.match(post("/diario/inscrever",{jogo:J}),/erro=Marque/);
  assert.match(post("/diario/sair",{jogo:"https://mal.com",id:ps()[0].id}),/^\/jogo\/el-rush\/diario/);
  as(16,51);assert.equal(est().tela,"sala");
  assert.ok(rota.isPath("/diario/visto"));assert.ok(!rota.isPath("/diario/vencedor"),"o jogador não lança resultado");
});

// Uma chave a mais no diario.css derruba em silêncio todas as regras que vêm depois dela.
test("as chaves do diario.css abrem e fecham certo",()=>{
  let d=0;for(const ch of fs.readFileSync(path.join(__dirname,"../web/diario.css"),"utf8").replace(/\/\*[\s\S]*?\*\//g,"")){d+=ch==="{"?1:ch==="}"?-1:0;assert.ok(d>=0,"chave fechada a mais");}
  assert.equal(d,0);
});

/* ---- Resultado Final e guilda na vitória (dono, 30 Dez 2026) ---- */
const html=(id,q)=>view.diarioPage(sess(id),di.ver(id,J),q);
const lanca=(p,...l)=>{const i=x=>x&&di.inscritos(p.id).find(y=>y.squad_id===di.squadDe(x[0]).id).id;di.lancarVencedor("m",p.id,i(l[0]),{segundo:i(l[1]),terceiro:i(l[2])});};
const limpa=()=>{as(12);store.run("PRAGMA foreign_keys=OFF");for(const t of ["di_premios","di_jogadores","di_inscricoes","di_partidas","di_dias"])store.run("DELETE FROM "+t);store.run("PRAGMA foreign_keys=ON");marca();};
test("vitória mostra o time, o nome e a logo da guilda; sem logo, a tag",()=>{
  limpa();const a=time("Alcateia"),p=ps()[0];di.inscrever(a[0],p.id);as(16,20);lanca(p,a);
  const g=community.guildsFor(a[0])[0];let x=html(a[1]);
  assert.match(x,/aria-label="Vitória"/);assert.match(x,/Alcateia/);assert.ok(x.includes("<span>"+g.name+"</span>"),"o nome já diz Guilda: não repete");assert.ok(x.includes(">"+g.tag+"</span>"));assert.ok(!/ style="/.test(x));
  const logo=`/uploads/guildas/${g.id}-${"a".repeat(32)}.webp`;store.run("UPDATE esports_guilds SET logo_url=? WHERE id=?",logo,g.id);assert.ok(html(a[1]).includes(logo));
  store.run("UPDATE esports_guilds SET logo_url='https://mal.com/x.png' WHERE id=?",g.id);assert.ok(!html(a[1]).includes("mal.com"),"logo de fora não aparece");
});
test("resultado final: só quando acabam as salas do dia, na ordem certa, e soma os 2 dias",()=>{
  limpa();marca(2);const [a,b,c]=[time("Aguia"),time("Bravo"),time("Corvo")],tudo=()=>{for(const t of [a,b,c])di.inscrever(t[0],ps().map(p=>p.id));for(const t of [a,b,c])for(const p of ps())store.run("UPDATE di_inscricoes SET na_sala_em='x' WHERE partida_id=? AND squad_id=?",p.id,di.squadDe(t[0]).id);};
  const joga=ordem=>{tudo();const l=ps();ordem.forEach((o,n)=>{as(Number(di.HORAS[n].slice(0,2)),30);lanca(l[n],...o);for(const t of [a,b,c])di.viu(t[0],l[n].id);if(n<5)assert.notEqual(di.ver(a[0],J).tela,"final","ainda tem sala hoje");});};
  joga([[a,b,c],[a,b,c],[b,a,c],[b,c,a],[c,b,a],[c,b,a]]);
  let v=di.ver(a[0],J);assert.equal(v.tela,"final");assert.equal(v.final.total,null);
  const d1=v.final.dias[0];
  // Todos com 2 vitórias: Bravo tem quatro 2º lugares; Aguia e Corvo têm um cada, e Corvo tem um 3º a mais.
  assert.deepEqual(d1.times.map(t=>[t.pos,t.nome,t.v,t.s,t.t]),[[1,"Bravo",2,4,0],[2,"Corvo",2,1,3],[2,"Aguia",2,1,3]].sort((x,y)=>x[0]-y[0]||x[1].localeCompare(y[1])));
  assert.equal(d1.pago,12000);assert.deepEqual(d1.times[0].casas,[2,2,1,1,2,2]);assert.equal(d1.craques.length,4);
  let x=html(a[0]);assert.match(x,/Resultado final[\s\S]*Dia 1 de 2/);assert.match(x,/Campeão do dia/);assert.match(x,/R\$\s120/);assert.match(x,/Seu time/);
  assert.match(html(a[0],{ver:"modos"}),/ver=final/);html(a[0],{ver:"horarios"});
  // Segundo dia
  dia++;as(12);assert.equal(di.ver(a[0],J).tela,"","dia novo volta ao normal");assert.match(html(a[0],{ver:"final"}),/Dia 1 de 2/,"o de ontem continua acessível");
  joga(Array(6).fill([a,b,c]));v=di.ver(a[0],J);
  assert.equal(v.final.dias.length,2);assert.equal(v.final.total.pago,24000,"2 dias, R$ 240");assert.deepEqual([v.final.total.times[0].nome,v.final.total.times[0].v,v.final.total.times[0].casas.length],["Aguia",8,12]);
  x=html(a[0]);assert.match(x,/Campeão do Diário/);assert.match(x,/R\$\s240/);assert.match(html(a[0],{ver:"final",dia:"1"}),/Dia 1 de 2/);assert.match(html(a[0],{ver:"final",dia:"<x>"}),/Campeão do Diário/);
  assert.ok(!/ style="|undefined|NaN|\[object/.test(x));
  // Terceiro dia começa outra edição
  dia++;as(12);marca();joga(Array(6).fill([c,b,a]));v=di.ver(a[0],J);assert.equal(v.final.dias.length,1);assert.equal(v.final.dias[0].times[0].nome,"Corvo");
});
test("resultado final: empate divide o 1º, falta não conta como jogo e partida sem resultado segura a tela",()=>{
  limpa();const [a,b,c]=[time("Alfa"),time("Beta"),time("<i>Gama")],l=ps();assert.match(html(a[0],{ver:"final"}),/class="vid ent"/,"sem partida, não há resultado final");
  di.inscrever(a[0],[l[0].id,l[1].id]);di.inscrever(b[0],[l[0].id,l[1].id]);di.inscrever(c[0],l[1].id);
  as(16,30);lanca(l[0],a);as(17,30);lanca(l[1],b);for(const u of [a[0],b[0],c[0]])for(const p of l)di.viu(u,p.id);
  assert.equal(di.ver(a[0],J).tela,"");as(22,1);const v=di.ver(a[0],J);assert.equal(v.tela,"final","horário sem time inscrito não segura");
  assert.deepEqual(v.final.dias[0].times.map(t=>[t.pos,t.jogos]),[[1,1],[1,1],[3,0]]);assert.equal(v.final.dias[0].campeoes,2);
  const x=html(a[0]);assert.match(x,/Empate na liderança/);assert.ok(!x.includes("<i>Gama"));
  limpa();as(12);di.inscrever(a[0],ps().map(p=>p.id));const p=ps();as(16,20);lanca(p[0],a);di.viu(a[0],p[0].id);as(22,30);assert.notEqual(di.ver(a[0],J).tela,"final");
});

/* ---- Painel do mediador (dono, 30 Dez 2026): dias, sala, resultado, correção e quem pode ---- */
const CHEFE="1005627760485597236";
const medPost=(p,o,me)=>{let loc="";const f=new URLSearchParams();for(const [k,v] of Object.entries(o))[].concat(v).forEach(x=>f.append(k,x));assert.equal(rota.post({},"/mediador/"+p,f,sess(me),{redirect:(_,l)=>{loc=l;}}),true);return decodeURIComponent(loc.replace(/\+/g," "));};
const medPag=(me,q="")=>{let r={};rota.get({setHeader(){}},"/jogo/el-rush/mediador",new URL("https://x/"+q),sess(me),{send:(_,c,x)=>{r={c,x};},errorPage:(_,c,x)=>{r={c,x};}});return r;};
const conta=id=>{community.syncDiscordProfile({id,username:"chefe",global_name:"Chefe"});return id;};
test("dias: sem dia marcado o Diário não abre; dá para se inscrever em qualquer dia marcado",()=>{
  limpa();store.run("DELETE FROM di_dias");const [a]=time("Espera"),h=q=>view.diarioPage(sess(a),di.ver(a,J),q);
  assert.equal(di.ver(a,J).dia,null);assert.throws(()=>di.inscrever(a,ps()[0].id),/não encontrado/);
  assert.match(h({ver:"modos"}),/ainda vão ser marcados[\s\S]*Em breve/);assert.match(h({ver:"horarios"}),/class="vid ent"/);
  const fechada=h({ver:"time"});assert.match(fechada,/class="vid ent"/,"montar time também fica fechado");assert.equal(fechada.match(/<\/svg>Em breve/g).length,3,"Solo, Duo e Squad");assert.ok(!fechada.includes('class="ent-b"'));
  {const novo=user();let loc="";const f=new URLSearchParams({jogo:J,nome:"Cedo"});rota.post({},"/diario/squad",f,sess(novo),{redirect:(_,l)=>{loc=l;}});assert.match(decodeURIComponent(loc.replace(/\+/g," ")),/erro=O Diário abre quando o mediador/);assert.equal(di.squadDe(novo),null);}
  const vf=di.versao(di.ver(a,J));
  assert.deepEqual(di.definirDias("m",J,[data(3),data(4)]),[data(3),data(4)]);
  assert.notEqual(di.versao(di.ver(a,J)),vf,"marcou a data: a tela aberta percebe");assert.match(h({ver:"modos"}),/class="ent-b"[^>]*ver=horarios/);assert.match(h({ver:"horarios"}),/di-insc/);const v=di.ver(a,J);assert.equal(v.dia,data(3));assert.equal(v.proxima,di.inicioDe(data(3),1));
  const p4=di.partidasDoDia(J,data(4))[0];di.inscrever(a,p4.id);assert.match(h({ver:"horarios",dia:data(4)}),new RegExp('aria-current="page">[^<]*'+data(4).slice(8)+"/"));
  assert.equal(di.ver(a,J).tela,"");assert.ok(!/undefined|NaN|\[object/.test(h({ver:"horarios"})+h({ver:"modos"})));
  di.definirDias("m",J,[data(3)]);assert.equal(di.inscritos(p4.id).length,0,"dia desmarcado solta as inscrições");
});
test("dias: valida data, limite de 7, passado e dia que já rodou fica preso",()=>{
  limpa();const [a]=time("Preso"),p=ps()[0];
  for(const d of ["2027-02-31","ontem","<x>"])assert.throws(()=>di.definirDias("m",J,[d]),/inválido/);
  assert.throws(()=>di.definirDias("m",J,[data(-1)]),/hoje até/);assert.throws(()=>di.definirDias("m",J,[data(90)]),/hoje até/);
  assert.throws(()=>di.definirDias("m",J,Array.from({length:8},(_,i)=>data(i))),/máximo 7/);
  di.inscrever(a,p.id);as(15,55);assert.deepEqual(di.definirDias("m",J,[data(1)]),[data(0),data(1)],"sala aberta com time: hoje não sai");assert.equal(di.inscritos(p.id).length,1);
});
test("mediador: só quem o dono escolhe entra, e não mexe na partida que joga",()=>{
  limpa();conta(CHEFE);const [a]=time("Joga"),x=user(),p=ps()[0];di.inscrever(a,p.id);
  assert.equal(medPag(x).c,403);assert.match(medPost("dias",{jogo:J,dia:data(1)},x),/erro=Só o mediador/);assert.throws(()=>di.porMediador(x,x),/Só o dono/);
  assert.ok(!view.diarioPage(sess(x),di.ver(x,J),{}).includes("/mediador"),"quem não media não vê o atalho");
  di.porMediador(CHEFE,a);di.porMediador(CHEFE,x);assert.ok(view.diarioPage(sess(x),di.ver(x,J),{}).includes('href="/jogo/el-rush/mediador"'),"quem media tem o atalho na entrada do Diário, também no launcher");assert.throws(()=>di.porMediador(CHEFE,"ninguem"),/Conta não encontrada/);
  assert.equal(medPag(a).c,200);assert.match(medPag(a).x,/Quem joga não media/);assert.match(medPost("sala",{jogo:J,id:p.id,sala:"1",senha:"2"},a),/erro=Você joga/);
  assert.throws(()=>di.tirarMediador(a,x),/Só o dono/);
  di.tirarMediador(CHEFE,x);assert.equal(medPag(x).c,403);
});
test("mediadores: só o dono vê e mexe; outro ADM e o painel do mediador não mostram nada disso",()=>{
  limpa();conta(CHEFE);const {config}=require("../src/config"),adm=user(),m=user();config.adminIds.add(adm);
  const {adminMediadores}=require("../web/components/admin-mediadores"),{shell}=require("../web/components/admin"),menu=id=>shell({...sess(id),isAdmin:true},"home",{title:"x",content:""});
  try{
    assert.ok(di.podeMediar(adm)&&!di.dono(adm)&&di.dono(CHEFE));
    assert.throws(()=>di.porMediador(adm,m),/Só o dono/);assert.throws(()=>di.tirarMediador(adm,m),/Só o dono/);
    assert.match(menu(CHEFE),/href="\/admin\/mediadores"/);assert.ok(!menu(adm).includes("/admin/mediadores"));assert.match(menu(adm),/Painel do mediador/);
    di.porMediador(CHEFE,m);assert.match(adminMediadores(sess(CHEFE)),new RegExp('value="'+m+'"'));
    for(const q of ["","?ver=dias","?ver=mediadores"])for(const id of [CHEFE,m]){const x=medPag(id,q).x;assert.ok(!/Adicionar|mediador\/por|ver=mediadores|Quem pode mediar/.test(x));}
    for(const r of ["por","tirar"])assert.ok(!rota.isPath("/mediador/"+r));
  }finally{config.adminIds.delete(adm);}
});
test("mediador: a conta da organização precisa da sessão de painel em dia, como no /admin",()=>{
  conta(CHEFE);const velha={...sess(CHEFE),isAdmin:false},antes=di.edicaoAtual(J).dias;let loc="",st=0;const redirect=(_,l)=>{loc=l;};
  rota.get({setHeader(){}},"/jogo/el-rush/mediador",new URL("https://x/?ver=dias"),velha,{redirect,send:()=>assert.fail("abriu sem painel"),errorPage:()=>assert.fail()});
  assert.equal(loc,"/admin/login?next="+encodeURIComponent("/jogo/el-rush/mediador?ver=dias"));
  rota.get({setHeader(){}},"/jogo/el-rush/mediador/estado",new URL("https://x/"),velha,{redirect,json:(_,c)=>{st=c;}});assert.equal(st,403);
  loc="";rota.post({},"/mediador/dias",new URLSearchParams({jogo:J,dia:data(5)}),velha,{redirect});
  assert.match(loc,/^\/admin\/login\?next=/);assert.deepEqual(di.edicaoAtual(J).dias,antes,"nada foi gravado");
});
test("mediador: sala, pódio, correção devolve o prêmio e a página não quebra em nenhum estado",()=>{
  limpa();conta(CHEFE);const ts=[time("Um<b>"),time("Dois"),time("Tres")],p=ps()[0],i=t=>di.inscritos(p.id).find(y=>y.nome===t).id,tela=(q="")=>{const r=medPag(CHEFE,q);assert.equal(r.c,200);assert.ok(!/ style="|undefined|NaN|\[object|<b>"|Um<b>/.test(r.x));return r.x;};
  tela("?ver=dias");tela();for(const t of ts)di.inscrever(t[0],p.id);
  as(15,40);assert.match(tela(),/Falta a sala/);assert.match(medPost("sala",{jogo:J,id:p.id,sala:"4839",senha:"77"},CHEFE),/ok=Sala salva/);assert.match(tela(),/value="4839"/);
  as(16,25);assert.match(tela(),/Falta o resultado/);
  assert.match(medPost("resultado",{jogo:J,id:p.id,campeao:i("Dois"),segundo:i("Dois")},CHEFE),/erro=/);
  assert.match(medPost("resultado",{jogo:J,id:p.id,campeao:i("Dois"),segundo:i("Um<b>"),terceiro:i("Tres")},CHEFE),/ok=Resultado/);assert.equal(bal(ts[1][0]).available,500);assert.match(tela("?p="+p.id),/Corrigir resultado/);
  medPost("corrigir",{jogo:J,id:p.id},CHEFE);assert.equal(bal(ts[1][0]).available,0);assert.equal(di.ver(ts[1][0],J).tela,"valendo");
  medPost("resultado",{jogo:J,id:p.id,campeao:i("Tres")},CHEFE);assert.equal(bal(ts[2][0]).available,500);assert.equal(bal(ts[1][0]).available,0);
  store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key,status) VALUES(?,500,'x','paid')",ts[2][0]);
  assert.match(medPost("corrigir",{jogo:J,id:p.id},CHEFE),/erro=.*já usou o prêmio/);assert.equal(di.partida(p.id).status,"finalizada");
});
test("mediador: sala continua à vista durante a partida e a Pontuação soma os resultados",()=>{
  limpa();conta(CHEFE);const ts=[time("Alfa"),time("Beta"),time("Gama"),time("Delta")],p=ps()[0],i=t=>di.inscritos(p.id).find(y=>y.nome===t).id,tela=(q="")=>medPag(CHEFE,q).x;
  for(const t of ts)di.inscrever(t[0],p.id);
  for(const q of ["","?ver=dias","?ver=placar"])for(const n of ["Partidas e salas","Pontuação","Escolher dias"])assert.ok(tela(q).includes(n));
  assert.match(tela("?ver=placar"),/Ainda não tem resultado lançado/);
  as(16,5);assert.match(tela(),/action="\/mediador\/sala"/);assert.match(tela(),/action="\/mediador\/resultado"/);
  assert.match(medPost("sala",{jogo:J,id:p.id,sala:"5150",senha:"99"},CHEFE),/ok=Sala salva/);assert.equal(di.partida(p.id).sala_id,"5150");
  medPost("resultado",{jogo:J,id:p.id,campeao:i("Beta"),segundo:i("Alfa"),terceiro:i("Gama")},CHEFE);
  assert.deepEqual(di.mediar(CHEFE,J).placar.map(t=>[t.pos,t.nome,t.v,t.s,t.t,t.premio]),[[1,"Beta",1,0,0,2000],[2,"Alfa",0,1,0,0],[3,"Gama",0,0,1,0],[4,"Delta",0,0,0,0]]);
  const x=tela("?ver=placar");assert.ok(x.indexOf("Beta")<x.indexOf("Alfa")&&!/undefined|NaN/.test(x));
});
test("mediador: cancelar todos os horários desliga o dia, e o botão cancela o dia ou tudo",()=>{
  limpa();conta(CHEFE);const t=time("Alfa"),tela=(q="")=>medPag(CHEFE,q).x;
  di.inscrever(t[0],ps().map(p=>p.id));
  assert.match(tela("?ver=dias"),/form="di-desliga">Cancelar o dia</);assert.match(tela(),/Cancelar o dia \d/);
  // Uma cancelada não prende o dia: dá para desmarcar.
  medPost("cancelar",{jogo:J,id:ps()[0].id},CHEFE);assert.equal(di.mediar(CHEFE,J).calendario.find(d=>d.hoje).livre,true);
  for(const p of ps().slice(1,5))assert.match(medPost("cancelar",{jogo:J,id:p.id},CHEFE),/ok=Partida cancelada/);
  assert.match(medPost("cancelar",{jogo:J,id:ps()[5].id},CHEFE),/ver=dias.*o dia foi desligado/);
  assert.equal(di.diaMostrado(J),null);assert.equal(di.mediar(CHEFE,J).dias.some(d=>d.dia===data()),false);
  // Marcado de novo, o dia volta limpo.
  marca(3);assert.ok(ps().every(p=>p.status==="aberta"&&!p.sala_id&&!di.inscritos(p.id).length));
  // Estado antigo do site: as seis canceladas e o dia ainda marcado. Aparece livre no calendário.
  store.run("UPDATE di_partidas SET status='cancelada' WHERE dia=?",data());assert.match(tela("?ver=dias"),/Desligar o Diário/);
  {const c=di.mediar(CHEFE,J).calendario.find(d=>d.hoje);assert.deepEqual([c.marcado,c.livre],[false,true]);
   assert.deepEqual(di.ver(t[0],J).dias,[data(1),data(2)],"o jogador não vê o dia cancelado");}
  marca(3);assert.ok(ps().every(p=>p.status==="aberta"),"marcou de novo");
  assert.match(medPost("cancelar-dia",{jogo:J,dia:data(1)},CHEFE),/ok=Dia cancelado/);assert.deepEqual(di.edicaoAtual(J).dias,[data(),data(2)]);
  assert.match(medPost("cancelar-dia",{jogo:J},CHEFE),/ok=Diário desligado/);assert.equal(di.diaMostrado(J),null);
  assert.match(medPost("cancelar-dia",{jogo:J},CHEFE),/erro=Não tem Diário marcado/);assert.match(medPost("cancelar-dia",{jogo:J},user()),/erro=Só o mediador/);
});
test("mediador: cancelar o dia no meio mantém o resultado e o prêmio já lançados",()=>{
  limpa();conta(CHEFE);const t=time("Alfa"),p=ps()[0];di.inscrever(t[0],ps().slice(0,3).map(x=>x.id));
  as(16,20);di.lancarVencedor(CHEFE,p.id,di.inscritos(p.id)[0].id);
  medPost("cancelar-dia",{jogo:J,dia:data()},CHEFE);
  assert.equal(bal(t[0]).available,500);assert.equal(ps()[0].status,"finalizada");assert.ok(ps().slice(1).every(x=>x.status==="cancelada"));
  assert.equal(di.diaMostrado(J),null);assert.equal(di.terminou(J),true);assert.ok(!medPag(CHEFE,"?ver=dias").x.includes("di-desliga"));
});
test("mediador que joga não tira nem cancela o próprio dia; quem não joga pode",()=>{
  limpa();conta(CHEFE);const t=time("Alfa"),fora=user();for(const u of [t[1],fora])store.run("INSERT OR IGNORE INTO di_mediadores(discord_id,posto_por) VALUES(?,?)",u,CHEFE);
  marca(2);di.inscrever(t[0],ps()[2].id);
  assert.match(medPost("dias",{jogo:J,dia:data(1)},t[1]),/erro=Você joga nesse dia/);
  assert.match(medPost("cancelar-dia",{jogo:J,dia:data()},t[1]),/erro=/);
  assert.deepEqual(di.edicaoAtual(J).dias,[data(),data(1)]);assert.equal(di.inscritos(ps()[2].id).length,1);assert.ok(ps().every(p=>p.status==="aberta"),"nada pela metade");
  assert.match(medPost("dias",{jogo:J,dia:[data(),data(1),data(2)]},t[1]),/ok=/,"marcar mais dias pode");
  assert.match(medPost("dias",{jogo:J,dia:data(1)},fora),/ok=/);assert.deepEqual(di.edicaoAtual(J).dias,[data(1)]);
});

test("mediador de clicar: um botão por time, só os lugares que existem e a próxima partida que falta",()=>{
  limpa();conta(CHEFE);const ts=[time("Alfa"),time("Beta")],[p,q]=ps(),i=t=>di.inscritos(p.id).find(y=>y.nome===t).id,tela=(u="")=>medPag(CHEFE,u).x;
  for(const t of ts)di.inscrever(t[0],[p.id,q.id]);
  as(15,40);assert.match(tela(),/Crie a sala da partida/);assert.ok(!/data-di-podio/.test(tela()),"antes de começar não dá para lançar");
  as(17,5);const x=tela("?p="+p.id);
  assert.equal((x.match(/data-time="/g)||[]).length,2);assert.equal((x.match(/data-lugar="/g)||[]).length,2,"com 2 times não pede o 3º");
  for(const k of ["campeao","segundo","terceiro"])assert.ok(x.includes('type="hidden" name="'+k+'"'));
  // O formulário manda os três campos sempre; vazio é lugar não marcado.
  assert.match(medPost("resultado",{jogo:J,id:p.id,campeao:i("Beta"),segundo:i("Alfa"),terceiro:""},CHEFE),/ok=Resultado/);
  assert.match(medPost("resultado",{jogo:J,id:q.id,campeao:"",segundo:"",terceiro:""},CHEFE),/erro=/);
  const fim=tela("?p="+p.id);assert.match(fim,/Partida das 17:00/);assert.ok(fim.includes("p="+q.id)&&/Falta o resultado dela/.test(fim));assert.ok(!/Faltou marcar/.test(fim));
});
