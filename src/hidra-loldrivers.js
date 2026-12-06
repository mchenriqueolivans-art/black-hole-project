"use strict";
/*
 * Hidra AC — drivers conhecidos do LOLDrivers (dono, 2026-12-06: "alimentar nosso cofre").
 * Lista pública (loldrivers.io, Apache-2.0) de drivers usados por cheats: maliciosos (feitos para isso) e
 * vulneráveis (de fabricante, com falha que o cheat usa para entrar no kernel). Os apps já mandam a impressão
 * digital dos drivers que não são da Microsoft; aqui o servidor confere com a lista.
 *  - malicioso  -> alerta grave e o cofre pede o arquivo;
 *  - vulnerável -> só aviso (programa normal, ex. de overclock, também usa alguns deles).
 * Nenhum dos dois bane sozinho: banimento automático continua só para "Hacker confirmado".
 * Atualizar a lista: node scripts/atualizar-loldrivers.js
 */
let data=null;
function load(){
  if(data)return data;
  try{data=require("./hidra-loldrivers.json");}
  catch{data={hashes:{},drivers:0,maliciosos:0,vulneraveis:0,atualizado:""};}
  return data;
}
/** Assinatura no mesmo formato das do painel ({label,severity,auto_ban}) ou null. */
function lookup(sha){
  const v=load().hashes[String(sha||"").toLowerCase()];
  if(!v)return null;
  const [cat,name]=[v[0],v.slice(2)];
  return cat==="m"
    ?{label:`Driver malicioso conhecido (LOLDrivers): ${name}`,severity:"high",auto_ban:0,malicious:true}
    :{label:`Driver vulnerável usado por cheats (LOLDrivers): ${name}`,severity:"medium",auto_ban:0,malicious:false};
}
function info(){
  const d=load();
  return {drivers:d.drivers||0,maliciosos:d.maliciosos||0,vulneraveis:d.vulneraveis||0,atualizado:d.atualizado||""};
}
module.exports={lookup,info};
