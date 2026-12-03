"use strict";
/*
 * Memória que aprende (Frente 3 do plano mestre, dono, 2026-12-02): o servidor já guarda tudo o que cada PC e cada
 * conta mostraram; aqui ele liga os pontos com os banidos, sozinho, e o resultado entra no veredito (Frente 2):
 *
 *  - PC reincidente: 2 das 3 peças iguais a um PC banido já bloqueiam (ban grudento, activeBan). UMA peça igual
 *    (mesma placa-mãe, mesmo disco ou a mesma instalação do Windows) = alerta GRAVE "Peça de PC de conta banida".
 *    Confere quando um PC é pareado e, ao banir alguém, nos PCs das outras contas.
 *  - Discord de cheat: quem está num servidor que a staff marcou como de cheat recebe alerta MÉDIO (ao logar e
 *    quando o servidor é marcado). Servidores onde vários banidos estão viram SUGESTÃO para a staff marcar.
 *
 * Nada aqui bane: vira alerta, que soma no veredito e manda para a Fila de revisão. Cada alerta é dado uma vez
 * (mesmo motivo para a mesma conta em 60 dias não repete).
 */
const store=require("./store");
const hidra=require("./hidra-ac");

const DAY=86400000;
const ONCE_MS=60*DAY;
const PART_LABEL={hw_machine:"instalação do Windows",hw_board:"placa-mãe",hw_disk:"disco"};
const LEARN_MIN_BANNED=2;   // servidor sugerido: pelo menos 2 contas banidas nele…
const LEARN_MIN_SHARE=0.2;  // …e pelo menos 20% das contas do site que estão nele (o servidor oficial nunca entra)

/** PC ativo mais recente da conta (onde o alerta vai aparecer), ou null. */
function latestDevice(discordId){
  return store.row("SELECT * FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY last_seen DESC NULLS LAST,id DESC LIMIT 1",String(discordId))||null;
}
/** Dá o alerta uma vez só (mesmo código + detalhe para a mesma conta nos últimos 60 dias, aberto ou já decidido). */
function flagOnce(device,finding,now){
  const seen=store.row("SELECT 1 x FROM hidra_findings WHERE discord_id=? AND code=? AND detail=? AND last_seen>?",
    String(device.discord_id),finding.code,finding.detail,now-ONCE_MS);
  if(seen)return false;
  hidra.addFindings(device,{findings:[finding]},{now});
  return true;
}

// ---- PC reincidente ---------------------------------------------------------------------------
/** Peças deste PC iguais às de um PC banido de OUTRA conta. Retorna [{ban,parts}]. */
function bannedPartMatches(device){
  const parts=Object.keys(PART_LABEL).filter(c=>/^[a-f0-9]{64}$/.test(String(device[c]||"")));
  if(!parts.length)return [];
  const rows=store.all(`SELECT * FROM hidra_bans WHERE lifted_at IS NULL AND kind='machine' AND discord_id<>?
      AND (${parts.map(c=>c+"=?").join(" OR ")}) ORDER BY id DESC LIMIT 20`,String(device.discord_id),...parts.map(c=>device[c]));
  const out=[],seen=new Set();
  for(const b of rows){
    if(seen.has(b.discord_id))continue;
    seen.add(b.discord_id);
    out.push({ban:b,parts:parts.filter(c=>b[c]===device[c])});
  }
  return out;
}
function checkDevice(deviceId,{now=Date.now()}={}){
  const device=store.row("SELECT * FROM hidra_devices WHERE id=? AND revoked_at IS NULL",Number(deviceId));
  if(!device)return 0;
  let n=0;
  for(const {ban,parts} of bannedPartMatches(device)){
    const what=parts.map(c=>PART_LABEL[c]).join(" e ");
    if(flagOnce(device,{code:"HW_LINK_BANNED",severity:"high",label:"Peça de PC de conta banida",
      detail:`${what} igual ao PC de ${hidra.accountName(ban.discord_id)} (conta banida ${ban.discord_id})`},now))n++;
  }
  return n;
}
/** Depois de um banimento: PCs de outras contas com alguma peça igual aos PCs do banido. */
function afterBan(discordId,{now=Date.now()}={}){
  const machines=store.all("SELECT hw_machine,hw_board,hw_disk FROM hidra_bans WHERE lifted_at IS NULL AND kind='machine' AND discord_id=?",String(discordId));
  const ids=new Set();
  for(const m of machines){
    const parts=Object.keys(PART_LABEL).filter(c=>m[c]);
    if(!parts.length)continue;
    for(const d of store.all(`SELECT id FROM hidra_devices WHERE revoked_at IS NULL AND discord_id<>? AND (${parts.map(c=>c+"=?").join(" OR ")})`,
      String(discordId),...parts.map(c=>m[c])))ids.add(d.id);
  }
  let n=0;
  for(const id of ids)n+=checkDevice(id,{now});
  return n;
}

// ---- Discord de cheat -------------------------------------------------------------------------
/** Alerta médio para cada servidor marcado como de cheat em que a conta está. */
function guildAlerts(discordId,{now=Date.now()}={}){
  const device=latestDevice(discordId);
  if(!device)return 0; // sem Hidra não há veredito: a aba Discord do jogador continua mostrando
  let n=0;
  for(const g of store.all(`SELECT b.guild_id,b.name FROM discord_user_guilds g JOIN hidra_bad_guilds b ON b.guild_id=g.guild_id WHERE g.discord_id=?`,String(discordId)))
    if(flagOnce(device,{code:"DISCORD_CHEAT_GUILD",severity:"medium",label:"Está em Discord de cheat",detail:`${g.name} (${g.guild_id})`},now))n++;
  return n;
}
/** Servidor acabou de ser marcado: alerta em todos os membros que usam o Hidra. */
function guildMarked(guildId,{now=Date.now()}={}){
  let n=0;
  for(const m of store.all("SELECT DISTINCT discord_id FROM discord_user_guilds WHERE guild_id=?",String(guildId)))n+=guildAlerts(m.discord_id,{now});
  return n;
}
/** Servidores onde vários banidos estão (e ainda não marcados): sugestão para a staff. */
function learnedGuilds({limit=30}={}){
  const own=String(require("./config").config.guildId||"");
  const KW=require("./hidra-discord").keyword;
  return store.all(`SELECT g.guild_id,MAX(g.name) name,COUNT(DISTINCT g.discord_id) banned,
        (SELECT COUNT(DISTINCT o.discord_id) FROM discord_user_guilds o WHERE o.guild_id=g.guild_id) members
      FROM discord_user_guilds g
      WHERE EXISTS(SELECT 1 FROM hidra_bans b WHERE b.discord_id=g.discord_id AND b.kind='account' AND b.lifted_at IS NULL)
        AND NOT EXISTS(SELECT 1 FROM hidra_bad_guilds x WHERE x.guild_id=g.guild_id) AND g.guild_id<>?
      GROUP BY g.guild_id HAVING banned>=? ORDER BY banned*1.0/members DESC,banned DESC LIMIT ?`,own,LEARN_MIN_BANNED,Math.max(1,Number(limit)||30))
    .filter(g=>g.banned>=g.members*LEARN_MIN_SHARE)
    .map(g=>({...g,keyword:KW(g.name)}));
}

module.exports={checkDevice,afterBan,guildAlerts,guildMarked,learnedGuilds,bannedPartMatches,flagOnce,LEARN_MIN_BANNED,LEARN_MIN_SHARE};
