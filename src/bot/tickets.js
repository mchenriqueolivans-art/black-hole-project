"use strict";
/*
 * Tickets do servidor de suporte HIDRA (dono, 2026-12-12).
 *
 * Painel no canal abrir-ticket com um menu de seleção (Suporte, Feedback, Bug, Reembolso, Dúvidas, Parceria).
 * Escolher abre um canal privado na mesma categoria do painel, visível só para quem abriu, o cargo de suporte e o bot.
 * Uma pessoa tem no máximo 1 ticket aberto. O tópico do canal guarda "ticket:<id do Discord>:<tipo>" (é como o bot
 * sabe de quem é o ticket, sem banco). Fechar: quem abriu, o cargo de suporte ou quem pode gerenciar canais.
 * Nada aqui lança para fora: um erro vira resposta efêmera.
 */
const {EmbedBuilder,ActionRowBuilder,StringSelectMenuBuilder,ButtonBuilder,ButtonStyle,ChannelType,PermissionFlagsBits,MessageFlags}=require("discord.js");

const TIPOS=[
  {id:"suporte",label:"Suporte",emoji:"\u{1F6E0}️",desc:"Problema com app, conta ou site",
    dica:"Conte o que aconteceu, qual app (Optimizer, Anti-Cheat ou CORE) e mande um print do erro."},
  {id:"feedback",label:"Feedback",emoji:"\u{1F4AC}",desc:"Sugestão, crítica ou elogio",
    dica:"Conte o que você achou e o que mudaria. Toda opinião é lida pela equipe."},
  {id:"bug",label:"Bug",emoji:"\u{1F41E}",desc:"Algo não funciona como deveria",
    dica:"Diga o app e a versão, o passo a passo para o erro acontecer e mande print ou vídeo."},
  {id:"reembolso",label:"Reembolso",emoji:"\u{1F4B8}",desc:"Pedir devolução de uma compra",
    dica:"Informe o número do pedido, a data da compra e o motivo. Nunca mande senha nem dados do cartão."},
  {id:"duvidas",label:"Dúvidas",emoji:"❓",desc:"Perguntas sobre os apps e campeonatos",
    dica:"Escreva sua dúvida com o máximo de detalhes. Logo alguém da equipe responde."},
  {id:"parceria",label:"Parceria",emoji:"\u{1F91D}",desc:"Proposta de parceria ou divulgação",
    dica:"Apresente você ou seu projeto, seus canais/redes e o que propõe."}
];
const tipo=id=>TIPOS.find(t=>t.id===id)||null;
const COR=0x8b5cf6;
const ephemeral={flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}};
const owner=topic=>{const m=/^ticket:(\d{5,25}):/.exec(String(topic||""));return m?m[1]:"";};
/** Nome do canal: tipo-usuario, só letras minúsculas, números e hífen (o Discord exige algo assim). */
const channelName=(t,username)=>{
  const u=String(username||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,40)||"membro";
  return `${t}-${u}`.slice(0,90);
};

function menuRow(){
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("ticket:abrir")
    .setPlaceholder("Escolha o motivo do atendimento").setMinValues(1).setMaxValues(1)
    .addOptions(TIPOS.map(t=>({label:t.label,value:t.id,description:t.desc,emoji:t.emoji}))));
}
function panel(){
  const embed=new EmbedBuilder().setColor(COR).setTitle("\u{1F3AB} Central de atendimento HIDRA")
    .setDescription([
      "Precisa falar com a equipe? Escolha o motivo no menu abaixo.",
      "",
      "Um **canal privado** é aberto só para você e o suporte. Você pode ter **1 ticket aberto** por vez.",
      "",
      TIPOS.map(t=>`${t.emoji} **${t.label}:** ${t.desc}`).join("\n")
    ].join("\n"))
    .setFooter({text:"BLACK HOLE • blackholecup.com.br"});
  return {embeds:[embed],components:[menuRow()],allowedMentions:{parse:[]}};
}
function closeRow(){
  return new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("ticket:fechar").setStyle(ButtonStyle.Danger)
    .setLabel("Fechar ticket").setEmoji("\u{1F512}"));
}

