"use strict";
// Capas de campeonato coladas como link do Discord expiram: o site guarda uma cópia (dono, 12 Dez 2026).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-capas-"));
process.env.DB_PATH=path.join(temp,"a.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup.com.br";
const store=require("../src/store");
require("../src/community"); // roda as migrações
const capas=require("../src/banner-cache");

// PNG 1x1 válido.
const PNG=Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201c3a8f0c60000000049454e44ae426082","hex");
const OLD="https://media.discordapp.net/attachments/1543713353657098240/1580714321493889147/capa.png?ex=1&is=2&hm=3";
const FRESH="https://cdn.discordapp.com/attachments/1543713353657098240/1580714321493889147/capa.png?ex=9&is=9&hm=9";
const org="7100000000000000001";
function torneio(banner){
  const t=store.createTournament({guildId:"3333333333333333333",ownerId:org,title:"Copa Capa",gameId:"valorant",
    startsAt:"2027-02-01T00:00:00.000Z",mode:"squad",teamSize:4,capacity:16,feeCents:0,rounds:3,banner});
  return store.row("SELECT id,banner_url FROM tournaments WHERE id=?",t.id);
}
function fetcher(calls,{type="image/png",body=PNG}={}){
  return async(url,opts={})=>{
    calls.push(url);
    if(String(url).startsWith("https://discord.com/api/v10/attachments/refresh-urls")){
      assert.match(opts.headers.Authorization,/^Bot /);
      return {ok:true,status:200,json:async()=>({refreshed_urls:[{original:OLD,refreshed:FRESH}]})};
    }
    assert.equal(url,FRESH,"baixa o link renovado");
    return {ok:true,status:200,headers:new Map([["content-type",type],["content-length",String(body.length)]]),arrayBuffer:async()=>body};
  };
}
test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("capa do Discord vira arquivo do site e o banner passa a ser o endereço próprio",async()=>{
  const t=torneio(OLD),calls=[];
  const local=await capas.cacheTournamentBanner(t,{fetcher:fetcher(calls),token:"x".repeat(30),directory:path.join(temp,"torneios")});
  assert.match(local,/^https:\/\/blackholecup\.com\.br\/uploads\/torneios\/\d+-[a-f0-9]{32}\.png$/);
  assert.equal(store.row("SELECT banner_url FROM tournaments WHERE id=?",t.id).banner_url,local);
  assert.equal(calls.length,2);
  const file=path.join(temp,"torneios",local.split("/").pop());
  assert.ok(fs.existsSync(file));
});

test("o que não é imagem de verdade não é guardado e o banner fica como estava",async()=>{
  const t=torneio(OLD);
  await assert.rejects(capas.cacheTournamentBanner(t,{fetcher:fetcher([],{type:"text/html",body:Buffer.from("<h1>oi")}),token:"x".repeat(30),directory:path.join(temp,"torneios")}));
  await assert.rejects(capas.cacheTournamentBanner(t,{fetcher:fetcher([],{body:Buffer.from("nao e png")}),token:"x".repeat(30),directory:path.join(temp,"torneios")}));
  assert.equal(store.row("SELECT banner_url FROM tournaments WHERE id=?",t.id).banner_url,OLD);
});

test("link que não é anexo do Discord não é tocado",async()=>{
  const t=torneio("https://exemplo.com/capa.png"),calls=[];
  assert.equal(await capas.cacheTournamentBanner(t,{fetcher:fetcher(calls),token:"x".repeat(30)}),null);
  assert.equal(calls.length,0);
  assert.equal(capas.isDiscordAttachment(OLD),true);
  assert.equal(capas.isDiscordAttachment("https://cdn.discordapp.com/avatars/1/abc.png"),false);
});

test("o site serve só arquivos guardados, sem query e sem sair da pasta",()=>{
  const res=()=>{const r={status:0,headers:{},writeHead(s,h){r.status=s;r.headers=h;},end(){}};return r;};
  for(const p of ["/uploads/torneios/../a.sqlite","/uploads/torneios/1-zz.png","/uploads/torneios/abc.png"]){
    const r=res();capas.serveBanner({method:"GET",url:p},r,p);assert.equal(r.status,404,p);
  }
  const r=res();capas.serveBanner({method:"GET",url:"/uploads/torneios/1-"+"a".repeat(32)+".png?x=1"},r,"/uploads/torneios/1-"+"a".repeat(32)+".png");
  assert.equal(r.status,404);
});

test("capa maior que o limite para de ler no meio, mesmo sem cabeçalho de tamanho",async()=>{
  const t=torneio(OLD);let lidos=0;
  const grande=async url=>{
    if(String(url).includes("refresh-urls"))return {ok:true,status:200,json:async()=>({refreshed_urls:[{original:OLD,refreshed:FRESH}]})};
    const chunk=new Uint8Array(1024*1024);
    const body=new ReadableStream({pull(c){lidos++;c.enqueue(chunk);if(lidos>50)c.close();}});
    return {ok:true,status:200,headers:new Map([["content-type","image/png"]]),body};
  };
  await assert.rejects(capas.cacheTournamentBanner(t,{fetcher:grande,token:"x".repeat(30),directory:path.join(temp,"torneios")}),/grande demais/);
  assert.ok(lidos<=10,"parou perto de 8 MB");
});
