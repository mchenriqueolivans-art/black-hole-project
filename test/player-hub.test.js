"use strict";
// Perfil de jogador v2 (dono, 2026-12-05): @nick, página de links, cliques, conquistas e abas.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-hub-"));
process.env.DB_PATH=path.join(temp,"hub.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const hub=require("../src/player-hub");
const {createHttp}=require("../src/http");
const realFetch=global.fetch;
const meId="2222222222222222222";
const otherId="5555555555555555555";
let identity=meId;
global.fetch=(url,options)=>{
  const u=String(url);
  if(u==="https://discord.com/api/v10/oauth2/token")
    return Promise.resolve(new Response(JSON.stringify({access_token:"fake-shortlived-oauth-token"}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me")
    return Promise.resolve(new Response(JSON.stringify({id:identity,username:"player_"+identity.slice(-3),
      global_name:"Competidor "+identity.slice(-3),avatar:"a".repeat(32),bot:false}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me/guilds")
    return Promise.resolve(new Response(JSON.stringify([{id:process.env.DISCORD_GUILD_ID,owner:false,permissions:"0"}]),{status:200}));
  return realFetch(url,options);
};

let server,base;
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(async()=>{
  global.fetch=realFetch;
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});

async function login(discordId){
  identity=discordId;
  const html=await (await realFetch(base+"/entrar",{redirect:"manual"})).text();
  const href=/<a\b(?=[^>]*\bdata-login-discord\b)[^>]*\bhref="([^"]+)"/.exec(html)[1];
  const before=await realFetch(new URL(href.replace(/&amp;/g,"&"),base),{redirect:"manual"});
  const state=new URL(before.headers.get("location")).searchParams.get("state");
  const result=await realFetch(base+"/admin/callback?code=ok&state="+state,{redirect:"manual",headers:{Cookie:"winnerscup_oauth="+state}});
  const token=/winnerscup_session=([a-f0-9]{64})/.exec(result.headers.getSetCookie().join("; "))[1];
  return {cookie:"winnerscup_session="+token,session:community.getSession(token)};
}
function post(url,me,fields){
  const body=new URLSearchParams({csrf:me.session.csrf});
  for(const [k,v] of fields)body.append(k,v);
  return realFetch(base+url,{method:"POST",redirect:"manual",headers:{"Content-Type":"application/x-www-form-urlencoded",Cookie:me.cookie},body});
}

test("@nick: formato, reservados e único",async()=>{
  const me=await login(meId);
  await login(otherId);
  assert.throws(()=>hub.setHandle(meId,"ab"),/3 a 20/);
  assert.throws(()=>hub.setHandle(meId,"_comeco"),/3 a 20/);
  assert.throws(()=>hub.setHandle(meId,"dois..pontos"),/3 a 20/);
  assert.throws(()=>hub.setHandle(meId,"admin"),/reservado/);
  assert.equal(hub.setHandle(meId,"@Jogador.Um"),"jogador.um");
  assert.throws(()=>hub.setHandle(otherId,"JOGADOR.UM"),/em uso/);
  assert.equal(hub.byHandle("jogador.um"),meId);
  // Pelo formulário, o erro volta para a aba com aviso (sem tela de erro).
  const bad=await post("/perfil/handle",me,[["handle","x"]]);
  assert.equal(bad.status,302);
  assert.match(bad.headers.get("location"),/^\/minha-conta\/configuracoes\?erro=.+#links$/);
});

test("@nick nasce sozinho do nome do Discord, sem repetir, e não dá para ficar sem página",async()=>{
  const a="7777777777777777771",b="7777777777777777772";
  community.syncDiscordProfile({id:a,username:"Zé.Gamer__",global_name:"Zé"});
  community.syncDiscordProfile({id:b,username:"ze.gamer",global_name:"Outro"});
  assert.equal(hub.hub(a).handle,"ze.gamer","acentos e símbolos repetidos saem");
  assert.equal(hub.hub(b).handle,"ze.gamer2","nome já em uso ganha número");
  assert.equal(hub.byHandle("ze.gamer2"),b);
  community.syncDiscordProfile({id:"7777777777777777773",username:"admin",global_name:"Adm"});
  // Nome reservado não vira @ (nem com número no fim, como "admin2"): ganha um @ neutro.
  const reservedAuto=hub.hub("7777777777777777773").handle;
  assert.ok(reservedAuto&&!/admin/.test(reservedAuto),"nome reservado ganha outro @: "+reservedAuto);
  assert.throws(()=>hub.setHandle("7777777777777777773","admin2"),/reservado/);
  assert.throws(()=>hub.setHandle(a,""),/sempre no ar/);
});

test("rodada 2: @ antigo com parte reservada pode ser salvo de novo; trocar para outro reservado continua barrado",()=>{
  const id="7777777777777777774";
  community.syncDiscordProfile({id,username:"pedro_x",global_name:"Pedro"});
  hub.hub(id);
  // @ criado antes da lista nova de reservados.
  store.run("UPDATE player_hub SET handle='pedro_suporte' WHERE discord_id=?",id);
  assert.equal(hub.setHandle(id,"@Pedro_Suporte"),"pedro_suporte","salvar sem mudar nada não dá erro");
  assert.equal(hub.byHandle("pedro_suporte"),id);
  assert.throws(()=>hub.setHandle(id,"pedro_staff"),/reservado/,"trocar para outro reservado é recusado");
  assert.equal(hub.setHandle(id,"pedro.novo"),"pedro.novo");
  assert.throws(()=>hub.setHandle(id,"pedro_suporte"),/reservado/,"depois de trocar, não volta para o reservado");
});

test("links: só https, até 6, e a página pública conta visita e clique (o dono não conta)",async()=>{
  const me=await login(meId);
  const bad=await post("/perfil/links",me,[["link_t_1","Loja"],["link_u_1","http://inseguro.com"]]);
  assert.match(bad.headers.get("location"),/erro=/);
  const ok=await post("/perfil/links",me,[["link_t_1","Meu Kick"],["link_u_1","https://kick.com/jogador"],["accent","azul"]]);
  assert.equal(ok.headers.get("location"),"/minha-conta/configuracoes?salvo=links#links");
  const data=hub.hub(meId);
  assert.deepEqual(data.links,[{t:"Meu Kick",u:"https://kick.com/jogador"}]);
  assert.equal(data.accent,"azul");

  const page=await realFetch(base+"/@jogador.um");
  assert.equal(page.status,200,"visitante vê a página de links");
  const html=await page.text();
  assert.match(html,/href="\/@jogador\.um\/ir\/l1"/);
  assert.match(html,/data-accent="azul"/);
  assert.doesNotMatch(html,/Só você vê/,"visitante não vê os números");

  const go=await realFetch(base+"/@jogador.um/ir/l1",{redirect:"manual"});
  assert.equal(go.status,302);
  assert.equal(go.headers.get("location"),"https://kick.com/jogador");
  await realFetch(base+"/@jogador.um/ir/l1",{redirect:"manual"});// mesma pessoa em 30 min: não soma de novo
  const unknown=await realFetch(base+"/@jogador.um/ir/zz9",{redirect:"manual"});
  assert.equal(unknown.headers.get("location"),"/@jogador.um");

  const st=hub.stats(meId);
  assert.equal(st.clicks.l1,1);
  assert.equal(st.views,1);

  const own=await (await realFetch(base+"/@jogador.um",{headers:{Cookie:me.cookie}})).text();
  assert.match(own,/Só você vê/);
  assert.equal(hub.stats(meId).views,1,"o dono olhando a própria página não conta visita");

  const qr=await realFetch(base+"/@jogador.um/qr.svg");
  assert.equal(qr.status,200);
  assert.match(qr.headers.get("content-type"),/svg/);
  assert.equal((await realFetch(base+"/@ninguem.aqui")).status,404);
  // Overlay Live do jogador (dono, 2026-12-06): QR da página /@nick e as 4 frases dele.
  const ov=await (await realFetch(base+"/overlay/divulgacao?u=jogador.um")).text();
  assert.match(ov,/\/@jogador\.um<\/p>/);
  assert.match(ov,/Me ajude como criador/);
  assert.ok(ov.includes("Acesse meu perfil e todas minhas redes"));
  assert.match(ov,/data-fmt="h"/,"sem fmt: tela deitada (Twitch)");
  const ovV=await (await realFetch(base+"/overlay/divulgacao?u=jogador.um&fmt=v")).text();
  assert.match(ovV,/data-fmt="v"/,"TikTok: tela em pé, tamanho próprio");
  const ovNone=await (await realFetch(base+"/overlay/divulgacao?u=ninguem.aqui")).text();
  assert.doesNotMatch(ovNone,/Me ajude como criador/,"@ que não existe cai no overlay normal");
});

test("medalhas: Fundador na frente (só se tiver), Criador, Perfil completo e Setup; máximo 3 na faixa",async()=>{
  await login(meId);
  hub._resetRarity();
  const ids=list=>hub.showcaseFor(list).map(a=>a.id);
  let list=hub.achievementsFor(meId);
  assert.deepEqual(list.map(a=>a.id),["fundador","criador","perfil","setup"]);
  assert.ok(list.every(a=>a.pct>=0&&a.pct<=100&&["comum","rara","epica","lendaria"].includes(a.tier)));
  assert.equal(list.find(a=>a.id==="fundador").unlocked,false);
  assert.deepEqual(ids(list).sort(),["criador","perfil","setup"],"sem guilda própria, Fundador não aparece");
  community.updateFicha(meId,{creator:"on",setup:{mouse:"G Pro"}});
  list=hub.achievementsFor(meId);
  assert.equal(list.find(a=>a.id==="criador").unlocked,true);
  assert.equal(list.find(a=>a.id==="setup").unlocked,true);
  assert.equal(list.find(a=>a.id==="perfil").unlocked,false,"perfil incompleto");
  assert.deepEqual(ids(list),["criador","setup","perfil"],"conquistadas primeiro");
  // Fundador passa na frente e a faixa continua com 3.
  const fake=list.map(a=>a.id==="fundador"?{...a,unlocked:true}:a);
  assert.deepEqual(ids(fake),["fundador","criador","setup"]);
});

test("funções e horários: até 3 funções, valores conhecidos",async()=>{
  const me=await login(meId);
  await post("/perfil/hub",me,[["funcao","igl"],["funcao","entry"],["funcao","sniper"],["funcao","coach"],["funcao","hacker"],["horario","noite"],["horario","fds"]]);
  const data=hub.hub(meId);
  assert.deepEqual(data.funcoes,["igl","entry","sniper"]);
  assert.deepEqual(data.horarios,["noite","fds"]);
  // A ficha antiga salva o profile_json inteiro e não pode apagar estes dados.
  community.updateFicha(meId,{bio:"Oi"});
  assert.deepEqual(hub.hub(meId).funcoes,["igl","entry","sniper"]);
});

test("Perfil remasterizado: HOLE LIST, Redes e Carreira (Minha conta e público)",async()=>{
  const me=await login(meId);
  const html=await (await realFetch(base+"/minha-conta",{headers:{Cookie:me.cookie}})).text();
  for(const id of ["hole-list","ficha","redes","carreira","conquistas","historico","highlights"])assert.match(html,new RegExp(`id="${id}"`));
  // Com algo faltando na ficha, o dono vê o atalho para completar no lugar do rótulo HOLE LIST (2 Jan 2027).
  assert.match(html,/<section class="bh-pf-cx" id="ficha"><header class="bh-pf-h"><h2>Ficha<\/h2><a class="bh-pf-mais" href="\/minha-conta\/configuracoes">Completar<\/a>/);
  assert.match(html,/Adicionar site ou link/);
  assert.match(html,/Compartilhar cartão/);
  // Dono, 2026-12-06: no perfil só o botão Configurações; nada de editar a ficha ali.
  assert.match(html,/class="bh-hx-setbtn" href="\/minha-conta\/configuracoes"/);
  assert.doesNotMatch(html,/Editar ficha|bh-hx-tool|data-bh-open="config-perfil"/);
  const cfg=await (await realFetch(base+"/minha-conta/configuracoes",{headers:{Cookie:me.cookie}})).text();
  assert.match(cfg,/<h1 class="bh-set-title">Configurações<\/h1>/);
  // Dono, 2026-12-06: formulário corrido em seções, sem botões que abrem janelas.
  for(const id of ["sobre","atuacao","setup","redes","highlights","time","links","carreira","compartilhar","conta"])assert.match(cfg,new RegExp(`id="${id}"`),id);
  for(const id of ["config-perfil","carreira-perfil","compartilhar-perfil","hl-links","hl-funcoes"])assert.doesNotMatch(cfg,new RegExp(`id="${id}"`),id);
  assert.match(cfg,/action="\/perfil\/ficha"/);assert.match(cfg,/action="\/perfil\/hub"/);assert.match(cfg,/action="\/perfil\/links"/);
  assert.doesNotMatch(cfg,/bh-ph-glass|bh-cfg-item/,"sem vidro e sem botões de janela");
  assert.match(cfg,/action="\/perfil\/handle"/);
  assert.match(cfg,new RegExp(`href="/perfil/${meId}" title="Ver como público"`));
  assert.doesNotMatch(cfg,/<script>(?!<\/)/,"nada de script inline");
  const accent=await realFetch(base+"/minha-conta/configura%C3%A7%C3%B5es",{redirect:"manual",headers:{Cookie:me.cookie}});
  assert.equal(accent.headers.get("location"),"/minha-conta/configuracoes","endereço com acento abre a mesma página");
  // Cartão em imagem vem do servidor (dono, 2026-12-06): o mesmo PNG do site e do /perfil do bot.
  assert.match(html,new RegExp(`<img src="/perfil/${meId}/cartao.png"`));
  assert.match(html,new RegExp(`href="/perfil/${meId}/cartao.png\\?baixar=1" download`));
  assert.doesNotMatch(html,/data-ph-card-data=|data-ph-canvas/,"nada de desenho no navegador");
  const png=await realFetch(base+"/perfil/"+meId+"/cartao.png");
  assert.equal(png.status,200);assert.equal(png.headers.get("content-type"),"image/png");
  assert.deepEqual([...Buffer.from(await png.arrayBuffer()).subarray(0,4)],[0x89,0x50,0x4e,0x47],"é um PNG de verdade");
  const atPng=await realFetch(base+"/@jogador.um/cartao.png?baixar=1");
  assert.equal(atPng.status,200);assert.match(atPng.headers.get("content-disposition")||"",/attachment/);
  assert.equal((await realFetch(base+"/perfil/99999999999999999/cartao.png")).status,404);
  assert.doesNotMatch(html,/<script>(?!<\/)/,"nada de script inline");
  const pub=await (await realFetch(base+"/perfil/"+meId)).text();
  assert.match(pub,/id="hole-list"/);assert.match(pub,/HOLE LIST/);
  assert.doesNotMatch(pub,/>Completar</,"visitante não vê o atalho de completar");
  assert.doesNotMatch(pub,/Adicionar site ou link/,"visitante não adiciona link");
  assert.doesNotMatch(pub,/Perfil competitivo<\/h2>/,"título Perfil competitivo saiu");
  assert.doesNotMatch(pub,/action="\/perfil\/handle"/,"visitante não edita");
  assert.match(pub,/href="\/@jogador\.um"/);
});

test("setup: no máximo 5 periféricos (regra do dono)",async()=>{
  await login(meId);
  const five={keyboard:"K",mouse:"M",mousepad:"P",monitor:"Mo",headset:"H"};
  community.updateFicha(meId,{setup:five});
  assert.equal(Object.keys(community.account(meId).profile.setup).length,5);
  assert.throws(()=>community.updateFicha(meId,{setup:{...five,phone:"Cel"}}),/no máximo 5/);
});

test("Aparência: fundo, moldura, efeito do nome e até 3 medalhas aparecem no perfil",async()=>{
  const me=await login(meId);
  const page=await realFetch(base+"/minha-conta/aparencia",{headers:{Cookie:me.cookie}});
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/data-ap\b/);
  assert.match(html,/name="fundo" value="orbita"/);
  // Synthwave, Buraco negro e Animado são prêmios do passe (dono, 2 Jan 2027): XP alto só neste teste.
  require("../src/missions").painel(meId);
  store.run("INSERT INTO mission_claims(discord_id,mission_id,periodo,xp) VALUES(?,?,?,?)",meId,"teste_xp","sempre",20000);
  const res=await post("/minha-conta/aparencia",me,[["fundo","synthwave"],["moldura","buraco"],["efeito","animado"],["medalha","setup"]]);
  store.run("DELETE FROM mission_claims WHERE discord_id=? AND mission_id='teste_xp'",meId);
  assert.ok([302,303].includes(res.status));
  assert.match(res.headers.get("location"),/aparencia\?salvo=1/);
  const h=hub.hub(meId);
  assert.deepEqual(h.look,{fundo:"synthwave",moldura:"buraco",efeito:"animado",titulo:"nenhum"});
  // medalha que a pessoa não tem não entra na vitrine
  assert.ok(!h.showcase.includes("setup")||hub.achievementsFor(meId).find(a=>a.id==="setup").unlocked);
  const perfil=await (await realFetch(base+"/minha-conta",{headers:{Cookie:me.cookie}})).text();
  assert.match(perfil,/class="bh-look-fundo"[^>]*data-fundo="synthwave"/);
  assert.match(perfil,/data-moldura="buraco"/);
  assert.match(perfil,/data-efeito="animado"/);
  assert.match(perfil,/href="\/minha-conta\/aparencia"/);
  // valor inventado volta ao padrão; mais de 3 medalhas é recusado
  hub.saveLook(meId,{fundo:"<script>",moldura:"x",efeito:"y"});
  assert.deepEqual(hub.hub(meId).look,{fundo:"padrao",moldura:"nenhuma",efeito:"padrao",titulo:"nenhum"});
  assert.throws(()=>hub.saveLook(meId,{medalhas:["a","b","c","d"]}),/no máximo 3/);
  const demais=await post("/minha-conta/aparencia",me,[["fundo","padrao"],["medalha","a"],["medalha","b"],["medalha","c"],["medalha","d"]]);
  assert.match(demais.headers.get("location"),/erro=medalhas/);
});

test("Aparência: a vitrine usa as medalhas escolhidas, na ordem da pessoa",()=>{
  const list=[{id:"fundador",unlocked:true,onlyWhenOwned:true},{id:"criador",unlocked:true},{id:"perfil",unlocked:false},{id:"setup",unlocked:true}];
  assert.deepEqual(hub.showcaseFor(list,["setup","criador"]).map(a=>a.id),["setup","criador"]);
  assert.deepEqual(hub.showcaseFor(list,["perfil"]).map(a=>a.id),["fundador","criador","setup"],"bloqueada não conta: volta ao automático");
});

test("Missões: XP fixo por campeonato, resgate uma vez só e passe de 5 em 5 que tranca a Aparência",async()=>{
  const missions=require("../src/missions");
  const me=await login(meId);
  assert.deepEqual(missions.NIVEIS.map(d=>d.n),[1,3,5,7,10,12,15,17,20,22,25,27,30,33,35,38,40,43,45,50]);
  const antes=missions.painel(meId);
  assert.equal(antes.xpCampeonato,100);
  const entrar=antes.missoes.find(m=>m.id==="entrar");
  assert.ok(entrar.pronta);
  const page=await (await realFetch(base+"/minha-conta/missoes",{headers:{Cookie:me.cookie}})).text();
  assert.match(page,/Passe da temporada/);
  assert.match(page,/data-mv-nv="30"/);
  assert.equal(missions.MISSOES.filter(m=>m.tipo==="diaria").length,5);
  assert.equal(missions.MISSOES.filter(m=>m.tipo==="semanal").length,5);
  assert.match(page,/<span data-mv-texto>Faltam <b>[\d.]+ XP<\/b><\/span>/,"quanto falta para o próximo nível");
  assert.match(page,/class="bh-mv-info">Faltam [\d.]+ XP</,"e para cada prêmio do passe");
  // Menu do perfil (opção B): Nv ao lado do nome, XP que falta e o item Missões com o número
  assert.match(page,/class="bh-elo-nv">Nv \d+</);
  assert.match(page,/class="bh-elo-xp">Faltam [\d.]+ XP para o Nv \d+/);
  assert.match(page,/href="\/minha-conta\/missoes" class="bh-mi i-missao"[^>]*>.*?<span class="bh-mi-n"/);
  const r=await post("/minha-conta/missoes",me,[["missao","entrar"]]);
  assert.match(r.headers.get("location"),/missoes\?xp=20/);
  assert.equal(missions.painel(meId).xp,antes.xp+20);
  const de_novo=await post("/minha-conta/missoes",me,[["missao","entrar"]]);
  assert.match(de_novo.headers.get("location"),/erro=feita/);
  assert.throws(()=>missions.resgatar(meId,"vencer_semana"),/ainda não terminou/);
  // Resgate pelo ui/missoes.js: JSON, sem recarregar a página
  const body=new URLSearchParams({csrf:me.session.csrf,missao:"todas"});
  const j=await realFetch(base+"/minha-conta/missoes",{method:"POST",redirect:"manual",headers:{"Content-Type":"application/x-www-form-urlencoded",Accept:"application/json",Cookie:me.cookie},body});
  const dados=await j.json();
  assert.equal(j.status,200);
  assert.equal(dados.ok,true);
  assert.ok(dados.xp>0&&dados.total===missions.painel(meId).xp);
  assert.equal(dados.prontas,0);
  const nada=await realFetch(base+"/minha-conta/missoes",{method:"POST",redirect:"manual",headers:{"Content-Type":"application/x-www-form-urlencoded",Accept:"application/json",Cookie:me.cookie},body:new URLSearchParams({csrf:me.session.csrf,missao:"todas"})});
  assert.equal(nada.status,400);
  // Moldura Buraco negro é do nível 30: trancada para quem está no começo
  assert.throws(()=>hub.saveLook(meId,{moldura:"buraco"}),/nível 30/);
  const ap=await (await realFetch(base+"/minha-conta/aparencia",{headers:{Cookie:me.cookie}})).text();
  assert.match(ap,/name="moldura" value="buraco"[^>]*disabled/);
  assert.match(ap,/bh-ap-lock">Nv 30/);
});

test("Ranking de guildas mostra os prêmios da temporada",async()=>{
  const html=await (await realFetch(base+"/ranking?tipo=guildas")).text();
  assert.match(html,/Prêmios da temporada/);
  const premios=html.match(/<ul class="bh-rk-premios-l">[\s\S]*?<\/ul>/)[0].replace(/<[^>]+>/g," ").replace(/\s+/g," ");
  assert.match(premios,/Top 1 3 caixas por membro do time \+ vaga no exclusivo/);
  assert.match(premios,/Top 2 2 caixas por membro do time \+ vaga no exclusivo/);
  assert.match(premios,/Top 3 1 caixa por membro do time \+ vaga no exclusivo/);
  assert.match(premios,/Top 4 ao 12 Vaga no campeonato exclusivo $/,"do 4º ao 12º só a vaga");
});
