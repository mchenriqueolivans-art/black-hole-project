"use strict";
/*
 * Atendimento automatico nos tickets do servidor de suporte (dono, 2026-12-12).
 * O cerebro (./cerebro) so fala DENTRO da categoria de atendimento: topicos de ticket do #abrir-ticket e canais
 * da categoria. Fora dela, nem le.
 *
 * Regras:
 *  - Quem abriu o ticket e sempre tratado como cliente, mesmo sendo ADM.
 *  - No ticket o bot responde TODO MUNDO, inclusive ADM. So para quando a equipe clica em "Resolver situacao"
 *    (dono, 2026-12-30; ver tickets.js). Antes, um "ola" da equipe ja calava o bot por 20 min.
 *  - Canal comum da categoria (sem botao): mensagem da equipe = humano assumiu, bot quieto 20 min (marcar chama de volta).
 *  - Mensagens seguidas da mesma pessoa (ate 2,5 s) viram uma pergunta so: "oi" + "o app nao abre" = 1 resposta.
 *  - Quando o assunto precisa de gente, marca o cargo de suporte UMA vez por ticket.
 *  - A equipe ensina o bot no proprio ticket: "aprende: <resposta>" (respondendo a pergunta, ou a ultima do ticket);
 *    "esquece:" desliga o que foi ensinado. So a equipe.
 *  - Mostra "digitando" por um tempo proporcional a resposta; se clicarem no botao nesse meio tempo, o bot nao manda.
 *  - Ticket "Denunciar jogador": quem abriu marca o jogador com @ e o bot chama (denuncia.js). Ali quem fala sao os
 *    jogadores e a equipe: o bot so responde se for marcado, ou para avisar de senha/CPF no chat.
 *  - Nunca menciona ninguem alem disso (texto pode ecoar nomes de usuarios).
 */
const {PermissionFlagsBits,MessageFlags}=require("discord.js");
const cerebro=require("./cerebro");
const registro=require("./cerebro/registro");
const tickets=require("./tickets");
const {nomeLimpo,sensivel}=require("./cerebro/conversa");

const SILENCIO_HUMANO=20*60_000;
const JUNTAR_MS=2500;
const MAX_CTX=500;
const pausaDe=t=>Math.min(4500,1000+t.length*7); // tempo de "digitando"
const dormir=ms=>ms>0?new Promise(ok=>setTimeout(ok,ms)):Promise.resolve();
const estados=new Map(); // canal -> {ctx, humanoAt, chamou, pessoas}

function estado(id){
  let s=estados.get(id);
  if(!s){
    s={ctx:{},humanoAt:0,chamou:false,pessoas:new Map(),tipoLido:false};
    estados.set(id,s);
    if(estados.size>MAX_CTX)estados.delete(estados.keys().next().value);
  }
  return s;
}

