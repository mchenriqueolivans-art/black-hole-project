"use strict";
// Segurança da borda HTTP (grupo G3): IP do cliente atrás de proxy, limite de login
// só onde cria state de OAuth, prazos do servidor, cabeçalhos dos redirecionamentos
// e erros internos do painel que não podem vazar para a tela.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const nodeHttp=require("node:http");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-borda-"));
const previousCwd=process.cwd();
process.chdir(temp); // o dotenv nunca lê o .env real do projeto
Object.assign(process.env,{
  DB_PATH:path.join(temp,"borda.sqlite"),MP_PAYMENTS_ENABLED:"false",
  DISCORD_CLIENT_ID:"1111111111111111111",DISCORD_CLIENT_SECRET:"discord-fake-secret-for-testing",
  DISCORD_GUILD_ID:"3333333333333333333",BIND_HOST:"127.0.0.1",PORT:"0",
  PUBLIC_BASE_URL:"https://blackholecup.com.br",RATE_LIMIT_LOGIN_PER_MINUTE:"4",
  RATE_LIMIT_WRITE_PER_MINUTE:"120",BACKUP_INTERVAL_HOURS:"0",TRUST_PROXY:"true"
});

const {clientIp,ipKey}=require("../src/http-kit");
const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");

const org="5555555555555555555",visitor="7777777777777777777";
let server,base,tournamentId,admin,member;
function signIn(id,name,isAdmin){
  community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});
  const s=community.newSession(id,isAdmin);
  return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};
}
const get=(url,headers={})=>fetch(base+url,{redirect:"manual",headers});
const fake=(xff,cf,socket="10.0.0.2")=>({socket:{remoteAddress:socket},
  headers:Object.assign(xff==null?{}:{"x-forwarded-for":xff},cf?{"cf-connecting-ip":cf}:{})});

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  admin=signIn(org,"Organizacao",true);
  member=signIn(visitor,"Visitante",false);
  const t=store.createTournament({guildId:process.env.DISCORD_GUILD_ID,ownerId:org,startsAt:"2027-01-01T00:00:00.000Z",
    mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3,title:"Copa Borda",gameId:"valorant"});
  store.updateStatus(t.id,"open",org);
  tournamentId=t.id;
});
test.after(()=>{server.close();store.db.close();process.chdir(previousCwd);fs.rmSync(temp,{recursive:true,force:true});});

test("clientIp usa o item que o proxy acrescentou, nunca o primeiro do X-Forwarded-For",()=>{
  assert.equal(clientIp(fake("203.0.113.7, 162.158.1.1","203.0.113.7"),true),"203.0.113.7","via Cloudflare vale CF-Connecting-IP");
  assert.equal(clientIp(fake("198.51.100.9, 1.2.3.4, 162.158.1.1","1.2.3.4"),true),"1.2.3.4","primeiro item forjado é ignorado");
  // Na Square Cloud todo acesso passa pela borda da Cloudflare, que SOBRESCREVE CF-Connecting-IP
  // com o IP real: com TRUST_PROXY ele vale mesmo que a Square acrescente proxies internos ao XFF
  // (senão todos os visitantes cairiam no mesmo balde de limite de login).
  assert.equal(clientIp(fake("203.0.113.7, 5.6.7.8","203.0.113.7"),true),"203.0.113.7","CF-Connecting-IP vale com proxy interno depois da borda");
  assert.equal(clientIp(fake("203.0.113.7, 5.6.7.8","lixo<>"),true),"5.6.7.8","CF-Connecting-IP inválido é ignorado");
  assert.equal(clientIp(fake("203.0.113.7, 162.158.1.1, 5.6.7.8"),true),"5.6.7.8","borda da Cloudflare forjada no meio não vale");
  assert.equal(clientIp(fake(null),true),"10.0.0.2","sem cabeçalho vale o socket");
  assert.equal(clientIp(fake("x<y"),true),"10.0.0.2","lixo no cabeçalho vale o socket");
  assert.equal(clientIp(fake("203.0.113.7, 5.6.7.8","203.0.113.7"),false),"10.0.0.2","sem TRUST_PROXY os cabeçalhos são ignorados");
  assert.equal(clientIp(fake(null,null,"::ffff:127.0.0.1"),false),"127.0.0.1","socket IPv4 mapeado é normalizado");
  // X-Forwarded-For enorme: o teto corta pelo começo, nunca o item que o proxy acrescentou.
  const padded="a".repeat(2048-"1.1.1.1".length-1)+",1.1.1.1";
  assert.equal(clientIp(fake(padded+", 203.0.113.50"),true),"203.0.113.50","cabeçalho longo não escolhe o IP");
  assert.equal(ipKey("2804:14c:1:2:aaaa::1"),ipKey("2804:14c:1:2::9"),"IPv6 do mesmo /64 divide o balde");
  assert.notEqual(ipKey("2804:14c:1:2::1"),ipKey("2804:14c:1:3::1"));
  assert.equal(ipKey("203.0.113.7"),"203.0.113.7");
});

