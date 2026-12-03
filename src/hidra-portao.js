"use strict";
/*
 * Portão da partida (Frente 4 do plano mestre, dono, 2026-12-02: "o jogo só abre se tiver o anti-cheat ligado, tipo
 * Vanguard"). Não somos donos dos jogos, então a trava fica no que é nosso: a SALA do campeonato. Com "Exigir Hidra AC"
 * ligado no campeonato, a senha/código da sala só aparece para quem está com o Hidra pronto agora:
 *   PC conectado à conta · Hidra aberto (sinal há menos de 45 s) · versão mínima · app oficial · conta sem banimento.
 * Alerta aberto NÃO tranca o portão (falso alarme não pode tirar ninguém da partida): isso é com o veredito e a fila.
 */
const store=require("./store");
const hidra=require("./hidra-ac");

const REASON={
  banido:"Sua conta está banida no Hidra AC.",
  "sem-pc":"Instale o Hidra AC e conecte este PC à sua conta.",
  desligado:"Abra o Hidra AC no seu PC. Ele precisa ficar ligado durante toda a partida.",
  desatualizado:"Seu Hidra AC está desatualizado. Baixe a versão nova.",
  "nao-oficial":"Esse Hidra AC não é o oficial. Baixe de novo pelo link do Discord."
};

/** O Hidra desta conta está pronto para a partida agora? {ok, reason, text, device}. */
function gate(discordId,{now=Date.now()}={}){
  const id=String(discordId||"");
  const no=reason=>({ok:false,reason,text:REASON[reason],device:null});
  if(!/^\d{16,22}$/.test(id))return no("sem-pc");
  if(hidra.activeBan({discordId:id}))return no("banido");
  const devices=store.all("SELECT * FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY last_seen DESC NULLS LAST",id);
  if(!devices.length)return no("sem-pc");
  const live=devices.find(d=>hidra.isOnline(d,now));
  if(!live)return no("desligado");
  if(!hidra.versionAtLeast(live.app_version,hidra.POLICY.min_app_version))return no("desatualizado");
  const official=hidra.officialBuilds();
  if(official.size&&!official.has(String(live.build_hash||"").toLowerCase()))return no("nao-oficial");
  return {ok:true,reason:"pronto",text:"Hidra AC ligado. Tudo certo para a partida.",device:live};
}

module.exports={gate,REASON};