/** Cada pessoa tem a propria fila e a propria conversa: o que o ADM escreve nao se mistura com a pergunta do jogador. */
function pessoa(s,uid){
  let p=s.pessoas.get(uid);
  if(!p){
    p={ctx:!s.dono||uid===s.dono?s.ctx:{tipo:s.ctx.tipo},fila:[],timer:null,libera:null};
    s.pessoas.set(uid,p);
    if(s.pessoas.size>50)s.pessoas.delete(s.pessoas.keys().next().value);
  }
  return p;
}
const INCERTO=["nao_entendi","sem_certeza"];
const COM_ADM=10*60_000; // depois que o ADM fala com o jogador, respostas curtas do jogador sao para o ADM
const PARA_JOGADOR=/\b(seu|sua|seus|suas|voce|vc|vcs|tu|te|ti|contigo|posso ajudar|funcionou|abriu|conseguiu|resolveu|deu certo|apareceu|caiu ai|tem (?:print|video|prova)|(?:que|qual)(?: e| foi)?(?: o| a)? (?:valor|hora|horas|horario|dia|jogo|nick|id|email|erro|partida|sala|versao))\b/;
const PEDE=/^(?:me )?(?:explica|ensina|fala sobre|diz|mostra)\b|^(?:quero|queria|preciso) saber\b|^(?:as )?regras\b/;
const liso=t=>String(t||"").replace(/<@[!&]?\d+>/g," ").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();
/** O ADM esta falando com o bot (pergunta ou cumprimento) ou com o jogador ("ele foi banido", "qual seu nick?")? */
function admFalaComBot(m,texto){
  const n=liso(texto),bot=m.client?.user?.id;
  if(m.reference?.messageId&&m.mentions?.repliedUser&&m.mentions.repliedUser.id!==bot)return false;
  if(PARA_JOGADOR.test(n))return false;
  const e=cerebro.entender(texto);
  return Boolean(e.pergunta||e.social.saudacao||PEDE.test(n)||sensivel(texto));
}
const semPergunta=ctx=>{ctx.oferta=null;ctx.opcoes=null;ctx.perguntouMais=false;if(ctx.coleta)ctx.coleta.pedindo="";};
/** Resposta curta do jogador para o ADM ("sim", "xitado77", "ontem 15h")? */
function respostaProAdm(texto,r){
  const e=cerebro.entender(texto);
  if(!texto||e.pergunta||e.social.saudacao||sensivel(texto))return false;
  if(!r||INCERTO.includes(r.motivo))return true;
  if(r.motivo==="reclamacao")return false;
  return texto.split(/\s+/).length<=3&&(r.confianca!=="alta"||r.topico==="coleta"||/\d/.test(texto));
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

const AULA=/^\s*(?:<@!?\d+>\s*)?(aprende|aprenda|esquece|esqueca|esqueça)\s*:\s*([\s\S]*)$/i;
/** "aprende: resposta" / "esquece:" da equipe. Devolve true quando era um comando (e ja respondeu). */
async function aula(m,s,store){
  const c=AULA.exec(m.content||"");if(!c)return false;
  const resp=t=>m.reply({content:t,flags:MessageFlags.SuppressEmbeds,allowedMentions:{parse:[],repliedUser:false}});
  let pergunta=s.pergunta||"";
  if(m.reference?.messageId){
    const alvo=await m.channel.messages?.fetch?.(m.reference.messageId).catch(()=>null);
    if(alvo?.content&&!alvo.author?.bot)pergunta=alvo.content;
  }
  if(/^esque/i.test(c[1])){
    const ok=registro.esquecer(store,c[2].trim()||pergunta);
    await resp(ok?"Certo, não uso mais essa resposta.":"Não achei nada ensinado parecido com isso.");return true;
  }
  const ok=pergunta&&registro.ensinar(store,pergunta,c[2]);
  await resp(ok?`Aprendi! Pergunta: “${registro._test.anonimo(pergunta).slice(0,120)}”. Quando perguntarem algo parecido, respondo assim. Para desfazer: \`esquece:\``:"Não consegui guardar. Responda à pergunta do jogador escrevendo `aprende: a resposta certa`.");
  return true;
}

/** Mensagem no ticket de denuncia: "@jogador" chama ele; sem marcar ninguem, lembra uma vez. */
async function naDenuncia(m,s,t,cfg,store){
  if(m.author.id!==t.uid||t.acusado||t.fechadoPor&&!t.open)return false;
  const resp=content=>m.reply({content,allowedMentions:{parse:[],repliedUser:false}});
  const resposta=m.mentions?.repliedUser?.id;
  const alvo=[...(m.mentions?.users?.values?.()||[])].find(u=>!u.bot&&u.id!==t.uid&&!(u.id===resposta&&!(m.content||"").includes(u.id))&&!eEquipe(m.mentions.members?.get?.(u.id),cfg));
  if(alvo){
    const d=require("./denuncia"),r=await d.chamar(m.channel,store,alvo.id);
    if(r.ok)await d.limparMenu(m.channel);else await resp(r.texto);
    return true;
  }
  if(s.lembrou)return false;
  s.lembrou=true;
  await resp("Anotado! Agora escolha o jogador no menu ali em cima, ou escreva **@** e o nome dele aqui, que eu chamo ele para o ticket.");
  return true;
}

async function aoMensagem(m,cfg,store,{agora=Date.now,espera=JUNTAR_MS,pausa=pausaDe}={}){
  if(!m.guild||m.guildId!==cfg.supportGuildId||m.author?.bot||m.system||m.webhookId)return false;
  // Topico registrado como ticket vale em qualquer lugar (o painel pode mudar de canal ou de categoria).
  const naCat=naCategoria(m.channel,cfg);
  if(!naCat&&!m.channel?.isThread?.())return false;
  const t=registroDoTicket(store,m.channel.id);
  if(!naCat&&!t.uid)return false;
  const s=estado(m.channel.id);
  if(!s.tipoLido){
    s.ctx.tipo=t.tipo||"";s.dono=t.uid||"";s.tipoLido=true;
  }
  if(t.uid&&!t.botao&&!s.pondoBotao&&(s.tentouBotao||0)<5){ // ticket aberto antes do botao existir
    s.pondoBotao=true;s.tentouBotao=(s.tentouBotao||0)+1;
    void tickets.garantirBotao(m.channel,store).finally(()=>{s.pondoBotao=false;});
  }
  if(AULA.test(m.content||"")&&eEquipe(m.member,cfg))return aula(m,s,store);
  // Quem abriu o ticket e sempre o cliente, mesmo sendo ADM (o dono do servidor testando, por exemplo).
  const marcou=Boolean(m.client?.user&&m.mentions?.users?.has?.(m.client.user.id));
  const equipe=m.author.id!==s.dono&&(eEquipe(m.member,cfg)||tickets.podeResolver(m.member));
  if(equipe){
    // Resposta da equipe logo depois de uma pergunta que o bot anotou: vira material para ensinar o bot.
    if(s.anotada&&m.content&&registro.respostaDaEquipe(store,{id:s.anotada.id,em:s.anotada.em,texto:m.content,agora:agora()}))s.anotada.em=agora();
    if(!s.dono){s.humanoAt=agora();return false;} // canal comum: humano assumiu
  }
  if(t.tipo==="denuncia"&&!t.resolvendo&&!marcou&&!sensivel(m.content||""))return naDenuncia(m,s,t,cfg,store);
  if(t.resolvendo)return false; // a equipe clicou em "Resolver situacao": o bot nao fala com ninguem aqui
  if(!s.dono&&!marcou&&agora()-s.humanoAt<SILENCIO_HUMANO)return false;
  const p=pessoa(s,m.author.id);
  p.fila.push(m);
  clearTimeout(p.timer);p.libera?.(); // a espera anterior termina; quem responde e a mensagem mais nova
  await new Promise(ok=>{p.libera=ok;p.timer=setTimeout(ok,espera);});
  if(p.fila[p.fila.length-1]!==m)return false; // uma mensagem mais nova da mesma pessoa vai responder por todas
  const lote=p.fila.splice(0);
  const texto=lote.map(x=>x.content||"").join("\n").trim();
  const anexos=lote.reduce((n,x)=>n+(Number(x.attachments?.size)||0),0);
  if(!texto&&!anexos)return false;
  if(equipe&&s.dono&&!marcou){
    if(!admFalaComBot(m,texto)){s.comAdm=agora();semPergunta(s.ctx);return false;} // conversa do ADM com o jogador: nao atrapalha
  }
  if(equipe&&marcou)s.comAdm=0;
  const nome=nomeLimpo(m.member?.displayName||m.author?.globalName||m.author?.username||"");
  const r=cerebro.responderLote(texto,p.ctx,{nome,anexos,dados:consulta(store,cfg),ensinada:t=>registro.ensinada(store,t)});
  // "ok, fico esperando" nao apaga a pergunta de verdade (e ela que a equipe ensina com "aprende:").
  if(texto&&!equipe&&(!s.pergunta||cerebro.entender(texto).pergunta))s.pergunta=sensivel(texto)?"":texto;
  if(!equipe&&s.dono&&!marcou&&s.comAdm&&agora()-s.comAdm<COM_ADM&&respostaProAdm(texto,r)){semPergunta(p.ctx);return false;}
  if(!r)return false;
  if(equipe&&!marcou&&(INCERTO.includes(r.motivo)||r.chamarEquipe&&!sensivel(texto)&&r.topico!=="cuidado.crise"))return false;
  const id=equipe?0:registro.anotar(store,{texto,r,tipo:s.ctx.tipo});
  if(id)s.anotada={id,em:agora()};
  let conteudo=t.tipo==="denuncia"?r.texto.replace("Isso fica só entre você e a equipe, e ninguém","Ninguém"):r.texto;const roles=[];
  if(r.chamarEquipe&&!equipe&&!s.chamou&&/^\d{16,22}$/.test(cfg.ticketStaffRole||"")){
    s.chamou=true;roles.push(cfg.ticketStaffRole);conteudo+=`\n<@&${cfg.ticketStaffRole}>`;
  }
  const antes=s.humanoAt;
  await m.channel.sendTyping?.().catch(()=>{});
  await dormir(pausa(conteudo));
  // a equipe assumiu enquanto o bot "digitava"
  const depois=registroDoTicket(store,m.channel.id),fechou=depois.fechadoPor&&!t.fechadoPor;
  if(s.humanoAt!==antes||depois.resolvendo||fechou){if(roles.length)s.chamou=false;return false;}
  await m.reply({content:conteudo.slice(0,1900),flags:MessageFlags.SuppressEmbeds,allowedMentions:{parse:[],roles,repliedUser:false}}); // sem previa de link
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
