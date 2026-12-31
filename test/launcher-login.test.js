"use strict";
const test=require("node:test");
const assert=require("node:assert");
const crypto=require("node:crypto");
const {Readable}=require("node:stream");
const os=require("node:os"),path=require("node:path"),fs=require("node:fs");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-ll-")),"t.sqlite");
process.env.LAUNCHER_CHAVE="k".repeat(40);
const login=require("../src/launcher-login"),gate=require("../src/launcher-gate"),community=require("../src/community");
const {sha,criarCodigo,usarCodigo,VALIDADE}=login._test;

const ID="10000000000000001",r43=()=>crypto.randomBytes(32).toString("base64url");
community.syncDiscordProfile({id:ID,username:"teste",global_name:"Teste <b>",avatar:null});
const sessao={userId:ID,username:"Teste <b>",csrf:"c".repeat(64),avatar:null};
async function pede(url,{method="GET",h={},corpo="",session=null}={}){
  const req=Object.assign(Readable.from(corpo?[Buffer.from(corpo)]:[]),{method,url,headers:{"content-type":"application/x-www-form-urlencoded",...h},socket:{remoteAddress:"127.0.0.1"}});
  const res={status:0,body:"",h:{},writeHead(c,x){this.status=c;Object.assign(this.h,x);return this;},setHeader(k,v){this.h[k]=v;},end(b){if(b)this.body+=b;}};
  const done=await login.handle(req,res,new URL("https://x"+url),session);
  return {done,res};
}
const assinado=(m="POST",p="/launcher/sessao",ts=Math.floor(Date.now()/1000))=>{const n=r43();return {"x-blackhole-launcher":`v1.${ts}.${n}.${gate._test.assinar(process.env.LAUNCHER_CHAVE,m,p,ts,n)}`};};
const alvo=(x={})=>new URLSearchParams({porta:"50000",estado:r43(),desafio:r43(),...x}).toString();
const troca=(codigo,verificador,h=assinado())=>pede("/launcher/sessao",{method:"POST",h,corpo:new URLSearchParams({codigo,verificador}).toString()});

test("login do launcher: outras páginas seguem o caminho de sempre",async()=>{
  for(const p of ["/launcher","/launcher/guilda","/launcher/entrarx"])assert.equal((await pede(p)).done,false);
});
test("login do launcher: sem conta vai ao Discord e volta para a mesma página",async()=>{
  const q=alvo(),{res}=await pede("/launcher/entrar?"+q);
  assert.equal(res.h.Location,"/entrar/discord?next="+encodeURIComponent("/launcher/entrar?"+q));
  assert.ok(require("../src/validate").safeReturnPath("/launcher/entrar?"+q));
});
test("login do launcher: porta, estado e desafio fora do formato são recusados",async()=>{
  for(const x of [{porta:"80"},{porta:"70000"},{porta:"5000@"},{estado:"x"},{desafio:"\"><script>".padEnd(43,"a")}])
    assert.equal((await pede("/launcher/entrar?"+alvo(x),{session:sessao})).res.status,400);
});
test("login do launcher: abrir a página não cria código; só o clique com CSRF cria",async()=>{
  login._test.codigos.clear();
  const {res}=await pede("/launcher/entrar?"+alvo(),{session:sessao});
  assert.equal(res.status,200);assert.ok(!res.body.includes("Teste <b>"));
  for(const [csrf,h] of [["",{}],["d".repeat(64),{}],[sessao.csrf,{"sec-fetch-site":"cross-site"}]])
    assert.equal((await pede("/launcher/entrar",{method:"POST",session:sessao,h,corpo:alvo({csrf})})).res.status,403);
  assert.equal(login._test.codigos.size,0);
});
test("login do launcher: caminho completo dá uma sessão de conta comum, uma vez só",async()=>{
  const v=r43(),estado=r43();
  const {res}=await pede("/launcher/entrar",{method:"POST",session:{...sessao,isAdmin:true},corpo:alvo({csrf:sessao.csrf,estado,desafio:sha(v)})});
  const m=/http:\/\/127\.0\.0\.1:50000\/entrar\?codigo=([\w-]{43})&amp;estado=([\w-]{43})/.exec(res.body);
  assert.ok(m);assert.equal(m[2],estado);
  const ok=await troca(m[1],v);
  assert.equal(ok.res.status,200);assert.ok(!/[a-f0-9]{64}/.test(ok.res.body));
  const s=community.getSession(/winnerscup_session=([a-f0-9]{64})/.exec(String(ok.res.h["Set-Cookie"]))[1]);
  assert.equal(s.userId,ID);assert.equal(s.isAdmin,false);
  assert.equal((await troca(m[1],v)).res.status,400);
});
test("login do launcher: código roubado, vencido ou sem assinatura não entra",async()=>{
  const v=r43();
  const c=criarCodigo(ID,sha(v));
  assert.equal((await troca(c,r43())).res.status,400);
  assert.equal((await troca(c,v)).res.status,400,"morre na primeira tentativa errada");
  assert.equal(usarCodigo(criarCodigo(ID,sha(v),0),v,VALIDADE+1),null);
  const d=criarCodigo(ID,sha(v));
  assert.equal((await troca(d,v,{})).res.status,403);
  assert.equal((await troca(d,v,{...assinado(),"sec-fetch-mode":"cors"})).res.status,403);
  assert.equal(JSON.parse((await troca(d,v,assinado("POST","/launcher/sessao",1000000000))).res.body).erro,"relogio");
  assert.equal((await pede("/launcher/sessao")).res.status,405);
});
