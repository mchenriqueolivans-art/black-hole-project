"use strict";
// 2026-11-23: seletor de jogo do ranking (capas + busca) e vídeos de highlight no perfil.
const test=require("node:test");
const assert=require("node:assert/strict");
const os=require("node:os"),path=require("node:path"),fs=require("node:fs");

const dir=fs.mkdtempSync(path.join(os.tmpdir(),"bh-rkhl-"));
process.env.DB_PATH=path.join(dir,"rkhl.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";

const community=require("../src/community");
const store=require("../src/store");
const identity=require("../web/components/identity");
const {rankingPage}=require("../web/components/ranking");
const {GAMES}=require("../src/games");

const cris="930000000000000001";
community.syncDiscordProfile({id:cris,username:"cris_h",global_name:"CRIS",avatar:null});
const profileOf=id=>JSON.parse(store.row("SELECT profile_json FROM user_accounts WHERE discord_id=?",id).profile_json||"{}");

test("ranking: fileira de jogos com miniatura leve, jogo escolhido marcado e lista logo abaixo (2026-12-01)",()=>{
  const html=rankingPage("valorant","jogadores");
  assert.match(html,/id="ranking-jogos"/);
  assert.match(html,/<nav class="bh-rk-games" aria-label="Escolher jogo do ranking">/,"fileira de botões no lugar da roda");
  assert.doesNotMatch(html,/data-rk-ring|ranking-ring\.js/,"a roda 3D saiu");
  assert.equal((html.match(/class="bh-rk-chip"/g)||[]).length,GAMES.length,"um botão por jogo");
  assert.match(html,/class="bh-rk-chip" data-game="valorant" href="\/ranking\?tipo=jogadores&amp;jogo=valorant#ranking-jogos" aria-current="page"/);
  assert.equal((html.match(/aria-current="page"/g)||[]).filter(()=>true).length,2,"marca o jogo e o tipo (Jogadores)");
  assert.match(html,/images\/jogo-valorant-chip\.webp/,"miniatura pequena (não a capa de 400px)");
  assert.doesNotMatch(html,/-thumb\.webp/);
  assert.doesNotMatch(html,/>Geral</,"sem botão Geral, como antes");
  assert.match(html,/Mostrando <b>VALORANT<\/b>/);
  // A troca Jogadores/Guildas mantém o jogo escolhido; jogo inválido cai no Geral.
  assert.match(rankingPage("valorant","guildas"),/data-game="valorant" href="\/ranking\?tipo=guildas&amp;jogo=valorant#ranking-jogos" aria-current="page"/);
  assert.match(rankingPage("<x>","jogadores"),/Mostrando <b>Geral<\/b>/);
});

test("ranking: quem ainda não jogou mostra traço, não zero",()=>{
  const html=rankingPage("","jogadores");
  assert.match(html,/<b>—<\/b><small>abates<\/small>/);
  assert.doesNotMatch(html,/<b>0<\/b><small>abates<\/small>/);
});

test("highlights: só https, no máximo 4, preservados quando o formulário não manda o campo",()=>{
  assert.throws(()=>community.updateFicha(cris,{highlights:[{url:"http://inseguro.example/v",title:"x"}]}),/https/);
  assert.throws(()=>community.updateFicha(cris,{highlights:[{url:"javascript:alert(1)"}]}),/https/);
  assert.throws(()=>community.updateFicha(cris,{highlights:[{url:"",title:"Sem link"}]}),/link/i);
  community.updateFicha(cris,{highlights:Array.from({length:6},(_,i)=>({url:"https://clips.twitch.tv/c"+i,title:"Jogada <b>"+i}))});
  const saved=profileOf(cris).highlights;
  assert.equal(saved.length,4);
  assert.equal(saved[0].url,"https://clips.twitch.tv/c0");
  assert.doesNotMatch(saved[0].title,/[<>]/,"título sem < >");
  community.updateFicha(cris,{device:"PC"});
  assert.equal(profileOf(cris).highlights.length,4,"salvar a ficha sem os campos não apaga os vídeos");
  community.updateFicha(cris,{highlights:[]});
  assert.equal(profileOf(cris).highlights,undefined,"lista vazia remove");
});

test("highlights: YouTube ganha miniatura, outras plataformas abrem em nova aba",()=>{
  community.updateFicha(cris,{highlights:[{url:"https://www.youtube.com/watch?v=dQw4w9WgXcQ",title:"Clutch 1v4"},{url:"https://www.tiktok.com/@cris/video/1"}]});
  const extras=identity.extrasOf({profile:profileOf(cris)});
  assert.equal(extras.highlights[0].thumb,"https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  assert.equal(extras.highlights[1].platform,"TikTok");
  const grid=identity.highlightsGrid(extras.highlights);
  assert.match(grid,/Clutch 1v4/);
  assert.match(grid,/Highlight em TikTok/);
  assert.match(grid,/target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(grid,/<iframe/,"a CSP não permite iframe");
  assert.equal(identity.highlightView("http://x.example"),null);
});

test("highlights aparecem no perfil público e em Meu perfil, com os campos no formulário",()=>{
  const {playerProfile}=require("../web/components/profile");
  const {myAccount}=require("../web/components/account");
  const pub=playerProfile(cris);
  assert.match(pub,/id="highlights"/);
  assert.match(pub,/Clutch 1v4/);
  const session={userId:cris,csrf:"x".repeat(32),username:"cris_h",displayName:"CRIS",avatar:""};
  const mine=myAccount(session,{});
  assert.match(mine,/data-hl-section/);
  for(const n of [1,2,3,4])assert.match(mine,new RegExp(`name="highlight_url_${n}"`));
  assert.match(mine,/value="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ"/);
  community.updateFicha(cris,{highlights:[]});
  assert.doesNotMatch(playerProfile(cris),/id="highlights"/,"perfil público sem vídeos não mostra a seção vazia");
});
