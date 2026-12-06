"use strict";
// Auditoria (2026-12-06, lacunas A2): o @ que um streamer troca não pode ser pego por outra conta
// logo em seguida (a overlay da live usa ?u=@ e o QR já impresso leva ao @). Por 90 dias o @
// antigo continua levando à MESMA conta e a página /@antigo manda (301) para o @ novo.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-handle-"));
process.env.DB_PATH=path.join(temp,"handle.sqlite");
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
const overlay=require("../src/routes/overlay");
const {createHttp}=require("../src/http");
const realFetch=global.fetch;
const streamer="8400000000000000001";
const outro="8400000000000000002";
let identity=streamer;
global.fetch=(url,options)=>{
  const u=String(url);
  if(u==="https://discord.com/api/v10/oauth2/token")
    return Promise.resolve(new Response(JSON.stringify({access_token:"fake-shortlived-oauth-token"}),{status:200}));
  if(u==="https://discord.com/api/v10/users/@me")
    return Promise.resolve(new Response(JSON.stringify({id:identity,username:"conta_"+identity.slice(-3),
      global_name:"Conta "+identity.slice(-3),avatar:null,bot:false}),{status:200}));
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
const get=url=>realFetch(base+url,{redirect:"manual"});

test("@ trocado: outra conta não pega por 90 dias; o @ antigo leva à mesma conta e redireciona",async()=>{
  await login(streamer);
  const other=await login(outro);
  assert.equal(hub.setHandle(streamer,"streamer.um"),"streamer.um");
  assert.equal(hub.setHandle(streamer,"streamer.dois"),"streamer.dois");

  // Outra conta tenta pegar o @ que acabou de ficar livre: recusado, com mensagem clara.
  assert.throws(()=>hub.setHandle(outro,"streamer.um"),/Esse @ foi usado por outra conta há pouco tempo\. Escolha outro\./);
  assert.throws(()=>hub.setHandle(outro,"STREAMER.UM"),/usado por outra conta/);
  // Pelo formulário: volta para a aba com o aviso certo (não o genérico "falha").
  const body=new URLSearchParams({csrf:other.session.csrf,handle:"streamer.um"});
  const form=await realFetch(base+"/perfil/handle",{method:"POST",redirect:"manual",
    headers:{"Content-Type":"application/x-www-form-urlencoded",Cookie:other.cookie},body});
  assert.equal(form.status,302);
  assert.match(form.headers.get("location"),/erro=handle-recente/);
  const page=await (await realFetch(base+form.headers.get("location").split("#")[0],{headers:{Cookie:other.cookie}})).text();
  assert.match(page,/Esse @ foi usado por outra conta há pouco tempo\. Escolha outro\./);

  // O @ antigo continua resolvendo para o streamer (a overlay ?u=antigo segue certa).
  assert.equal(hub.byHandle("streamer.um"),streamer);
  assert.equal(hub.byHandle("@Streamer.Um"),streamer);
  assert.equal(overlay.lerOpcoes(new URLSearchParams("u=streamer.um")).u,"streamer.um");
  const ov=await get("/overlay/divulgacao?u=streamer.um");
  assert.equal(ov.status,200);
  assert.match(await ov.text(),/blackholecup-bot\.squareweb\.app\/@streamer\.um/,"o QR da live leva ao @ antigo, que é do streamer");

  // /@antigo manda para /@novo (301), com o mesmo complemento do endereço.
  const old=await get("/@streamer.um");
  assert.equal(old.status,301);
  assert.equal(old.headers.get("location"),"/@streamer.dois");
  const oldQr=await get("/@streamer.um/qr.svg");
  assert.equal(oldQr.status,301);
  assert.equal(oldQr.headers.get("location"),"/@streamer.dois/qr.svg");
  assert.equal((await get("/@streamer.dois")).status,200);
});

test("a própria conta volta ao @ antigo; depois de 90 dias o @ fica livre para outra",async()=>{
  // streamer.um e streamer.dois já são do streamer (teste anterior). Ele volta ao primeiro.
  assert.equal(hub.setHandle(streamer,"streamer.um"),"streamer.um");
  assert.equal(hub.byHandle("streamer.um"),streamer);
  assert.equal((await get("/@streamer.um")).status,200);
  const back=await get("/@streamer.dois");
  assert.equal(back.status,301);
  assert.equal(back.headers.get("location"),"/@streamer.um");
  assert.throws(()=>hub.setHandle(outro,"streamer.dois"),/usado por outra conta/);

  // Conta nova com o mesmo nome do Discord não ganha o @ guardado no @ automático.
  const nova="8400000000000000003";
  community.syncDiscordProfile({id:nova,username:"streamer.dois",global_name:"Xará"});
  const auto=hub.hub(nova).handle;
  assert.ok(auto&&auto!=="streamer.dois",`@ automático não pega o guardado (veio ${auto})`);

  // Passados 90 dias, o @ volta a ficar livre para qualquer conta.
  store.run("UPDATE player_handle_history SET liberado_em=? WHERE handle=?",Date.now()-91*864e5,"streamer.dois");
  assert.equal(hub.setHandle(outro,"streamer.dois"),"streamer.dois");
  assert.equal(hub.byHandle("streamer.dois"),outro);
  assert.equal((await get("/@streamer.dois")).status,200);
});

// Revisão (2026-12-06): uma conta trocava 10 vezes (gaules, nobru, fallen...) e ficava com os 10
// nomes por 90 dias, e /@gaules levava para ela. Agora cada conta guarda SÓ o último @ que largou.
test("cada conta guarda só o último @ largado; os outros ficam livres e linha vencida some",async()=>{
  const conta="8400000000000000011",rival="8400000000000000012",velha="8400000000000000013";
  community.syncDiscordProfile({id:conta,username:"conta.onze",global_name:"Onze"});
  community.syncDiscordProfile({id:rival,username:"conta.doze",global_name:"Doze"});
  const nomes=["gaules","nobru","fallen","coldzera","loud.babi","cerol","piuzinho","tixinha","jukes","bak.cs"];
  for(const nome of nomes)assert.equal(hub.setHandle(conta,nome),nome);
  assert.equal(hub.setHandle(conta,"atacante.final"),"atacante.final");

  // Só o último @ largado (bak.cs) continua com a conta.
  const guardados=store.all("SELECT handle FROM player_handle_history WHERE discord_id=?",conta).map(r=>r.handle);
  assert.deepEqual(guardados,["bak.cs"]);
  assert.equal(hub.byHandle("bak.cs"),conta);
  assert.throws(()=>hub.setHandle(rival,"bak.cs"),/usado por outra conta/);
  const ultimo=await get("/@bak.cs");
  assert.equal(ultimo.status,301);
  assert.equal(ultimo.headers.get("location"),"/@atacante.final");

  // Os outros 9 não levam mais à conta: /@nome dá 404, sem redirecionar.
  for(const nome of nomes.slice(0,9)){
    assert.equal(hub.byHandle(nome),null,nome);
    const page=await get("/@"+nome);
    assert.equal(page.status,404,nome);
    assert.equal(page.headers.get("location"),null,nome);
  }
  // E ficam livres para outra conta.
  for(const nome of nomes.slice(0,9))assert.equal(hub.setHandle(rival,nome),nome);
  assert.equal(hub.byHandle("gaules"),null,"o rival largou gaules e guarda só o último que largou");
  assert.equal(hub.byHandle("tixinha"),rival);
  assert.equal(hub.byHandle("bak.cs"),conta,"a troca de outra conta não apaga o @ guardado da primeira");

  // Linha vencida (mais de 90 dias) sai da tabela na próxima troca de @ de qualquer conta.
  store.run("INSERT INTO player_handle_history(handle,discord_id,liberado_em) VALUES(?,?,?)","nick.velho",velha,Date.now()-91*864e5);
  assert.ok(store.row("SELECT 1 FROM player_handle_history WHERE handle=?","nick.velho"));
  assert.equal(hub.setHandle(rival,"rival.final"),"rival.final");
  assert.equal(store.row("SELECT 1 FROM player_handle_history WHERE handle=?","nick.velho"),undefined);
  assert.equal(hub.byHandle("bak.cs"),conta,"linha dentro dos 90 dias continua");
});
