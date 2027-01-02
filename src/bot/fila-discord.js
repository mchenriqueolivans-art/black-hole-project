"use strict";
/*
 * Fila do site no Discord (dono, 29 Dez 2026: "jogador entra em uma fila no site ae avisa no discord"). A fila continua no
 * site; aqui o bot só mostra: um cartão TIME 1 VS TIME 2 por squad procurando, que vira "partida encontrada", "em
 * andamento" e o resultado. Saiu da fila ou a partida foi cancelada: o cartão some.
 * No mesmo canal (e no banco-central) o bot responde dúvidas de fila e carteira com o cérebro dos tickets.
 * Canal: FILA_CHANNEL_ID. Vazio = desligado. O estado fica em hidra_settings ("fila_card:<fila>"): reinício não repete.
 */
const {EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,AttachmentBuilder,Events}=require("discord.js");
const store=require("../store");
const {config}=require("../config");
const pv=require("../partida-valendo");
const cartoes=require("./cartoes");
const {emoji}=require("./emojis");

const canalFila=()=>String(process.env.FILA_CHANNEL_ID??"").trim();
const servidor=()=>String(process.env.CARTEIRA_GUILD_ID??"1543646911444291637").trim();
const canalBanco=()=>String(process.env.CARTEIRA_CHANNEL_ID??"1587655900422995969").trim();
const ESPERA_S=4;            // entrou e saiu na hora: nem aparece
const REPETE_MS=10_000;      // o mesmo capitão entrando e saindo não enche o canal
const VOLTA_MS=4000;
const mudo={parse:[]};
const site=()=>String(config.publicBaseUrl||"https://blackholecup.com.br").replace(/\/$/,"");

const gravar=(id,v)=>store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,"fila_card:"+id,JSON.stringify(v),Date.now());
const apagar=id=>store.run("DELETE FROM hidra_settings WHERE key=?","fila_card:"+id);
const lidos=()=>store.all("SELECT key,value FROM hidra_settings WHERE key LIKE 'fila_card:%'").map(r=>{try{return {id:Number(r.key.slice(10)),...JSON.parse(r.value)};}catch{return null;}}).filter(Boolean);

