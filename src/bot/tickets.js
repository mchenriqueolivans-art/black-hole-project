"use strict";
/*
 * Tickets do servidor de suporte HIDRA (dono, 2026-12-12).
 *
 * Painel no canal abrir-ticket com um menu de seleção (Suporte, Feedback, Bug, Reembolso, Dúvidas, Parceria).
 * Escolher abre um TÓPICO PRIVADO no próprio canal do painel: só quem abriu, o bot e quem gerencia tópicos (suporte) veem.
 * Uma pessoa tem no máximo 1 ticket aberto (registro em hidra_settings). Fechar: quem abriu ou o suporte; o tópico é
 * arquivado e trancado (a conversa fica guardada).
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
// Dono, 2026-12-12: painel enxuto, só o banner do buraco negro com "SUPORTE", uma linha e o menu.
function panel(baseUrl=""){
  const embed=new EmbedBuilder().setColor(COR).setTitle("SUPORTE BLACK HOLE")
    .setDescription("Escolha o motivo abaixo e um **t\u00f3pico privado** abre para voc\u00ea falar com a equipe.");
  if(/^https:\/\//.test(baseUrl))embed.setImage(`${baseUrl}/images/suporte-banner.webp?v=2`);
  return {embeds:[embed],components:[menuRow()],allowedMentions:{parse:[]}};
}
function closeRow(){
  return new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("ticket:fechar").setStyle(ButtonStyle.Danger)
    .setLabel("Fechar ticket").setEmoji("\u{1F512}"));
}

// Registro dos tickets em hidra_settings: chave "ticket:<id do tópico>" -> {uid,tipo,open}. É como o bot sabe
// de quem é cada tópico e se a pessoa já tem um aberto.
const KEYP="ticket:";
function salvar(store,threadId,data){
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
    KEYP+threadId,JSON.stringify(data),Date.now());
}
function ler(store,threadId){try{return JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",KEYP+threadId)?.value||"null");}catch{return null;}}
/** Tópico aberto da pessoa (confere no Discord; se sumiu ou foi arquivado, marca como fechado). */
async function abertoDe(store,guild,uid){
  const rows=store.all("SELECT key,value FROM hidra_settings WHERE key LIKE 'ticket:%'");
  for(const r of rows){
    let d=null;try{d=JSON.parse(r.value);}catch{continue;}
    if(!d?.open||d.uid!==uid)continue;
    const id=r.key.slice(KEYP.length);
    const th=guild.channels.cache.get(id)||await guild.channels.fetch(id).catch(()=>null);
    if(th&&!th.archived)return th;
    salvar(store,id,{...d,open:false});
  }
  return null;
}

// Quem está com um ticket sendo criado agora: marcado antes do 1º await, para dois cliques rápidos não abrirem 2 tópicos.
const criando=new Set();
async function abrir(i,cfg,store){
  const t=tipo(i.values?.[0]);
  if(!t)return i.reply({...ephemeral,content:"Op\u00e7\u00e3o inv\u00e1lida."});
  if(criando.has(i.user.id))return i.reply({...ephemeral,content:"Seu ticket j\u00e1 est\u00e1 sendo aberto. Aguarde um instante."});
  criando.add(i.user.id);
  try{return await abrirAgora(i,cfg,store,t);}finally{criando.delete(i.user.id);}
}
// Dono, 2026-12-12: cada ticket é um TÓPICO PRIVADO dentro do canal do painel (organizado, sem lotar a lista de canais).
// Só a pessoa (adicionada), o bot e quem gerencia tópicos (suporte/ADM) veem. Fechar arquiva e tranca: a conversa fica guardada.
async function abrirAgora(i,cfg,store,t){
  await i.deferReply({flags:MessageFlags.Ephemeral});
  // Volta o menu ao normal para a pessoa poder escolher de novo depois (o Discord deixa a opção marcada).
  i.message?.edit({components:[menuRow()]}).catch(()=>{});
  const guild=i.guild;
  const aberto=await abertoDe(store,guild,i.user.id);
  if(aberto)return i.editReply({content:`Voc\u00ea j\u00e1 tem um ticket aberto: <#${aberto.id}>. Feche esse antes de abrir outro.`,allowedMentions:{parse:[]}});
  const staff=/^\d{16,22}$/.test(cfg.ticketStaffRole||"")&&guild.roles.cache.has(cfg.ticketStaffRole)?cfg.ticketStaffRole:"";
  const thread=await i.channel.threads.create({name:channelName(t.id,i.user.username),type:ChannelType.PrivateThread,
    invitable:false,autoArchiveDuration:10080,reason:`Ticket de ${t.label} aberto por ${i.user.username}`});
  salvar(store,thread.id,{uid:i.user.id,tipo:t.id,open:true});
  await thread.members.add(i.user.id).catch(e=>console.warn("[ticket] adicionar",e.message));
  const embed=new EmbedBuilder().setColor(COR).setTitle(`${t.emoji} Ticket \u2022 ${t.label}`)
    .setDescription([`Ol\u00e1 <@${i.user.id}>! Seu atendimento foi aberto.`,"",t.dica,"","Quando terminar, clique em **Fechar ticket**."].join("\n"))
    .setFooter({text:"HIDRA Suporte"}).setTimestamp(new Date());
  // Marcar o cargo de suporte no tópico privado chama a equipe para dentro dele.
  await thread.send({content:`<@${i.user.id}>${staff?` <@&${staff}>`:""}`,embeds:[embed],components:[closeRow()],
    allowedMentions:{users:[i.user.id],roles:staff?[staff]:[]}});
  return i.editReply({content:`\u2705 Ticket aberto: <#${thread.id}>`,allowedMentions:{parse:[]}});
}

async function fechar(i,cfg,store){
  const d=ler(store,i.channel?.id);
  if(!d?.uid)return i.reply({...ephemeral,content:"Este t\u00f3pico n\u00e3o \u00e9 um ticket."});
  const m=i.member;
  const pode=i.user.id===d.uid||(cfg.ticketStaffRole&&m?.roles?.cache?.has?.(cfg.ticketStaffRole))||Boolean(m?.permissions?.has?.(PermissionFlagsBits.ManageThreads));
  if(!pode)return i.reply({...ephemeral,content:"S\u00f3 quem abriu o ticket ou a equipe de suporte pode fechar."});
  salvar(store,i.channel.id,{...d,open:false,fechadoPor:i.user.id});
  await i.reply({content:`\u{1F512} Ticket fechado por <@${i.user.id}>. A conversa fica guardada para a equipe.`,allowedMentions:{parse:[]}});
  const th=i.channel;
  try{await th.setLocked(true);await th.setArchived(true,`Ticket fechado por ${i.user.username}`);}
  catch(e){console.warn("[ticket] arquivar",e.message);}
}

/** Trata os componentes "ticket:*". Devolve true quando era um ticket. */
async function handle(i,cfg,store){
  const id=String(i.customId||"");
  if(id==="ticket:abrir"&&i.isStringSelectMenu?.()){await abrir(i,cfg,store);return true;}
  if(id==="ticket:fechar"&&i.isButton?.()){await fechar(i,cfg,store);return true;}
  return false;
}

/** Posta o painel uma vez e depois só edita a mesma mensagem (id em hidra_settings). Nunca lança. */
async function syncPanel(client,store,cfg){
  if(!cfg.ticketPanelChannel||!client.isReady())return false;
  const KEY="ticket_panel";
  try{
    const channel=await client.channels.fetch(cfg.ticketPanelChannel);
    if(!channel?.isTextBased())return false;
    const payload=panel(cfg.publicBaseUrl);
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
