"use strict";
/* Cerebro do suporte com dados ao vivo do site (dono, 2026-12-12): jogadores, guildas, campeonatos e denuncia. */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-cerebro-dados-"));
process.env.DB_PATH=path.join(temp,"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.ADMIN_DISCORD_IDS="4444444444444444444";

require("../src/community");
const store=require("../src/store");
const {responder}=require("../src/bot/cerebro");
const {criarConsulta}=require("../src/bot/cerebro/dados");
const org="5555555555555555555",lider="6000000000000000001",membro="6000000000000000002";
let dados,aberto,aoVivo,teste;

test.before(()=>{
  for(const [id,nome] of [[org,"Org"],[lider,"Nova"],[membro,"Zero"]])
    store.run("INSERT INTO user_accounts(discord_id,username,display_name) VALUES(?,?,?)",id,nome.toLowerCase(),nome);
  const g=store.run("INSERT INTO esports_guilds(owner_discord_id,name,tag,description,invite_hash,game_id) VALUES(?,?,?,?,?,?)",
    lider,"Dark Knights","DKS","","h1","free-fire").lastInsertRowid;
  store.run("INSERT INTO esports_guild_members(guild_id,discord_id,role) VALUES(?,?,'owner'),(?,?,'member')",g,lider,g,membro);
  store.run("INSERT INTO player_profiles(discord_id,game_id,nickname) VALUES(?,?,?)",membro,"free-fire","ZeroFF");
  const novo=(title,status)=>{const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title,gameId:"free-fire",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:16,feeCents:0,rounds:2});
    if(status)store.updateStatus(t.id,status,org);return t;};
  aberto=novo("Copa Aberta","open");aoVivo=novo("Copa Ao Vivo","open");store.updateStatus(aoVivo.id,"closed",org);
  teste=novo("Copa Teste","open");store.run("UPDATE tournaments SET test_mode=1 WHERE id=?",teste.id);
  novo("Rascunho");
  dados=criarConsulta(store,{guildId:"3333333333333333333"});
});

const r=(m,ctx={})=>responder(m,ctx,{nome:"Ana",dados});

test("campeonatos em andamento e abertos, sem teste nem rascunho",()=>{
  const x=r("quais campeonatos estão abertos agora?");
  assert.equal(x.topico,"dados.campeonatos");
  assert.match(x.texto,/Em andamento[\s\S]*Copa Ao Vivo/);
  assert.match(x.texto,/Inscrições abertas[\s\S]*Copa Aberta/);
  assert.doesNotMatch(x.texto,/Copa Teste|Rascunho/);
  assert.match(x.texto,new RegExp(`/torneio/${aoVivo.id}`));
  assert.equal(r("como inscrevo meu time no camp").topico,"camp.inscrever"); // "como faco" continua no conhecimento
});

test("denuncia acha a guilda pela TAG e pelo nome e chama a equipe",()=>{
  for(const m of ["quero denunciar o time DKS, estão de hack","quero denunciar a guilda dark knights"]){
    const x=r(m);
    assert.equal(x.topico,"denuncia",m);
    assert.ok(x.chamarEquipe,m);
    assert.match(x.texto,/Dark Knights\*\* \[DKS\][\s\S]*Líder: \*\*Nova\*\*[\s\S]*2 membros/,m);
  }
  const sem=r("quero denunciar um cara");
  assert.equal(sem.topico,"denuncia");
  assert.match(sem.texto,/nick/);
});

test("ficha de guilda e de jogador, sem expor Discord ID quando o jogador tem @",()=>{
  const g=r("quem é o lider da guilda Dark Knights?");
  assert.equal(g.topico,"dados.ficha");
  assert.match(g.texto,/Nova/);
  const j=r("me mostra o perfil do ZeroFF");
  assert.match(j.texto,/\*\*Zero\*\*[\s\S]*ZeroFF \(Free Fire\)[\s\S]*Dark Knights \[DKS\]/);
  const m=r(`e o jogador <@${lider}>?`);
  assert.match(m.texto,/Nova[\s\S]*líder/);
});

test("so o nome: campeonato, jogador e lider",()=>{
  store.run("INSERT INTO user_accounts(discord_id,username,display_name) VALUES(?,?,?),(?,?,?)",
    "6000000000000000003","dabura.bh","DABURA ⚡","6000000000000000004","fps","fps");
  const vct=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"VCT Championship",gameId:"valorant",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:16,feeCents:0,rounds:2});
  store.updateStatus(vct.id,"open",org);store.updateStatus(vct.id,"closed",org);
  const d=criarConsulta(store,{guildId:"3333333333333333333"});
  const q=m=>responder(m,{},{nome:"Ana",dados:d});
  const c=q("VCT CHAMPIONSHIP");
  assert.equal(c.topico,"dados.ficha");
  assert.match(c.texto,/VCT Championship[\s\S]*Em andamento[\s\S]*\/torneio\//);
  for(const m of ["quem é o dabura","dabura"]){
    const x=q(m);
    assert.match(x.texto,/dono e criador do projeto é \*\*DABURA \(DEFEAT\)/,m);
    assert.doesNotMatch(x.texto,/\u26a1|dabura\.bh|\/perfil\//,m); // quem se chama "DABURA \u26a1" nao vira ficha de lider
  }
  assert.match(q("quem é o Zero?").texto,/\*\*Zero\*\*[\s\S]*Dark Knights/);
  assert.equal(q("aumenta fps?").topico,"opt.fps"); // jogador chamado "fps" nao rouba a pergunta
});

test("nome de guilda nao vira link mascarado nem endereco na resposta do bot",()=>{
  store.run("INSERT INTO esports_guilds(owner_discord_id,name,tag,description,invite_hash,game_id) VALUES(?,?,?,?,?,?)",
    org,"[ganhe nitro](https://golpe.xyz/a) discord.gg/x","NTR","","h2","valorant");
  const x=responder("quero denunciar a guilda [NTR]",{},{dados:criarConsulta(store,{guildId:"3333333333333333333"})});
  assert.match(x.texto,/ganhe nitro/);
  assert.doesNotMatch(x.texto,/golpe|discord\.gg|\]\(/);
});

test("sem dados (ou banco fora) o cerebro segue normal",()=>{
  assert.equal(responder("qual o link do site",{}, {dados:null}).topico,"site.link");
  const quebrado={guildas(){throw new Error("x");},jogadores(){throw new Error("x");},campeonatos(){throw new Error("x");}};
  const x=responder("quais campeonatos estão rolando?",{},{dados:quebrado});
  assert.match(x.texto,/não tem campeonato/);
});
