"use strict";
// Canais sempre ativos (dono, 2026-12-02): o Discord esconde de membros novos os canais
// parados. A cada 5 dias sem mensagem, o bot manda um "." silencioso e apaga na hora.
// Só mexe em canal de texto parado: canal com conversa recente fica intocado.
// Desligar: variável CANAIS_ATIVOS=off.
const {ChannelType,PermissionFlagsBits,MessageFlags,SnowflakeUtil}=require("discord.js");

const DIA=24*60*60*1000;
const PARADO_MS=5*DIA;
const CHECA_MS=6*60*60*1000;
const TIPOS=new Set([ChannelType.GuildText,ChannelType.GuildAnnouncement]);
const ultimoPing=new Map(); // canal -> quando o bot deu o último ponto (cobre o caso do Discord "esquecer" a mensagem apagada)

const quando=id=>{try{return id?Number(SnowflakeUtil.timestampFrom(id)):0;}catch{return 0;}};

// Decide se o canal precisa do ponto: parado há 5 dias ou mais, contando a última mensagem e o último ponto.
function precisaPing({lastMessageId,createdTimestamp},agora,pingAnterior=0){
  const ultimo=Math.max(quando(lastMessageId),Number(pingAnterior)||0,lastMessageId?0:Number(createdTimestamp)||0);
  return agora-ultimo>=PARADO_MS;
}

async function rodada(client,guildId,agora=Date.now()){
  const guild=await client.guilds.fetch(guildId);
  const me=await guild.members.fetchMe();
  const canais=await guild.channels.fetch();
  let feitos=0;
  for(const c of canais.values()){
    if(!c||!TIPOS.has(c.type)) continue;
    const perm=c.permissionsFor(me);
    if(!perm?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages])) continue;
    if(!precisaPing(c,agora,ultimoPing.get(c.id))) continue;
    try{
      const msg=await c.send({content:".",flags:MessageFlags.SuppressNotifications,allowedMentions:{parse:[]}});
      ultimoPing.set(c.id,agora);
      await msg.delete().catch(e=>console.warn("[canais-ativos] não apagou em #"+c.name+":",e.message));
      feitos++;
    }catch(e){console.warn("[canais-ativos] #"+c.name+":",e.message);}
    await new Promise(r=>setTimeout(r,1500)); // calma com o limite do Discord
  }
  if(feitos) console.info(`[canais-ativos] ${feitos} canal(is) parado(s) reativado(s)`);
  return feitos;
}

function iniciar(client,guildId){
  if(String(process.env.CANAIS_ATIVOS||"").toLowerCase()==="off") return;
  const vez=()=>rodada(client,guildId).catch(e=>console.warn("[canais-ativos]",e.message));
  setTimeout(vez,2*60*1000).unref?.();
  setInterval(vez,CHECA_MS).unref?.();
}

module.exports={iniciar,rodada,precisaPing,PARADO_MS};
