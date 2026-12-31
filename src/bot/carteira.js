"use strict";
/*
 * Carteira no Discord oficial (dono, 29 Dez 2026: "fazer das 2 uma carteira só"). Não existe saldo do Discord: os botões
 * usam a MESMA carteira do site (wallet.js e referrals.js), pela conta do Discord de quem clicou. O saldo sai sempre do
 * banco, nunca da mensagem nem do que a pessoa digita.
 *  - Canal banco-central: painel com Meu saldo, Depositar e Sacar (respostas só para quem clicou).
 *  - Canal histórico-bancário: uma mensagem por saque PAGO, sem CPF.
 */
const {EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,ModalBuilder,TextInputBuilder,TextInputStyle,AttachmentBuilder,MessageFlags,ContainerBuilder,SectionBuilder,TextDisplayBuilder,ThumbnailBuilder,SeparatorBuilder,escapeMarkdown}=require("discord.js");
const store=require("../store");
const {config}=require("../config");
const wallet=require("../wallet");
const referrals=require("../referrals");
const situacoes=require("../situacoes");
const senhaSaque=require("../senha-saque");

const servidor=()=>String(process.env.CARTEIRA_GUILD_ID??"1543646911444291637").trim();
const canalPainel=()=>String(process.env.CARTEIRA_CHANNEL_ID??"1587655900422995969").trim();
const canalHistorico=()=>String(process.env.CARTEIRA_HISTORICO_CHANNEL_ID??"1587656058355187843").trim();
const COR=0x8b5cf6,VERDE=0x22c55e;
const mudo={parse:[]};
const so={flags:MessageFlags.Ephemeral,allowedMentions:mudo};
const site=()=>String(config.publicBaseUrl||"https://blackholecup.com.br").replace(/\/$/,"");
const money=c=>referrals.money(c);
/** CPF escondido; sem asterisco, que o Discord lê como negrito. */
const cpfOculto=id=>referrals.maskCpf(referrals.boundCpf(id)).replace(/\*/g,"•");
const linha=(...b)=>new ActionRowBuilder().addComponents(...b);
const botao=(id,texto,estilo=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId("carteira:"+id).setLabel(texto).setStyle(estilo);
const link=(url,texto)=>new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(texto);
const cartao=(titulo,texto,cor=COR)=>new EmbedBuilder().setColor(cor).setTitle(titulo).setDescription(texto);
const tres=()=>linha(botao("saldo","Meu saldo"),botao("depositar","Depositar",ButtonStyle.Success),botao("sacar","Sacar",ButtonStyle.Danger));

function painel(){
  let banner=null;try{banner=require("./carteira-banner").imagem();}catch{/* sem banner */}
  const e=cartao("Carteira",["• Permite que você deposite, consulte seu saldo ou solicite um saque.","","• É a **mesma carteira do site** da Black Hole. O que entra em um aparece no outro.","","⚠️ Qualquer dúvida ou problema, abra um **ticket** de suporte."].join("\n"));
  if(banner)e.setImage("attachment://carteira.png");
  return {embeds:[e],components:[tres()],files:banner?[new AttachmentBuilder(banner,{name:"carteira.png"})]:[],allowedMentions:mudo};
}

/** Mensagem que a pessoa pode ler; erro técnico nunca aparece. */
function textoErro(error){
  const m=String(error&&error.message||"");
  if(/Mercado Pago|Asaas|Checkout|Pagamentos desativados/i.test(m)){console.error("[carteira discord]",m.slice(0,160));return "O Pix não respondeu agora. Tente de novo em alguns minutos.";}
  if(error&&(error.expose||/^[A-ZÀ-Ú]/.test(m))&&!/SQLITE|constraint|undefined|null|TypeError|Error:/i.test(m))return m.slice(0,300);
  console.error("[carteira discord]",m.slice(0,160));
  return "Não deu certo agora. Tente de novo.";
}
/** Mesmas portas do site: precisa ter conta lá e não estar banido. Devolve a resposta pronta quando não pode. */
function barrado(id){
  if(situacoes.banido(id))return {content:"Esta conta foi banida da Black Hole. Para contestar, abra um ticket."};
  if(!store.row("SELECT 1 x FROM user_accounts WHERE discord_id=?",id))
    return {content:"Entre uma vez no site com este Discord para criar a sua carteira. Depois volte aqui.",components:[linha(link(site()+"/entrar","Entrar no site"))]};
  return null;
}
const aberto=id=>store.row("SELECT id,amount_cents,paying_at,cancelar_em FROM referral_withdrawals WHERE discord_id=? AND status='requested' ORDER BY id DESC LIMIT 1",id)||null;

/** Quanto dá para sacar agora: a mesma conta da janela do site (wallet.summary). */
function disponivel(b){
  let naHora=false;try{naHora=require("../saque-na-hora").ligado();}catch{/* conta padrão */}
  return Math.max(0,Number(naHora?b.requestable:b.withdrawable)||0);
}
/** Cartão do banco (dono, 29 Dez 2026) e só o botão do site. Cancelar aparece quando a pessoa clica em Sacar com um saque aberto. */
async function telaSaldo(id,{cancelar=false}={}){
  const b=referrals.balance(id),w=aberto(id),cpf=cpfOculto(id);
  const conta=store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",id)||{};
  let png=null;
  try{png=await require("./cartoes").banco({nome:conta.display_name||conta.username,saldo:b.available,disponivel:disponivel(b)});}
  catch(error){console.warn("[carteira discord] cartão:",error.message);}
  const texto=png?[]:[`**Saldo:** ${money(b.available)}`];
  if(w)texto.push(`**Saque em andamento:** ${money(w.amount_cents)}${w.cancelar_em?" (cancelamento pedido)":""}`);
  if(cpf)texto.push(`**CPF do saque:** ${cpf}`);
  const s=senhaSaque.estado(id);
  if(s.liberaEm)texto.push(`**Saque liberado a partir de:** <t:${Math.ceil(s.liberaEm/1000)}:f>`);
  const bs=[];
  if(cancelar&&w&&!w.cancelar_em)bs.push(botao("cancelar:"+Number(w.id),"Cancelar saque"));
  bs.push(link(site()+"/","Abrir o site"));
  const e=new EmbedBuilder().setColor(COR);
  if(png)e.setImage("attachment://black-hole-bank.png");else e.setTitle("Meu saldo");
  if(texto.length)e.setDescription(texto.join("\n"));
  return {embeds:[e],files:png?[new AttachmentBuilder(png,{name:"black-hole-bank.png"})]:[],components:[linha(...bs)]};
}
const campo=(id,rotulo,dica,max)=>linha(new TextInputBuilder().setCustomId(id).setLabel(rotulo).setPlaceholder(dica).setStyle(TextInputStyle.Short).setRequired(true).setMinLength(1).setMaxLength(max));

async function depositar(i,id){
  if(!i.isModalSubmit())return i.showModal(new ModalBuilder().setCustomId("carteira:depositar").setTitle("Depositar por Pix")
    .addComponents(campo("valor",`Valor em R$ (mínimo ${money(wallet.MIN_DEPOSIT_CENTS)})`,"Ex.: 10 ou 25,50",12)));
  await i.deferReply({flags:MessageFlags.Ephemeral});
  const d=await wallet.startDeposit(id,i.fields.getTextInputValue("valor"));
  if(d.simulated)return i.editReply({embeds:[cartao("Depósito de teste","Entrou no saldo.",VERDE)],allowedMentions:mudo});
  const abrir=/^https:\/\//.test(String(d.url||""))?[linha(link(d.url,"Abrir no site"))]:[];
  if(!d.pix)return i.editReply({embeds:[cartao("Depósito","Toque no botão para pagar o Pix. O saldo entra sozinho.")],components:abrir,allowedMentions:mudo});
  const e=cartao(`Pix de ${money(d.cents)}`,`Leia o QR Code ou copie o código:\n\`\`\`\n${d.pix.copia}\n\`\`\`\nVence <t:${Math.floor(Number(d.pix.ate)/1000)}:R>. O saldo entra sozinho depois do pagamento: confira em **Meu saldo**.`).setImage("attachment://pix.png");
  return i.editReply({embeds:[e],components:abrir,files:[new AttachmentBuilder(Buffer.from(d.pix.img,"base64"),{name:"pix.png"})],allowedMentions:mudo});
}

/** Primeiro uso: CPF e senha de saque. Vale também no site (é o mesmo cadastro). */
function formCadastro(id){
  const m=new ModalBuilder().setCustomId("carteira:cadastrar").setTitle("Cadastrar saque");
  if(!referrals.boundCpf(id))m.addComponents(campo("cpf","Seu CPF (chave Pix). Não dá para trocar","Só números",14));
  return m.addComponents(campo("senha","Crie uma senha de saque (6 números)","Não use a senha do Discord",6),campo("repetir","Repita a senha","6 números",6));
}
async function cadastrar(i,id){
  if(!i.isModalSubmit())return i.showModal(formCadastro(id));
  await i.deferReply({flags:MessageFlags.Ephemeral});
  let cpf="";try{cpf=i.fields.getTextInputValue("cpf");}catch{/* conta que já tinha CPF */}
  const r=senhaSaque.cadastrar(id,{cpf,senha:i.fields.getTextInputValue("senha"),repetir:i.fields.getTextInputValue("repetir")});
  return i.editReply({embeds:[cartao("Cadastro feito",`**CPF:** ${cpfOculto(id)}\n**Saque liberado a partir de:** <t:${Math.ceil(r.liberaEm/1000)}:f>\n\nEssa espera de 24 horas protege o seu dinheiro se alguém entrar na sua conta. A senha é a mesma no site. Não conte para ninguém: a equipe nunca pede.`,VERDE)],allowedMentions:mudo});
}
async function sacar(i,id){
  if(!i.isModalSubmit()){
    situacoes.exigeSaqueLivre(id);
    const s=senhaSaque.estado(id);
    if(!s.cadastrada)return i.showModal(formCadastro(id));
    if(s.liberaEm)return i.reply({...so,content:`Por segurança, o seu saldo só pode sair a partir de <t:${Math.ceil(s.liberaEm/1000)}:f>. Até lá dá para jogar normal.`});
    if(aberto(id))return i.reply({...so,...await telaSaldo(id,{cancelar:true}),content:"Você já tem um saque em andamento."});
    const b=referrals.balance(id),min=referrals.MIN_WITHDRAWAL_CENTS;
    if(b.available<min)return i.reply({...so,content:`Seu saldo é ${money(b.available)}. O saque mínimo é ${money(min)}.`});
    return i.showModal(new ModalBuilder().setCustomId("carteira:sacar").setTitle("Sacar por Pix")
      .addComponents(campo("valor",`Valor em R$ (você tem ${money(b.available)})`.slice(0,45),"Ex.: 10 ou 25,50",12),campo("senha","Senha de saque","6 números",6)));
  }
  await i.deferReply({flags:MessageFlags.Ephemeral});
  const cents=wallet.cents(i.fields.getTextInputValue("valor"));
  let senha="";try{senha=i.fields.getTextInputValue("senha");}catch{/* formulário aberto antes */}
  // O Pix só vai para o CPF ligado à conta.
  wallet.withdraw(id,{amount:(cents/100).toFixed(2),pixKey:"",senha});
  return i.editReply({embeds:[cartao("Saque pedido",`**Valor:** ${money(cents)}\n**Vai para o CPF:** ${cpfOculto(id)}\n\nSe estiver tudo certo, o Pix cai em instantes. Alguns saques passam antes pela conferência da equipe.`,VERDE)],
    components:[linha(botao("saldo","Ver situação"))],allowedMentions:mudo});
}

/** Botões e formulários "carteira:*". Só no servidor oficial. Nunca lança. */
async function handle(i){
  const [,acao,extra]=String(i.customId||"").split(":"),id=String(i.user.id);
  try{
    if(i.guildId!==servidor())return await i.reply({...so,content:"Use a carteira no servidor oficial da Black Hole."});
    const nao=barrado(id);
    if(nao)return await i.reply({...so,...nao});
    if(acao==="saldo"){await i.deferReply({flags:MessageFlags.Ephemeral});return await i.editReply({...await telaSaldo(id),allowedMentions:mudo});}
    if(!["depositar","sacar","cadastrar","cancelar"].includes(acao))return await i.reply({...so,content:"Opção inválida."});
    if(acao==="cancelar"){
      const r=wallet.pedirCancelamento(id,extra);
      return await i.reply({...so,...await telaSaldo(id),content:r.cancelled?"Saque cancelado. O valor voltou para o saldo.":"Pedido enviado. A equipe confere se o Pix já saiu."});
    }
    wallet.requireMove(id);
    return await ({depositar,sacar,cadastrar})[acao](i,id);
  }catch(error){
    const content="⚠️ "+textoErro(error);
    try{if(i.deferred)await i.editReply({content,allowedMentions:mudo});else if(!i.replied)await i.reply({...so,content});}catch(e){console.warn("[carteira discord] resposta",e.message);}
  }
}

const ler=k=>store.row("SELECT value FROM hidra_settings WHERE key=?",k)?.value;
const gravar=(k,v)=>store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,k,String(v),Date.now());
async function canal(client,id){
  const c=await client.channels.fetch(id);
  if(!c?.isTextBased()||c.guildId!==servidor())throw new Error("canal "+id+" não é do servidor oficial");
  return c;
}
/** Posta o painel uma vez; depois só edita a mesma mensagem. */
async function publicarPainel(client){
  try{
    const c=await canal(client,canalPainel());
    let salvo=null;try{salvo=JSON.parse(ler("carteira_painel")||"null");}catch{/* vazio */}
    if(salvo&&salvo.canal===c.id){
      let velha=null;
      try{velha=await c.messages.fetch(salvo.msg);}catch(e){if(e.code!==10008)throw e;}   // 10008: apagaram a mensagem
      if(velha){await velha.edit({...painel(),attachments:[]});return true;}
    }
    const m=await c.send(painel());
    gravar("carteira_painel",JSON.stringify({canal:c.id,msg:m.id}));
    console.info("[carteira discord] painel publicado");
    return true;
  }catch(error){console.warn("[carteira discord] painel:",error.message);return false;}
}

