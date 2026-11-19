"use strict";
const {
  Client, GatewayIntentBits, Events, REST, Routes, SlashCommandBuilder, PermissionFlagsBits,
  EmbedBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle, MessageFlags, AttachmentBuilder
}=require("discord.js");
const store=require("./store");
const mp=require("./mercadopago");
const { config,requirePaymentsReady }=require("./config");
const { cleanName,parseLocalDate,fmtDate,money,publicName }=require("./security");
const messages=require("./bot/messages");
const licensing=require("./licensing");
const client=new Client({intents:[GatewayIntentBits.Guilds]});
const ephemeral={flags:MessageFlags.Ephemeral};
const arg=(i,name)=>i.options.getString(name);
const num=(i,name)=>i.options.getInteger(name);
const safe=s=>publicName(s).replace(/[*`_~|]/g,"");
const admin=i=>i.guildId===config.guildId && (config.adminIds.has(i.user.id)||
  i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const requiredTournament=i=>{
  const t=store.tournamentInGuild(num(i,"id"),i.guildId);
  if(!t) throw new Error("Campeonato não encontrado neste servidor.");
  return t;
};
const commands=[
  new SlashCommandBuilder().setName("campeonato").setDescription("Gerenciamento de campeonatos")
  .addSubcommand(s=>s.setName("criar").setDescription("Criar campeonato (equipe de organização)")
    .addStringOption(o=>o.setName("nome").setDescription("Título do torneio").setRequired(true).setMaxLength(80))
    .addStringOption(o=>o.setName("jogo").setDescription("Jogo do campeonato").setRequired(true)
      .addChoices({name:"Fate Trigger",value:"fate-trigger"},{name:"VALORANT",value:"valorant"},{name:"SuperHero",value:"superhero"},{name:"GTA 6",value:"gta-vi"}))
    .addStringOption(o=>o.setName("inicio").setDescription("DD/MM/AAAA HH:mm (Bahia)").setRequired(true))
    .addNumberOption(o=>o.setName("valor").setDescription("Inscrição em reais; 0 = grátis").setRequired(true).setMinValue(0).setMaxValue(100000))
    .addIntegerOption(o=>o.setName("vagas").setDescription("Quantidade de times/vagas").setRequired(true).setMinValue(2).setMaxValue(512))
    .addStringOption(o=>o.setName("modo").setDescription("Formato").setRequired(true)
      .addChoices({name:"Solo",value:"solo"},{name:"Dupla",value:"duo"},{name:"Equipe",value:"squad"}))
    .addIntegerOption(o=>o.setName("jogadores").setDescription("Jogadores por equipe (solo=1; duo=2; squad=1..10)").setMinValue(1).setMaxValue(10))
    .addIntegerOption(o=>o.setName("rodadas").setDescription("Número de quedas").setMinValue(1).setMaxValue(50))
    .addStringOption(o=>o.setName("veiculo").setDescription("Regras de veículo, se aplicável"))
    .addStringOption(o=>o.setName("primeiro").setDescription("Prêmio 1º lugar"))
    .addStringOption(o=>o.setName("segundo").setDescription("Prêmio 2º lugar"))
    .addStringOption(o=>o.setName("mvp").setDescription("Prêmio MVP"))
    .addStringOption(o=>o.setName("banner").setDescription("Link HTTPS de imagem")))
  .addSubcommand(s=>s.setName("publicar").setDescription("Criar anúncio com botões neste canal")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("fechar").setDescription("Encerrar novas inscrições")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("reabrir").setDescription("Reabrir evento não cancelado")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("cancelar").setDescription("Cancelar evento SEM inscrições pagas")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("inscritos").setDescription("Ver escalações e situação financeira (equipe)")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("exportar").setDescription("Baixar inscritos em CSV (equipe)")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("resultado").setDescription("Lançar ou corrigir pontuação (equipe)")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true))
    .addIntegerOption(o=>o.setName("inscricao").setDescription("ID da inscrição").setRequired(true))
    .addIntegerOption(o=>o.setName("rodada").setDescription("Número da queda").setRequired(true))
    .addIntegerOption(o=>o.setName("colocacao").setDescription("Posição final").setRequired(true))
    .addIntegerOption(o=>o.setName("abates").setDescription("Número de abates").setRequired(true))
    .addIntegerOption(o=>o.setName("mortes").setDescription("Número de mortes").setMinValue(0).setMaxValue(999))
    .addIntegerOption(o=>o.setName("bonus").setDescription("Ajuste de pontuação (+/-)").setMinValue(-1000).setMaxValue(1000)))
  .addSubcommand(s=>s.setName("classificacao").setDescription("Mostrar ranking")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("placar").setDescription("Abrir painel de quedas, kills e mortes")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("divulgar-resultado").setDescription("Divulgar no canal um resultado homologado e o painel BLACK HOLE")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true))
    .addIntegerOption(o=>o.setName("queda").setDescription("Queda oficial específica (vazio = classificação final)").setMinValue(1).setMaxValue(50)))
  .addSubcommand(s=>s.setName("conferir").setDescription("Consultar até 15 cobranças pendentes no Mercado Pago")
    .addIntegerOption(o=>o.setName("id").setDescription("ID do campeonato").setRequired(true)))
  .addSubcommand(s=>s.setName("listar").setDescription("Listar torneios deste servidor")),
  new SlashCommandBuilder().setName("minha-inscricao").setDescription("Ver sua inscrição")
    .addIntegerOption(o=>o.setName("campeonato").setDescription("ID do campeonato").setRequired(true)),
  // Integração com o site novo (Fase 9). Qualquer pessoa pode usar.
  new SlashCommandBuilder().setName("void").setDescription("Boas-vindas ao VOID e link do site"),
  new SlashCommandBuilder().setName("perfil").setDescription("Ver o perfil de um jogador na BLACK HOLE")
    .addUserOption(o=>o.setName("usuario").setDescription("Quem (vazio = você)"))
    .addStringOption(o=>o.setName("jogo").setDescription("Focar num jogo")
      .addChoices({name:"Fate Trigger",value:"fate-trigger"},{name:"VALORANT",value:"valorant"},{name:"SuperHero",value:"superhero"},{name:"GTA 6",value:"gta-vi"})),
  new SlashCommandBuilder().setName("guilda").setDescription("Guildas da BLACK HOLE")
    .addSubcommand(s=>s.setName("info").setDescription("Ver uma guilda pelo número")
      .addIntegerOption(o=>o.setName("id").setDescription("Número da guilda").setRequired(true).setMinValue(1)))
    .addSubcommand(s=>s.setName("listar").setDescription("Listar guildas de um jogo")
      .addStringOption(o=>o.setName("jogo").setDescription("Jogo").setRequired(true)
        .addChoices({name:"Fate Trigger",value:"fate-trigger"},{name:"VALORANT",value:"valorant"},{name:"SuperHero",value:"superhero"},{name:"GTA 6",value:"gta-vi"}))),
  new SlashCommandBuilder().setName("codigo").setDescription("Otimizador: resgatar ou consultar códigos")
    .addSubcommand(s=>s.setName("resgatar").setDescription("Resgatar um código do Otimizador")
      .addStringOption(o=>o.setName("codigo").setDescription("VOID-XXXX-XXXX-XXXX").setRequired(true).setMaxLength(32)))
    .addSubcommand(s=>s.setName("status").setDescription("Ver seus pedidos e códigos"))
].map(c=>c.toJSON());

// Embrulha o resultado puro de messages.js num EmbedBuilder (o dono reestiliza em messages.js).
function embedFrom(data){
  const embed=new EmbedBuilder().setColor(data.color??0xd6b26a).setTitle(data.title).setDescription(data.lines.join("\n").slice(0,4000));
  if(data.url) embed.setURL(data.url).setFooter({text:data.url});
  return embed;
}

function buttons(t) {
  const row=new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`join:${t.id}`).setLabel(t.status==="open"?"🏆 Realizar inscrição":"🔒 Inscrições encerradas")
      .setStyle(ButtonStyle.Success).setDisabled(t.status!=="open"),
    new ButtonBuilder().setCustomId(`teams:${t.id}`).setLabel("👥 Equipes e jogadores").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`ranking:${t.id}`).setLabel("📊 Classificação").setStyle(ButtonStyle.Secondary)
  );
  if(config.publicBaseUrl&&store.officialState(t.id).published) {
    row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link)
      .setURL(config.publicBaseUrl+`/torneio/${t.id}/resultado-final`).setLabel('🏆 Campeões oficiais'));
  }
  return row;
}
function eventEmbed(t) {
  const c=store.counts(t.id);
  const fill=c.confirmed+c.pending;
  const embed=new EmbedBuilder().setColor(t.status==="open"?0xa879ff:0x695383)
    .setTitle(`${config.brand} • ${safe(t.title)} 🏆`)
    .setDescription(`**${store.officialState(t.id).published?'🏆 CAMPEONATO CONCLUÍDO · RESULTADO OFICIAL':t.status==="open"?"INSCRIÇÕES ABERTAS":"INSCRIÇÕES ENCERRADAS"}**\n\n🏁 **Formato:** ${t.mode.toUpperCase()} • até ${t.players_per_team} jogadores por time\n📅 **Data:** ${fmtDate(t.starts_at)}\n💰 **Inscrição:** ${money(t.fee_cents)}\n🏎️ **Veículo:** ${safe(t.vehicle)}\n🎮 **Quedas:** ${t.rounds}\n👥 **Vagas:** ${c.confirmed} confirmadas + ${c.pending} reservadas / ${t.capacity}\n\n🏅 **PREMIAÇÃO**\n🥇 1º • ${safe(t.prize_first)}\n🥈 2º • ${safe(t.prize_second)}\n👑 MVP • ${safe(t.prize_mvp)}\n\n*Pagamento não garante vaga até aprovação confirmada.*`)
    .setFooter({text:`Campeonato #${t.id} • Painel web: ${config.publicBaseUrl?config.publicBaseUrl+"/torneio/"+t.id:"em preparação"}`});
  if(t.banner_url && /^https:\/\//i.test(t.banner_url)) embed.setImage(t.banner_url);
  return embed;
}
async function refreshAnnouncement(tid) {
  const t=store.tournament(tid);
  if(!t?.announcement_channel||!t.announcement_message||!client.isReady()) return;
  try {
    const ch=await client.channels.fetch(t.announcement_channel);
    const msg=await ch?.messages?.fetch(t.announcement_message);
    if(msg) await msg.edit({embeds:[eventEmbed(t)],components:[buttons(t)]});
  } catch(error) { console.warn("[Discord refresh]",error.message); }
}
// Publica um pedido de afiliado (loja) no canal da organização. Sem menções: o texto
// vem de um formulário público. Erra alto para a loja avisar a pessoa se não chegou.
async function sendAffiliateApplication(message,channelId) {
  if(!client.isReady()) throw new Error("O bot do Discord está fora do ar. Tente de novo em instantes.");
  let channel;
  try { channel=await client.channels.fetch(channelId); }
  catch(error) { console.warn("[Afiliado] canal",error.message); throw new Error("Não foi possível abrir o canal de afiliados no Discord."); }
  if(!channel?.isTextBased()) throw new Error("O canal de afiliados não aceita mensagens.");
  const embed=new EmbedBuilder().setColor(0x39ff88).setTitle(message.title)
    .addFields(message.fields.map(([name,value])=>({name,value:String(value||"—").slice(0,1000)})))
    .setFooter({text:message.footer}).setTimestamp(new Date());
  try { await channel.send({embeds:[embed],allowedMentions:{parse:[]}}); }
  catch(error) { console.warn("[Afiliado] envio",error.message); throw new Error("O bot não conseguiu publicar no canal de afiliados."); }
}
async function logToStaff(message) {
  if(!config.logChannel || !client.isReady()) return;
  try { const ch=await client.channels.fetch(config.logChannel); if(ch?.isTextBased()) await ch.send({content:message.slice(0,1800),allowedMentions:{parse:[]}}); }
  catch(error) { console.warn("[Staff log]",error.message); }
}
async function notifyPayment(result) {
  // Otimizador (Fase 11): avisa o comprador e manda o código na DM UMA vez.
  if(result.order) {
    const o=result.order;
    if(result.kind==="code-issued"&&result.code) {
      try { await (await client.users.fetch(o.discord_id)).send({
        content:`✅ Pagamento aprovado! Seu código do **Otimizador**:\n\n**${result.code}**\n\nResgate em ${config.publicBaseUrl?config.publicBaseUrl+"/resgatar":"nosso site"} ou com /codigo resgatar. Guarde-o: ele aparece só aqui.`}); }
      catch { /* DM fechada: o código fica na conta do site */ }
      await logToStaff(`🛒 Otimizador vendido • pedido #${o.id} • código emitido.`);
    } else if(result.kind==="revoked") {
      await logToStaff(`⚠️ Otimizador: pedido #${o.id} estornado, código revogado.`);
    } else if(result.kind==="review") {
      await logToStaff(`⚠️ Otimizador: pedido #${o.id} em revisão (${result.reason||""}). Checar no Mercado Pago.`);
    }
    return;
  }
  if(!result.registration) return;
  const r=result.registration,t=result.tournament;
  if(result.kind==="confirmed") {
    await refreshAnnouncement(t.id);
    try { await (await client.users.fetch(r.captain_discord_id)).send({content:`✅ Inscrição aprovada em **${safe(t.title)}**! Equipe **${safe(r.team_name)}** (ID #${r.id}).`}); }
    catch { /* DM fechada: confirmação segue no banco */ }
    await logToStaff(`✅ Pagamento confirmado • Campeonato #${t.id}, equipe ${safe(r.team_name)}, inscrição #${r.id}`);
  } else if(result.kind==="reversed"||result.kind==="review") {
    await refreshAnnouncement(t.id);
    await logToStaff(`⚠️ Revisão financeira: ${result.kind} (${result.reason||""}) • torneio #${t.id} • inscrição #${r.id}. Checar no Mercado Pago.`);
  }
}
function formatRoster(tid) {
  const data=store.registrations(tid,true);
  if(!data.length) return "Ainda não há equipes com inscrição confirmada.";
  return data.slice(0,20).map(r=>`**#${r.id} ${safe(r.team_name)}** — ${r.players.map(p=>safe(p.game_name)).join(", ")}`).join("\n").slice(0,3900);
}
function formatRanking(tid) {
  const scores=store.standings(tid);
  if(!scores.length) return "Ainda não há equipes confirmadas.";
  return scores.slice(0,20).map((r,i)=>`${i+1}. **${safe(r.team_name)}** — **${r.points} pts** • ${r.kills} kills • ${r.deaths} mortes • ${r.rounds_played} partidas`).join("\n").slice(0,3900);
}
async function handleCommand(i) {
  if(i.commandName==="minha-inscricao") {
    const t=store.tournamentInGuild(num(i,"campeonato"),i.guildId);
    if(!t) throw new Error("Campeonato não encontrado.");
    const r=store.activeRegistration(t.id,i.user.id)||store.row("SELECT * FROM registrations WHERE tournament_id=? AND captain_discord_id=? ORDER BY id DESC LIMIT 1",t.id,i.user.id);
    return i.reply({...ephemeral,content:r?`Inscrição **#${r.id}** • **${safe(r.team_name)}** • Estado: **${r.status}**${r.status==="pending"&&r.checkout_url?`\nPagamento: ${r.checkout_url}`:""}`:"Você não possui inscrição neste campeonato."});
  }
  // Comandos de integração com o site (qualquer pessoa, resposta efêmera para /perfil/guilda).
  if(i.commandName==="void")
    return i.reply({embeds:[embedFrom(messages.voidWelcome(config.publicBaseUrl))]});
  if(i.commandName==="perfil") {
    const target=i.options.getUser("usuario")||i.user;
    return i.reply({...ephemeral,embeds:[embedFrom(messages.playerCard(target.id,{gameId:arg(i,"jogo"),publicBaseUrl:config.publicBaseUrl}))]});
  }
  if(i.commandName==="guilda") {
    const sub=i.options.getSubcommand();
    const data=sub==="info"?messages.guildInfo(num(i,"id"),{publicBaseUrl:config.publicBaseUrl})
      :messages.guildList(arg(i,"jogo"),{publicBaseUrl:config.publicBaseUrl});
    return i.reply({...ephemeral,embeds:[embedFrom(data)]});
  }
  if(i.commandName==="codigo") {
    const sub=i.options.getSubcommand();
    if(sub==="resgatar") {
      // A validação (formato, uso único, revogação) está em licensing.redeemCode;
      // erros viram resposta efêmera pelo tratador global.
      const r=licensing.redeemCode(arg(i,"codigo"),i.user.id);
      return i.reply({...ephemeral,content:`✅ Código válido! **${messages.safe(r.product.name)}** liberado para a sua conta.`});
    }
    const orders=licensing.myOrders(i.user.id).filter(o=>o.code_status);
    return i.reply({...ephemeral,content:orders.length
      ?orders.map(o=>`#${o.id} • ${messages.safe(o.product_name)} • ${({active:"código ativo",used:"resgatado",revoked:"revogado"})[o.code_status]||o.code_status}`).join("\n")
      :"Você ainda não tem códigos do Otimizador. Veja a loja no site."});
  }
  if(i.commandName!=="campeonato") return;
  const sub=i.options.getSubcommand();
  if(sub==="listar") {
    const events=store.tournaments(i.guildId).slice(0,15);
    return i.reply({...ephemeral,content:events.length?events.map(t=>`#${t.id} • ${safe(t.title)} • ${t.status} • ${store.counts(t.id).confirmed}/${t.capacity} confirmados`).join("\n"):"Nenhum campeonato encontrado."});
  }
  const adminOnly=["criar","publicar","fechar","reabrir","cancelar","inscritos","exportar","resultado","conferir","divulgar-resultado"];
  if(adminOnly.includes(sub)&&!admin(i)) return i.reply({...ephemeral,content:"⛔ Apenas a organização (Gerenciar Servidor) pode executar este comando."});
  if(sub==="criar") {
    const mode=arg(i,"modo");
    const size=num(i,"jogadores")||({solo:1,duo:2,squad:4})[mode];
    if((mode==="solo"&&size!==1)||(mode==="duo"&&size!==2)) throw new Error("O tamanho deve ser solo=1, dupla=2.");
    const banner=arg(i,"banner");
    if(banner && !/^https:\/\//i.test(banner)) throw new Error("Banner precisa ser uma URL HTTPS.");
    const fee=Math.round(i.options.getNumber("valor")*100);
    // Torneios pagos são permitidos como rascunho; não podem abrir inscrições sem homologação.
    const t=store.createTournament({guildId:i.guildId,gameId:require("./games").requireGame(arg(i,"jogo")),ownerId:i.user.id,title:arg(i,"nome"),startsAt:parseLocalDate(arg(i,"inicio")),mode,
      teamSize:size,capacity:num(i,"vagas"),feeCents:fee,rounds:num(i,"rodadas")||3,vehicle:arg(i,"veiculo")||"Livre",
      first:arg(i,"primeiro"),second:arg(i,"segundo"),mvp:arg(i,"mvp"),banner});
    return i.reply({...ephemeral,content:`✅ Torneio criado: **#${t.id} ${safe(t.title)}**. Use "/campeonato publicar id:${t.id}" neste canal para abrir inscrições.`});
  }
  const t=requiredTournament(i);
  if(sub==="publicar") {
    if(t.status==="cancelled") throw new Error("Evento cancelado.");
    store.requirePaidTournamentOpen(t);
    await i.deferReply(ephemeral);
    const message=await i.channel.send({embeds:[eventEmbed({...t,status:"open"})],components:[buttons({...t,status:"open"})],allowedMentions:{parse:[]}});
    store.setAnnouncement(t.id,i.channelId,message.id);
    return i.editReply(`✅ Painel público criado no canal. Campeonato **#${t.id}** aberto!`);
  }
  if(sub==="fechar"||sub==="reabrir"||sub==="cancelar") {
    const next=sub==="fechar"?"closed":sub==="reabrir"?"open":"cancelled";
    store.updateStatus(t.id,next,i.user.id);
    await refreshAnnouncement(t.id);
    return i.reply({...ephemeral,content:`✅ Campeonato #${t.id}: **${next}**.`});
  }
  if(sub==="inscritos") {
    const c=store.counts(t.id);
    const rs=store.registrations(t.id);
    return i.reply({...ephemeral,content:`**${safe(t.title)}** — ✅ ${c.confirmed} / ⏳ ${c.pending} / ⚠️ ${c.review}\n`+
      (rs.length?rs.slice(0,20).map(r=>`#${r.id} • ${safe(r.team_name)} • **${r.status}** • ${r.players.map(p=>safe(p.game_name)).join(", ")}`).join("\n").slice(0,1700):"Ninguém se inscreveu ainda.")});
  }
  if(sub==="exportar") {
    const file=new AttachmentBuilder(Buffer.from(store.csvRows(t.id),"utf8"),{name:`inscritos-${t.id}.csv`});
    return i.reply({...ephemeral,content:`Arquivo CSV do campeonato #${t.id}.`,files:[file]});
  }
  if(sub==="resultado") {
    const r=store.result(t.id,num(i,"inscricao"),num(i,"rodada"),num(i,"colocacao"),num(i,"abates"),i.user.id,num(i,"mortes")??0,num(i,"bonus")??0);
    return i.reply({...ephemeral,content:`✅ Resultado registrado. **${r.score} pontos** nesta rodada. Use /campeonato classificacao.`});
  }
  if(sub==="classificacao") return i.reply({embeds:[new EmbedBuilder().setColor(0xa879ff).setTitle(`📊 ${store.officialState(t.id).published?"OFICIAL":"PROVISÓRIA"} • ${safe(t.title)}`).setDescription(formatRanking(t.id))]});
  if(sub==="placar") {
    if(!config.publicBaseUrl) return i.reply({...ephemeral,content:"O painel web ainda não foi configurado. Use /campeonato classificacao."});
    if(t.status==="draft") return i.reply({...ephemeral,content:"O campeonato ainda não foi publicado."});
    return i.reply({...ephemeral,content:`📊 Placar completo de **${safe(t.title)}**:
${config.publicBaseUrl}/torneio/${t.id}/pontuacao`});
  }
  if(sub==="divulgar-resultado") {
    if(!config.publicBaseUrl) throw new Error('Configure PUBLIC_BASE_URL para divulgar o painel visual.');
    const round=num(i,'queda');
    const report=round?store.roundReport(t.id,round):store.finalReport(t.id);
    if(!report.publication) throw new Error('Resultado não homologado. Homologue pelo painel de gestão do site antes de divulgar.');
    if(!report.rows.length) throw new Error('Nenhum resultado para divulgar.');
    await i.deferReply(ephemeral);
    const permalink=round?`${config.publicBaseUrl}/torneio/${t.id}/queda/${round}/resultado`:`${config.publicBaseUrl}/torneio/${t.id}/resultado-final`;
    const top=report.rows.slice(0,3).map((r,index)=>`${['🥇','🥈','🥉'][index]} **${safe(r.team_name)}** · **${r.points} pts** · ${r.kills} kills`).join('\n');
    const embed=new EmbedBuilder().setColor(0xa879ff)
      .setTitle(`✦ BLACK HOLE CUP · ${round?'Resultado da Queda '+round:'Resultado Final'}`)
      .setDescription(`**${safe(t.title)}**\n✅ Resultado homologado pela organização.\n\n${top}\n\n📊 Classificação completa, kills, mortes, estatísticas e pódio no site.`)
      .setURL(permalink).setFooter({text:`BLACK HOLE ESPORTS · Campeonato #${t.id} · ${round?'Queda '+round:'Classificação geral'}`});
    if(!i.channel?.isTextBased()) throw new Error('Canal de anúncio não aceita mensagens.');
    const message=await i.channel.send({embeds:[embed],components:[new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(permalink).setLabel('🏆 Ver painel BLACK HOLE'))],allowedMentions:{parse:[]}});
    store.audit('official.discord.announced',t.id,i.user.id,JSON.stringify({round:round||null,channel:i.channelId,message:message.id}));
    return i.editReply('✅ Resultado oficial publicado neste canal com link para o painel do site.');
  }
  if(sub==="conferir") {
    requirePaymentsReady();
    await i.deferReply(ephemeral);
    store.expirePending();
    const pending=store.all("SELECT * FROM registrations WHERE tournament_id=? AND status IN ('pending','expired','review') ORDER BY id DESC LIMIT 15",t.id);
    let checked=0,confirmed=0,needsReview=0;
    for(const r of pending) {
      try {
        const payments=await mp.searchByReference(`wc-reg-${r.id}`);
        for(const p of payments) {
          const verified=await mp.payment(p.id);
          const out=store.applyVerifiedPayment(verified);
          checked++;
          if(out.kind==="confirmed") { confirmed++; await notifyPayment(out); }
          if(out.kind==="review") needsReview++;
        }
      } catch(error) { console.warn("[reconcile]",r.id,error.message); needsReview++; }
    }
    return i.editReply(`Conciliação: ${pending.length} inscrições analisadas, ${checked} pagamentos verificados, ${confirmed} confirmados, ${needsReview} revisões/erros.`);
  }
}
function joinModal(t) {
  const modal=new ModalBuilder().setCustomId(`joinModal:${t.id}`).setTitle(`Inscrever • #${t.id}`);
  modal.addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("team").setLabel(t.mode==="solo"?"Nome do jogador/time":"Nome do time").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(48)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("captain").setLabel("Nome do capitão no jogo").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(40)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("players").setLabel("Jogadores (um por linha, capitão incluído)").setStyle(TextInputStyle.Paragraph)
      .setPlaceholder("Ex.: Derrota\nJogador 2\nJogador 3\nJogador 4").setRequired(true).setMaxLength(500))
  );
  return modal;
}
async function handleButton(i) {
  const [kind,raw]=i.customId.split(":");
  if(!["join","teams","ranking"].includes(kind)) return;
  const t=store.tournamentInGuild(Number(raw),i.guildId);
  if(!t) throw new Error("Campeonato não encontrado.");
  if(kind==="join") {
    if(t.status!=="open") return i.reply({...ephemeral,content:"Inscrições encerradas."});
    return i.showModal(joinModal(t));
  }
  if(kind==="teams") return i.reply({...ephemeral,embeds:[new EmbedBuilder().setColor(0x516b7a).setTitle(`👥 Equipes • ${safe(t.title)}`).setDescription(formatRoster(t.id))]});
  if(kind==="ranking") return i.reply({...ephemeral,embeds:[new EmbedBuilder().setColor(0xff7a18).setTitle(`📊 Ranking • ${safe(t.title)}`).setDescription(formatRanking(t.id))]});
}
async function handleModal(i) {
  if(!i.customId.startsWith("joinModal:")) return;
  const tid=Number(i.customId.split(":")[1]);
  const t=store.tournamentInGuild(tid,i.guildId);
  if(!t) throw new Error("Campeonato não encontrado.");
  if(t.fee_cents>0) requirePaymentsReady();
  await i.deferReply(ephemeral);
  const enrolled=store.register({tournamentId:tid,discordId:i.user.id,
    teamName:i.fields.getTextInputValue("team"),captain:i.fields.getTextInputValue("captain"),players:i.fields.getTextInputValue("players")});
  const r=enrolled.registration;
  if(r.status==="confirmed") {
    if(!enrolled.already) await refreshAnnouncement(tid);
    return i.editReply(`✅ **Inscrição confirmada!** Equipe **${safe(r.team_name)}** • #${r.id}. Boa sorte!`);
  }
  let url=r.checkout_url;
  if(!url) {
    try {
      const checkout=await mp.checkout(t,r);
      store.checkoutSaved(r.id,checkout.preferenceId,checkout.url);
      url=checkout.url;
    } catch(error) {
      if(!enrolled.already) store.cancelUnpaid(r.id,"system.checkout_failed");
      throw error;
    }
  }
  await refreshAnnouncement(tid);
  return i.editReply({content:`⏳ **Vaga reservada por até 25 minutos** para ${safe(r.team_name)} (#${r.id}).\nPague **${money(t.fee_cents)}** pelo Mercado Pago e aguarde confirmação automática. Não envie comprovantes no chat como substituição da aprovação.`,
    components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel("💳 Pagar no Mercado Pago").setStyle(ButtonStyle.Link).setURL(url))]});
}
client.on(Events.InteractionCreate,async i=>{
  try {
    if(!i.inGuild()||i.guildId!==config.guildId) return;
    if(i.isChatInputCommand()) await handleCommand(i);
    else if(i.isButton()) await handleButton(i);
    else if(i.isModalSubmit()) await handleModal(i);
  } catch(error) {
    console.error("[discord]",error);
    const options={...ephemeral,content:`⚠️ ${safe(error.message||"Erro inesperado.")}`};
    try { if(i.deferred) await i.editReply({content:options.content,components:[]}); else if(i.replied) await i.followUp(options); else await i.reply(options); }
    catch(e) {console.warn("[interaction reply]",e.message);}
  }
});
async function startDiscord() {
  const rest=new REST({version:"10"}).setToken(config.botToken);
  await rest.put(Routes.applicationGuildCommands(config.clientId,config.guildId),{body:commands});
  client.once(Events.ClientReady,bot=>console.info(`[Discord] ${bot.user.tag} conectado`));
  await client.login(config.botToken);
  return client;
}
module.exports={client,startDiscord,refreshAnnouncement,notifyPayment,eventEmbed,sendAffiliateApplication};
