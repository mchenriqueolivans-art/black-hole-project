"use strict";
// Cada processo de teste usa SQLite próprio e cwd vazio: dotenv não lê o .env do app.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http");
const appRoot=path.resolve(__dirname,"..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-http-"));
process.chdir(temp);
process.env.DB_PATH=path.join(temp,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.PUBLIC_BASE_URL="";
const community=require(path.join(appRoot,"src/community"));
const store=require(path.join(appRoot,"src/store"));
const kit=require(path.join(appRoot,"src/http-kit"));
const {createAccountRoutes}=require(path.join(appRoot,"src/account-http"));
const routes=createAccountRoutes(kit);
const users=["100000000000000001","100000000000000002","100000000000000003"];
for(const id of users)community.syncDiscordProfile({id,username:"player"+id.slice(-1),global_name:"Jogador "+id.slice(-1),avatar:null});
const sessions=users.map(id=>community.newSession(id));
const server=http.createServer(async(req,res)=>{
  try {if(!await routes.handle(req,res,new URL(req.url,"http://localhost")))kit.json(res,404,{error:"missing"});}
  catch(error){kit.json(res,error.status||error.statusCode||500,{error:error.message});}
});
let base;
test.before(async()=>{await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));base="http://127.0.0.1:"+server.address().port;});
test.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();process.chdir(appRoot);fs.rmSync(temp,{recursive:true,force:true});});
async function request(url,{user=0,fields,body,csrf=true,ajax=true,method}={}){
  const headers={};
  if(user!==null)headers.cookie="winnerscup_session="+sessions[user].token;
  if(ajax)headers["X-Requested-With"]="fetch";
  if(fields){body=new URLSearchParams(fields);if(csrf&&user!==null)body.set("csrf",sessions[user].csrf);}
  return fetch(base+url,{method:method||(body?"POST":"GET"),headers,body,redirect:"manual"});
}
test("AJAX create saves identity and returns a destination instead of an HTML document",async()=>{
  // Logo por link externo foi desligada: a guilda não é criada e nada muda.
  const before=store.row("SELECT COUNT(*) n FROM esports_guilds").n;
  const linked=await request("/guildas/criar",{fields:{name:"HTTP Guild",tag:"HTP",game:"valorant",logo_url:"https://example.org/logo.png"}});
  assert.equal(linked.status,400);assert.equal((await linked.json()).ok,false);
  assert.equal(store.row("SELECT COUNT(*) n FROM esports_guilds").n,before);
  const response=await request("/guildas/criar",{fields:{name:"HTTP Guild",tag:"HTP",game:"valorant"}});
  assert.equal(response.status,201);
  assert.match(response.headers.get("content-type"),/application\/json/);
  const result=await response.json();assert.equal(result.ok,true);assert.match(result.redirect,/^\/guilda\/\d+$/);
  assert.equal(community.guild(Number(result.redirect.split("/").pop())).logo_url||"","");
});
test("AJAX rejects missing session and invalid CSRF with JSON without changing membership",async()=>{
  const anonymous=await request("/guildas/entrar",{user:null,fields:{invite:"invalid"}});
  assert.equal(anonymous.status,401);assert.equal((await anonymous.json()).ok,false);
  const forbidden=await request("/guildas/entrar",{fields:{invite:"invalid",csrf:"bad"},csrf:false});
  assert.equal(forbidden.status,403);assert.equal((await forbidden.json()).ok,false);
});
test("guild preview requires a session and does not expose invite hashes",async()=>{
  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",users[0]);

  const created=community.createGuild(users[0],"Preview Team","PRV","","valorant");
  const anonymous=await request("/guildas/preview?c="+created.invite,{user:null});assert.equal(anonymous.status,401);
  const response=await request("/guildas/preview?c="+created.invite,{user:1});assert.equal(response.status,200);
  const result=await response.json();assert.equal(result.ok,true);assert.equal(result.guild.name,"Preview Team");assert.equal(result.guild.memberCount,1);
  assert.equal(JSON.stringify(result).includes("hash"),false);
});
test("single-use invitation cannot be used twice and staff cannot issue invitations",async()=>{
  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",users[0]);

  const created=community.createGuild(users[0],"Invite Team","IVT","","valorant");
  const response=await request("/guildas/convite/criar",{fields:{guild_id:String(created.guild.id),expires_in:"5m",single_use:"1"}});
  assert.equal(response.status,200);const invite=await response.json();assert.equal(invite.ok,true);assert.match(invite.link,/^\/guildas\?c=/);
  const joined=await request("/guildas/entrar",{user:1,fields:{invite:invite.code}});assert.equal(joined.status,200);assert.equal((await joined.json()).ok,true);
  const second=await request("/guildas/entrar",{user:2,fields:{invite:invite.code}});assert.equal(second.status,400);
  community.setMemberRole(created.guild.id,users[0],users[1],{customRole:"Treinador",isStaff:true});
  const denied=await request("/guildas/convite/criar",{user:1,fields:{guild_id:String(created.guild.id),expires_in:"5m"}});assert.equal(denied.status,403);
});
test("fallback POST without JavaScript redirects after joining",async()=>{
  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",users[2]);

  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",users[1]);
  const created=community.createGuild(users[2],"Fallback Team","FBK","","valorant");
  const response=await request("/guildas/entrar",{user:1,ajax:false,fields:{invite:created.invite}});
  assert.equal(response.status,302);assert.equal(response.headers.get("location"),"/guilda/"+created.guild.id);
});
test("líder salva os jogos de um integrante pelo endpoint protegido",async()=>{
  const owner="100000000000000011",player="100000000000000012";
  for(const id of [owner,player]){community.syncDiscordProfile({id,username:"player"+id.slice(-2)});users.push(id);sessions.push(community.newSession(id));}
  const created=community.createGuild(owner,"Multijogo HTTP","MGH","Equipe","valorant");
  community.joinGuild(player,created.invite);
  const guildSaved=await request("/guildas/jogos",{user:3,fields:{guild_id:String(created.guild.id),game_superhero:"1"}});
  assert.notEqual(guildSaved.status,200,"jogo principal é obrigatório");
  const enabled=await request("/guildas/jogos",{user:3,fields:{guild_id:String(created.guild.id),game_valorant:"1",game_superhero:"1"}});assert.equal(enabled.status,200,await enabled.text());
  const data={guild_id:String(created.guild.id),target_id:player,game_superhero:"1"};
  const denied=await request("/guildas/membro/jogos",{user:4,fields:data});
  assert.notEqual(denied.status,200);
  const saved=await request("/guildas/membro/jogos",{user:3,fields:data});
  assert.equal(saved.status,200);
  assert.equal((await saved.json()).redirect,"/guilda/"+created.guild.id+"?aba=jogos");
  assert.deepEqual(community.memberGames(created.guild.id,player),["superhero"]);
});
test("logo upload requires CSRF and owner, replaces the old file, and serves exact image bytes",async()=>{
  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",users[2]);

  const created=community.createGuild(users[2],"Logo Team","LOG","","valorant");
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");
  const form=(user,csrf=true)=>{const data=new FormData();data.set("guild_id",String(created.guild.id));if(csrf)data.set("csrf",sessions[user].csrf);data.set("logo",new Blob([png],{type:"image/png"}),"../../evil.png");return data;};
  const noCsrf=await request("/guildas/logo",{user:2,body:form(2,false)});assert.equal(noCsrf.status,403);
  const wrongOwner=await request("/guildas/logo",{user:1,body:form(1)});assert.equal(wrongOwner.status,403);
  const first=await request("/guildas/logo",{user:2,body:form(2)});assert.equal(first.status,200);const logo=(await first.json()).logo;
  assert.match(logo,/^\/uploads\/guildas\/\d+-[a-f0-9]{32}\.png$/);
  const image=await request(logo);assert.equal(image.status,200);assert.equal(image.headers.get("content-type"),"image/png");assert.equal(image.headers.get("x-content-type-options"),"nosniff");assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
  const anonymous=await request(logo,{user:null});assert.equal(anonymous.status,200,"logo aparece na vitrine aberta");
  const second=await request("/guildas/logo",{user:2,body:form(2)});assert.equal(second.status,200);const replacement=(await second.json()).logo;assert.notEqual(replacement,logo);
  assert.equal((await request(logo)).status,404);
  const edit=await request("/guildas/editar",{user:2,fields:{id:String(created.guild.id),name:"Logo Team editada",tag:"LOG",game:"valorant",description:""}});assert.equal(edit.status,200);assert.equal(community.guild(created.guild.id).logo_url,replacement);
  const emptyLink=await request("/guildas/editar",{user:2,fields:{id:String(created.guild.id),name:"Logo Team editada",tag:"LOG",game:"valorant",description:"",logo_url:""}});assert.equal(emptyLink.status,200);assert.equal(community.guild(created.guild.id).logo_url,replacement);
  const removed=await request("/guildas/excluir",{user:2,fields:{id:String(created.guild.id),confirm_tag:"LOG"}});assert.equal(removed.status,200);assert.equal((await request(replacement)).status,404);
});
test("invalid image does not leave a half-created guild or persisted upload",async()=>{
  const before=store.row("SELECT COUNT(*) n FROM esports_guilds").n;
  const form=new FormData();form.set("csrf",sessions[1].csrf);form.set("name","Invalid Image Team");form.set("tag","BAD");form.set("game","valorant");form.set("logo",new Blob(["<svg></svg>"],{type:"image/png"}),"image.png");
  const response=await request("/guildas/criar",{user:1,body:form});assert.equal(response.status,415);assert.equal(store.row("SELECT COUNT(*) n FROM esports_guilds").n,before);
});
test("invite revocation prevents both preview and joining through the legacy endpoint",async()=>{
  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",users[1]);

  const created=community.createGuild(users[1],"Revoke Team","RVK","","valorant");
  const invite=community.listInvites(created.guild.id,users[1])[0];
  const response=await request("/guildas/convite/revogar",{user:1,fields:{guild_id:String(created.guild.id),invite_id:String(invite.id)}});assert.equal(response.status,200);
  assert.equal((await request("/guildas/preview?c="+created.invite)).status,400);
  assert.equal((await request("/guildas/entrar",{user:2,fields:{invite:created.invite}})).status,400);
});
test("historical guild identity can be edited without assigning a different game",async()=>{
  store.run("DELETE FROM esports_guild_members WHERE discord_id=?",users[1]);

  const created=community.createGuild(users[1],"Legacy Team","LGC","","legacy");
  const response=await request("/guildas/editar",{user:1,fields:{id:String(created.guild.id),name:"Legacy Team revista",tag:"LGC",game:"legacy",description:"Histórico preservado"}});
  assert.equal(response.status,200);assert.equal(community.guild(created.guild.id).game_id,"legacy");assert.equal(community.guild(created.guild.id).name,"Legacy Team revista");
});
