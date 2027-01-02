"use strict";
// Seletor de jogo do ranking (placa com setas e lista, 1 Jan 2027) e vídeos de highlight no perfil.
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
const {ranked}=require("../src/game-popularity");

const cris="930000000000000001";
community.syncDiscordProfile({id:cris,username:"cris_h",global_name:"CRIS",avatar:null});
const profileOf=id=>JSON.parse(store.row("SELECT profile_json FROM user_accounts WHERE discord_id=?",id).profile_json||"{}");

test("ranking: placa do jogo escolhido, setas para os vizinhos e lista com todos os jogos",()=>{
  const html=rankingPage("valorant","jogadores");
  assert.match(html,/id="ranking-jogos"/);
  // A lista nativa (todos os jogos, com leitor de tela e teclado) substituiu a roda e a busca (dono, 1 Jan 2027).
  const placa=html.match(/<div class="bh-rk-faixa"[\s\S]*?<\/div>/)[0];
  assert.match(placa,/^<div class="bh-rk-faixa" data-game="valorant" role="group" aria-label="Jogo do ranking">/);
  const opcoes=[...placa.matchAll(/<option value="([^"]+)"( selected)?>([^<]+)<\/option>/g)];
  assert.match(placa,/<select aria-label="Escolher o jogo"[^>]*data-rk-jogo>/);
  assert.deepEqual(opcoes.map(o=>o[1]).sort(),GAMES.map(g=>"/ranking?tipo=jogadores&amp;jogo="+g.id).sort(),"uma opção por jogo");
  assert.deepEqual(opcoes.filter(o=>o[2]).map(o=>o[3]),["VALORANT"],"só o jogo escolhido marcado");
  assert.doesNotMatch(html,/>Geral<|Todos os jogos/,"sempre de um jogo: não há mais ranking geral");
  // As setas levam ao jogo do lado, dando a volta, e são links comuns sem JavaScript.
  const fila=ranked(),i=fila.findIndex(g=>g.id==="valorant"),lado=d=>fila[(i+d+fila.length)%fila.length];
  for(const [d,classe,rotulo] of [[-1,"is-volta","Jogo anterior"],[1,"is-vai","Próximo jogo"]])
    assert.ok(placa.includes(`<a class="${classe}" href="/ranking?tipo=jogadores&amp;jogo=${lado(d).id}" aria-label="${rotulo}: ${lado(d).name}">`),rotulo);
  assert.match(placa,new RegExp(`<b>VALORANT</b><small>${i+1} de ${GAMES.length}</small>`));
  assert.match(html,/src="\/ui\/ranking\.js/);
  assert.doesNotMatch(html,/bh-rk-filters|data-rk-ring|data-game-search/,"roda, busca e fileira antiga de botões saíram");
  // A troca Jogadores/Guildas mantém o jogo escolhido; jogo inválido cai no mais jogado.
  assert.match(html,/href="\/ranking\?tipo=guildas&amp;jogo=valorant"/);
  const guildas=rankingPage("valorant","guildas");
  assert.match(guildas,/<option value="\/ranking\?tipo=guildas&amp;jogo=valorant" selected>/);
  assert.match(guildas,/href="\/ranking\?tipo=guildas&amp;jogo=valorant" aria-current="page"/);
  const invalido=rankingPage("<x>","jogadores");
  assert.match(invalido,new RegExp(`class="bh-rk-faixa" data-game="${ranked()[0].id}"`));
  assert.doesNotMatch(invalido,/<x>/);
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