const nomeDe=(id,jogo)=>{try{return cartoes.limpo(require("../social").person(id,jogo).name)||"Jogador";}catch{return "Jogador";}};
const fotos=new Map();
/** Foto do Discord em PNG, guardada por 1 hora. Sem foto, o cartão mostra a primeira letra. */
async function fotoDe(client,id){
  const g=fotos.get(id);if(g&&g.ate>Date.now())return g.png;
  let png=null;
  try{
    const u=await client.users.fetch(id),r=await fetch(u.displayAvatarURL({extension:"png",forceStatic:true,size:256}),{signal:AbortSignal.timeout(3000)});
    if(r.ok){const b=Buffer.from(await r.arrayBuffer());if(b.length&&b.length<2_000_000)png=b;}
  }catch{/* sem foto */}
  if(fotos.size>500)fotos.clear();
  fotos.set(id,{png,ate:Date.now()+(png?3600e3:30e3)});
  return png;
}
const STATUS={pagando:"PARTIDA ENCONTRADA",liberada:"EM ANDAMENTO",resultado:"EM ANDAMENTO",disputa:"EM ANÁLISE",finalizada:"RESULTADO CONFIRMADO"};
/** O que o cartão mostra agora: squad procurando (f) ou partida achada (p). */
function dados(f,p){
  if(!p)return {jogo:f.game_id,porTime:f.por_time,valor:f.valor_cents,taxa:pv.taxaPct(),status:"PROCURANDO ADVERSÁRIO",vencedor:null,
    times:[store.all("SELECT discord_id FROM pv_fila_membros WHERE fila_id=? ORDER BY entrou_em,rowid",f.id).map(m=>m.discord_id),[]]};
  const js=store.all("SELECT discord_id,lado FROM pv_jogadores WHERE partida_id=? AND saiu_em IS NULL ORDER BY lado,capitao DESC,id",p.id);
  let negada=false;try{negada=Boolean(require("../situacoes").aberta(p.id));}catch{/* sem situação */}
  return {jogo:p.game_id,porTime:p.por_time,valor:p.valor_cents,taxa:p.taxa_pct,status:negada?"EM ANÁLISE":STATUS[p.status]||"EM ANDAMENTO",
    vencedor:p.status==="finalizada"&&!negada?Number(p.vencedor)||null:null,times:[1,2].map(l=>js.filter(j=>j.lado===l).map(j=>j.discord_id))};
}
async function imagem(client,d){
  const times=await Promise.all(d.times.map(t=>Promise.all(t.map(async id=>({nome:nomeDe(id,d.jogo),foto:await fotoDe(client,id)})))));
  return cartoes.partida({porTime:d.porTime,times,status:d.status,vencedor:d.vencedor});
}
async function tela(client,d){
  const procurando=d.status==="PROCURANDO ADVERSÁRIO";
  const linhas=[`**${emoji("dinheiro")} Valor por jogador:** ${cartoes.reais(d.valor)}`,`**${emoji("premio")} Prêmio do time:** ${cartoes.reais(pv.premioDe(d.valor*d.porTime*2,d.taxa))}`,`**${emoji("jogo")} Modo:** ${(require("../games").findGame(d.jogo)||{name:"El Rush"}).name} · ${pv.NOME_FILA[d.porTime]}`];
  if(d.vencedor)linhas.push("",`**${emoji("certo")} Venceu:** ${d.times[d.vencedor-1].map(id=>`<@${id}>`).join(" · ")}`);
  const e=new EmbedBuilder().setColor(0x8b5cf6).setTitle(procurando?"Tem jogador na fila":({"PARTIDA ENCONTRADA":"Partida encontrada","EM ANDAMENTO":"Partida em andamento","EM ANÁLISE":"Resultado em análise","RESULTADO CONFIRMADO":"Resultado confirmado"})[d.status]).setDescription(linhas.join("\n"));
  const files=[];
  try{files.push(new AttachmentBuilder(await imagem(client,d),{name:"fila.png"}));e.setImage("attachment://fila.png");}
  catch(error){console.warn("[fila discord] desenho:",error.message);}
  return {embeds:[e],files,allowedMentions:mudo,components:procurando?[new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Jogar contra").setEmoji("🎮").setURL(site()+"/launcher/fila?jogo="+encodeURIComponent(d.jogo||"el-rush")))]:[]};
}

const ultimoPost=new Map();
let andando=false,avisado=0;
/** Uma volta: atualiza os cartões que existem e posta os novos. Nunca lança. */
async function volta(client,{agora=Date.now()}={}){
  if(andando||!canalFila()||!client.isReady())return;
  andando=true;
  try{
    const esperando=store.all("SELECT * FROM pv_fila WHERE status='procurando' AND procurando_em<=datetime('now',?) ORDER BY id LIMIT 20",`-${ESPERA_S} seconds`);
    const achadas=store.all(`SELECT MIN(f.id) id,f.partida_id FROM pv_fila f JOIN pv_partidas p ON p.id=f.partida_id
      WHERE f.status='achou' AND p.status IN ('pagando','liberada') AND p.criado_em>=datetime('now','-2 minutes') GROUP BY f.partida_id LIMIT 20`);
    const cards=lidos();
    if(!cards.length&&!esperando.length&&!achadas.length)return;
    const ch=await client.channels.fetch(canalFila());
    if(!ch?.isTextBased()||ch.guildId!==servidor())throw new Error("canal da fila não é do servidor oficial");
    const comPartida=new Set();
    const tirar=async c=>{
      try{const m=await(c.canal===ch.id?ch:await client.channels.fetch(c.canal)).messages.fetch(c.msg);await m.delete();}catch(e){if(![10003,10008].includes(e.code))throw e;}
      apagar(c.id);
    };
    for(const c of cards){
      try{
        const f=pv.fila(c.id);
        const pid=c.partida||(f&&f.status==="achou"?f.partida_id:null),p=pid?pv.partida(pid):null;
        if(p&&comPartida.has(p.id)){await tirar(c);continue;}               // os dois times tinham cartão: fica um só
        if(p?p.status==="cancelada":!f||f.status!=="procurando"){await tirar(c);continue;}
        if(p)comPartida.add(p.id);
        const d=dados(f,p),ass=JSON.stringify(d);
        if(ass!==c.ass){
          let m=null;try{m=await ch.messages.fetch(c.msg);}catch(e){if(e.code!==10008)throw e;}
          if(!m){apagar(c.id);continue;}
          await m.edit({...await tela(client,d),attachments:[]});
          gravar(c.id,{canal:c.canal,msg:c.msg,partida:p?p.id:null,ass});
        }
        if(p&&p.status==="finalizada"&&d.vencedor)apagar(c.id);             // resultado fica no canal, não muda mais
      }catch(error){avisa(error);}
    }
    const postar=async(f,p)=>{
      const d=dados(f,p),m=await ch.send(await tela(client,d));
      gravar(f.id,{canal:ch.id,msg:m.id,partida:p?p.id:null,ass:JSON.stringify(d)});
    };
    const tem=new Set(cards.map(c=>c.id));
    for(const x of achadas){
      if(comPartida.has(x.partida_id))continue;
      try{const p=pv.partida(x.partida_id);if(p&&["pagando","liberada"].includes(p.status))await postar(pv.fila(x.id),p);}catch(error){avisa(error);}
    }
    for(const x of esperando){
      if(tem.has(x.id)||agora-(ultimoPost.get(x.capitao_id)||0)<REPETE_MS)continue;
      const f=pv.fila(x.id);if(!f||f.status!=="procurando")continue;        // achou ou saiu enquanto desenhava
      try{ultimoPost.set(x.capitao_id,agora);await postar(f,null);}catch(error){avisa(error);}
    }
    if(ultimoPost.size>1000)ultimoPost.clear();
  }catch(error){avisa(error);}
  finally{andando=false;}
}
/** Canal errado ou sem permissão: um aviso por minuto no log, não um a cada volta. */
function avisa(error){if(Date.now()-avisado<60_000)return;avisado=Date.now();console.warn("[fila discord]",String(error&&error.message||error).slice(0,160));}

/* ---------------- dúvidas no canal ---------------- */
const respondeu=new Map();
/** Pergunta sobre fila ou carteira nos canais da fila e do banco. Só responde quando tem certeza; um por pessoa a cada 30 s. */
async function duvida(m,{agora=Date.now()}={}){
  if(m.guildId!==servidor()||m.author?.bot||m.webhookId||m.system)return false;
  if(![canalFila(),canalBanco()].filter(Boolean).includes(m.channelId))return false;
  const texto=String(m.content||"").trim();
  if(texto.length<6||texto.length>300)return false;
  const cerebro=require("./cerebro");
  if(!cerebro.entender(texto).pergunta)return false;
  const r=cerebro.responder(texto,{ent:"valendo",cumprimentou:true});
  if(!r||r.confianca!=="alta"||!/^(valendo|cart)\./.test(r.topico||""))return false;
  if(agora-(respondeu.get(m.author.id)||0)<30_000)return false;
  if(respondeu.size>1000)respondeu.clear();
  respondeu.set(m.author.id,agora);
  const topico=require("./cerebro/conhecimento").TOPICOS.find(t=>t.id===r.topico);
  let fala=topico.canal||topico.resp[0];
  if(topico.humano&&config.ticketPanelChannel)fala+=`\nAbra um ticket em <#${config.ticketPanelChannel}>.`;
  await m.reply({content:fala.slice(0,1900),flags:4,allowedMentions:{parse:[],repliedUser:false}});
  return true;
}

function iniciar(client){
  client.on(Events.MessageCreate,m=>{duvida(m).catch(e=>console.warn("[fila discord] dúvida:",e.message));});
  if(!canalFila()){console.info("[fila discord] sem canal (FILA_CHANNEL_ID): cartões da fila desligados");return;}
  void volta(client);
  setInterval(()=>void volta(client),VOLTA_MS).unref();
  console.info("[fila discord] ligada");
}
module.exports={iniciar,volta,duvida,dados,tela,imagem,_test:{lidos,ultimoPost,respondeu}};
