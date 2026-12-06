#!/usr/bin/env node
"use strict";
/*
 * Atualiza src/hidra-loldrivers.json a partir da lista pública do LOLDrivers (loldrivers.io, licença Apache-2.0).
 * Dono, 2026-12-06: "alimentar nosso cofre". Rodar de vez em quando e publicar:
 *   node scripts/atualizar-loldrivers.js
 * Guarda só o necessário: impressão digital (SHA-256) -> "m|nome" (malicioso) ou "v|nome" (vulnerável).
 */
const fs=require("node:fs");
const path=require("node:path");
const URL_API="https://www.loldrivers.io/api/drivers.json";
const OUT=path.join(__dirname,"..","src","hidra-loldrivers.json");

(async()=>{
  const res=await fetch(URL_API,{headers:{"user-agent":"blackhole-hidra"}});
  if(!res.ok)throw new Error("LOLDrivers respondeu "+res.status);
  const list=await res.json();
  if(!Array.isArray(list)||list.length<100)throw new Error("lista do LOLDrivers veio vazia ou estranha");
  const hashes={};let mal=0,vul=0;
  for(const d of list){
    const cat=String(d.Category||"").toLowerCase()==="malicious"?"m":"v";
    const name=String((Array.isArray(d.Tags)&&d.Tags[0])||"driver").replace(/[|\u0000-\u001f]/g,"").slice(0,80);
    for(const s of d.KnownVulnerableSamples||[]){
      const sha=String(s.SHA256||"").toLowerCase();
      if(!/^[a-f0-9]{64}$/.test(sha))continue;
      if(hashes[sha]&&hashes[sha][0]==="m")continue; // malicioso vence vulnerável
      hashes[sha]=cat+"|"+name;
    }
  }
  for(const v of Object.values(hashes))v[0]==="m"?mal++:vul++;
  const data={fonte:"loldrivers.io (Apache-2.0)",atualizado:new Date().toISOString().slice(0,10),drivers:list.length,
    maliciosos:mal,vulneraveis:vul,hashes};
  fs.writeFileSync(OUT,JSON.stringify(data)+"\n");
  console.log(`ok: ${list.length} drivers, ${mal+vul} impressões digitais (${mal} maliciosas, ${vul} vulneráveis) -> ${path.relative(process.cwd(),OUT)}`);
})().catch(e=>{console.error("erro:",e.message);process.exit(1);});
