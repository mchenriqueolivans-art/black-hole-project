"use strict";
// Quem pode baixar o Hidra AC (dono, 2026-12-02): só quem tem o cargo do Discord
// HIDRA_DOWNLOAD_ROLE_ID (padrão 1543729046569877514), mais a organização (ADMIN_IDS/dono do servidor).
// Vale no botão do Discord e no site (/hidra e /hidra/arquivo). Sem bot conectado = ninguém de fora baixa.
// Variável vazia = libera para todos.
const {config}=require("./config");

const cache=new Map(); // discordId -> {ok, ate}
const CACHE_MS=60*1000;
let testeOverride=null;

const cargo=()=>String(process.env.HIDRA_DOWNLOAD_ROLE_ID??"1543729046569877514").trim();

async function podeBaixar(discordId){
  const id=String(discordId||"");
  if(!id) return false;
  if(testeOverride) return Boolean(await testeOverride(id));
  const role=cargo();
  if(!role) return true;
  if(config.adminIds.has(id)) return true;
  const salvo=cache.get(id);
  if(salvo&&salvo.ate>Date.now()) return salvo.ok;
  let ok=false;
  try{
    const {client}=require("./discord");
    if(!client.isReady()) return false;
    const guild=await client.guilds.fetch(config.guildId);
    if(guild.ownerId===id) ok=true;
    else{
      const membro=await guild.members.fetch({user:id,force:true}).catch(()=>null);
      ok=Boolean(membro?.roles.cache.has(role));
    }
  }catch(e){console.warn("[Hidra] conferir cargo:",e.message);return false;}
  lembrar(id,ok);
  return ok;
}
// Otimização do servidor (2026-12-06): a resposta vencida (ate<=agora) já era ignorada e reconsultada; agora ela
// também sai do mapa, numa varredura no máximo a cada CACHE_MS. Antes ficava uma entrada por pessoa para sempre.
let varridoEm=0;
function lembrar(id,ok,agora=Date.now()){
  cache.set(id,{ok,ate:agora+CACHE_MS});
  if(agora-varridoEm>=CACHE_MS){varridoEm=agora;for(const [k,v] of cache)if(v.ate<=agora)cache.delete(k);}
}

const SEM_ACESSO="🔒 Você não tem acesso para baixar o Hidra AC.";

module.exports={podeBaixar,SEM_ACESSO,cargo,_teste:{definir(fn){testeOverride=fn;cache.clear();},lembrar,tamanho:()=>cache.size,CACHE_MS}};
