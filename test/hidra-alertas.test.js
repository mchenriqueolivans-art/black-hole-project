"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — aba Alertas (dono, 2026-12-04): contadores, filtros, alertas por jogador e "Tudo limpo".
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-al-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const hidra=require("../src/hidra-ac");
const {createHttp}=require("../src/http");

let server,base,sOrg,token;
const org="5555555555555555701",player="2222222222222225701";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
const form=(url,fields)=>fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:sOrg.cookie,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...fields,csrf:sOrg.csrf})});
const api=(url,body)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
const backOf=html=>[...html.matchAll(/name="voltar" value="([^"]*)"/g)].map(m=>m[1].replace(/&amp;/g,"&"));
const SERVER_BACK=/^\/admin\/hidra(?:\/jogador\/\d{16,22})?(?:\?[\w=&%-]{0,120})?$/; // o mesmo de src/routes/hidra.js

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);signIn(player,"Lia Alerta",false);
  const {code}=hidra.createPairCode(player);
  token=hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("hidra:al").digest("hex")},device_name:"PC-LIA",app_version:"1.0.0"}).token;
  await api("/api/ac/achados",{findings:[
    {code:"PROCESS_MATCH",severity:"high",label:"X",detail:"cheat.exe"},
    {code:"WINDOW_MATCH",severity:"medium",label:"Y",detail:"janela"},
    {code:"PROCESS_MATCH",severity:"low",label:"Z",detail:"leve.exe"}]});
});
test.after(()=>server.close());

test("aba Alertas: título no meio, contadores, agrupado por jogador e filtro de gravidade",async()=>{
  const all=await (await get("/admin/hidra?aba=alertas")).text();
  assert.match(all,/class="bh-hd-wallhead"><span>Alertas<\/span>/);
  assert.doesNotMatch(all,/Alertas abertos/,"sem o quadro antigo");
  assert.match(all,/<b>1<\/b><span>Graves<\/span>/);
  assert.match(all,/<b>1<\/b><span>Médios<\/span>/);
  assert.ok(all.includes(`<details class="bh-hd-alg" data-sev="high" id="al-${player}">`),"um cartão por jogador, fechado");
  assert.match(all,/<b>Lia Alerta<\/b><span class="bh-hd-alg-count">2 alertas<\/span>/,"nº de alertas ao lado do nome, sem o leve");
  assert.match(all,/<span class="is-closed">Avaliar<\/span>/);
  // Fase 3: o "Entender este aviso" fechado traz a explicação simples e, depois, o detalhe técnico.
  assert.match(all,/<details class="bh-hd-al-more"><summary>Entender este aviso<\/summary><dl class="bh-hd-explica"><dt>O que é<\/dt>[\s\S]*?<\/dl><code class="bh-hd-detail">cheat.exe/,"explicação e detalhe técnico fechados");
  assert.match(all,/<b>Programa suspeito aberto<\/b><span class="bh-hd-forca" data-forca="media">Prova média<\/span>/,"força da prova ao lado do nome");
  const graves=await (await get("/admin/hidra?aba=alertas&grav=grave")).text();
  assert.match(graves,/Programa suspeito aberto/);
  assert.doesNotMatch(graves,/Janela suspeita aberta/);
  assert.match(graves,/data-tone="high" href="[^"]*" aria-current="true"/,"contador Graves marcado como filtro");
  assert.match(await (await get("/admin/hidra?aba=alertas&q=ninguem")).text(),/Nada com esses filtros/);
});

test("Descartar volta para a mesma tela filtrada e conta em Revisados hoje",async()=>{
  const html=await (await get("/admin/hidra?aba=alertas&grav=grave")).text();
  const back=backOf(html.split('<details class="bh-hd-rule">')[0]); // só os botões dos alertas (a regra dos limites volta para a aba)
  assert.ok(back.length&&back.every(b=>b==="/admin/hidra?aba=alertas&grav=grave&ver="+player),"voltar mantém o filtro e o cartão aberto: "+back.join(" "));
  const id=store.row("SELECT id FROM hidra_findings WHERE severity='high' AND status='open'").id;
  const r=await form("/admin/hidra/achado",{id,acao:"dismiss",voltar:back[0]});
  assert.equal(r.status,302);
  assert.match(r.headers.get("location"),/^\/admin\/hidra\?aba=alertas&grav=grave&ver=\d+/);
  assert.ok((await (await get("/admin/hidra?aba=alertas&ver="+player)).text()).includes(`id="al-${player}" open>`),"volta com o cartão aberto");
  assert.match(await (await get("/admin/hidra?aba=alertas")).text(),/<b>1<\/b><span>Revisados hoje<\/span>/);
});

