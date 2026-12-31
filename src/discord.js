"use strict";
const {
  Client, GatewayIntentBits, Events, REST, Routes, SlashCommandBuilder,
  EmbedBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder,
  MessageFlags, AttachmentBuilder, Options
}=require("discord.js");
const store=require("./store");
const mp=require("./mercadopago");
const { config,requirePaymentsReady }=require("./config");
const { parseLocalDate,fmtDate,money,publicName,discordText }=require("./security");
const messages=require("./bot/messages");
const licensing=require("./licensing");
const playerCard=require("./player-card");
// GuildMessages + MessageContent: so para o atendimento automatico dos tickets do servidor de suporte (dono, 2026-12-12).
// Cache de mensagens pequeno: o bot nao precisa guardar historico em memoria.
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent,GatewayIntentBits.GuildVoiceStates],
  makeCache:Options.cacheWithLimits({...Options.DefaultMakeCacheSettings,MessageManager:20})});
// Nenhuma resposta do bot menciona alguém: o texto pode trazer nomes vindos de usuários.
const noMentions={allowedMentions:{parse:[]}};
const ephemeral={flags:MessageFlags.Ephemeral,...noMentions};
const deferEphemeral={flags:MessageFlags.Ephemeral};
const arg=(i,name)=>i.options.getString(name);
const num=(i,name)=>i.options.getInteger(name);
const safe=s=>discordText(publicName(s));
// Organização = dono do servidor ou IDs em ADMIN_DISCORD_IDS. Cargos do Discord
// (Gerenciar Servidor/Administrador) não bastam: moderador não gere campeonato.
const admin=i=>i.guildId===config.guildId&&Boolean(i.user?.id)&&(config.adminIds.has(i.user.id)||(Boolean(i.guild?.ownerId)&&i.guild.ownerId===i.user.id));
// Mesma regra do site: equipes e classificação só para inscritos e organização.
// require tardio de propósito (o componente do site carrega o store/config completos).
const mayWatch=(t,i)=>admin(i)||require("../web/components/tournament").canWatch(t,{userId:i.user.id,isAdmin:admin(i)});
function closedNote(t){
  let content="🔒 Equipes e classificação ficam visíveis só para quem está inscrito e para a organização.";
  if(config.publicBaseUrl) content+=`\n${config.publicBaseUrl}/torneio/${t.id}`;
  return {...ephemeral,content};
}
const requiredTournament=i=>{
  const t=store.tournamentInGuild(num(i,"id"),i.guildId);
  if(!t||(t.status==="draft"&&!admin(i))) throw new Error("Campeonato não encontrado neste servidor.");
  return t;
};
const commands=[
  new SlashCommandBuilder().setName("campeonato").setDescription("Gerenciamento de campeonatos")
  .addSubcommand(s=>s.setName("criar").setDescription("Criar campeonato (equipe de organização)")
    .addStringOption(o=>o.setName("nome").setDescription("Título do torneio").setRequired(true).setMaxLength(80))
    .addStringOption(o=>o.setName("jogo").setDescription("Jogo do campeonato").setRequired(true)
      .addChoices({name:"Fate Trigger",value:"fate-trigger"},{name:"VALORANT",value:"valorant"},{name:"Super Hero",value:"superhero"},{name:"GTA 6",value:"gta-vi"},{name:"Free Fire",value:"free-fire"},{name:"Fortnite",value:"fortnite"},{name:"El Rush",value:"el-rush"}))
    .addStringOption(o=>o.setName("inicio").setDescription("DD/MM/AAAA HH:mm (Bahia)").setRequired(true).setMaxLength(32))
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
      .addChoices({name:"Fate Trigger",value:"fate-trigger"},{name:"VALORANT",value:"valorant"},{name:"Super Hero",value:"superhero"},{name:"GTA 6",value:"gta-vi"},{name:"Free Fire",value:"free-fire"},{name:"Fortnite",value:"fortnite"},{name:"El Rush",value:"el-rush"})),
  new SlashCommandBuilder().setName("guilda").setDescription("Guildas da BLACK HOLE")
    .addSubcommand(s=>s.setName("info").setDescription("Ver uma guilda pelo número")
      .addIntegerOption(o=>o.setName("id").setDescription("Número da guilda").setRequired(true).setMinValue(1)))
    .addSubcommand(s=>s.setName("listar").setDescription("Listar guildas de um jogo")
      .addStringOption(o=>o.setName("jogo").setDescription("Jogo").setRequired(true)
        .addChoices({name:"Fate Trigger",value:"fate-trigger"},{name:"VALORANT",value:"valorant"},{name:"Super Hero",value:"superhero"},{name:"GTA 6",value:"gta-vi"},{name:"Free Fire",value:"free-fire"},{name:"Fortnite",value:"fortnite"},{name:"El Rush",value:"el-rush"})))
].map(c=>c.toJSON());
// /perfil no privado (dono, 2026-12-06): comando GLOBAL que vale no servidor, no privado com o bot e em conversas/grupos
// de quem instalou o app na própria conta (integration_types 0=servidor 1=conta; contexts 0=servidor 1=DM do bot 2=privado).
// Precisa de "User Install" ligado no Developer Portal; sem isso o registro falha e o /perfil volta a ser só do servidor.
const guildCommands=commands.filter(c=>c.name!=="perfil");
const perfilGlobal={...commands.find(c=>c.name==="perfil"),integration_types:[0,1],contexts:[0,1,2]};
const installUrl=()=>config.clientId?`https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(config.clientId)}&integration_type=1&scope=applications.commands`:"";
/** Botões do cartão do /perfil: abrir no site e instalar o app na conta (para usar no privado). */
function perfilButtons(card){
  const row=new ActionRowBuilder();
  if(card.url)row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(card.url).setLabel("Abrir perfil"));
  if(installUrl())row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(installUrl()).setLabel("Usar o /perfil no privado"));
  return row.components.length?row:null;
}