// Quem está com um ticket sendo criado agora: marcado antes do 1º await, para dois cliques rápidos não abrirem 2 canais.
const criando=new Set();
async function abrir(i,cfg){
  const t=tipo(i.values?.[0]);
  if(!t)return i.reply({...ephemeral,content:"Opção inválida."});
  if(criando.has(i.user.id))return i.reply({...ephemeral,content:"Seu ticket já está sendo aberto. Aguarde um instante."});
  criando.add(i.user.id);
  try{return await abrirAgora(i,cfg,t);}finally{criando.delete(i.user.id);}
}
async function abrirAgora(i,cfg,t){
  await i.deferReply({flags:MessageFlags.Ephemeral});
  // Volta o menu ao normal para a pessoa poder escolher de novo depois (o Discord deixa a opção marcada).
  i.message?.edit({components:[menuRow()]}).catch(()=>{});
  const guild=i.guild;
  const aberto=guild.channels.cache.find(c=>owner(c.topic)===i.user.id);
  if(aberto)return i.editReply({content:`Você já tem um ticket aberto: <#${aberto.id}>. Feche esse antes de abrir outro.`,allowedMentions:{parse:[]}});
  const staff=/^\d{16,22}$/.test(cfg.ticketStaffRole||"")&&guild.roles.cache.has(cfg.ticketStaffRole)?cfg.ticketStaffRole:"";
  const ver=[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.AttachFiles,PermissionFlagsBits.EmbedLinks];
  const overwrites=[
    {id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
    {id:i.user.id,allow:ver},
    {id:i.client.user.id,allow:[...ver,PermissionFlagsBits.ManageChannels]}
  ];
  if(staff)overwrites.push({id:staff,allow:ver});
  const channel=await guild.channels.create({name:channelName(t.id,i.user.username),type:ChannelType.GuildText,
    parent:i.channel?.parentId||null,topic:`ticket:${i.user.id}:${t.id}`,permissionOverwrites:overwrites,
    reason:`Ticket de ${t.label} aberto por ${i.user.username}`});
  const embed=new EmbedBuilder().setColor(COR).setTitle(`${t.emoji} Ticket • ${t.label}`)
    .setDescription([`Olá <@${i.user.id}>! Seu atendimento foi aberto.`,"",t.dica,"","Quando terminar, clique em **Fechar ticket**."].join("\n"))
    .setFooter({text:"HIDRA Suporte"}).setTimestamp(new Date());
  await channel.send({content:`<@${i.user.id}>${staff?` <@&${staff}>`:""}`,embeds:[embed],components:[closeRow()],
    allowedMentions:{users:[i.user.id],roles:staff?[staff]:[]}});
  return i.editReply({content:`✅ Ticket aberto: <#${channel.id}>`,allowedMentions:{parse:[]}});
}

async function fechar(i,cfg){
  const dono=owner(i.channel?.topic);
  if(!dono)return i.reply({...ephemeral,content:"Este canal não é um ticket."});
  const m=i.member;
  const pode=i.user.id===dono||(cfg.ticketStaffRole&&m?.roles?.cache?.has?.(cfg.ticketStaffRole))||Boolean(m?.permissions?.has?.(PermissionFlagsBits.ManageChannels));
  if(!pode)return i.reply({...ephemeral,content:"Só quem abriu o ticket ou a equipe de suporte pode fechar."});
  await i.reply({content:`\u{1F512} Ticket fechado por <@${i.user.id}>. Este canal será apagado em 5 segundos.`,allowedMentions:{parse:[]}});
  const ch=i.channel;
  setTimeout(()=>{ch.delete(`Ticket fechado por ${i.user.username}`).catch(e=>console.warn("[ticket] apagar",e.message));},5000).unref?.();
}

/** Trata os componentes "ticket:*". Devolve true quando era um ticket. */
async function handle(i,cfg){
  const id=String(i.customId||"");
  if(id==="ticket:abrir"&&i.isStringSelectMenu?.()){await abrir(i,cfg);return true;}
  if(id==="ticket:fechar"&&i.isButton?.()){await fechar(i,cfg);return true;}
  return false;
}

/** Posta o painel uma vez e depois só edita a mesma mensagem (id em hidra_settings). Nunca lança. */
async function syncPanel(client,store,cfg){
  if(!cfg.ticketPanelChannel||!client.isReady())return false;
  const KEY="ticket_panel";
  try{
    const channel=await client.channels.fetch(cfg.ticketPanelChannel);
    if(!channel?.isTextBased())return false;
    const payload=panel();
    let saved=null;try{saved=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",KEY)?.value||"null");}catch{/* vazio */}
    if(saved?.channel===channel.id&&saved.message){
      const old=await channel.messages.fetch(saved.message).catch(()=>null);
      if(old){await old.edit(payload);return true;}
    }
    const sent=await channel.send(payload);
    store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
      KEY,JSON.stringify({channel:channel.id,message:sent.id}),Date.now());
    return true;
  }catch(error){console.warn("[ticket] painel",error.message);return false;}
}

module.exports={TIPOS,panel,handle,syncPanel,_test:{owner,channelName,menuRow,closeRow,abrir,fechar}};
