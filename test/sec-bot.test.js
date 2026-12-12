"use strict";
// Segurança do bot do Discord (rodada G2): quem é organização, inscrição só pelo site,
// visibilidade de equipes/classificação, escape de markdown e ReDoS na data.
// O bot nunca faz login: as interações são forjadas e chamadas direto nos handlers.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-secbot-"));
Object.assign(process.env,{DB_PATH:path.join(temp,"b.sqlite"),MP_PAYMENTS_ENABLED:"false",
  DISCORD_GUILD_ID:"g1",ADMIN_DISCORD_IDS:"adm",PUBLIC_BASE_URL:"https://exemplo.test"});

const store=require("../src/store");
const community=require("../src/community");
const messages=require("../src/bot/messages");
const {discordText,publicName,parseLocalDate}=require("../src/security");
const bot=require("../src/discord");
const {buttons,handleButton,handleModal,handleCommand}=bot._test;

const OWNER="owner",MOD="mod",CAPTAIN="cap",VISITOR="visitante";
let openT,draftT,regId;

/** Interação forjada: grava tudo o que o bot responde. */
function fake({userId,ownerId=OWNER,guildId="g1",sub,ints={},customId,commandName="campeonato",guild}={}){
  const calls={reply:[],showModal:[],deferReply:[],editReply:[],followUp:[]};
  const i={
    guildId,user:{id:userId},guild:guild===undefined?{ownerId}:guild,channelId:"c1",commandName,customId,
    memberPermissions:{has:()=>true},
    inGuild:()=>true,isChatInputCommand:()=>!customId,isButton:()=>Boolean(customId)&&!customId.startsWith("joinModal:"),
    isModalSubmit:()=>Boolean(customId)&&customId.startsWith("joinModal:"),
    options:{getSubcommand:()=>sub,getInteger:n=>n in ints?ints[n]:null,getString:()=>null,getNumber:()=>null,getUser:()=>null},
    fields:{getTextInputValue:n=>({team:"Time Pirata",captain:"Pirata",players:"Pirata"})[n]},
    channel:{send:async()=>({id:"m1"}),isTextBased:()=>true},
    reply:async o=>{calls.reply.push(o);i.replied=true;},
    showModal:async m=>{calls.showModal.push(m);},
    deferReply:async o=>{calls.deferReply.push(o);i.deferred=true;},
    editReply:async o=>{calls.editReply.push(o);},
    followUp:async o=>{calls.followUp.push(o);},
    calls
  };
  return i;
}
const text=o=>[o?.content||"",...(o?.embeds||[]).map(e=>{const d=e.data||e;return [d.title,d.description].join("\n");})].join("\n");
const isEphemeral=o=>Boolean(o?.flags);

