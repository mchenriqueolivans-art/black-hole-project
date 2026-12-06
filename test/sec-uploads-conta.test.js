"use strict";
// Regressão de segurança (G1): uploads, imagens e rotas de conta.
// Banco SQLite e pasta de uploads temporários; nenhum serviço externo é chamado.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http"),net=require("node:net");
const {PassThrough,Readable}=require("node:stream");
const appRoot=path.resolve(__dirname,"..");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-uploads-conta-"));
process.chdir(temp);process.env.DB_PATH=path.join(temp,"test.sqlite");process.env.MP_PAYMENTS_ENABLED="false";process.env.PUBLIC_BASE_URL="";
const community=require(path.join(appRoot,"src/community"));
const profiles=require(path.join(appRoot,"src/profiles"));
const store=require(path.join(appRoot,"src/store"));
const kit=require(path.join(appRoot,"src/http-kit"));
const guildUploads=require(path.join(appRoot,"src/guild-uploads"));
const playerUploads=require(path.join(appRoot,"src/player-profile-uploads"));
const affiliates=require(path.join(appRoot,"src/affiliates"));
const {createAccountRoutes}=require(path.join(appRoot,"src/account-http"));
const routes=createAccountRoutes(kit);

const ana="810000000000000001",bia="810000000000000002",afi="810000000000000003",claim="810000000000000004";
for(const id of [ana,bia,afi,claim])community.syncDiscordProfile({id,username:"u"+id.slice(-1),global_name:"Conta "+id.slice(-1)});
const sessions=Object.fromEntries([ana,bia,afi,claim].map(id=>[id,community.newSession(id)]));
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");
const MB10=10*1024*1024;

const server=http.createServer(async(req,res)=>{try{if(!await routes.handle(req,res,new URL(req.url,"http://localhost")))kit.json(res,404,{error:"missing"});}catch(error){if(!res.headersSent)kit.json(res,error.status||error.statusCode||500,{error:error.message});}});
let base,port;
test.before(async()=>{await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));port=server.address().port;base="http://127.0.0.1:"+port;});
test.after(async()=>{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));store.db.close();process.chdir(appRoot);fs.rmSync(temp,{recursive:true,force:true});});

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// Falha rápido em vez de travar a suíte quando o código antigo nunca responde.
function within(promise,ms,label){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("travou: "+label)),ms);})]).finally(()=>clearTimeout(timer));}
async function waitFor(check,ms,label){const end=Date.now()+ms;while(Date.now()<end){if(check())return;await sleep(10);}throw new Error("condição não atingida: "+label);}
const cookie=id=>"winnerscup_session="+sessions[id].token;
function careerForm(id,{photo,photoUrl}={}){const data=new FormData();data.set("csrf",sessions[id].csrf);data.set("game","valorant");data.set("nickname","Seguro");data.set("platform","pc");data.set("region","BR");if(photo)data.set("photo",new Blob([photo],{type:"image/png"}),"p.png");if(photoUrl!==undefined)data.set("photo_url",photoUrl);return data;}
// Conexão crua que anuncia um corpo grande e manda só 1 KB: segura a leitura no servidor.
function holdUpload(id,length=MB10,{send=1024}={}){
  const socket=net.connect(port,"127.0.0.1");socket.on("error",()=>{});
  socket.write(`POST /perfil/jogo HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: ${cookie(id)}\r\nContent-Type: multipart/form-data; boundary=SecBoundary\r\nContent-Length: ${length}\r\n\r\n`);
  if(send)socket.write(Buffer.alloc(send,97));
  return socket;
}
function firstBytes(socket){return new Promise((resolve,reject)=>{let text="";socket.on("data",chunk=>{text+=chunk.toString("latin1");if(text.includes("\r\n\r\n"))resolve(text);});socket.on("close",()=>reject(new Error("conexão fechada sem resposta")));});}

test("(1) envio que para no meio expira com 408 e devolve a reserva de memória",async()=>{
  const req=new PassThrough();req.headers={"content-type":"multipart/form-data; boundary=SecBoundary","content-length":"5000"};
  req.write(Buffer.alloc(100,97));
  await within(assert.rejects(guildUploads.readImageForm(req,"logo",{idleMs:50}),error=>error.statusCode===408),2000,"leitura parada");
  assert.equal(guildUploads._uploadInFlight(),0);
});

test("(2) corpo acima do orçamento global recebe 503 e o contador volta a zero",async()=>{
  const declared=Readable.from([Buffer.alloc(2000,97)]);declared.headers={"content-type":"multipart/form-data; boundary=SecBoundary","content-length":"2000"};
  await within(assert.rejects(guildUploads.readImageForm(declared,"logo",{budgetBytes:1000}),error=>error.statusCode===503),2000,"orçamento declarado");
  assert.equal(guildUploads._uploadInFlight(),0);
  // Sem Content-Length: a reserva cresce por pedaço e estoura no meio da leitura.
  const chunked=Readable.from([Buffer.alloc(600,97),Buffer.alloc(600,97)]);chunked.headers={"content-type":"multipart/form-data; boundary=SecBoundary"};
  await within(assert.rejects(guildUploads.readImageForm(chunked,"logo",{budgetBytes:1000}),error=>error.statusCode===503),2000,"orçamento por pedaço");
  assert.equal(guildUploads._uploadInFlight(),0);
});