/** Cartão do saque pago: quem recebeu (com a foto do Discord), valor grande, data. Nunca o CPF. */
async function cartaoPago(client,w){
  const id=String(w.discord_id);
  let u=null;try{u=await client.users.fetch(id);}catch{/* saiu do Discord: foto padrão */}
  const conta=store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",id);
  const nome=escapeMarkdown(String(u&&(u.globalName||u.username)||conta&&(conta.display_name||conta.username)||"jogador").replace(/\s+/g," ").slice(0,40));
  const foto=u?u.displayAvatarURL({extension:"png",size:256}):`https://cdn.discordapp.com/embed/avatars/${Number(BigInt(id)>>22n)%6}.png`;
  const quando=new Date(String(w.decided_at).replace(" ","T")+"Z").toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}).replace(",", " às");
  const txt=s=>new TextDisplayBuilder().setContent(s);
  const caixa=new ContainerBuilder().setAccentColor(COR)
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(txt(`### Saque pago\n<@${id}> · \`${id}\``),txt(`## ${money(referrals.payoutCents(w))}`))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(foto)))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(txt(`-# BLACK HOLE · ${quando} · ${nome}`));
  return {flags:MessageFlags.IsComponentsV2,components:[caixa],allowedMentions:mudo};
}
let andando=false;
/** Um aviso por saque pago desde que o histórico foi ligado (os antigos não são despejados no canal). */
async function publicarHistorico(client){
  if(andando||!client.isReady())return 0;
  andando=true;let n=0;
  try{
    if(!ler("hist_saque_inicio"))gravar("hist_saque_inicio",store.row("SELECT datetime('now') d").d);
    const novos=store.all(`SELECT w.* FROM referral_withdrawals w WHERE w.status='paid' AND w.decided_at>=?
      AND NOT EXISTS(SELECT 1 FROM hidra_settings s WHERE s.key='hist_saque:'||w.id) ORDER BY w.decided_at,w.id LIMIT 10`,ler("hist_saque_inicio"));
    if(!novos.length)return 0;
    const c=await canal(client,canalHistorico());
    for(const w of novos){
      const k="hist_saque:"+Number(w.id);
      gravar(k,"1");                                              // antes de enviar: nunca sai repetido
      try{await c.send(await cartaoPago(client,w));n++;}
      catch(error){store.run("DELETE FROM hidra_settings WHERE key=?",k);throw error;}
    }
  }catch(error){console.warn("[carteira discord] histórico:",error.message);}
  finally{andando=false;}
  return n;
}
function iniciar(client){
  void publicarPainel(client);
  void publicarHistorico(client);
  setInterval(()=>void publicarHistorico(client),30000).unref();
}
module.exports={handle,iniciar,painel,publicarPainel,publicarHistorico,textoErro};