test("busca longa com acentos ou outra escrita: o voltar sempre cabe no limite do servidor",async()=>{
  const q=encodeURIComponent("山田太郎ゲーマー João Ação Ñandú");
  const html=await (await get("/admin/hidra?aba=alertas&grav=medio&jogo=fate-trigger&torneio=123&q="+q)).text();
  for(const b of backOf(html))assert.match(b,SERVER_BACK,"voltar aceito pelo servidor: "+b);
});

test("sem alertas: Tudo limpo",async()=>{
  for(const f of store.all("SELECT id FROM hidra_findings WHERE status='open'"))hidra.decideFinding(org,f.id,"dismiss");
  const html=await (await get("/admin/hidra?aba=alertas")).text();
  assert.match(html,/Tudo limpo/);
  assert.match(html,/<b>2<\/b><span>Revisados hoje<\/span>/,"o alerta leve não conta");
});

test("sem a Fila de revisão: suspeito com selo nos Alertas, limites no fim (salvam os leves); sem Fila e sem Ações no menu",async()=>{
  await api("/api/ac/achados",{findings:[{code:"PROCESS_MATCH",severity:"high",label:"Aimbot",detail:"aim.exe"}]});
  const html=await (await get("/admin/hidra?aba=alertas")).text();
  assert.match(html,/<span class="bh-hd-alg-sus">Suspeito<\/span>/,"selo Suspeito no cartão");
  assert.match(html,/Quando alguém vira suspeito/,"regra dos limites no fim dos Alertas");
  assert.ok(!html.includes('href="/admin/hidra?aba=fila"'),"aba Fila saiu do menu");
  assert.ok(!html.includes('href="/admin/hidra?aba=acoes"'),"aba Ações saiu do menu");
  assert.match(await (await get("/admin/hidra?aba=fila")).text(),/class="bh-hd-wallhead"><span>Alertas<\/span>/,"endereço antigo abre os Alertas");
  assert.equal((await form("/admin/hidra/veredito/limites",{graves:"1",medios:"3",leves:"9",dias:"7",voltar:"/admin/hidra?aba=alertas"})).status,302);
  assert.equal(require("../src/hidra-veredito").limits().leves,9,"o campo de avisos leves é salvo");
});

test("suspeito sem alerta médio/grave (marcado pela staff) aparece nos Alertas com Liberar; Liberar tira da lista",async()=>{
  const V=require("../src/hidra-veredito");
  for(const f of store.all("SELECT id FROM hidra_findings WHERE status='open'"))hidra.decideFinding(org,f.id,"dismiss");
  V.markSuspect(org,player,"mira estranha");
  const html=await (await get("/admin/hidra?aba=alertas")).text();
  assert.match(html,/<b>Marcado suspeito pela staff<\/b><span class="bh-hd-al-extra">mira estranha<\/span>/,"motivo aparece no cartão");
  assert.match(html,/<span class="bh-hd-alg-count">marcado pela staff<\/span><span class="bh-hd-alg-sus">Suspeito<\/span>/);
  assert.match(html,/action="\/admin\/hidra\/fila\/liberar"/,"Liberar no cartão");
  assert.doesNotMatch(html,/Tudo limpo/);
  assert.equal((await form("/admin/hidra/fila/liberar",{discord_id:player,voltar:"/admin/hidra?aba=alertas"})).status,302);
  assert.equal(V.verdictOf(player).verdict,"limpo");
  assert.match(await (await get("/admin/hidra?aba=alertas")).text(),/Tudo limpo/);
});
