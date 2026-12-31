"use strict";
/*
 * Ticket "Denunciar jogador" (dono, 30 Dez 2026): só para problema em partida da FILA do site.
 * Quem abriu escolhe o jogador no menu (ou marca com @ no ticket) e o bot chama para o mesmo ticket todos daquela partida:
 * 2 no X1, 4 no Duo... O denunciado é marcado para acompanhar e responder.
 * Só entra quem jogou a fila com a pessoa nos últimos 7 dias: ninguém puxa um estranho para um ticket. A equipe pode
 * chamar qualquer um. Partida que já teve denúncia não puxa os jogadores de novo.
 * Só junta as pessoas: quem decide e mexe em dinheiro continua sendo a equipe, no painel.
 */
const {EmbedBuilder,ActionRowBuilder,UserSelectMenuBuilder,MessageFlags}=require("discord.js");
const {emoji}=require("./emojis");
const DIAS=7;
const MODO={1:"X1",2:"Duo",3:"Trio",4:"Squad"};
const reais=c=>(Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const marca=l=>l.map(id=>`<@${id}>`).join(", ");

const pergunta=()=>({content:"**Quem você quer denunciar?** Escolha no menu ou escreva **@** e o nome do jogador aqui no ticket.\nEu chamo ele para cá, e ele vai ver a conversa.",
  components:[new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId("ticket:denunciar").setPlaceholder("Escolha o jogador").setMinValues(1).setMaxValues(1))],
  allowedMentions:{parse:[]}});

/** Última partida da fila em que os dois estavam. */
const partidaDos=(store,a,b)=>store.row(`SELECT p.* FROM pv_partidas p JOIN pv_jogadores x ON x.partida_id=p.id AND x.discord_id=? JOIN pv_jogadores y ON y.partida_id=p.id AND y.discord_id=?
  WHERE p.origem='fila' AND p.criado_em>=datetime('now','-${DIAS} days') ORDER BY p.id DESC LIMIT 1`,String(a),String(b))||null;
function outroTicket(store,pid,este){
  for(const r of store.all("SELECT key,value FROM hidra_settings WHERE key LIKE 'ticket:%'"))
    try{if(r.key!=="ticket:"+este&&JSON.parse(r.value)?.partida===pid)return r.key.slice(7);}catch{/* registro estragado */}
  return "";
}

