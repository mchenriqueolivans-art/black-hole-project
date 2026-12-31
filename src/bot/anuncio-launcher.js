"use strict";
/*
 * Anúncio do launcher no Discord oficial (dono, 30 Dez 2026: "faz um marketing maneiro, que o cara joga a fila, ganha e saca").
 * Posta uma vez no canal; se o texto ou o banner mudar, edita a mesma mensagem (estado em hidra_settings). Apagaram a mensagem:
 * não posta de novo sozinho. Sem marcar ninguém. Canal vazio (ANUNCIO_LAUNCHER_CHANNEL_ID="") = desligado.
 */
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,AttachmentBuilder}=require("discord.js");
const store=require("../store");
const {config}=require("../config");
const pv=require("../partida-valendo");
const di=require("../diario");

const BANCA_DIARIO=40000;      // prêmios que a organização separou para o Diário (dono, 31 Dez 2026)

const KEY="anuncio_launcher",BANNER=path.join(__dirname,"..","..","web","images","anuncio-launcher.gif");
const canal=()=>String(process.env.ANUNCIO_LAUNCHER_CHANNEL_ID??"1588022333459923004").trim();
const servidor=()=>String(process.env.CARTEIRA_GUILD_ID??"1543646911444291637").trim();
const reais=c=>"R$ "+(c/100).toLocaleString("pt-BR",{minimumFractionDigits:c%100?2:0,maximumFractionDigits:2});
const ganha=c=>reais(pv.premioDe(c*2,pv.taxaPct()));

function mensagem(){
  const {emoji}=require("./emojis"),site=String(config.publicBaseUrl||"https://blackholecup.com.br").replace(/\/$/,"");
  const link=(texto,url,e)=>new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(texto).setURL(site+url).setEmoji(e);
  const embed=new EmbedBuilder().setColor(0xfacc15).setTitle("Seu X1 agora vale dinheiro")
    .setDescription("Entre na fila do **El Rush**, ache um adversário e jogue valendo. Ganhou, o prêmio cai na sua carteira e você **saca por Pix**.")
    .addFields(
      {name:`${emoji("premio")} Diário: entrada grátis`,value:`Monte seu squad e jogue sem pagar nada. Cada vitória vale **${reais(di.PREMIO_CENTS)}** para o time, e a banca é de **${reais(BANCA_DIARIO)}** em prêmios. Os dias e horários ficam na aba **Diário** do launcher.`},
      {name:`${emoji("jogo")} Como jogar valendo`,value:"**1.** Baixe o launcher e entre com o seu Discord\n**2.** Escolha X1, Duo, Trio ou Squad, de **R$ 2 a R$ 50** por jogador\n**3.** Aperte **JOGAR**. O valor só sai da carteira quando a fila achar a partida"},
      {name:`${emoji("premio")} Quanto o vencedor recebe no X1`,value:[500,1000,5000].map(c=>`Valendo ${reais(c)}: **${ganha(c)}**`).join("\n")},
      {name:`${emoji("dinheiro")} Como sacar`,value:"A partir de **R$ 5**, por Pix, no seu CPF. No primeiro saque, você só cria uma senha."})
    .setImage("attachment://launcher.gif").setFooter({text:"BLACK HOLE. Partida Valendo é para maiores de 18 anos. Jogue com responsabilidade."});
  return {embeds:[embed],components:[new ActionRowBuilder().addComponents(link("Baixar o launcher","/launcher",emoji("galaxia")),link("Entrar na fila","/launcher/fila",emoji("jogo")))],allowedMentions:{parse:[]}};
}
/** Nunca lança: o bot não pode cair por causa do anúncio. */
async function sincronizar(client){
  if(!canal()||!client.isReady())return false;
  try{
    const m=mensagem(),banner=fs.readFileSync(BANNER);
    // Os emojis do servidor podem não ter carregado ainda: não entram na conta do "mudou".
    const ass=crypto.createHash("sha256").update(JSON.stringify([m.embeds,m.components],(k,v)=>k==="emoji"?undefined:v).replace(/<a?:\w+:\d+>|\p{Extended_Pictographic}\uFE0F?/gu,"")).update(banner).digest("hex").slice(0,16);
    let salvo=null;try{salvo=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",KEY)?.value||"null");}catch{/* vazio */}
    if(salvo&&salvo.canal===canal()&&salvo.ass===ass)return false;
    const c=await client.channels.fetch(canal());
    if(!c?.isTextBased()||c.guildId!==servidor())throw new Error("canal do anúncio não é do servidor oficial");
    const corpo={...m,files:[new AttachmentBuilder(banner,{name:"launcher.gif"})]};
    let msg=null;
    if(salvo&&salvo.canal===c.id){
      const velha=await c.messages.fetch(salvo.msg).catch(e=>{if(e.code===10008)return null;throw e;});
      if(!velha)return false;
      msg=await velha.edit({...corpo,attachments:[]});
    }else msg=await c.send(corpo);
    store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,KEY,JSON.stringify({canal:c.id,msg:msg.id,ass}),Date.now());
    console.info("[anuncio] launcher publicado");
    return true;
  }catch(error){console.warn("[anuncio] launcher:",String(error&&error.message||error).slice(0,160));return false;}
}
module.exports={mensagem,sincronizar};
