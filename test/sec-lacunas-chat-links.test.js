"use strict";
// Auditoria (2026-12-06, lacunas A5): o filtro de links do chat se contornava com vírgula ou ponto
// no fim, barra invertida, pontos de outras escritas (。．｡), caracteres invisíveis e domínios fora
// da lista. Ao mesmo tempo, conversa normal em português NÃO pode ser barrada.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-links-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const social=require("../src/social");
test.after(()=>store.db.close());

const BARRA=/só aceita links/;
const GOLPES=[
  // Contornos do filtro antigo.
  "https://golpe.com,","https://golpe.com.","olha isso https://golpe.com, corre","https://discord.gg\\convite",
  "https://evil。com","https://evil．com","https://evil｡com","https://golpe\u200b.com","golpe\u200b.com",
  "https://gol\u200dpe.xyz/premio","\u202ehttps://golpe.com","golpe\u2066.com\u2069","https:\\\\golpe.com","ＨＴＴＰＳ://ｇｏｌｐｅ.ｃｏｍ",
  // Domínios fora da lista antiga.
  "discord-nitro.gift","steamcommunity.de","pix-premio.com.ar","bit.do","login.dev","ganhe skins em steamcommunity.de agora",
  "resgate em discord-nitro.gift","bit.do/premio","t.me/golpe","wa.me/5511999999999","free-skins.top","premio.online/resgatar",
  "login.steam.de","golpe.tk","golpe.ml","golpe.ga","golpe.cf","golpe.gq","golpe.co","golpe.io","golpe.me/x",
  // Com esquema ou www., qualquer final conta.
  "https://golpe.qualquercoisa","http://pix.premio","www.golpe.zz","https://3232235777","https://youtube.com@golpe.xyz",
  "https://youtube.com.golpe.ru","https://yоutube.com/watch","http://golpe.com:8080/x",
  // Os que já eram barrados continuam.
  "ganhe skin em www.golpe.xyz/premio","entra no discord.gg/abc","https://golpe.com/premio"
];
const LINKS_OK=[
  "live: https://twitch.tv/blackhole","https://www.youtube.com/watch?v=abc123","youtu.be/abc123","https://blackholecup.com.br/@nick",
  "https://m.youtube.com/@canal","kick.com/canal","segue lá: https://x.com/perfil,","veja https://twitch.tv/canal.",
  "https://www.instagram.com/blackhole/","tiktok.com/@blackhole","WWW.YOUTUBE.COM/watch?v=1"
];
// Frases comuns de chat (sem espaço depois do ponto, números, placar, gírias) que não podem ser barradas.
const CONVERSA=[
  "ok.vamos","fim.depois","kkk.mano","vlw.mano","partida 2.5","R$ 10,50","3x1.gg?","gg wp","boa.gg","ganhamos.gg",
  "ok.me chama no privado","fim.de semana tem campeonato","fim.do jogo foi tenso","eu.to indo","to online agora",
  "entra na live hoje","valeu.top demais","ficou top","bora.jogar","sim.pode ser","rank.diamante","3x0 foi fácil",
  "vamo.que vamo","beleza.até mais","kkkkk.boa","nao.sei","joguei 3.5 horas","kd 1.25 na última","mira.top",
  "1.5k de dano","versão 2.0.1","amanhã.de tarde","gl hf","boa.gl","ok.co-op hoje?","pix de R$ 5,00 cai na hora?",
  "o placar ficou 13.11","às 20.30 começa","cs.go ainda?","tá.online?","vou.pro lobby","sala.vip",
  "manda o arquivo.zip da config","gravei no video.mov","https: é mais seguro","usa http e https"
];

test("golpes e contornos são barrados",()=>{
  for(const text of GOLPES)assert.throws(()=>social.checkLinks(text),BARRA,JSON.stringify(text));
});
test("links dos sites liberados continuam passando",()=>{
  for(const text of LINKS_OK)assert.doesNotThrow(()=>social.checkLinks(text),JSON.stringify(text));
});
test("conversa normal em português não é barrada",()=>{
  assert.ok(CONVERSA.length>=30);
  for(const text of CONVERSA)assert.doesNotThrow(()=>social.checkLinks(text),JSON.stringify(text));
});
test("pelo envio do chat: o contorno é barrado e a mensagem normal passa",()=>{
  const ids=["8700000000000000001","8700000000000000002"];
  for(const id of ids)community.syncDiscordProfile({id,username:"lk"+id.slice(-1),global_name:"Links "+id.slice(-1)});
  social.requestFriend(ids[0],null,ids[1]);social.answerFriend(ids[1],null,ids[0],true);
  const T0=Date.UTC(2027,0,10,12,0,0);
  assert.throws(()=>social.send(ids[0],null,ids[1],"pega o premio em https://evil。com",T0),BARRA);
  assert.throws(()=>social.send(ids[0],null,ids[1],"https://golpe.com,",T0+1000),BARRA);
  assert.equal(typeof social.send(ids[0],null,ids[1],"3x1.gg? ok.vamos",T0+2000).id,"number");
});