const chamando=new Set();
/** Chama o denunciado e quem mais jogou. Devolve {ok,texto}: o texto é o aviso para quem pediu quando não deu. */
async function chamar(th,store,alvo,{equipe=false}={}){
  const {ler,salvar}=require("./tickets");
  const d=ler(store,th.id);alvo=String(alvo||"");
  if(!d?.uid||d.tipo!=="denuncia")return {ok:false,texto:"Este ticket não é de denúncia."};
  if(d.fechadoPor&&!d.open)return {ok:false,texto:"Este ticket já foi fechado."};
  if(d.acusado)return {ok:false,texto:`O jogador <@${d.acusado}> já foi chamado neste ticket.`};
  if(alvo===d.uid)return {ok:false,texto:"Escolha o outro jogador, não quem abriu o ticket."};
  const p=partidaDos(store,d.uid,alvo);
  if(!p&&!equipe)return {ok:false,texto:`Não achei partida da fila sua com <@${alvo}> nos últimos ${DIAS} dias. Confira se é a pessoa certa. Se for, conte o que houve aqui que a equipe olha.`};
  const ja=p&&!equipe?outroTicket(store,p.id,th.id):"";
  if(ja)return {ok:false,texto:`Essa partida já tem uma denúncia: <#${ja}>. Se tem algo novo, conte aqui que a equipe olha.`};
  if(chamando.has(th.id))return {ok:false,texto:"Já estou chamando o jogador. Aguarde um instante."};
  chamando.add(th.id);
  try{
    const js=p?store.all("SELECT discord_id,lado FROM pv_jogadores WHERE partida_id=? ORDER BY lado,capitao DESC,id",p.id):[];
    const outros=[...new Set(js.map(j=>j.discord_id))].filter(id=>id!==d.uid&&id!==alvo);
    // Grava antes de falar com o Discord: dois cliques não chamam duas vezes.
    salvar(store,th.id,{...d,acusado:alvo,partida:p?p.id:0});
    const fora=[];
    for(const id of [alvo,...outros])try{await th.members.add(id);}catch(e){fora.push(id);console.warn("[denuncia] adicionar",id===alvo?"denunciado":"jogador",e.message);}
    const l=[];
    if(p){
      l.push(`**${emoji("jogo")} Partida:** #${p.id} · ${MODO[p.por_time]||p.por_time+" por time"} · ${reais(p.valor_cents)} por jogador`);
      for(const n of [1,2])l.push(`**Time ${n}:** ${marca(js.filter(j=>j.lado===n).map(j=>j.discord_id))}`);
    }
    l.push(`**Quem denunciou:** <@${d.uid}>`,`**Denunciado:** <@${alvo}>`,"",
      `**1.** <@${d.uid}>, conte o que aconteceu e mande o **print ou vídeo**.`,`**2.** <@${alvo}>, conte o **seu lado** e mande sua prova.`,"**3.** A equipe lê os dois e decide. Ninguém é punido sem prova.");
    if(p&&["liberada","resultado"].includes(p.status))l.push("","⚠️ A partida ainda não acabou no site. Se o resultado estiver errado, o capitão toca em **Negar partida** para o dinheiro ficar parado.");
    if(fora.length)l.push("",`Não consegui chamar ${marca(fora)}: pode ter saído do servidor. A equipe segue daqui.`);
    const vem=[alvo,...outros].filter(id=>!fora.includes(id));
    await th.send({content:`${vem.includes(alvo)?`<@${alvo}> você foi citado numa denúncia${p?" de partida da fila":""}. Responda aqui.`:"Denúncia anotada."}${vem.some(id=>id!==alvo)?`\n${marca(vem.filter(id=>id!==alvo))} vocês jogaram essa partida e podem contar o que viram.`:""}`,
      embeds:[new EmbedBuilder().setColor(0x8b5cf6).setTitle("🚨 Denúncia na fila").setDescription(l.join("\n")).setFooter({text:"BLACK HOLE"})],allowedMentions:{users:vem}});
    return {ok:true,texto:""};
  }catch(e){
    // A mensagem não saiu: libera para tentar de novo (a equipe pode ter mexido no registro nesse meio tempo).
    console.warn("[denuncia]",e.message);
    const x=ler(store,th.id);if(x?.uid)salvar(store,th.id,{...x,acusado:"",partida:0});
    return {ok:false,texto:"Não consegui chamar agora. Tente de novo."};
  }finally{chamando.delete(th.id);}
}

/** Menu "Escolha o jogador". */
async function escolheu(i,store){
  const {ler,podeResolver}=require("./tickets"),priv={flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}};
  const d=ler(store,i.channel?.id),equipe=podeResolver(i.member)&&i.user.id!==d?.uid;
  if(!d?.uid)return i.reply({...priv,content:"Este tópico não é um ticket."});
  if(i.user.id!==d.uid&&!equipe)return i.reply({...priv,content:"Só quem abriu o ticket ou a equipe escolhe o jogador."});
  if(i.users?.get?.(i.values[0])?.bot)return i.reply({...priv,content:"Esse é um bot. Escolha o jogador."});
  await i.deferUpdate();
  const r=await chamar(i.channel,store,i.values[0],{equipe});
  if(!r.ok)await i.followUp({...priv,content:r.texto});
  if(r.ok||ler(store,i.channel.id)?.acusado)await tirarMenu(i.message);
}
const tirarMenu=m=>m.edit({content:"✅ Jogador chamado.",components:[]}).catch(e=>console.warn("[denuncia] menu",e.message));
/** Chamado pelo @ no texto: tira o menu que ficou na abertura do ticket. */
async function limparMenu(th){
  try{
    const ms=await th.messages.fetch({after:th.id,limit:20});
    const m=[...ms.values()].find(x=>x.author?.id===th.client.user.id&&x.components?.some(l=>l.components?.some(c=>c.customId==="ticket:denunciar")));
    if(m)await tirarMenu(m);
  }catch(e){console.warn("[denuncia] menu",e.message);}
}
module.exports={pergunta,chamar,escolheu,limparMenu,partidaDos};