test("tela de login não tem limite; /entrar/discord tem, por IP",async()=>{
  for(let i=1;i<=6;i++)assert.equal((await get("/entrar")).status,200,"GET /entrar "+i);
  for(let i=1;i<=4;i++){
    const r=await get("/entrar/discord");
    assert.equal(r.status,302,"tentativa "+i);
    assert.equal(new URL(r.headers.get("location")).hostname,"discord.com");
  }
  const blocked=await get("/entrar/discord");
  assert.equal(blocked.status,429,"5o pedido é bloqueado");
  assert.ok(Number(blocked.headers.get("retry-after"))>=1);
  for(let i=1;i<=8;i++)assert.notEqual((await get("/admin/callback?state=x")).status,429,"/admin/callback nunca dá 429");
});

test("com TRUST_PROXY, girar o 1o item do X-Forwarded-For não zera o balde",async()=>{
  const statuses=[];
  for(let i=1;i<=6;i++){
    const r=await get("/entrar/discord",{"X-Forwarded-For":`10.9.${i}.1, 198.51.100.50`});
    statuses.push(r.status);
  }
  assert.deepEqual(statuses,[302,302,302,302,429,429]);
  // Outro cliente (outro item da ponta) segue com o próprio balde.
  assert.equal((await get("/entrar/discord",{"X-Forwarded-For":"198.51.100.51"})).status,302);
});

test("servidor tem prazos contra conexões lentas",()=>{
  assert.equal(server.headersTimeout,20000);
  assert.equal(server.requestTimeout,120000);
  assert.equal(server.keepAliveTimeout,5000);
  assert.ok(server.maxConnections>=200);
});

test("redirecionamentos do placar e do endereço antigo levam os cabeçalhos de segurança",async()=>{
  for(const url of ["/torneio/"+tournamentId+"/pontuacao","/torneio/"+tournamentId+"/resultado-final"]){
    const r=await get(url,{Cookie:member.cookie});
    assert.equal(r.status,302,url);
    assert.match(r.headers.get("location"),new RegExp("^/torneio/"+tournamentId));
    assert.match(String(r.headers.get("content-security-policy")),/default-src 'none'/,url);
    assert.equal(r.headers.get("cache-control"),"no-store",url);
    assert.equal(r.headers.get("x-frame-options"),"DENY",url);
  }
  const legacy=await new Promise((resolve,reject)=>{
    const req=nodeHttp.get({host:"127.0.0.1",port:server.address().port,path:"/campeonatos",headers:{Host:"antigo.squareweb.app"}},res=>{res.resume();resolve(res);});
    req.on("error",reject);
  });
  assert.equal(legacy.statusCode,301);
  assert.equal(legacy.headers.location,"https://blackholecup.com.br/campeonatos");
  assert.match(String(legacy.headers["content-security-policy"]),/default-src 'none'/);
  assert.equal(legacy.headers["cache-control"],"no-store");
});

test("erro de banco no painel não aparece na tela; erro de validação continua aparecendo",async()=>{
  const post=fields=>fetch(base+"/admin/produto",{method:"POST",redirect:"manual",
    headers:{Cookie:admin.cookie,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({csrf:admin.csrf,name:"Pacote Borda",price:"10",category:"otimizador",...fields})});
  const originalError=console.error;
  const logged=[];
  console.error=(...args)=>logged.push(args.join(" "));
  try{
    const first=await post({slug:"pacote-borda"});
    assert.equal(first.status,302);
    const second=await post({slug:"pacote-borda"});
    assert.equal(second.status,400);
    const html=await second.text();
    assert.doesNotMatch(html,/constraint/i);
    assert.doesNotMatch(html,/products\.slug/i);
    assert.doesNotMatch(html,/SQLITE/);
    assert.match(html,/Não foi possível salvar/);
    assert.ok(logged.some(line=>line.startsWith("[ADMIN]")),"o detalhe vai para o log do servidor");
    const invalid=await post({slug:"!!"});
    assert.equal(invalid.status,400);
    assert.match(await invalid.text(),/Slug do produto inválido/,"mensagem de negócio segue visível");
  }finally{console.error=originalError;}
});
