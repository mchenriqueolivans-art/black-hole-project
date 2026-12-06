"use strict";
// Auditoria (2026-12-06, lacunas A1): o QR em PNG é desenhado em JS e as rotas são abertas ao
// visitante. Código de convite que não existe recebe 404 ANTES do desenho, e todas as rotas que
// desenham QR em PNG (/c/CODIGO, /perfil/ID e /@nick) têm limite por IP (429 com Retry-After).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const zlib=require("node:zlib");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-sec-qr-"));
process.env.DB_PATH=path.join(temp,"qr.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const community=require("../src/community");
const store=require("../src/store");
const referrals=require("../src/referrals");
const qr=require("../src/qr");
const {createHttp}=require("../src/http");

const owner="8300000000000000001";
let server,base,code,handle;
test.before(async()=>{
  community.syncDiscordProfile({id:owner,username:"qr_dono",global_name:"Dono do QR",avatar:null});
  code=referrals.inviteCode(owner);
  handle=require("../src/player-hub").hub(owner).handle;
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
});
test.after(async()=>{
  if(server?.listening)await new Promise(resolve=>server.close(resolve));
  store.db.close();
  fs.rmSync(temp,{recursive:true,force:true});
});
const get=url=>fetch(base+url,{redirect:"manual",signal:AbortSignal.timeout(5000)});

test("convite inexistente: 404 sem desenhar o QR (SVG e PNG)",async()=>{
  // Um código que segue o formato mas não é de ninguém.
  let fake="ZZZZZZ";
  while(referrals.ownerOfCode(fake))fake=fake.slice(1)+"Y";
  const draws=[];
  const realPng=qr.png,realSvg=qr.svg;
  qr.png=(...args)=>{draws.push("png");return realPng(...args);};
  qr.svg=(...args)=>{draws.push("svg");return realSvg(...args);};
  try{
    const png=await get("/c/"+fake+"/qr.png");
    assert.equal(png.status,404);await png.arrayBuffer();
    const svg=await get("/c/"+fake+"/qr.svg");
    assert.equal(svg.status,404);await svg.arrayBuffer();
    assert.deepEqual(draws,[],"nenhum desenho para código inexistente");
    // O código de verdade continua funcionando.
    const ok=await get("/c/"+code+"/qr.png");
    assert.equal(ok.status,200);
    assert.deepEqual([...Buffer.from(await ok.arrayBuffer()).subarray(0,4)],[0x89,0x50,0x4e,0x47]);
  }finally{qr.png=realPng;qr.svg=realSvg;}
});

test("limite por IP nas rotas que desenham QR em PNG (convite, perfil e @nick)",async()=>{
  let last;
  for(let i=0;i<40;i++){
    last=await get("/c/"+code+"/qr.png?r="+i);
    await last.arrayBuffer();
    if(last.status===429)break;
    assert.equal(last.status,200,"pedido "+i);
  }
  assert.equal(last.status,429,"passou do limite: 429");
  assert.ok(Number(last.headers.get("retry-after"))>=1,"Retry-After presente");
  // As outras rotas de QR em PNG usam o mesmo limite (mesmo IP).
  for(const url of ["/perfil/"+owner+"/qr.png","/@"+handle+"/qr.png"]){
    const r=await get(url);
    assert.equal(r.status,429,url);
    assert.ok(Number(r.headers.get("retry-after"))>=1,url);
    await r.arrayBuffer();
  }
  // O SVG (barato, usado na tela) continua respondendo.
  const svg=await get("/perfil/"+owner+"/qr.svg");
  assert.equal(svg.status,200);await svg.arrayBuffer();
});

// Versão anterior do png() (antes da otimização), para provar que os bytes não mudaram.
function pngAntigo(text,scale=16){
  const modules=qr.matrix(text),size=modules.length,margin=4,side=(size+margin*2)*scale;
  const raw=Buffer.alloc((side+1)*side,255);
  for(let y=0;y<side;y++){
    raw[y*(side+1)]=0;
    const my=Math.floor(y/scale)-margin;
    if(my<0||my>=size)continue;
    for(let x=0;x<side;x++){
      const mx=Math.floor(x/scale)-margin;
      if(mx>=0&&mx<size&&modules[my][mx])raw[y*(side+1)+1+x]=0;
    }
  }
  const chunk=(type,body)=>{
    const head=Buffer.alloc(4);head.writeUInt32BE(body.length);
    const typed=Buffer.concat([Buffer.from(type,"ascii"),body]);
    const crc=Buffer.alloc(4);crc.writeUInt32BE(zlib.crc32(typed)>>>0);
    return Buffer.concat([head,typed,crc]);
  };
  const header=Buffer.alloc(13);
  header.writeUInt32BE(side,0);header.writeUInt32BE(side,4);
  header[8]=8;header[9]=0;header[10]=0;header[11]=0;header[12]=0;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),
    chunk("IDAT",zlib.deflateSync(raw,{level:9})),chunk("IEND",Buffer.alloc(0))]);
}

test("png() mais barato sai com os MESMOS bytes de antes",()=>{
  const textos=["oi","https://blackholecup.com.br/c/ABCDEF","https://blackholecup.com.br/perfil/123456789012345678",
    "https://blackholecup.com.br/@jogador.um","https://blackholecup-bot.squareweb.app/@a.b_c","ação çé ü \u{1f3ae}",
    "x".repeat(120),"https://exemplo.com/"+"a".repeat(180)];
  for(const t of textos)for(const scale of [1,4,16])
    assert.ok(qr.png(t,scale).equals(pngAntigo(t,scale)),`bytes iguais: ${t.slice(0,30)} (escala ${scale})`);
  // Tempo antes/depois (só informativo; a correção de verdade é o 404 e o limite por IP).
  const alvo="https://blackholecup.com.br/perfil/123456789012345678";
  const medir=fn=>{const t0=process.hrtime.bigint();for(let i=0;i<10;i++)fn(alvo,16);return Number(process.hrtime.bigint()-t0)/10e6;};
  medir(qr.png);medir(pngAntigo);
  console.log(`# QR PNG 16x: antes ${medir(pngAntigo).toFixed(1)} ms, agora ${medir(qr.png).toFixed(1)} ms`);
});
