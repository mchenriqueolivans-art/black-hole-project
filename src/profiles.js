"use strict";
// Perfis competitivos por jogo (Plano Mestre, Fase 1).
// Um perfil pertence a uma conta Discord E a um jogo; dados de jogos diferentes
// nunca se misturam: toda leitura e escrita exige o game_id.
const community=require("./community"); // garante contas + migrações aplicadas
const store=require("./store");
const games=require("./games");
const {safePlayerPhotoReference,removePlayerProfilePhoto}=require("./player-profile-uploads");
const {semDirecao}=require("./security");
// Arquivo local enviado pela própria conta (o nome começa pelo ID do Discord).
const ownPhoto=(id,url)=>typeof url==="string"&&url.startsWith(`/uploads/jogadores/${String(id)}-`);

const PLATFORMS=Object.freeze(["pc","playstation","xbox","mobile","switch"]);
const REGIONS=Object.freeze(["BR","LATAM","NA","EU","ASIA","OCE"]);

function text(value,max,label){
  // Sem controles de direção (auditoria, 2026-12-06): o apelido não aparece invertido no chat nem no convite.
  const clean=semDirecao(value||"").normalize("NFKC").trim().replace(/\s+/g," ");
  if(clean.length>max||/[\u0000-\u001f\u007f<>]/.test(clean))
    throw new Error(`${label} inválido (até ${max} caracteres, sem < ou >).`);
  return clean;
}

function profile(discordId,gameId){
  const game=games.findGame(gameId);
  if(!game)return null;
  return store.row("SELECT * FROM player_profiles WHERE discord_id=? AND game_id=?",String(discordId),game.id)||null;
}

function profilesFor(discordId){
  return store.all("SELECT * FROM player_profiles WHERE discord_id=? ORDER BY game_id",String(discordId));
}

function profilesByGame(gameId,limit=50){
  const id=games.requireGame(gameId);
  const max=Math.max(1,Math.min(200,Number(limit)||50));
  return store.all(`SELECT p.*,a.display_name,a.avatar_hash FROM player_profiles p
    JOIN user_accounts a ON a.discord_id=p.discord_id
    WHERE p.game_id=? ORDER BY p.nickname COLLATE NOCASE LIMIT ?`,id,max);
}

/** Cria ou atualiza o perfil de uma conta em UM jogo. 'legacy' não é aceito. */
function saveProfile(discordId,gameId,values={}){
  const game=games.requireGame(gameId);
  if(!community.account(discordId))throw new Error("Entre com Discord antes de criar um perfil de jogador.");
  const nickname=text(values.nickname,32,"Apelido");
  if(nickname.length<2)throw new Error("Apelido deve ter ao menos 2 caracteres.");
  const ingameId=text(values.ingameId,40,"ID no jogo");
  const platform=String(values.platform||"").trim().toLowerCase();
  if(platform&&!PLATFORMS.includes(platform))throw new Error("Plataforma inválida.");
  const region=String(values.region||"").trim().toUpperCase();
  if(region&&!REGIONS.includes(region))throw new Error("Região inválida.");
  // Sem photoUrl a foto atual fica como está. Com photoUrl, só vale "" (sem foto)
  // ou um arquivo enviado por ESTA conta: nada de link externo nem foto alheia.
  const keepPhoto=values.photoUrl===undefined;
  let photoUrl="";
  if(!keepPhoto){
    photoUrl=safePlayerPhotoReference(values.photoUrl);
    if(photoUrl===null||(photoUrl&&!ownPhoto(discordId,photoUrl)))
      throw new Error("Foto do jogador inválida: envie uma imagem pelo painel.");
  }
  const previous=profile(discordId,game);
  const saved=store.tx(()=>{
    store.run(`INSERT INTO player_profiles(discord_id,game_id,nickname,ingame_id,platform,region,photo_url)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(discord_id,game_id) DO UPDATE SET
      nickname=excluded.nickname,ingame_id=excluded.ingame_id,platform=excluded.platform,
      region=excluded.region,photo_url=CASE WHEN ? THEN player_profiles.photo_url ELSE excluded.photo_url END,
      updated_at=CURRENT_TIMESTAMP`,
      String(discordId),game,nickname,ingameId,platform,region,photoUrl,keepPhoto?1:0);
    store.audit("profile.saved",null,String(discordId),game);
    return profile(discordId,game);
  });
  // Foto trocada ou removida: o arquivo antigo desta conta não fica órfão no disco.
  const finalPhoto=saved?.photo_url||"";
  if(previous?.photo_url&&previous.photo_url!==finalPhoto&&ownPhoto(discordId,previous.photo_url)){
    try{removePlayerProfilePhoto(previous.photo_url);}catch{/* o perfil já foi salvo */}
  }
  return saved;
}

function removeProfile(discordId,gameId){
  const game=games.requireGame(gameId);
  const previous=store.row("SELECT photo_url FROM player_profiles WHERE discord_id=? AND game_id=?",String(discordId),game);
  const result=store.run("DELETE FROM player_profiles WHERE discord_id=? AND game_id=?",String(discordId),game);
  if(result.changes){
    store.audit("profile.removed",null,String(discordId),game);
    if(ownPhoto(discordId,previous?.photo_url)){
      try{removePlayerProfilePhoto(previous.photo_url);}catch{/* o perfil já foi removido */}
    }
  }
  return result.changes>0;
}

module.exports={PLATFORMS,REGIONS,profile,profilesFor,profilesByGame,saveProfile,removeProfile};
