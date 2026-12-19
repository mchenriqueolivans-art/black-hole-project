"use strict";
/*
 * Vencedores do último campeonato (dono, 19 Dez 2026): a tela inicial do launcher mostra o campeão, o time com os
 * cartões dos jogadores (nick, foto, guilda, nível), o pódio e o MVP em destaque.
 *
 * De onde vem:
 *  - campeonato por pontos/quedas: o registro leve gravado quando o pódio sai (tournament_archive), que continua
 *    existindo depois que o campeonato completo é apagado;
 *  - mata-mata: a chave com campeão (não passa pelo pódio oficial).
 * Campeonato em modo teste e cancelado não entram. Só dados que já são públicos na página do campeonato.
 * MVP é honesto: só aparece quando houve abates lançados (quem mais matou). Sem abates, o destaque vai para o time.
 */
const store=require("./store");

const MESES=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
const CACHE_MS=60000;
let cache=null;

/** "18 Dez" no horário de Brasília. */
function dataCurta(raw){
  const s=String(raw||"");
  const at=Date.parse(/^\d{4}-\d\d-\d\d \d/.test(s)?s.replace(" ","T")+"Z":s);
  if(!Number.isFinite(at))return "";
  const b=new Date(at-3*3600e3);
  return b.getUTCDate()+" "+MESES[b.getUTCMonth()];
}
const ID=/^\d{17,20}$/;
function nomeJogo(id){try{const g=require("./games").findGame(id);return g?String(g.name||g.title||id):"";}catch{return "";}}
function nomeGuilda(id){
  if(!id)return "";
  try{const g=require("./community").guild(id);return g?String(g.name||""):"";}catch{return "";}
}
/** Guilda do jogador quando o time não veio de uma guilda: a do jogo do campeonato, senão a primeira. */
function guildaDoJogador(discordId,gameId){
  if(!ID.test(String(discordId||"")))return "";
  try{
    const C=require("./community");
    let lista=[];try{lista=C.guildsForGame(String(discordId),gameId);}catch{lista=[];}
    if(!lista.length)lista=C.guildsFor(String(discordId));
    return lista[0]?String(lista[0].name||""):"";
  }catch{return "";}
}
function fotoDe(discordId,gameId){
  if(!ID.test(String(discordId||"")))return null;
  try{
    const r=store.row("SELECT photo_url FROM player_profiles WHERE discord_id=? AND game_id=?",String(discordId),String(gameId));
    const local=require("./player-profile-uploads").localPlayerPhoto(r&&r.photo_url);
    if(local)return paraLauncher(local);
  }catch{/* segue para o avatar */}
  // Avatar padrão do Discord (o logo) fica de fora: o card mostra as iniciais.
  try{const C=require("./community");const a=C.account(String(discordId));const u=a?C.avatarUrl(a)||null:null;return u&&!/\/embed\/avatars\//.test(u)?u:null;}catch{return null;}
}
function nivelDe(discordId){
  if(!ID.test(String(discordId||"")))return null;
  try{return require("./missions").nivelAtual(String(discordId))||1;}catch{return null;}
}
/** O nick que o jogador usou no campeonato; sem ele, o nome do perfil do jogo. */
function nomeDe(discordId,gameId,nick){
  if(String(nick||"").trim())return String(nick).trim();
  if(ID.test(String(discordId||"")))try{const n=require("./social").displayName(String(discordId),gameId);if(n)return String(n);}catch{/* segue */}
  return "Jogador";
}
function jogador({discordId,nome,gameId,guildaTime,kills,capitao}){
  const id=ID.test(String(discordId||""))?String(discordId):null;
  return {nome:nomeDe(id,gameId,nome).slice(0,40),foto:fotoDe(id,gameId),nivel:nivelDe(id),
    guilda:(guildaTime||guildaDoJogador(id,gameId)).slice(0,60),kills:Number.isFinite(Number(kills))?Number(kills):null,capitao:Boolean(capitao)};
}

/**
 * Campeonato criado por jogador só vira "último campeão" na tela inicial do launcher de todos com pelo menos 4 times
 * (rodada de testes, 19 Dez 2026: R$ 1,00 e 1 time punham qualquer título lá).
 */
const MIN_EQUIPES_JOGADOR=4;
const doJogador=id=>{try{return Boolean(store.row("SELECT 1 x FROM campeonato_jogador WHERE tournament_id=?",Number(id)));}catch{return false;}};
/** Campeonato por pontos com o pódio publicado (registro leve). */
function doArquivo(){
  const a=store.row(`SELECT a.* FROM tournament_archive a LEFT JOIN tournaments t ON t.id=a.tournament_id
    WHERE COALESCE(t.test_mode,0)=0 AND COALESCE(t.status,'closed')<>'cancelled' AND a.champion_team<>''
      AND (COALESCE(a.total_teams,0)>=${MIN_EQUIPES_JOGADOR} OR NOT EXISTS(SELECT 1 FROM campeonato_jogador c WHERE c.tournament_id=a.tournament_id))
    ORDER BY a.finished_at DESC,a.id DESC LIMIT 1`);
  if(!a)return null;
  const times=store.all("SELECT position,team_name,guild_id,points,kills FROM tournament_archive_teams WHERE archive_id=? ORDER BY position LIMIT 3",a.id);
  const players=store.all("SELECT position,discord_id,game_name,team_name,team_position,guild_id,kills,games FROM tournament_archive_players WHERE archive_id=? ORDER BY position",a.id);
  const guildaCampeao=nomeGuilda(times[0]&&times[0].guild_id);
  const doCampeao=players.filter(p=>Number(p.team_position)===1);
  const top=players.find(p=>Number(p.games)>0&&Number(p.kills)>0)||null;
  return {
    id:Number(a.tournament_id),titulo:String(a.title),jogo:nomeJogo(a.game_id),jogo_id:String(a.game_id),
    data:dataCurta(a.finished_at),quando:String(a.finished_at),formato:"pontos",equipes:Number(a.total_teams)||times.length,
    campeao:{time:String(a.champion_team),guilda:guildaCampeao,pontos:times[0]?Number(times[0].points):null,
      // O MVP do time campeão já tem o card do meio: não repete nos lados. (O registro leve não guarda quem era o capitão.)
      jogadores:doCampeao.filter(p=>!top||p!==top).slice(0,6).map(p=>jogador({discordId:p.discord_id,nome:p.game_name,gameId:a.game_id,guildaTime:guildaCampeao,kills:p.kills}))},
    podio:times.map(x=>({pos:Number(x.position),time:String(x.team_name),guilda:nomeGuilda(x.guild_id),pontos:Number(x.points)})),
    mvp:top?{...jogador({discordId:top.discord_id,nome:top.game_name,gameId:a.game_id,guildaTime:nomeGuilda(top.guild_id),kills:top.kills}),
      time:String(top.team_name||"")}:null,
  };
}

/** Mata-mata com campeão na chave (últimos 60 dias). */
function daChave(){
  const desde=new Date(Date.now()-60*86400000).toISOString();
  const lista=store.all(`SELECT * FROM tournaments WHERE status='closed' AND format='mata-mata' AND COALESCE(test_mode,0)=0
    AND starts_at>=? ORDER BY starts_at DESC LIMIT 20`,desde);
  const B=require("./brackets");
  for(const t of lista){
    let b=null;try{b=B.build(t.id);}catch{b=null;}
    if(!b||!b.champion)continue;
    if(doJogador(t.id)&&Number(b.teams)<MIN_EQUIPES_JOGADOR)continue;
    const regs=store.all("SELECT id,team_name,esports_guild_id,captain_discord_id FROM registrations WHERE tournament_id=? AND status='confirmed'",t.id);
    const reg=id=>regs.find(r=>Number(r.id)===Number(id))||null;
    const camp=reg(b.champion.reg);
    const fin=b.rounds&&b.rounds.length?b.rounds[b.rounds.length-1].matches[0]:null;
    const viceId=fin&&fin.a&&fin.b?(Number(fin.a.reg)===Number(b.champion.reg)?fin.b.reg:fin.a.reg):null;
    const vice=viceId?reg(viceId):null;
    const guildaCampeao=nomeGuilda(camp&&camp.esports_guild_id);
    const ps=camp?store.all("SELECT id,game_name,discord_id,role FROM players WHERE registration_id=? ORDER BY id",camp.id):[];
    let top=null;
    try{top=store.playerResults(t.id).find(p=>Number(p.games)>0&&Number(p.kills)>0)||null;}catch{top=null;}
    const topConta=top?(store.row("SELECT discord_id d,registration_id r FROM players WHERE id=?",top.player_id)||{}):{};
    return {
      id:Number(t.id),titulo:String(t.title),jogo:nomeJogo(t.game_id),jogo_id:String(t.game_id),
      data:dataCurta(t.starts_at),quando:String(t.starts_at),formato:"mata-mata",equipes:regs.length,
      campeao:{time:String(b.champion.name),guilda:guildaCampeao,pontos:null,
        jogadores:ps.filter(p=>!top||Number(p.id)!==Number(top.player_id)).slice(0,6).map(p=>jogador({discordId:p.discord_id,nome:p.game_name,gameId:t.game_id,guildaTime:guildaCampeao,capitao:p.role==="capitão"}))},
      podio:[{pos:1,time:String(b.champion.name),guilda:guildaCampeao,pontos:null}]
        .concat(vice?[{pos:2,time:String(vice.team_name),guilda:nomeGuilda(vice.esports_guild_id),pontos:null}]:[]),
      mvp:top?{...jogador({discordId:topConta.d,nome:top.game_name,gameId:t.game_id,guildaTime:nomeGuilda((reg(topConta.r)||{}).esports_guild_id),kills:top.kills}),time:String(top.team_name||"")}:null,
    };
  }
  return null;
}

/**
 * Foto em JPG para o launcher (WPF não abre WebP em todo Windows). /launcher/foto/<nome>.jpg → a mesma foto de
 * /uploads/jogadores/<nome>.(webp|png|jpg), reduzida a 420 px de largura. Guarda as últimas 80 na memória.
 */
const FOTO=/^\/launcher\/foto\/(\d{16,22}-[a-f0-9]{32})\.jpg$/;
const fotos=new Map();
async function fotoJpg(pathname){
  const m=FOTO.exec(String(pathname||""));
  if(!m)return null;
  if(fotos.has(m[1])){const v=fotos.get(m[1]);fotos.delete(m[1]);fotos.set(m[1],v);return v;}
  const fs=require("node:fs"),path=require("node:path");
  const dir=path.resolve(path.join(path.dirname(path.resolve(process.env.DB_PATH||"./data/winnerscup.sqlite")),"uploads","jogadores"));
  let src=null;
  for(const ext of ["webp","png","jpg"]){
    const f=path.join(dir,m[1]+"."+ext);
    try{const st=fs.lstatSync(f);if(st.isFile()&&!st.isSymbolicLink()&&st.size<=10*1024*1024){src=f;break;}}catch{/* tenta a próxima */}
  }
  if(!src)return null;
  // Só fotos que estão num perfil (não serve arquivo solto da pasta).
  if(!store.row("SELECT 1 x FROM player_profiles WHERE photo_url LIKE ? LIMIT 1","/uploads/jogadores/"+m[1]+".%"))return null;
  let out=null;
  try{
    const L=require("@napi-rs/canvas");
    const img=await L.loadImage(fs.readFileSync(src));
    const w=Math.min(420,img.width||420),h=Math.max(1,Math.round((img.height||420)*w/(img.width||420)));
    const c=L.createCanvas(w,h);c.getContext("2d").drawImage(img,0,0,w,h);
    out=await c.encode("jpeg",84);
  }catch(error){console.error("[VENCEDORES] foto",error&&error.message);return null;}
  fotos.set(m[1],out);
  while(fotos.size>80)fotos.delete(fotos.keys().next().value);
  return out;
}
/** Troca o endereço da foto do site pelo JPG do launcher (o avatar do Discord já é PNG e fica como está). */
function paraLauncher(url){
  const m=/^\/uploads\/jogadores\/(\d{16,22}-[a-f0-9]{32})\.(png|jpg|webp)$/.exec(String(url||""));
  return m?"/launcher/foto/"+m[1]+".jpg":url;
}

/** O campeonato terminado mais recente, ou null quando ainda não houve campeão. */
function ultimo(now=Date.now()){
  if(cache&&now-cache.at<CACHE_MS)return cache.v;
  let v=null;
  try{
    const a=doArquivo(),b=daChave();
    const at=x=>{if(!x)return -1;const s=String(x.quando);const n=Date.parse(/^\d{4}-\d\d-\d\d \d/.test(s)?s.replace(" ","T")+"Z":s);return Number.isFinite(n)?n:0;};
    v=at(a)>=at(b)?a:b;
    if(v){v.link="/torneio/"+v.id;delete v.quando;}
  }catch(error){console.error("[VENCEDORES]",error&&error.message);v=null;}
  cache={at:now,v};
  return v;
}
function limparCache(){cache=null;}
module.exports={ultimo,limparCache,dataCurta,fotoJpg};
