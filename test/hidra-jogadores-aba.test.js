"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — aba Jogadores (dono, 2026-12-05): título no meio, contadores que filtram, cartão por jogador.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-pl-")),"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const {createHttp}=require("../src/http");

let server,base,sOrg;
const org="5555555555555555801",lia="2222222222222225801",teo="2222222222222225802";
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=url=>fetch(base+url,{redirect:"manual",headers:{Cookie:sOrg.cookie}});
const api=(token,url,body)=>fetch(base+url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
function pairPc(id,tag){
  const {code}=hidra.createPairCode(id);
  return hidra.pair({code,hwid:{machine:crypto.createHash("sha256").update("hidra:pl:"+tag).digest("hex")},device_name:"PC-"+tag,app_version:"1.0.0"}).token;
}

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sOrg=signIn(org,"Org",true);signIn(lia,"! Lia Jogadora",false);signIn(teo,"Teo Quieto",false);
  const t1=pairPc(lia,"LIA");pairPc(teo,"TEO");
  await api(t1,"/api/ac/sinal",{seq:1,boot_id:"boot-pl-000001",app_version:"1.0.0",monitors:1});
  await api(t1,"/api/ac/achados",{findings:[{code:"PROCESS_MATCH",severity:"high",label:"X",detail:"cheat.exe"},{code:"WINDOW_MATCH",severity:"medium",label:"Y",detail:"janela"}]});
});
test.after(()=>server.close());

test("aba Jogadores: título no meio, 4 contadores, cartões com plural certo e link para os alertas",async()=>{
  const html=await (await get("/admin/hidra?aba=jogadores")).text();
  assert.match(html,/class="bh-hd-wallhead"><span>Jogadores<\/span>/);
  assert.doesNotMatch(html,/<table/,"sem a tabela antiga");
  assert.doesNotMatch(html,/aberto\(s\)|telagem\(ns\)|print\(s\)/,"sem plural com parênteses");
  assert.match(html,/<b>1<\/b><span>Conectados agora<\/span>/);
  assert.match(html,/<b>1<\/b><span>Com alerta<\/span>/);
  assert.match(html,/<b>0<\/b><span>Banidos<\/span>/);
  assert.match(html,/class="bh-hd-pl-alert"><b>2<\/b> alertas</);
  assert.match(html,new RegExp(`<a class="bh-hd-pl" data-tone="\\w+" href="/admin/hidra/jogador/${lia}">`),"a linha inteira abre o perfil");
  assert.doesNotMatch(html.split('class="bh-hd-pls"')[1]||"",/<b>0<\/b>|<b>1<\/b> PC|>Limpo</,"sem zeros, sem 1 PC e sem selo Limpo");
  assert.match(html,/bh-hd-pl-av" aria-hidden="true">L</,"inicial pula o símbolo do começo do nome");
  assert.ok(html.indexOf("! Lia Jogadora")<html.indexOf("Teo Quieto"),"conectado e com alerta vem primeiro");
  assert.match(html,/2 jogadores/);
});

test("contador filtra; clicar de novo tira; busca mantém o filtro e o vazio explica",async()=>{
  const onl=await (await get("/admin/hidra?aba=jogadores&st=online")).text();
  assert.match(onl,/! Lia Jogadora/);
  assert.doesNotMatch(onl,/Teo Quieto/);
  assert.match(onl,/data-tone="ok" href="\/admin\/hidra\?aba=jogadores" aria-current="true"/,"marcado e clicar de novo tira o filtro");
  assert.match(onl,/<input type="hidden" name="st" value="online">/,"a busca mantém o filtro");
  const ban=await (await get("/admin/hidra?aba=jogadores&st=banido")).text();
  assert.match(ban,/Ninguém encontrado/);
  assert.match(ban,/Limpar filtros/);
  assert.match(await (await get("/admin/hidra?aba=jogadores&q=ninguem-com-esse-nome")).text(),/Ninguém encontrado/);
  const odd=await (await get("/admin/hidra?aba=jogadores&st=%3Cscript%3E")).text();
  assert.doesNotMatch(odd,/<script>/,"filtro desconhecido é ignorado");
  assert.match(odd,/Teo Quieto/);
  const q=await (await get("/admin/hidra?aba=jogadores&q=Teo&st=online")).text();
  assert.match(q,/href="\/admin\/hidra\?aba=jogadores&amp;st=alerta&amp;q=Teo"/,"contadores mantêm a busca");
});

test("aba Banidos: título no meio, lista limpa com motivo e Tirar banimento; vazio explica",async()=>{
  const empty=await (await get("/admin/hidra?aba=banidos")).text();
  assert.match(empty,/class="bh-hd-wallhead"><span>Banidos<\/span>/);
  assert.match(empty,/<h2>Ninguém banido<\/h2>/);
  assert.doesNotMatch(empty,/<table/);
  hidra.ban(org,teo,"Cheat confirmado na telagem");
  const html=await (await get("/admin/hidra?aba=banidos")).text();
  assert.ok(html.includes(`<a class="bh-hd-pl-name" href="/admin/hidra/jogador/${teo}">Teo Quieto</a>`));
  assert.match(html,/Cheat confirmado na telagem/);
  assert.match(html,/action="\/admin\/hidra\/desbanir"/);
  assert.match(html,/Tirar banimento/);
  hidra.unban?.(org,teo);
});