test("(3) no máximo 2 envios por conta: o terceiro é recusado sem ler o corpo e a vaga volta",async()=>{
  const held=[holdUpload(ana),holdUpload(ana)];
  try{
    await waitFor(()=>guildUploads._uploadInFlight()>=2*MB10,3000,"duas leituras em andamento");
    const third=holdUpload(ana,MB10,{send:0});held.push(third);
    const head=await within(firstBytes(third),3000,"terceiro envio");
    assert.match(head,/^HTTP\/1\.1 302/);
    assert.match(head,/\r\nLocation: \/minha-conta\/configuracoes\?career_error=ocupado\r\n/i);
  }finally{for(const socket of held)socket.destroy();}
  await waitFor(()=>guildUploads._uploadInFlight()===0,3000,"reservas devolvidas");
  const normal=await fetch(base+"/perfil/jogo",{method:"POST",headers:{cookie:cookie(ana)},body:careerForm(ana,{photo:png}),redirect:"manual"});
  assert.equal(normal.status,302);assert.equal(normal.headers.get("location"),"/minha-conta/configuracoes");
});

test("(4) multipart em rota sem imagem é recusado com 415",async()=>{
  const data=new FormData();data.set("csrf",sessions[bia].csrf);data.set("guild_id","1");
  const response=await fetch(base+"/guildas/sair",{method:"POST",headers:{cookie:cookie(bia),"X-Requested-With":"fetch"},body:data,redirect:"manual"});
  assert.equal(response.status,415);assert.equal((await response.json()).ok,false);
});

test("(5) career_error só mostra mensagens conhecidas, nunca texto vindo da URL",async()=>{
  const page=async query=>(await fetch(base+"/minha-conta/configuracoes?career_error="+query,{headers:{cookie:cookie(bia)}})).text();
  for(const query of ["Sua%20conta%20ser%C3%A1%20banida","constructor","__proto__","toString"]){
    const html=await page(query);
    assert.doesNotMatch(html,/data-career-server-error/,query);
    assert.doesNotMatch(html,/Sua conta ser(á|&aacute;) banida/,query);
    assert.doesNotMatch(html,/native code/,query);
  }
  const known=await page("formato");
  assert.match(known,/data-career-server-error/);assert.match(known,/Envie uma imagem PNG, JPEG ou WebP válida\./);
});

test("(6) foto do jogador: salvar sem foto mantém, remover apaga o arquivo, foto alheia é recusada",()=>{
  const dir=path.join(temp,"uploads","jogadores");
  const fileOf=url=>path.join(dir,path.basename(url));
  const first=playerUploads.savePlayerProfilePhoto(ana,{data:png,contentType:"image/png"});
  profiles.saveProfile(ana,"fate-trigger",{nickname:"AnaFT",photoUrl:first});
  profiles.saveProfile(ana,"fate-trigger",{nickname:"AnaFT2"});
  assert.equal(profiles.profile(ana,"fate-trigger").photo_url,first);assert.equal(fs.existsSync(fileOf(first)),true);
  // Trocar a foto apaga o arquivo anterior desta conta.
  const second=playerUploads.savePlayerProfilePhoto(ana,{data:png,contentType:"image/png"});
  profiles.saveProfile(ana,"fate-trigger",{nickname:"AnaFT2",photoUrl:second});
  assert.equal(fs.existsSync(fileOf(first)),false);assert.equal(fs.existsSync(fileOf(second)),true);
  assert.equal(profiles.removeProfile(ana,"fate-trigger"),true);
  assert.equal(fs.existsSync(fileOf(second)),false);
  const anaPhoto=playerUploads.savePlayerProfilePhoto(ana,{data:png,contentType:"image/png"});
  assert.throws(()=>profiles.saveProfile(bia,"fate-trigger",{nickname:"BiaFT",photoUrl:anaPhoto}),/foto/i);
  assert.equal(profiles.profile(bia,"fate-trigger"),null);assert.equal(fs.existsSync(fileOf(anaPhoto)),true);
});

