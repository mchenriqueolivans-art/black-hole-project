"use strict";
/*
 * Call da partida (dono, 30 Dez 2026): quando todos pagam a partida da FILA do site, abre sozinha uma call no Discord, na
 * categoria das partidas: "🎮・Black 005", 006, 007... (sempre o menor número livre). Todo mundo vê quem está jogando,
 * mas só os jogadores daquela partida entram. X1: uma call para os 2. Duo e Trio: 2 calls, e os dois times entram em
 * qualquer uma. Squad: uma call para cada time, e cada time só entra na sua.
 *   Ninguém entrou em 1 minuto: a call some. Entrou alguém: fica até a call esvaziar.
 * Só apaga call que o próprio bot criou (o id fica em hidra_settings, "call:<partida>:<time>"; reinício não perde nem repete).
 * CALL_CATEGORY_ID vazio desliga. Nunca mexe em dinheiro nem atrapalha a partida: se o Discord falhar, a partida segue igual.
 */
const {ChannelType,Events,OverwriteType,PermissionFlagsBits:P,PermissionsBitField}=require("discord.js");
const store=require("../store");
const cartoes=require("./cartoes");
const {emoji}=require("./emojis");

const servidor=()=>String(process.env.CARTEIRA_GUILD_ID??"1543646911444291637").trim();
const categoriaId=()=>String(process.env.CALL_CATEGORY_ID??"1549560635606573146").trim();
const PRIMEIRO=5;             // 001 a 004 são calls fixas do servidor
const SOZINHA_MS=60_000;      // ninguém entrou
const VAZIA_MS=5000;          // queda rápida de internet não derruba a call
const VOLTA_MS=2000;
const TENTATIVAS=3;
const TIME_SEPARADO=4;        // a partir do Squad, cada time só entra na sua call
const CH="call:";
const TRANCA=P.Connect|P.SendMessages;
const JOGADOR=P.ViewChannel|P.Connect|P.Speak|P.Stream|P.UseVAD|P.SendMessages|P.ReadMessageHistory;
const BOT=P.ViewChannel|P.Connect|P.ManageChannels|P.SendMessages;

