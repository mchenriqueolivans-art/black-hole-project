"use strict";
// Imagens mais leves e imagem principal com prioridade (auditoria de desempenho, 14 Dez 2026).
// Versões reduzidas da MESMA arte (sem recorte), registradas no site; os originais continuam.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-img-"));
process.env.DB_PATH=path.join(temp,"img.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const {assetUrl}=require("../src/static-assets");
const {createHttp}=require("../src/http");

const GAMES=["fate-trigger","valorant","superhero","gta-vi","free-fire","fortnite","el-rush","capa-hero"];
const IMAGES=path.join(__dirname,"..","web","images");
const NEW_FILES=[
  ...GAMES.flatMap(g=>[`jogo-${g}-600.webp`,`jogo-${g}-cover.webp`]),
  // Cada arte de tipo de campeonato tem a de 800 px e a de 320 px (celular).
  ...fs.readdirSync(IMAGES).filter(f=>/^tipo-.*(?<!-800|-320)\.webp$/.test(f)).flatMap(f=>[800,320].map(w=>f.replace(/\.webp$/,`-${w}.webp`))),
  "painel-optimizer-simbolo-128.webp","painel-core-simbolo-128.webp","painel-anticheat-simbolo-128.webp",
  "hermes-logo-96.webp","vct-champions-istanbul.webp"];

let server,base;
const page=async url=>{const r=await fetch(base+url,{redirect:"manual"});assert.equal(r.status,200,url);return r.text();};
test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  community.syncDiscordProfile({id:"5555555555555555555",username:"org",global_name:"Org",avatar:"0123456789abcdef0123456789abcdef"});
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:"5555555555555555555",title:"Copa VLR",gameId:"valorant",
    startsAt:"2027-01-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  store.updateStatus(t.id,"open","5555555555555555555");
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("versões reduzidas existem e estão liberadas no site; originais continuam",()=>{
  for(const f of NEW_FILES){
    assert.ok(fs.existsSync(path.join(IMAGES,f)),f+" existe");
    assert.doesNotThrow(()=>assetUrl("images/"+f),f+" registrada em PUBLIC_FILES (src/static-assets.js)");
    const original=f.replace(/-(600|cover|800|320|128|96)\.webp$/,".webp").replace("istanbul.webp","istanbul.jpg");
    assert.ok(fs.existsSync(path.join(IMAGES,original)),original+" (original) continua");
  }
});

test("/ranking: capa do jogo escolhido com prioridade alta e fotos do Discord em 128 px",async()=>{
  const html=await page("/ranking");
  // Uma capa só (dono, 1 Jan 2027, "Placa do jogo"): faixa leve no celular, placa no computador.
  const capas=html.match(/<div class="bh-rk-faixa"[\s\S]*?<\/picture>/g)||[];
  assert.equal(capas.length,1);
  assert.match(capas[0],/<source media="\(max-width:760px\)" srcset="\/images\/jogo-[a-z-]+-faixa\.webp\?v=[^"]+">/);
  assert.match(capas[0],/<img src="\/images\/jogo-[a-z-]+-(?:placa|600)\.webp\?v=[^"]+"[^>]*fetchpriority="high"/);
  assert.doesNotMatch(capas[0],/loading="lazy"/);
  assert.match(html,/class="bh-rk-avatar" src="https:\/\/cdn\.discordapp\.com\/avatars\/5555555555555555555\/[a-f0-9]{32}\.webp\?size=128"/);
});

test("/jogo/:id: módulos com prioridade alta e CSS próprio da escolha",async()=>{
  const html=await page("/jogo/valorant");
  // Padrão do projeto (2 Jan 2027): as 3 placas em todos os jogos; Partida Valendo fica "Em breve" onde não está ligada.
  assert.equal((html.match(/class="bh-game-module-art"[^>]*fetchpriority="high"/g)||[]).length,3);
  assert.match(html,/class="bh-game-module is-breve" aria-disabled="true"/);
  assert.match(html,/href="\/game-choose\.css\?v=/);
});

test("/jogo/:id/campeonatos e /guildas: capa lateral e capa pequena usam as versões reduzidas",async()=>{
  const side=await page("/jogo/valorant/campeonatos");
  assert.match(side,/<img src="\/images\/jogo-valorant-600\.webp\?v=[^"]+" srcset="\/images\/jogo-valorant-thumb\.webp\?v=[^"]+ 400w, \/images\/jogo-valorant-600\.webp\?v=[^"]+ 600w" sizes="\(min-width:900px\) 220px, 180px" alt="" fetchpriority="high">/);
  // Cartão do campeonato: arte de 800 px em tela 1x, a de 1200 continua no srcset para tela 2x; no celular a miniatura de 320.
  assert.match(side,/<img src="\/images\/tipo-valorant-[a-z-]+-800\.webp\?v=[^"]+" srcset="[^"]+-320\.webp\?v=[^" ]+ 320w, [^" ]+-800\.webp\?v=[^" ]+ 800w, [^" ]+ 1200w" sizes="\(max-width:899px\) 110px, 520px"/);
  // Caixa "Próxima copa": mesma arte de 800 px do cartão (uma vez só no cache), nunca a de 1200.
  const next=side.match(/class="bh-gx-next-art" src="([^"]+)"/);
  if(next)assert.match(next[1],/-800\.webp\?v=/);
  const guilds=await page("/jogo/valorant/guildas");
  assert.match(guilds,/<img class="bh-gg-cover" src="\/images\/jogo-valorant-cover\.webp\?v=[^"]+" alt="" width="224" height="299">/);
});

test("/campeonatos: carrossel oferece a miniatura no srcset sem trocar o src",async()=>{
  const html=await page("/campeonatos");
  assert.match(html,/<img class="bh-gc-art" src="\/images\/jogo-valorant\.webp\?v=[^"]+" srcset="\/images\/jogo-valorant-thumb\.webp\?v=[^"]+ 400w, \/images\/jogo-valorant\.webp\?v=[^"]+ 900w" sizes="[^"]*100vw"/);
});

test("/launcher, /loja e /otimizador: imagem do topo com prioridade, ícones e logo pequenos",async()=>{
  const launcher=await page("/launcher");
  assert.match(launcher,/class="bhl-hero-img"[^>]*width="1400" height="467" fetchpriority="high"/);
  assert.equal((launcher.match(/simbolo-128\.webp\?v=[^"]+" alt="" width="58" height="58"/g)||[]).length,3);
  assert.match(await page("/loja"),/class="bh-hx-bg"[^>]*fetchpriority="high"/);
  const opt=await page("/otimizador");
  assert.match(opt,/class="bh-brand-img" src="\/images\/hermes-logo-96\.webp\?v=/);
  assert.match(opt,/src="\/images\/hermes-logo\.webp\?v=[^"]+"[^>]*width="440" height="440" fetchpriority="high"/);
});