test.before(()=>{
  openT=store.createTournament({guildId:"g1",gameId:"valorant",ownerId:OWNER,title:"Copa Aberta",startsAt:"2027-02-01T00:00:00.000Z",
    mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  store.updateStatus(openT.id,"open",OWNER);
  draftT=store.createTournament({guildId:"g1",gameId:"valorant",ownerId:OWNER,title:"Rascunho Secreto",startsAt:"2027-02-01T00:00:00.000Z",
    mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3});
  // Inscrição confirmada gravada direto no banco (o fluxo do site é testado em outros arquivos).
  regId=Number(store.run("INSERT INTO registrations(tournament_id,captain_discord_id,captain_name,team_name,status) VALUES(?,?,?,?,?)",
    openT.id,CAPTAIN,"Capitao","Equipe Alfa","confirmed").lastInsertRowid);
  store.run("INSERT INTO players(registration_id,game_name,role,discord_id) VALUES(?,?,?,?)",regId,"Capitao","capitão",CAPTAIN);
});
test.after(async()=>{await bot.client.destroy();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("(a) isOrganizer: só dono do servidor ou ADMIN_DISCORD_IDS, cargo não basta",()=>{
  const base={guildId:"g1",memberPermissions:{has:()=>true}};
  assert.equal(bot.isOrganizer({...base,user:{id:MOD},guild:{ownerId:OWNER}}),false,"Gerenciar Servidor/Administrador sozinho não é organização");
  assert.equal(bot.isOrganizer({...base,user:{id:OWNER},guild:{ownerId:OWNER}}),true);
  assert.equal(bot.isOrganizer({...base,user:{id:"adm"},guild:{ownerId:OWNER}}),true);
  assert.equal(bot.isOrganizer({...base,user:{id:OWNER},guild:null}),false,"sem guild em cache não dá para provar que é o dono");
  assert.equal(bot.isOrganizer({...base,guildId:"outro",user:{id:OWNER},guild:{ownerId:OWNER}}),false);
  assert.equal(bot.isOrganizer({...base,guildId:"outro",user:{id:"adm"},guild:{ownerId:OWNER}}),false);
});

test("(b) moderador com Gerenciar Servidor não lança resultado, não exporta e não fecha",async()=>{
  const before=store.row("SELECT COUNT(*) n FROM matches").n;
  const audits=store.row("SELECT COUNT(*) n FROM audit_logs").n;
  for(const [sub,ints] of [["resultado",{id:openT.id,inscricao:regId,rodada:1,colocacao:1,abates:5}],["exportar",{id:openT.id}],["fechar",{id:openT.id}]]){
    const i=fake({userId:MOD,sub,ints});
    await handleCommand(i);
    assert.equal(i.calls.reply.length,1,sub);
    assert.match(i.calls.reply[0].content,/^⛔/,sub);
    assert.ok(!i.calls.reply[0].files,"nenhum CSV para o moderador");
  }
  assert.equal(store.row("SELECT COUNT(*) n FROM matches").n,before);
  assert.equal(store.tournament(openT.id).status,"open");
  assert.equal(store.row("SELECT COUNT(*) n FROM audit_logs").n,audits);
});

test("(b2) organização exporta com auditoria",async()=>{
  const i=fake({userId:"adm",sub:"exportar",ints:{id:openT.id}});
  await handleCommand(i);
  assert.equal(i.calls.reply[0].files.length,1);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='tournament.export.discord' AND entity_id=? AND actor='adm'",openT.id));
});

test("(c) inscrição só pelo site: botão-link, join sem formulário, modal antigo não grava",async()=>{
  const row=buttons({id:7,status:"open"}).toJSON();
  assert.equal(row.components[0].style,5);
  assert.equal(row.components[0].url,"https://exemplo.test/inscricao/7");
  const closed=buttons({id:7,status:"closed"}).toJSON().components[0];
  assert.equal(closed.disabled,true);
  assert.notEqual(closed.style,5);

  const join=fake({userId:VISITOR,customId:`join:${openT.id}`});
  await handleButton(join);
  assert.equal(join.calls.showModal.length,0,"nunca abre formulário de inscrição");
  assert.ok(isEphemeral(join.calls.reply[0]));
  assert.match(join.calls.reply[0].content,/pelo site/);
  assert.equal(join.calls.reply[0].components[0].toJSON().components[0].url,`https://exemplo.test/inscricao/${openT.id}`);

  const regs=store.row("SELECT COUNT(*) n FROM registrations").n;
  const modal=fake({userId:VISITOR,customId:`joinModal:${openT.id}`});
  assert.equal(modal.isModalSubmit(),true);
  await handleModal(modal);
  assert.equal(store.row("SELECT COUNT(*) n FROM registrations").n,regs,"modal antigo não cria inscrição");
  assert.match(modal.calls.reply[0].content,/desativada/);
  assert.ok(isEphemeral(modal.calls.reply[0]));
});

test("(d) visibilidade: visitante não vê rascunho, equipes nem classificação",async()=>{
  const list=fake({userId:VISITOR,sub:"listar"});
  await handleCommand(list);
  assert.doesNotMatch(list.calls.reply[0].content,/Rascunho Secreto/);
  assert.match(list.calls.reply[0].content,/Copa Aberta/);

  const rank=fake({userId:VISITOR,sub:"classificacao",ints:{id:openT.id}});
  await handleCommand(rank);
  assert.ok(isEphemeral(rank.calls.reply[0]));
  assert.match(rank.calls.reply[0].content,/🔒/);
  assert.match(rank.calls.reply[0].content,new RegExp(`/torneio/${openT.id}`));
  assert.doesNotMatch(text(rank.calls.reply[0]),/Equipe Alfa/);

  for(const kind of ["teams","ranking"]){
    const b=fake({userId:VISITOR,customId:`${kind}:${openT.id}`});
    await handleButton(b);
    assert.match(b.calls.reply[0].content,/🔒/,kind);
    assert.doesNotMatch(text(b.calls.reply[0]),/Equipe Alfa/,kind);
  }

  await assert.rejects(handleCommand(fake({userId:VISITOR,sub:"classificacao",ints:{id:draftT.id}})),/não encontrado/);
  await assert.rejects(handleButton(fake({userId:VISITOR,customId:`teams:${draftT.id}`})),/não encontrado/);
  // /minha-inscricao não serve de oráculo para descobrir rascunhos.
  await assert.rejects(handleCommand(fake({userId:VISITOR,commandName:"minha-inscricao",ints:{campeonato:draftT.id}})),/não encontrado/);
});

test("(d2) capitão vê a escalação efêmera; organização vê rascunho e classificação pública",async()=>{
  const teams=fake({userId:CAPTAIN,customId:`teams:${openT.id}`});
  await handleButton(teams);
  assert.ok(isEphemeral(teams.calls.reply[0]));
  assert.match(text(teams.calls.reply[0]),/Equipe Alfa/);

  const capRank=fake({userId:CAPTAIN,sub:"classificacao",ints:{id:openT.id}});
  await handleCommand(capRank);
  assert.ok(isEphemeral(capRank.calls.reply[0]),"para quem não é organização, a classificação é efêmera");
  assert.match(text(capRank.calls.reply[0]),/Equipe Alfa/);

  const list=fake({userId:"adm",sub:"listar"});
  await handleCommand(list);
  assert.match(list.calls.reply[0].content,/Rascunho Secreto/);

  const rank=fake({userId:"adm",sub:"classificacao",ints:{id:openT.id}});
  await handleCommand(rank);
  assert.equal(isEphemeral(rank.calls.reply[0]),false);
  assert.match(text(rank.calls.reply[0]),/Equipe Alfa/);
  const draftRank=fake({userId:"adm",sub:"classificacao",ints:{id:draftT.id}});
  await handleCommand(draftRank);
  assert.equal(draftRank.calls.reply.length,1);
});

test("(e) nomes vindos de usuários não viram link mascarado no Discord",()=>{
  const evil="[Verificar conta](https://dlscord.gift/x)";
  const leader="4444444444444444444";
  community.syncDiscordProfile({id:leader,username:"lider",global_name:"Lider",avatar:null});
  const g=community.createGuild(leader,evil,"PHX","","valorant").guild;
  for(const out of [messages.guildInfo(g.id,{}),messages.guildList("valorant",{})]){
    const body=[out.title,...out.lines].join("\n");
    assert.match(body,/\\\[Verificar conta\\\]\\\(https\\:\/\/dlscord\.gift\/x\\\)/);
    assert.doesNotMatch(body,/(?<!\\)\]\(/,"nenhum ]( sem escape");
  }
  assert.equal(discordText(publicName("\\[a](https://x.y)")),"\\\\\\[a\\]\\(https\\://x.y\\)");
  assert.equal(discordText(null),"");
});

test("(f) parseLocalDate recusa texto longo rápido e segue aceitando o formato BR",()=>{
  for(const input of ["1/1/2027"+" ".repeat(6000)+"x","1/1/2027"+" ".repeat(30)+"x"," ,".repeat(15)]){
    const start=process.hrtime.bigint();
    assert.throws(()=>parseLocalDate(input));
    const ms=Number(process.hrtime.bigint()-start)/1e6;
    assert.ok(ms<50,`demorou ${ms.toFixed(1)} ms`);
  }
  assert.equal(parseLocalDate("10/12/2027 às 16h30"),"2027-12-10T19:30:00.000Z");
  assert.equal(parseLocalDate("10/12/2027às16h30"),"2027-12-10T19:30:00.000Z");
  assert.equal(parseLocalDate("10/12/2027, 16:30"),"2027-12-10T19:30:00.000Z");
  assert.equal(parseLocalDate("2027-12-10T16:30"),"2027-12-10T19:30:00.000Z");
});

test("Hidra AC: painel de download do Discord confere o cargo antes de dar o link",()=>{
  const p=bot._test.hidraDownloadPanel("https://exemplo.test",{version:"1.9.0"});
  const e=p.embeds[0].toJSON(),b=p.components[0].toJSON().components[0];
  assert.equal(b.custom_id,"hidra:baixar","o botão passa pelo bot (confere o cargo), não é link direto");assert.equal(b.url,undefined);
  assert.equal(b.label,"Baixar Hidra AC");
  assert.match(e.image.url,/painel-anticheat\.webp\?v=/);assert.match(e.thumbnail.url,/painel-anticheat-simbolo\.webp\?v=/);
  assert.match(e.footer.text,/1\.9\.0/);
  assert.deepEqual(p.allowedMentions,{parse:[]});
  const semInst=bot._test.hidraDownloadPanel("https://exemplo.test",null).embeds[0].toJSON();
  assert.equal(semInst.footer.text,"BLACK HOLE • blackholecup.com.br");
});
test("Hidra AC: botão de download só entrega o link para quem tem o cargo",async()=>{
  const acesso=require("../src/hidra-acesso");
  const clique=id=>{let resposta=null;return {i:{customId:"hidra:baixar",guildId:"x",user:{id},reply:async r=>{resposta=r;}},get:()=>resposta};};
  try{
    acesso._teste.definir(()=>false);
    let c=clique("1");await bot._test.handleButton(c.i);
    assert.match(c.get().content,/não tem acesso para baixar/);
    assert.equal(c.get().components,undefined,"sem cargo não recebe link");
    acesso._teste.definir(()=>true);
    c=clique("2");await bot._test.handleButton(c.i);
    assert.match(c.get().components[0].toJSON().components[0].url,/\/hidra$/);
  }finally{acesso._teste.definir(null);}
});
test("Hermes teste: painel do canal do otimizador confere o cargo antes de dar o link",async()=>{
  const p=bot._test.hermesTestePanel("https://exemplo.test",{version:"1.0.0"});
  const e=p.embeds[0].toJSON(),b=p.components[0].toJSON().components[0];
  assert.equal(b.custom_id,"hermes:teste");assert.equal(b.url,undefined,"botão comum: o bot confere o cargo");
  assert.match(e.image.url,/painel-optimizer\.webp\?v=/);assert.match(e.footer.text,/1\.0\.0/);
  assert.match(e.fields.map(f=>f.value).join(" "),/não altera nada/);
  assert.deepEqual(p.allowedMentions,{parse:[]});
  const acesso=require("../src/hidra-acesso");
  const clique=id=>{let resposta=null;return {i:{customId:"hermes:teste",guildId:"x",user:{id},reply:async r=>{resposta=r;}},get:()=>resposta};};
  try{
    acesso._teste.definir(()=>false);
    let c=clique("1");await bot._test.handleButton(c.i);
    assert.match(c.get().content,/não tem acesso/);assert.equal(c.get().components,undefined);
    acesso._teste.definir(()=>true);
    c=clique("2");await bot._test.handleButton(c.i);
    assert.match(c.get().components[0].toJSON().components[0].url,/\/otimizador\/teste\/baixar$/);
  }finally{acesso._teste.definir(null);}
});
test("Hermes teste: índice dos pedaços só vale com todos os pedaços e o tamanho certo",()=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const teste=require("../src/hermes-teste");
  const d=fs.mkdtempSync(path.join(os.tmpdir(),"hermes-teste-"));
  try{
    assert.equal(teste.installer(d),null,"sem índice");
    fs.writeFileSync(path.join(d,"Hermes-Optimizer-Teste.exe.001"),Buffer.alloc(5));
    fs.writeFileSync(path.join(d,"Hermes-Optimizer-Teste.exe.002"),Buffer.alloc(3));
    const idx=o=>fs.writeFileSync(path.join(d,"HermesTeste.json"),JSON.stringify(o));
    idx({version:"1.0.0",size:8,parts:["Hermes-Optimizer-Teste.exe.001","Hermes-Optimizer-Teste.exe.002"]});
    const ok=teste.installer(d);assert.equal(ok.size,8);assert.equal(ok.files.length,2);assert.equal(ok.version,"1.0.0");
    idx({version:"1.0.0",size:9,parts:["Hermes-Optimizer-Teste.exe.001","Hermes-Optimizer-Teste.exe.002"]});
    assert.equal(teste.installer(d),null,"tamanho errado");
    idx({version:"1.0.0",size:8,parts:["../segredo.001"]});
    assert.equal(teste.installer(d),null,"nome de pedaço fora do padrão");
  }finally{fs.rmSync(d,{recursive:true,force:true});}
});
test("paineis do Discord: banner e simbolo estao liberados no site (senao o Discord nao mostra a imagem)",()=>{
  const fs=require("node:fs"),path=require("node:path");const src=fs.readFileSync(path.join(__dirname,"../src/static-assets.js"),"utf8");
  for(const p of [bot._test.hidraDownloadPanel("https://x",null),bot._test.hermesTestePanel("https://x",null),bot._test.hidraCorePanel("https://x",null)]){
    const e=p.embeds[0].toJSON();
    for(const url of [e.image.url,e.thumbnail.url]){const f=url.replace("https://x/","").replace(/\?v=[0-9a-f]{10}$/,"");assert.match(url,/\?v=[0-9a-f]{10}$/,"imagem sem versao no endereco");
      assert.ok(src.includes(`"${f}"`),f+" fora da lista do site");assert.ok(fs.existsSync(path.join(__dirname,"../web",f)),f+" nao existe");}
  }
});
