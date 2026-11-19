"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http");
const appRoot=path.resolve(__dirname,"..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-player-career-http-"));
process.chdir(temp);process.env.DB_PATH=path.join(temp,"test.sqlite");process.env.MP_PAYMENTS_ENABLED="false";process.env.PUBLIC_BASE_URL="";
const community=require(path.join(appRoot,"src/community"));
const profiles=require(path.join(appRoot,"src/profiles"));
const store=require(path.join(appRoot,"src/store"));
const kit=require(path.join(appRoot,"src/http-kit"));
const {createAccountRoutes}=require(path.join(appRoot,"src/account-http"));
const {PLAYER_MAX_IMAGE_BYTES}=require(path.join(appRoot,"src/player-profile-uploads"));
const routes=createAccountRoutes(kit);
const id="800000000000000001";
community.syncDiscordProfile({id,username:"career",global_name:"Carreira"});
const session=community.newSession(id);
const server=http.createServer(async(req,res)=>{try{if(!await routes.handle(req,res,new URL(req.url,"http://localhost")))kit.json(res,404,{error:"missing"});}catch(error){kit.json(res,error.status||error.statusCode||500,{error:error.message});}});
let base;
test.before(async()=>{await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));base="http://127.0.0.1:"+server.address().port;});
test.after(async()=>{await new Promise(resolve=>server.close(resolve));store.db.close();process.chdir(appRoot);fs.rmSync(temp,{recursive:true,force:true});});
async function post(form){return fetch(base+"/perfil/jogo",{method:"POST",headers:{cookie:"winnerscup_session="+session.token},body:form,redirect:"manual"});}
function form({photo,photoUrl,remove=false}={}){const data=new FormData();data.set("csrf",session.csrf);data.set("game","valorant");data.set("nickname","DEF");data.set("ingame_id","DEF#BR1");data.set("platform","pc");data.set("region","BR");if(photo)data.set("photo",new Blob([photo],{type:"image/png"}),"player.png");if(photoUrl!==undefined)data.set("photo_url",photoUrl);if(remove)data.set("remove_photo","1");return data;}
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");

test("career profile accepts a CSRF-protected upload or HTTPS link and preserves the previous photo otherwise",async()=>{
  const uploaded=await post(form({photo:png}));assert.equal(uploaded.status,302);
  const first=profiles.profile(id,"valorant").photo_url;assert.match(first,/^\/uploads\/jogadores\/800000000000000001-[a-f0-9]{32}\.png$/);
  const retained=await post(form());assert.equal(retained.status,302);assert.equal(profiles.profile(id,"valorant").photo_url,first);
  const linked=await post(form({photoUrl:"https://cdn.example.test/player.png"}));assert.equal(linked.status,302);assert.equal(profiles.profile(id,"valorant").photo_url,"https://cdn.example.test/player.png");
  const rejected=await post(form({photoUrl:"http://example.test/nope.png"}));assert.equal(rejected.status,400);assert.equal(profiles.profile(id,"valorant").photo_url,"https://cdn.example.test/player.png");
  const tooLarge=await post(form({photo:Buffer.alloc(PLAYER_MAX_IMAGE_BYTES+1)}));
  assert.equal(tooLarge.status,302);assert.match(tooLarge.headers.get("location")||"",/^\/minha-conta\?career_error=/);
  const returned=await fetch(base+tooLarge.headers.get("location"),{headers:{cookie:"winnerscup_session="+session.token}});
  const page=await returned.text();assert.match(page,/data-career-server-error/);assert.match(page,/A imagem deve ter no máximo 10 MB\./);
  const removed=await post(form({remove:true}));assert.equal(removed.status,302);assert.equal(profiles.profile(id,"valorant").photo_url,"");
});

test("removing a career profile also removes its owned local player photo",async()=>{
  const saved=await post(form({photo:png}));assert.equal(saved.status,302);
  const local=profiles.profile(id,"valorant").photo_url;assert.match(local,/^\/uploads\/jogadores\//);
  const body=new URLSearchParams({csrf:session.csrf,game:"valorant"});
  const removed=await fetch(base+"/perfil/jogo/remover",{method:"POST",headers:{cookie:"winnerscup_session="+session.token,"content-type":"application/x-www-form-urlencoded"},body,redirect:"manual"});
  assert.equal(removed.status,302);assert.equal(profiles.profile(id,"valorant"),null);
  assert.equal(fs.existsSync(path.join(temp,"uploads","jogadores",path.basename(local))),false);
});
