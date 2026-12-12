"use strict";
/*
 * Atendimento automatico nos tickets do servidor de suporte (dono, 2026-12-12).
 * O cerebro (./cerebro) so fala DENTRO da categoria de atendimento: topicos de ticket do #abrir-ticket e canais
 * da categoria. Fora dela, nem le.
 *
 * Regras:
 *  - Quem abriu o ticket e sempre tratado como cliente, mesmo sendo ADM.
 *  - Mensagem da equipe (cargo de suporte, gerenciar topicos ou ADM) = humano assumiu: o bot fica quieto 20 min
 *    naquele ticket (volta a responder se alguem marcar o bot).
 *  - Mensagens seguidas da mesma pessoa (ate 2,5 s) viram uma pergunta so: "oi" + "o app nao abre" = 1 resposta.
 *  - Quando o assunto precisa de gente, marca o cargo de suporte UMA vez por ticket.
 *  - Nunca menciona ninguem alem disso (texto pode ecoar nomes de usuarios).
 */
const {PermissionFlagsBits,MessageFlags}=require("discord.js");
const cerebro=require("./cerebro");
const registro=require("./cerebro/registro");

const SILENCIO_HUMANO=20*60_000;
const JUNTAR_MS=2500;
const MAX_CTX=500;
const estados=new Map(); // canal -> {ctx, humanoAt, chamou, fila, timer}

function estado(id){
  let s=estados.get(id);
  if(!s){
    s={ctx:{},humanoAt:0,chamou:false,fila:[],timer:null,tipoLido:false};
    estados.set(id,s);
    if(estados.size>MAX_CTX)estados.delete(estados.keys().next().value);
  }
  return s;
}

/** O canal/topico esta na categoria de atendimento? (topico: o pai do canal pai; canal: o proprio pai). */
function naCategoria(ch,cfg){
  if(!ch||!cfg.ticketCategory)return false;
  if(ch.isThread?.())return ch.parent?.parentId===cfg.ticketCategory;
  if(ch.id===cfg.ticketPanelChannel)return false; // o painel nao e conversa
  return ch.parentId===cfg.ticketCategory;
}
function eEquipe(member,cfg){
  if(!member)return false;
  if(cfg.ticketStaffRole&&member.roles?.cache?.has?.(cfg.ticketStaffRole))return true;
  const p=member.permissions;
  return Boolean(p?.has?.(PermissionFlagsBits.Administrator)||p?.has?.(PermissionFlagsBits.ManageThreads));
}
// Dados ao vivo do site (jogadores, guildas, campeonatos): uma consulta por store, com cache curto das guildas.
const consultas=new WeakMap();
function consulta(store,cfg){
  if(!store||typeof store.all!=="function")return null;
  let c=consultas.get(store);
  if(!c){c=require("./cerebro/dados").criarConsulta(store,{guildId:cfg.guildId||""});consultas.set(store,c);}
  return c;
}
function registroDoTicket(store,id){
  try{return JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?","ticket:"+id)?.value||"null")||{};}
  catch{return {};}
}

async function aoMensagem(m,cfg,store,{agora=Date.now,espera=JUNTAR_MS}={}){
  if(!m.guild||m.guildId!==cfg.supportGuildId||m.author?.bot||m.system||m.webhookId)return false;
  if(!naCategoria(m.channel,cfg))return false;
  const s=estado(m.channel.id);
  if(!s.tipoLido){const t=registroDoTicket(store,m.channel.id);s.ctx.tipo=t.tipo||"";s.dono=t.uid||"";s.tipoLido=true;}
  // Quem abriu o ticket e sempre o cliente, mesmo sendo ADM (o dono do servidor testando, por exemplo).
  if(m.author.id!==s.dono&&eEquipe(m.member,cfg)){
    // Resposta da equipe logo depois de uma pergunta que o bot anotou: vira material para ensinar o bot.
    if(s.anotada&&m.content&&registro.respostaDaEquipe(store,{id:s.anotada.id,em:s.anotada.em,texto:m.content,agora:agora()}))s.anotada.em=agora();
    s.humanoAt=agora();return false;
  }
  const marcou=Boolean(m.client?.user&&m.mentions?.users?.has?.(m.client.user.id));
  if(!marcou&&agora()-s.humanoAt<SILENCIO_HUMANO)return false;
  s.fila.push(m);
  clearTimeout(s.timer);s.libera?.(); // a espera anterior termina; quem responde e a mensagem mais nova
  await new Promise(ok=>{s.libera=ok;s.timer=setTimeout(ok,espera);});
  if(s.fila[s.fila.length-1]!==m)return false; // uma mensagem mais nova vai responder por todas
  const lote=s.fila.splice(0);
  const texto=lote.map(x=>x.content||"").join("\n").trim();
  if(!texto)return false;
  const nome=String(m.member?.displayName||m.author?.globalName||m.author?.username||"").replace(/[*_~`|>\\@#<]/g,"").slice(0,32);
  const r=cerebro.responderLote(texto,s.ctx,{nome,dados:consulta(store,cfg)});
  if(!r)return false;
  const id=registro.anotar(store,{texto,r,tipo:s.ctx.tipo});
  if(id)s.anotada={id,em:agora()};
  let conteudo=r.texto;const roles=[];
  if(r.chamarEquipe&&!s.chamou&&/^\d{16,22}$/.test(cfg.ticketStaffRole||"")){
    s.chamou=true;roles.push(cfg.ticketStaffRole);conteudo+=`\n<@&${cfg.ticketStaffRole}>`;
  }
  await m.channel.sendTyping?.().catch(()=>{});
  await m.reply({content:conteudo.slice(0,1900),flags:MessageFlags.SuppressEmbeds,allowedMentions:{parse:[],roles,repliedUser:false}}); // sem pr\u00e9via de link
  return true;
}

function iniciar(client,cfg,store){
  const {Events}=require("discord.js");
  client.on(Events.MessageCreate,m=>{
    aoMensagem(m,cfg,store).catch(e=>console.warn("[atendimento]",e.message));
  });
  console.info("[atendimento] cérebro ligado nos tickets");
}

module.exports={iniciar,aoMensagem,_test:{naCategoria,eEquipe,estados,JUNTAR_MS}};