const gravar=(k,v)=>store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,CH+k,JSON.stringify(v),Date.now());
const ler=k=>{try{return JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",CH+k).value);}catch{return null;}};
const lidos=()=>store.all("SELECT key,value FROM hidra_settings WHERE key LIKE 'call:%'").map(r=>{try{return {k:r.key.slice(CH.length),...JSON.parse(r.value)};}catch{return null;}}).filter(Boolean);
const nomeDe=(id,jogo)=>{try{return cartoes.limpo(require("../social").person(id,jogo).name).replace(/[\\*_~`|>#@<[\]()]/g,"").trim().slice(0,32)||"Jogador";}catch{return "Jogador";}};

/** "🎮・Black 007" -> 7 (também com letra enfeitada). */
const numeroDe=nome=>{const m=/black\s*0*(\d{1,4})\s*$/i.exec(String(nome||"").normalize("NFKD"));return m?Number(m[1]):0;};
function proximoNumero(guild){
  const usados=new Set(guild.channels.cache.filter(c=>c.type===ChannelType.GuildVoice).map(c=>numeroDe(c.name)));
  let n=PRIMEIRO;while(usados.has(n))n++;
  return n;
}
/**
 * Permissões: copia as da categoria (quem vê continua vendo) e tranca a entrada de todos os cargos; só os jogadores entram.
 * O Discord recusa permissão que o próprio bot não tem, então cada uma passa pelo filtro do que ele pode.
 */
function permissoes(categoria,me,ids){
  const pode=categoria.permissionsFor(me),bits=pode.has(P.Administrator)?~0n:pode.bitfield&~P.ManageRoles;
  const f=b=>new PermissionsBitField(b&bits&PermissionsBitField.All),out=new Map();
  for(const o of categoria.permissionOverwrites.cache.values())
    out.set(o.id,{id:o.id,type:o.type,allow:f(o.allow.bitfield&~TRANCA),deny:f(o.deny.bitfield|TRANCA)});
  if(!out.has(categoria.guild.id))out.set(categoria.guild.id,{id:categoria.guild.id,type:OverwriteType.Role,allow:f(0n),deny:f(TRANCA)});
  for(const [id,b] of [[me.id,BOT],...ids.map(i=>[i,JOGADOR])])out.set(id,{id,type:OverwriteType.Member,allow:f(b),deny:f(0n)});
  return [...out.values()];
}
/** Os mesmos jogadores já têm uma call aberta (revanche, ou o Discord demorou a responder na criação): usa a mesma. */
function callDeles(categoria,ids,menos){
  return [...categoria.guild.channels.cache.values()].find(c=>!menos.has(c.id)&&c.type===ChannelType.GuildVoice&&c.parentId===categoria.id&&numeroDe(c.name)>=PRIMEIRO
    &&c.userLimit===ids.length&&ids.every(id=>c.permissionOverwrites.cache.get(id)?.allow.has(P.Connect)))||null;
}
const dentro=(guild,canal)=>[...guild.voiceStates.cache.values()].filter(v=>v.channelId===canal).map(v=>v.id);

/** ab = calls abertas agora para a partida: [{canal,ids,la,fecha}]. Cada jogador recebe um aviso só, com as calls em que ele entra. */
function aviso(p,meus,id,lado){
  const duas=meus.length>1,outros=[...new Set(meus.flatMap(a=>a.ids))].filter(x=>x!==id);
  const nomes=l=>l.map(x=>`**${nomeDe(x,p.game_id)}**`).join(", ");
  const time=outros.filter(x=>lado.get(x)===lado.get(id)),contra=outros.filter(x=>lado.get(x)!==lado.get(id));
  const l=[`**🔊 ${duas?"Calls":"Call"}:** ${meus.map(a=>a.canal.name).join(" e ")}`];
  if(time.length)l.push(`**${emoji("estrela")} Seu time:** ${nomes(time)}`);
  if(contra.length)l.push(`**${emoji("rival")} Contra:** ${nomes(contra)}`);
  l.push(`**🔒 Privada:** só vocês entram${duas?". Vale entrar em qualquer uma: cada time na sua ou todo mundo junto":""}`,`**⏱️ Fecha:** <t:${Math.floor(Math.min(...meus.map(a=>a.fecha))/1000)}:R> se ninguém entrar`);
  return {content:`<@${id}> 🎮 **${duas?"Suas calls abriram":"Sua call abriu"}!** Entre em até 1 minuto, senão ${duas?"elas fecham sozinhas":"ela fecha sozinha"}.`,
    embeds:[{color:0x8b5cf6,title:`${emoji("galaxia")} CALL DA PARTIDA`,description:l.join("\n"),footer:{text:"BLACK HOLE"}}],
    components:[{type:1,components:meus.map((a,n)=>({type:2,style:5,label:duas?`Entrar na call ${n+1}`:"Entrar na call",emoji:{name:"🔊"},url:`https://discord.com/channels/${a.canal.guild.id}/${a.canal.id}`}))}],
    allowedMentions:{users:[id]}};
}
/** Avisa no privado quem ainda não está em call; quem está com o privado fechado é marcado no chat da própria call. */
async function avisar(client,p,ab,lado){
  const la=new Set(ab.flatMap(a=>a.la)),ids=[...new Set(ab.flatMap(a=>a.ids))].filter(id=>!la.has(id));
  await Promise.all(ids.map(async id=>{
    const meus=ab.filter(a=>a.ids.includes(id)),m=aviso(p,meus,id,lado);
    try{await(await client.users.fetch(id)).send(m);}
    catch{try{await meus[0].canal.send(m);}catch(e){avisa(e);}}
  }));
}

const vaziaDesde=new Map();
let andando=false,avisado=0;
function avisa(error){if(Date.now()-avisado<60_000)return;avisado=Date.now();console.warn("[call]",String(error&&error.message||error).slice(0,160));}

/** Abre (ou reaproveita) uma call. Devolve {canal,ids,la,fecha} para o aviso, ou null. */
async function abrir(categoria,p,k,todos,agora){
  const antes=ler(k),v={canal:null,em:agora,tentou:(antes?.tentou||0)+1,entrou:[],ids:todos};
  if(v.tentou>TENTATIVAS){gravar(k,{...v,fim:1});return null;}
  gravar(k,v);
  // Sem os jogadores no servidor a call não serve para nada.
  const ids=[];for(const id of todos)try{await categoria.guild.members.fetch(id);ids.push(id);}catch(e){if(![10007,10013].includes(e.code))throw e;}
  if(ids.length<2){gravar(k,{...v,fim:1});return null;}
  const abertas=lidos().filter(r=>r.canal&&!r.fim);
  // A outra call desta mesma partida não conta como "já aberta": no Duo e no Trio são duas, com os mesmos jogadores.
  const velha=callDeles(categoria,ids,new Set(abertas.filter(r=>r.k.startsWith(p.id+":")).map(r=>r.canal)));
  if(velha){
    for(const r of abertas)if(r.canal===velha.id)gravar(r.k,{...r,k:undefined,fim:1});
    const la=dentro(velha.guild,velha.id);
    gravar(k,{...v,canal:velha.id,ids,entrou:ids.filter(id=>la.includes(id))});
    return {canal:velha,ids,la,fecha:agora+SOZINHA_MS};
  }
  const canal=await categoria.guild.channels.create({name:`🎮・Black ${String(proximoNumero(categoria.guild)).padStart(3,"0")}`,type:ChannelType.GuildVoice,
    parent:categoria.id,userLimit:ids.length,permissionOverwrites:permissoes(categoria,categoria.guild.members.me,ids),reason:`Partida #${p.id} do site`});
  const em=Date.now()>agora?Date.now():agora;          // o minuto conta de quando a call existe
  gravar(k,{...v,canal:canal.id,em,ids});
  console.info("[call] partida",p.id,"abriu",canal.name);
  return {canal,ids,la:[],fecha:em+SOZINHA_MS};
}
async function cuidar(guild,r,agora){
  const {k,...v}=r,canal=guild.channels.cache.get(r.canal);
  if(!canal||canal.type!==ChannelType.GuildVoice){vaziaDesde.delete(k);gravar(k,{...v,fim:1});return;}
  const la=dentro(guild,canal.id);
  if(la.length){
    vaziaDesde.delete(k);
    const entrou=[...new Set([...v.entrou,...la])];
    if(entrou.length!==v.entrou.length)gravar(k,{...v,entrou});
    return;
  }
  const passou=agora-v.em>=SOZINHA_MS;
  if(!vaziaDesde.has(k))vaziaDesde.set(k,agora);
  // Entrou e saiu antes do outro chegar: o outro ainda tem o resto do minuto.
  const acabou=v.entrou.length?(passou||v.ids.every(id=>v.entrou.includes(id)))&&agora-vaziaDesde.get(k)>=VAZIA_MS:passou;
  if(!acabou)return;
  try{await canal.delete("Call da partida vazia");}catch(e){if(e.code!==10003)throw e;}
  vaziaDesde.delete(k);gravar(k,{...v,fim:1});
}
/** Uma volta: abre as calls das partidas pagas e fecha as vazias. Nunca lança. */
async function volta(client,{agora=Date.now()}={}){
  if(andando||!categoriaId()||!client.isReady())return;
  andando=true;
  try{
    const novas=store.all(`SELECT * FROM pv_partidas WHERE origem='fila' AND status='liberada' AND liberada_em>=datetime('now','-2 minutes') ORDER BY id LIMIT 10`);
    const todas=lidos(),vivas=todas.filter(r=>r.canal&&!r.fim);
    for(const r of todas)if((r.fim||!r.canal)&&agora-r.em>86400e3)store.run("DELETE FROM hidra_settings WHERE key=?",CH+r.k);
    if(!novas.length&&!vivas.length)return;
    const guild=client.guilds.cache.get(servidor());
    if(!guild||guild.available===false)return;           // Discord fora do ar: não dá para saber quem está na call
    for(const r of vivas)try{await cuidar(guild,r,agora);}catch(error){avisa(error);}
    const falta=[];
    for(const p of novas){
      const js=store.all("SELECT discord_id,lado FROM pv_jogadores WHERE partida_id=? AND saiu_em IS NULL ORDER BY lado,capitao DESC,id",p.id);
      const calls=p.por_time===1?[[0,js]]:[1,2].map(l=>[l,p.por_time>=TIME_SEPARADO?js.filter(j=>j.lado===l):js]),lista=[];
      for(const [l,g] of calls){const k=`${p.id}:${l}`,r=ler(k);if(!r||(!r.canal&&!r.fim))lista.push([k,g.map(j=>j.discord_id)]);}
      if(lista.length)falta.push([p,lista,new Map(js.map(j=>[j.discord_id,j.lado]))]);
    }
    if(!falta.length)return;
    const categoria=guild.channels.cache.get(categoriaId());
    if(!categoria||categoria.type!==ChannelType.GuildCategory)throw new Error("a categoria das calls não foi encontrada no servidor oficial");
    for(const [p,lista,lado] of falta){
      const ab=[];
      for(const [k,ids] of lista)try{const a=await abrir(categoria,p,k,ids,agora);if(a)ab.push(a);}catch(error){avisa(error);}
      if(ab.length)await avisar(client,p,ab,lado);
    }
  }catch(error){avisa(error);}
  finally{andando=false;}
}
function iniciar(client){
  if(!categoriaId())return;
  const guild=client.guilds.cache.get(servidor()),cat=guild?.channels.cache.get(categoriaId()),me=guild?.members.me;
  const falta=cat&&me?["ViewChannel","Connect","ManageChannels"].filter(x=>!cat.permissionsFor(me).has(P[x])):["categoria"];
  if(falta.length)console.warn("[call] falta permissão na categoria:",falta.join(", "));
  void volta(client);
  setInterval(()=>void volta(client),VOLTA_MS).unref();
  client.on(Events.VoiceStateUpdate,(a,b)=>{if(a.channelId!==b.channelId)void volta(client);});
  console.info("[call] ligada");
}
module.exports={iniciar,volta,_test:{lidos,numeroDe,permissoes}};
