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

test("ranking: seletor com Geral, capa de cada jogo, busca e o jogo escolhido marcado",()=>{
  const html=rankingPage("valorant","jogadores");
  assert.match(html,/id="ranking-jogos"/);
  assert.match(html,/data-game-search="#ranking-jogos"/,"barra de busca ligada ao seletor");
  assert.match(html,/data-game-search-empty/,"aviso quando a busca não acha nada");
  assert.doesNotMatch(html,/bh-rk-game--all|>Geral</,"o card Geral foi removido do seletor");
  assert.match(html,/class="bh-gc bh-gc--sm is-on" href="\/ranking\?tipo=jogadores&amp;jogo=valorant#ranking-jogos" data-game="valorant" aria-current="page"/,"mesma carta da aba Jogos, compacta");
  assert.equal((html.match(/class="bh-gc bh-gc--sm/g)||[]).length,GAMES.length,"uma carta por jogo");
  assert.match(html,/class="bh-rk-stage" data-rk-ring/,"roda de jogos com setas");
  assert.match(html,/data-rk-prev/);assert.match(html,/data-rk-next/);
  assert.match(html,/class="bh-rk-slot is-front"[^>]*data-name="VALORANT"/,"o jogo escolhido abre na frente da roda");
  assert.match(html,/ui\/ranking-ring\.js/);
  assert.equal((html.match(/class="bh-gc-on"/g)||[]).length,1,"só o jogo escolhido tem o selo");
  assert.match(html,/Mostrando <b>VALORANT<\/b>/);
  for(const g of GAMES)assert.match(html,new RegExp(`data-game-search-name="[^"]*${g.tag}`),"cada jogo pode ser achado pela sigla: "+g.tag);
  assert.doesNotMatch(html,/bh-rk-filters/,"a fileira antiga de botões saiu");
  // A troca Jogadores/Guildas mantém o jogo escolhido; jogo inválido cai no Geral.
  assert.match(rankingPage("valorant","guildas"),/class="bh-gc bh-gc--sm is-on" href="\/ranking\?tipo=guildas&amp;jogo=valorant#ranking-jogos"/);
  assert.match(rankingPage("<x>","jogadores"),/Mostrando <b>Geral<\/b>/);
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
  const {myAccount:onlyAccount,settingsPage}=require("../web/components/account");const myAccount=(s,o)=>onlyAccount(s,o)+settingsPage(s,o);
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