test("(7) foto servida: sem query string, cache público imutável, revalida se o arquivo mudar e HEAD não relê",()=>{
  const directory=fs.mkdtempSync(path.join(temp,"serve-"));
  const fake=()=>({status:null,headers:null,body:null,writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}});
  const url=playerUploads.savePlayerProfilePhoto(ana,{data:png,contentType:"image/png"},{directory});
  const query=fake();assert.equal(playerUploads.servePlayerProfilePhoto({method:"GET",url:url+"?r=1"},query,url,{directory}),true);assert.equal(query.status,404);
  const got=fake();playerUploads.servePlayerProfilePhoto({method:"GET",url},got,url,{directory});
  assert.equal(got.status,200);assert.deepEqual(got.body,png);
  assert.match(got.headers["Cache-Control"],/^public, .*s-maxage=86400.*immutable/);
  const original=fs.readFileSync;let reads=0;
  fs.readFileSync=function(...args){reads++;return original.apply(this,args);};
  try{
    for(let i=0;i<3;i++){const head=fake();playerUploads.servePlayerProfilePhoto({method:"HEAD",url},head,url,{directory});assert.equal(head.status,200);assert.equal(head.headers["Content-Length"],png.length);assert.equal(head.body,undefined);}
  }finally{fs.readFileSync=original;}
  assert.equal(reads,0,"HEAD repetido não relê o arquivo");
  fs.writeFileSync(path.join(directory,path.basename(url)),"<html>");
  const tampered=fake();playerUploads.servePlayerProfilePhoto({method:"GET",url},tampered,url,{directory});assert.equal(tampered.status,404);
  // Mesmo para a logo de guilda.
  const logo=guildUploads.saveGuildLogo(9,{data:png,contentType:"image/png"},{directory});
  const logoQuery=fake();guildUploads.serveGuildLogo({method:"GET",url:logo+"?v=2"},logoQuery,logo,{directory});assert.equal(logoQuery.status,404);
});

test("(8) PNG com milhares de chunks minúsculos é recusado",()=>{
  const build=count=>{
    const head=png.subarray(0,33),rest=png.subarray(33),text=Buffer.alloc(12);
    text.writeUInt32BE(0,0);text.write("tEXt",4,"ascii");
    return Buffer.concat([head,...Array(count).fill(text),rest]);
  };
  assert.equal(guildUploads.imageInfo(build(100),"image/png").extension,"png");
  assert.throws(()=>guildUploads.imageInfo(build(20001),"image/png"),error=>error.statusCode===415);
});

test("(9) afiliado: pedidos simultâneos geram um envio, falha libera a vaga e há teto global",async()=>{
  affiliates.resetForTests();
  let sends=0;affiliates.setSender(async()=>{sends++;await sleep(20);});
  const body=()=>new URLSearchParams({csrf:sessions[afi].csrf,name:"Ana Souza",social:"@ana",whatsapp:"11912345678",email:"ana@example.test",consent:"1"});
  const responses=await Promise.all(Array.from({length:10},()=>fetch(base+"/loja/afiliado",{method:"POST",headers:{cookie:cookie(afi),"content-type":"application/x-www-form-urlencoded","X-Requested-With":"fetch"},body:body(),redirect:"manual"})));
  const results=await Promise.all(responses.map(async r=>({status:r.status,data:await r.json()})));
  assert.equal(sends,1);
  assert.equal(results.filter(r=>r.status===200&&r.data.ok).length,1);
  const refused=results.filter(r=>r.status===400);assert.equal(refused.length,9);
  for(const r of refused)assert.match(r.data.error,/já enviou/i);
  // Falha no envio: a reserva é desfeita e a conta pode tentar de novo.
  affiliates.resetForTests();
  affiliates.setSender(async()=>{throw new Error("canal fora do ar");});
  const stamp=affiliates.reserve("820000000000000001");
  await assert.rejects(affiliates.send(affiliates.validate(Object.fromEntries(body())),{}).catch(error=>{affiliates.release("820000000000000001",stamp);throw error;}),/fora do ar/);
  affiliates.reserve("820000000000000001");
  // Teto global por hora, somando contas diferentes.
  affiliates.resetForTests();
  const now=Date.now();
  for(let i=0;i<30;i++)affiliates.reserve("83000000000000"+String(1000+i),now+i);
  assert.throws(()=>affiliates.reserve("830000000000009999",now+31),/Muitos pedidos/);
  affiliates.resetForTests();
});

test("(10) link externo de foto no /perfil/jogo é recusado com 400",async()=>{
  const response=await fetch(base+"/perfil/jogo",{method:"POST",headers:{cookie:cookie(bia)},body:careerForm(bia,{photoUrl:"https://cdn.example.test/p.png"}),redirect:"manual"});
  assert.equal(response.status,400);
  assert.equal(profiles.profile(bia,"valorant"),null);
});

test("(11) pedidos de vínculo de jogador têm limite por conta",async()=>{
  const post=()=>fetch(base+"/jogador/solicitar",{method:"POST",headers:{cookie:cookie(claim),"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf:sessions[claim].csrf,registration_id:"999999",game_name:"Nome"}),redirect:"manual"});
  for(let i=0;i<10;i++)assert.notEqual((await post()).status,429);
  assert.equal((await post()).status,429);
});