// Embrulha o resultado puro de messages.js num EmbedBuilder (o dono reestiliza em messages.js).
function embedFrom(data){
  const embed=new EmbedBuilder().setColor(data.color??0xd6b26a).setTitle(data.title).setDescription(data.lines.join("\n").slice(0,4000));
  if(data.url) embed.setURL(data.url).setFooter({text:data.url});
  if(data.thumb) embed.setThumbnail(data.thumb);
  return embed;
}

// Inscrição só pelo site (lá vale a regra: uma guilda por jogo e só o líder inscreve).
const signupUrl=t=>config.publicBaseUrl?`${config.publicBaseUrl}/inscricao/${t.id}`:"";
function buttons(t) {
  const open=t.status==="open";
  const signup=open&&signupUrl(t)
    ?new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(signupUrl(t)).setLabel("🏆 Realizar inscrição no site")
    :new ButtonBuilder().setCustomId(`join:${t.id}`).setLabel(open?"🏆 Inscrição pelo site":"🔒 Inscrições encerradas")
      .setStyle(ButtonStyle.Secondary).setDisabled(true);
  const row=new ActionRowBuilder().addComponents(
    signup,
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
// Novo afiliado (dono, 17 Dez 2026): aviso no canal de afiliados quando a pessoa aceita os termos (Optimizer e
// Security usam o mesmo cadastro). Marca a pessoa só como texto, sem notificar ninguém. Nunca lança.
async function notifyNewAffiliate(discordId) {
  if(!config.affiliateChannel || !client.isReady() || !/^\d{16,22}$/.test(String(discordId))) return false;
  try {
    const store=require("./store");
    const acc=store.row("SELECT * FROM user_accounts WHERE discord_id=?",String(discordId));
    const code=require("./afiliados-hh").codeOf(discordId);
    const total=store.row("SELECT COUNT(*) n FROM user_accounts WHERE hh_terms_at IS NOT NULL")?.n||0;
    const channel=await client.channels.fetch(config.affiliateChannel);
    if(!channel?.isTextBased()) return false;
    const base=String(config.publicBaseUrl||"https://blackholecup.com.br").replace(/\/$/,"");
    const embed=new EmbedBuilder().setColor(0x39ff88).setTitle("🤝 Novo afiliado!")
      .setDescription(`<@${discordId}> agora é afiliado do **HIDRA Optimizer** e do **HIDRA Security**.`)
      .addFields(
        {name:"Nome",value:safe(acc?.display_name||acc?.username||"Conta do Discord").slice(0,100)||"—",inline:true},
        {name:"Código",value:"`"+discordText(String(code||"—")).slice(0,40)+"`",inline:true},
        {name:"Afiliados no total",value:String(total),inline:true},
        {name:"Link",value:`${base}/hh/${encodeURIComponent(String(code||""))}`})
      .setFooter({text:"BLACK HOLE · Afiliados"}).setTimestamp(new Date());
    const avatar=acc?require("./community").avatarUrl(acc):"";
    if(/^https:\/\//.test(avatar)) embed.setThumbnail(avatar);
    await channel.send({embeds:[embed],allowedMentions:{parse:[]}});
    return true;
  } catch(error) { console.warn("[Afiliado novo]",error.message); return false; }
}
// Hidra AC: alerta grave no canal da staff. Nunca lança (o app do jogador não pode falhar por isso).
// Auditoria 2026-12-06: título e campos levam texto do PC do jogador (nome do PC, detalhe do achado) e passam por
// discordText (sem link mascarado nem markdown). A menção ao cargo sai no máximo 1 vez a cada 10 min (todos os PCs
// somados); dentro desse tempo o alerta chega igual, só que sem marcar ninguém.
async function sendHidraAlert(alert) {
  if(!config.hidraChannel || !client.isReady()) return false;
  const mentionAt=sendHidraAlert.lastMention||0;
  try {
    const channel=await client.channels.fetch(config.hidraChannel);
    if(!channel?.isTextBased()) return false;
    const embed=new EmbedBuilder().setColor(0xf43f5e).setTitle(discordText(String(alert.title)).slice(0,250))
      .addFields(alert.fields.map(([name,value])=>({name:discordText(String(name)).slice(0,250),value:discordText(String(value||"—")).slice(0,1000)})))
      .setFooter({text:String(alert.footer||"Hidra AC · quem decide é a staff (só arquivo \"Hacker confirmado\" bane sozinho)").slice(0,200)}).setTimestamp(new Date());
    if(alert.url) embed.setURL(alert.url);
    // Discord em camadas (Fase 3): só o urgente (alert.mention) marca o cargo da staff; o resto chega calado.
    const now=Date.now();
    const role=alert.mention&&/^\d{16,22}$/.test(config.hidraStaffRole||"")&&now-mentionAt>=10*60000?config.hidraStaffRole:"";
    if(role) sendHidraAlert.lastMention=now;
    // Dashboard em imagem (src/hidra-card.js, dono 2026-12-06) dentro do mesmo aviso, quando der para desenhar.
    const files=Buffer.isBuffer(alert.image)?[new AttachmentBuilder(alert.image,{name:"hidra.png"})]:[];
    if(files.length)embed.setImage("attachment://hidra.png");
    await channel.send(role?{content:`<@&${role}>`,embeds:[embed],files,allowedMentions:{roles:[role]}}:{embeds:[embed],files,allowedMentions:{parse:[]}});
    return true;
  } catch(error) { sendHidraAlert.lastMention=mentionAt; console.warn("[Hidra] alerta no Discord",error.message); return false; }
}
// Paineis de download do Discord oficial (dono, 2026-12-12): mesmo visual das apresentacoes do Discord de suporte
// (texto, cor, banner e simbolo de cada app), com o botao de download embaixo. O botao continua passando pelo bot,
// que confere o cargo antes de entregar o link (e o link ainda exige login no site).
const SUPORTE_CONVITE="https://discord.gg/9KFCw6AUPw";
// ?v=<hash do arquivo>: endereco novo quando a imagem muda. O Discord guarda a imagem (e a falha) por endereco;
// sem isso, um banner que falhou uma vez nunca aparece (dono, 2026-12-12).
const imgVersao=new Map();
function imagemPainel(baseUrl,nome){
  if(!imgVersao.has(nome)){let v="";try{v=require("node:crypto").createHash("sha1").update(require("node:fs").readFileSync(require("node:path").join(__dirname,"..","web","images",nome))).digest("hex").slice(0,10);}catch{/* sem arquivo: sem versao */}imgVersao.set(nome,v);}
  const v=imgVersao.get(nome);return `${baseUrl}/images/${nome}${v?"?v="+v:""}`;
}
// Launcher obrigatório (dono, 14 Dez 2026): todo painel de download leva ao launcher BLACK HOLE (os apps só
// baixam e abrem por ele). O site continua conferindo login, plano e cargo dentro do launcher.
function botaoLauncher(baseUrl){
  return new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${baseUrl}/launcher`).setLabel("Baixar o launcher BLACK HOLE").setEmoji("⬇️");
}
const PASSOS_LAUNCHER=(app)=>`**1.** Clique em **Baixar o launcher BLACK HOLE** e instale.\n**2.** No launcher, entre com o seu Discord.\n**3.** Abra a aba do **${app}** e clique em **BAIXAR**. Ele abre e se **atualiza sozinho** pelo launcher.\n`;
function painelApresentacao(baseUrl,{cor,titulo,descricao,campos,imagem,simbolo,versao,botao}) {
  const embed=new EmbedBuilder().setColor(cor).setTitle(titulo).setDescription(descricao).addFields(campos)
    .setImage(imagemPainel(baseUrl,imagem)).setThumbnail(imagemPainel(baseUrl,simbolo))
    .setFooter({text:`BLACK HOLE • blackholecup.com.br${versao?` · versão ${String(versao).slice(0,20)}`:""}`});
  return {embeds:[embed],components:[new ActionRowBuilder().addComponents(botao)],allowedMentions:{parse:[]}};
}
// Tickets agora no Discord oficial (dono, 2026-12-13): link direto para o canal de abrir ticket.
const AJUDA=config.guildId&&config.ticketPanelChannel
  ?`Dúvidas? Abra um ticket em <#${config.ticketPanelChannel}>.`
  :`Dúvidas? Abra um ticket no [Discord de suporte](${SUPORTE_CONVITE}).`;
// Hidra AC: painel público de download. Só leva para a página /hidra do site (o arquivo exige login).
function hidraDownloadPanel(baseUrl,inst) {
  return painelApresentacao(baseUrl,{cor:0x8b2cf5,titulo:"HIDRA Anti-Cheat",imagem:"painel-anticheat.webp",simbolo:"painel-anticheat-simbolo.webp",versao:inst?.version,
    descricao:"O anti-cheat dos campeonatos da **BLACK HOLE**. Roda no seu PC durante as partidas e confere se está tudo limpo, para todo mundo jogar de igual para igual.",
    campos:[
      {name:"Como funciona",value:"• Instale, conecte o PC à sua conta com o código do site e deixe aberto durante o campeonato\n• Liga sozinho os serviços do Windows que a telagem exige\n• Tira prints da tela só com o jogo aberto\n• Procura programas de cheat conhecidos e sinais de limpeza de última hora\n• Se atualiza sozinho"},
      {name:"O que ele não faz",value:"• Não lê a memória do jogo e não usa driver\n• Alerta não é banimento: a staff revisa antes de qualquer punição\n• Os prints ficam guardados por 7 dias"},
      {name:"Regra",value:"Em campeonato com o HIDRA, o app fica aberto do começo ao fim da partida. Fechar no meio fica registrado."},
      {name:"Baixar",value:"**1.** Clique em **Baixar o launcher BLACK HOLE** e instale.\n**2.** No launcher, entre com o seu Discord.\n**3.** Na sala do campeonato, clique em **Copiar código**.\n**4.** Na aba do **HIDRA Ant Cheater**, cole o código e clique em **LIBERAR**. O download começa na hora.\n**5.** Abra o app e cole o **mesmo código** para conectar o PC.\nO código vale 10 minutos. Windows 10 e 11 (64 bits).\n"+AJUDA}],
    botao:botaoLauncher(baseUrl)});
}
// Posta o painel uma vez e, nas próximas vezes, só edita a mesma mensagem (id guardado em hidra_settings).
// Nunca lança: o bot não pode cair por causa do painel.
async function syncHidraDownloadPanel() {
  if(!config.hidraDownloadChannel||!config.publicBaseUrl||!client.isReady()) return false;
  const KEY="download_panel";
  try {
    const channel=await client.channels.fetch(config.hidraDownloadChannel);
    if(!channel?.isTextBased()) return false;
    let inst=null; try{inst=require("./routes/hidra").installer();}catch{/* sem instalador ainda */}
    const payload=hidraDownloadPanel(config.publicBaseUrl,inst);
    let saved=null; try{saved=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",KEY)?.value||"null");}catch{/* vazio */}
    if(saved?.channel===channel.id&&saved.message) {
      const old=await channel.messages.fetch(saved.message).catch(()=>null);
      if(old){await old.edit(payload);return true;}
    }
    const sent=await channel.send(payload);
    store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
      KEY,JSON.stringify({channel:channel.id,message:sent.id}),Date.now());
    return true;
  } catch(error) { console.warn("[Hidra] painel de download",error.message); return false; }
}
// HIDRA Optimizer (dono, 2026-12-03): painel da VERSÃO DE TESTE no canal do otimizador. Mesmo jeito do Hidra AC:
// botão comum, o bot confere o cargo de download e só então entrega o link (que ainda exige login no site).
function hermesTestePanel(baseUrl,inst) {
  return painelApresentacao(baseUrl,{cor:0x00d68f,titulo:"HIDRA Optimizer",imagem:"painel-optimizer.webp",simbolo:"painel-optimizer-simbolo.webp",versao:inst?.version,
    descricao:"O otimizador de Windows da **BLACK HOLE**. Deixa o PC mais leve para jogar e mostra o antes e depois com números reais do seu computador. Nada de nota inventada.",
    campos:[
      {name:"O que ele faz",value:"• **Dashboard em tempo real:** GPU, CPU, RAM, disco, temperatura e ping\n• **Otimização em 2 etapas**, com confirmação antes de cada mudança\n• **Diagnóstico** do PC com botão para corrigir o que encontrar\n• **Modo de Jogo:** prioridade para o jogo e menos coisa rodando por trás\n• **Relatório em PDF** do seu PC"},
      {name:"Seguro",value:"• Tudo que ele muda pode ser desfeito\n• Se atualiza sozinho\n• Licença ligada à sua conta do Discord (1 PC)"},
      {name:"Atenção",value:"É **proibido** usar o HIDRA Optimizer antes ou depois de campeonatos."},
      {name:"Baixar",value:PASSOS_LAUNCHER("HIDRA Optimizer")+"Sem plano, o launcher mostra **ASSINAR** e libera o download quando o plano confirmar.\n"+AJUDA}],
    botao:botaoLauncher(baseUrl)});
}
// HIDRA CORE (dono, 2026-12-12): painel de download no canal do HIDRA CORE. Livre para qualquer conta (14 Dez).
function hidraCorePanel(baseUrl,inf) {
  return painelApresentacao(baseUrl,{cor:0x111111,titulo:"HIDRA CORE",imagem:"painel-core.webp",simbolo:"painel-core-simbolo.webp",versao:inf?.version,
    descricao:"Transmissão de tela e acesso remoto por código, feito pela **BLACK HOLE**. Leve e com qualidade ajustável.",
    campos:[
      {name:"Para que serve",value:"• Transmitir a sua tela (com som e câmera) para a staff, por exemplo na telagem do campeonato\n• Suporte remoto: a staff ajuda direto no seu PC\n• Conexão por código de acesso, com chat e envio de arquivos na sala"},
      {name:"Você no controle",value:"• Ninguém entra sem você aceitar no seu PC\n• Você encerra a conexão quando quiser"},
      {name:"Baixar",value:PASSOS_LAUNCHER("HIDRA CORE")+"Windows 10 e 11 (64 bits); pede administrador para abrir.\n"+AJUDA}],
    botao:botaoLauncher(baseUrl)});
}
async function syncHidraCorePanel() {
  if(!config.hidraCoreChannel||!config.publicBaseUrl||!client.isReady()) return false;
  const KEY="hidra_core_panel";
  try {
    const channel=await client.channels.fetch(config.hidraCoreChannel);
    if(!channel?.isTextBased()) return false;
    const payload=hidraCorePanel(config.publicBaseUrl,await require("./hidra-core").info());
    let saved=null; try{saved=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",KEY)?.value||"null");}catch{/* vazio */}
    if(saved?.channel===channel.id&&saved.message) {
      const old=await channel.messages.fetch(saved.message).catch(()=>null);
      if(old){await old.edit(payload);return true;}
    }
    const sent=await channel.send(payload);
    store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
      KEY,JSON.stringify({channel:channel.id,message:sent.id}),Date.now());
    return true;
  } catch(error) { console.warn("[HIDRA-CORE] painel",error.message); return false; }
}
// Posta uma vez e depois só edita a mesma mensagem (id guardado em hidra_settings). Nunca lança.
async function syncHermesTestePanel() {
  if(!config.hermesTesteChannel||!config.publicBaseUrl||!client.isReady()) return false;
  const KEY="hermes_teste_panel";
  try {
    const channel=await client.channels.fetch(config.hermesTesteChannel);
    if(!channel?.isTextBased()) return false;
    const payload=hermesTestePanel(config.publicBaseUrl,require("./hermes-teste").installer());
    let saved=null; try{saved=JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",KEY)?.value||"null");}catch{/* vazio */}
    if(saved?.channel===channel.id&&saved.message) {
      const old=await channel.messages.fetch(saved.message).catch(()=>null);
      if(old){await old.edit(payload);return true;}
    }
    const sent=await channel.send(payload);
    store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
      KEY,JSON.stringify({channel:channel.id,message:sent.id}),Date.now());
    return true;
  } catch(error) { console.warn("[Hermes] painel de teste",error.message); return false; }
}
async function logToStaff(message) {
  if(!config.logChannel || !client.isReady()) return;
  try { const ch=await client.channels.fetch(config.logChannel); if(ch?.isTextBased()) await ch.send({content:message.slice(0,1800),allowedMentions:{parse:[]}}); }
  catch(error) { console.warn("[Staff log]",error.message); }
}
async function notifyPayment(result) {
  // Saque na hora (dono, 22 Dez 2026): avisa a equipe do que saiu sozinho e do que espera a confirmação do dono.
  // Nunca põe o endereço do Cofre na mensagem.
  if(["saque-confirmar","saque-na-hora","saque-mp-falhou","saque-pedido","saque-cancelar"].includes(result.kind)) {
    const brl=c=>(Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
    const quem=discordText(String(result.nome||"jogador")).slice(0,60);
    const dias=(()=>{try{return require("./referrals").holdDays();}catch{return 80;}})();
    const espera=Number(result.espera||0)>0?` Inclui ${brl(result.espera)} que entrou por Pix há menos de ${dias} dias (o banco ainda pode devolver).`:"";
    if(result.kind==="saque-na-hora")
      await logToStaff(`⚡ Saque #${Number(result.id)} de ${brl(result.valor)} (${quem}) enviado na hora.${espera}`);
    else if(result.kind==="saque-cancelar")
      await logToStaff(`🛑 Saque #${Number(result.id)} de ${brl(result.valor)} (${quem}): o jogador pediu para CANCELAR. Se ainda não fez o Pix, não faça. Responda no Cofre.`);
    else if(result.kind==="saque-pedido")
      await logToStaff(`💸 Saque #${Number(result.id)} de ${brl(result.valor)} (${quem}) pedido. Pague no Cofre: o Pix automático ainda não está ligado.${espera}`);
    else if(result.kind==="saque-mp-falhou")
      await logToStaff(`⚠️ Saque #${Number(result.id)} (${quem}): o Pix automático falhou (${discordText(String(result.motivo||"")).slice(0,120)}). Decida no Cofre.`);
    else
      await logToStaff(`💸 Saque #${Number(result.id)} de ${brl(result.valor)} (${quem}) esperando a sua confirmação no Cofre. `+
        `Motivo: ${(result.motivos||[]).map(m=>discordText(String(m)).slice(0,140)).join("; ")}.${espera}`);
    return;
  }
  // Carteira: depósito estornado (MED/devolução). Avisa a staff com o que o sistema já desfez.
  if(result.kind==="deposit-reversed") {
    // Só os pedidos da loja são números; o resto (inscrição, doação, prêmio de partida...) aparece contado à parte.
    const desfeitos=result.revokedOrders||[];
    const orders=desfeitos.filter(n=>/^\d+$/.test(String(n))).map(n=>"#"+Number(n)).join(", ");
    const premios=desfeitos.filter(n=>String(n).startsWith("valendo-premio-")).length;
    const outros=desfeitos.filter(n=>!/^\d+$/.test(String(n))&&!String(n).startsWith("valendo-premio-")).length;
    const saques=(result.rejectedWithdrawals||[]).length;
    await logToStaff(`⚠️ Carteira: depósito #${Number(result.deposit)} estornado.`+
      (saques?` ${saques} saque(s) aberto(s) recusado(s).`:"")+
      (orders?` Pedidos pagos com esse saldo revogados: ${orders}.`:"")+
      (premios?` Prêmio de Partida Valendo tirado de ${premios} vencedor(es).`:"")+
      (outros?` Mais ${outros} item(ns) desfeito(s) (inscrição, doação, aluguel, plano ou passe).`:"")+" Ver o histórico no Cofre.");
    return;
  }
  // Otimizador (Fase 11): avisa o comprador e manda o código na DM UMA vez.
  if(result.order) {
    const o=result.order;
    if(result.kind==="code-issued"&&result.code) {
      // Hidra Controle (16 Dez 2026): a assinatura do painel tem a própria mensagem.
      const ctl=String(store.row("SELECT slug FROM products WHERE id=?",o.product_id)?.slug||"").startsWith("hidra-controle-");
      try { await (await client.users.fetch(o.discord_id)).send({
        content:ctl?`✅ Pagamento aprovado! Seu **Hidra Controle** (pedido #${o.id}) está liberado por 7 dias: abra a aba Hidra Controle no launcher BLACK HOLE.`
          :`✅ Pagamento aprovado! Seu pedido #${o.id} do **Otimizador** foi confirmado. A organização entra em contato para a entrega.`}); }
      catch { /* DM fechada: o pedido segue confirmado no painel */ }
      await logToStaff(ctl?`🛡️ Hidra Controle vendido • pedido #${o.id} • pagamento confirmado.`:`🛒 Otimizador vendido • pedido #${o.id} • pagamento confirmado.`);
    } else if(result.kind==="revoked") {
      await logToStaff(`⚠️ Otimizador: pedido #${o.id} estornado, código revogado.`);
    } else if(result.kind==="review") {
      await logToStaff(`⚠️ Otimizador: pedido #${o.id} em revisão (${result.reason||""}). Checar no ${String(o.payment_id||"").startsWith("stripe-")||String(o.checkout_url||"").startsWith("https://checkout.stripe.com/")?"Stripe":"Mercado Pago"}.`);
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
    // Rascunho responde igual a inexistente para quem não é da organização.
    if(!t||(t.status==="draft"&&!admin(i))) throw new Error("Campeonato não encontrado.");
    const r=store.activeRegistration(t.id,i.user.id)||store.row("SELECT * FROM registrations WHERE tournament_id=? AND captain_discord_id=? ORDER BY id DESC LIMIT 1",t.id,i.user.id);
    return i.reply({...ephemeral,content:r?`Inscrição **#${r.id}** • **${safe(r.team_name)}** • Estado: **${r.status}**${r.status==="pending"&&r.checkout_url?`\nPagamento: ${r.checkout_url}`:""}`:"Você não possui inscrição neste campeonato."});
  }
  // Comandos de integração com o site (qualquer pessoa, resposta efêmera para /perfil/guilda).
  if(i.commandName==="void")
    return i.reply({embeds:[embedFrom(messages.voidWelcome(config.publicBaseUrl))]});
  if(i.commandName==="perfil") {
    const target=i.options.getUser("usuario")||i.user;
    const card=messages.playerCard(target.id,{gameId:arg(i,"jogo"),publicBaseUrl:config.publicBaseUrl});
    // No servidor da BLACK HOLE continua só para quem pediu; no privado/grupo/outro servidor a conversa toda vê (é para mostrar).
    const home=i.inGuild()&&i.guildId===config.guildId;
    const row=perfilButtons(card);
    const components=row?{components:[row]}:{};
    if(!card.found||!playerCard.available())
      return i.reply({...(home?ephemeral:noMentions),embeds:[embedFrom(card)],...components});
    // Cartão de jogador em imagem (dono, 2026-12-06): o mesmo PNG do "Compartilhar cartão" do site.
    // Desenhar pode passar dos 3 s do Discord na 1ª vez, então responde "pensando" e edita depois.
    await i.deferReply(home?{flags:MessageFlags.Ephemeral}:{});
    let png=null;
    try{
      png=await Promise.race([playerCard.pngFor(target.id),new Promise(r=>setTimeout(()=>r(null),10000).unref())]);
    }catch(e){console.warn("[cartão] /perfil sem imagem:",e.message);}
    // Dono, 2026-12-06: só a imagem, grande, e os botões embaixo. Sem nome, texto nem link.
    if(png)return i.editReply({...noMentions,content:"",files:[new AttachmentBuilder(png,{name:"cartao.png"})],...components});
    return i.editReply({...noMentions,embeds:[embedFrom(card)],...components});
  }
  if(i.commandName==="guilda") {
    const sub=i.options.getSubcommand();
    const data=sub==="info"?messages.guildInfo(num(i,"id"),{publicBaseUrl:config.publicBaseUrl})
      :messages.guildList(arg(i,"jogo"),{publicBaseUrl:config.publicBaseUrl});
    return i.reply({...ephemeral,embeds:[embedFrom(data)]});
  }
  if(i.commandName!=="campeonato") return;
  const sub=i.options.getSubcommand();
  if(sub==="listar") {
    // Rascunho só aparece para a organização.
    const events=store.tournaments(i.guildId).filter(t=>admin(i)||t.status!=="draft").slice(0,15);
    return i.reply({...ephemeral,content:events.length?events.map(t=>`#${t.id} • ${safe(t.title)} • ${t.status} • ${store.counts(t.id).confirmed}/${t.capacity} confirmados`).join("\n"):"Nenhum campeonato encontrado."});
  }
  const adminOnly=["criar","publicar","fechar","reabrir","cancelar","inscritos","exportar","resultado","conferir","divulgar-resultado"];
  if(adminOnly.includes(sub)&&!admin(i)) return i.reply({...ephemeral,content:"⛔ Apenas o dono do servidor ou a organização autorizada (ADMIN_DISCORD_IDS) pode executar este comando."});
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
    await i.deferReply(deferEphemeral);
    const message=await i.channel.send({embeds:[eventEmbed({...t,status:"open"})],components:[buttons({...t,status:"open"})],allowedMentions:{parse:[]}});
    store.setAnnouncement(t.id,i.channelId,message.id);
    store.audit("tournament.published.discord",t.id,i.user.id,JSON.stringify({channel:i.channelId,message:message.id}));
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
    store.audit("tournament.export.discord",t.id,i.user.id,"csv");
    return i.reply({...ephemeral,content:`Arquivo CSV do campeonato #${t.id}.`,files:[file]});
  }
  if(sub==="resultado") {
    const r=store.result(t.id,num(i,"inscricao"),num(i,"rodada"),num(i,"colocacao"),num(i,"abates"),i.user.id,num(i,"mortes")??0,num(i,"bonus")??0);
    return i.reply({...ephemeral,content:`✅ Resultado registrado. **${r.score} pontos** nesta rodada. Use /campeonato classificacao.`});
  }
  if(sub==="classificacao") {
    if(!mayWatch(t,i)) return i.reply(closedNote(t));
    // Só a organização posta a classificação no canal; para o inscrito, a resposta é efêmera.
    const embed=new EmbedBuilder().setColor(0xa879ff).setTitle(`📊 ${store.officialState(t.id).published?"OFICIAL":"PROVISÓRIA"} • ${safe(t.title)}`).setDescription(formatRanking(t.id));
    return i.reply(admin(i)?{embeds:[embed],...noMentions}:{...ephemeral,embeds:[embed]});
  }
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
    await i.deferReply(deferEphemeral);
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
    await i.deferReply(deferEphemeral);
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
async function handleButton(i) {
  const [kind,raw]=i.customId.split(":");
  // Botões antigos (antes do launcher): qualquer pessoa recebe o link do launcher (dono, 14 Dez). Quem decide o
  // download é o site dentro do launcher (plano no Optimizer, código da sala no Ant Cheater).
  if(kind==="hidra"&&raw==="baixar") {
    return i.reply({...ephemeral,content:"O HIDRA Ant Cheater é instalado pelo launcher BLACK HOLE, com o código da sala do campeonato.",components:[new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${config.publicBaseUrl}/launcher`).setLabel("Baixar o launcher BLACK HOLE").setEmoji("⬇️"))]});
  }
  if(kind==="hidracore"&&raw==="baixar") {
    return i.reply({...ephemeral,content:"✅ O HIDRA CORE é instalado pelo launcher BLACK HOLE.",components:[new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${config.publicBaseUrl}/launcher`).setLabel("Baixar o launcher BLACK HOLE").setEmoji("⬇️"))]});
  }
  if(kind==="hermes"&&raw==="teste") {
    return i.reply({...ephemeral,content:"O HIDRA Optimizer é instalado pelo launcher BLACK HOLE.",components:[new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${config.publicBaseUrl}/launcher`).setLabel("Baixar o launcher BLACK HOLE").setEmoji("⬇️"))]});
  }
  if(!["join","teams","ranking"].includes(kind)) return;
  const t=store.tournamentInGuild(Number(raw),i.guildId);
  if(!t||(t.status==="draft"&&!admin(i))) throw new Error("Campeonato não encontrado neste servidor.");
  if(kind==="join") {
    // Anúncios antigos ainda têm o botão "join": nunca abre formulário, só aponta o site.
    if(t.status!=="open") return i.reply({...ephemeral,content:"Inscrições encerradas."});
    const reply={...ephemeral,content:"A inscrição é feita pelo site, pelo líder da guilda deste jogo."};
    if(signupUrl(t)) reply.components=[new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(signupUrl(t)).setLabel("🏆 Realizar inscrição no site"))];
    return i.reply(reply);
  }
  if(!mayWatch(t,i)) return i.reply(closedNote(t));
  if(kind==="teams") return i.reply({...ephemeral,embeds:[new EmbedBuilder().setColor(0x516b7a).setTitle(`👥 Equipes • ${safe(t.title)}`).setDescription(formatRoster(t.id))]});
  if(kind==="ranking") return i.reply({...ephemeral,embeds:[new EmbedBuilder().setColor(0xff7a18).setTitle(`📊 Ranking • ${safe(t.title)}`).setDescription(formatRanking(t.id))]});
}
// Formulários de inscrição abertos antes desta versão: nunca gravam nada.
async function handleModal(i) {
  if(!i.customId.startsWith("joinModal:")) return;
  return i.reply({...ephemeral,content:"Inscrição pelo Discord desativada. Use o site."});
}
client.on(Events.InteractionCreate,async i=>{
  try {
    // Servidor de suporte HIDRA: só os componentes de ticket (menu e botão fechar) são atendidos lá.
    if(i.inGuild()&&config.supportGuildId&&i.guildId===config.supportGuildId&&String(i.customId||"").startsWith("ticket:")){
      await require("./bot/tickets").handle(i,config,store);
      return;
    }
    // Carteira do servidor oficial (dono, 29 Dez 2026): botões e formulários "carteira:*".
    if(i.inGuild()&&String(i.customId||"").startsWith("carteira:")){await require("./bot/carteira").handle(i);return;}
    // Só o /perfil funciona fora do servidor (privado, grupos, app instalado na conta); o resto continua preso ao servidor.
    const anywhere=i.isChatInputCommand()&&i.commandName==="perfil";
    if(!anywhere&&(!i.inGuild()||i.guildId!==config.guildId)) return;
    if(i.isChatInputCommand()) await handleCommand(i);
    else if(i.isButton()) await handleButton(i);
    else if(i.isModalSubmit()) await handleModal(i);
  } catch(error) {
    console.error("[discord]",error);
    const options={...ephemeral,content:`⚠️ ${safe(error.message||"Erro inesperado.")}`};
    try { if(i.deferred) await i.editReply({content:options.content,components:[],...noMentions}); else if(i.replied) await i.followUp(options); else await i.reply(options); }
    catch(e) {console.warn("[interaction reply]",e.message);}
  }
});
/** Comandos do servidor + /perfil global. Se o Discord recusar o global (User Install desligado), o /perfil volta a ser do servidor. */
async function registerCommands(rest){
  try{
    await rest.put(Routes.applicationCommands(config.clientId),{body:[perfilGlobal]});
    await rest.put(Routes.applicationGuildCommands(config.clientId,config.guildId),{body:guildCommands});
    console.info("[Discord] /perfil liberado no privado");
  }catch(error){
    console.warn("[Discord] /perfil no privado não registrou (ligar User Install no Developer Portal):",error.message);
    await rest.put(Routes.applicationGuildCommands(config.clientId,config.guildId),{body:commands});
  }
}
async function startDiscord() {
  const rest=new REST({version:"10"}).setToken(config.botToken);
  await registerCommands(rest);
  client.once(Events.ClientReady,bot=>{console.info(`[Discord] ${bot.user.tag} conectado`);void syncHidraDownloadPanel();void syncHermesTestePanel();void syncHidraCorePanel();void require("./bot/tickets").syncPanel(bot,store,config);require("./bot/canais-ativos").iniciar(bot,config.guildId);require("./bot/carteira").iniciar(bot);require("./bot/fila-discord").iniciar(bot);require("./bot/mediador").iniciar(bot);require("./bot/call-partida").iniciar(bot);void require("./bot/anuncio-launcher").sincronizar(bot);});
  require("./bot/atendimento").iniciar(client,config,store);
  await client.login(config.botToken);
  return client;
}
module.exports={client,startDiscord,refreshAnnouncement,notifyPayment,eventEmbed,sendAffiliateApplication,notifyNewAffiliate,sendHidraAlert,syncHidraDownloadPanel,
  isOrganizer:admin,syncHermesTestePanel,syncHidraCorePanel,_test:{hidraDownloadPanel,hermesTestePanel,hidraCorePanel,buttons,handleButton,handleModal,handleCommand,registerCommands,perfilGlobal,guildCommands,commands}};
