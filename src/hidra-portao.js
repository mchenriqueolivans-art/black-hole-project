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
  "nao-oficial":"Esse Hidra AC não é o oficial. Baixe de novo pelo link do Discord.",
  teste:"Este PC está marcado como PC de teste da staff e não vale para campeonato. Abra o Hidra no PC em que você vai jogar.",
  vm:"O Hidra AC está rodando numa máquina virtual. Para o campeonato, abra o Hidra no PC de verdade em que você joga."
};

/** O Hidra desta conta está pronto para a partida agora? {ok, reason, text, device}. */
function gate(discordId,{now=Date.now()}={}){
  const id=String(discordId||"");
  const no=reason=>({ok:false,reason,text:REASON[reason],device:null});
  if(!/^\d{16,22}$/.test(id))return no("sem-pc");
  if(hidra.activeBan({discordId:id}))return no("banido");
  const devices=store.all("SELECT * FROM hidra_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY last_seen DESC NULLS LAST",id);
  if(!devices.length)return no("sem-pc");
  // PC de teste da staff (Fase 1) nunca libera a senha da sala.
  const T=require("./hidra-pc-teste");
  const online=devices.filter(d=>hidra.isOnline(d,now));
  // Fase 2: Hidra numa máquina virtual também não libera (burla: VM pega a senha, cheat no PC de verdade).
  const VM=require("./hidra-vm");
  const real=online.filter(d=>!T.isTestDevice(d.id,now));
  const live=real.find(d=>!VM.isVmDevice(d));
  if(!live)return no(real.length?"vm":online.length?"teste":"desligado");
  if(!hidra.versionAtLeast(live.app_version,hidra.POLICY.min_app_version))return no("desatualizado");
  const official=hidra.officialBuilds();
  if(official.size&&!official.has(String(live.build_hash||"").toLowerCase()))return no("nao-oficial");
  return {ok:true,reason:"pronto",text:"Hidra AC ligado. Tudo certo para a partida.",device:live};
}

/*
 * Vigia da partida (Fase 1, 2026-12-05). O portão só olhava se o Hidra estava ligado na hora de mostrar a senha:
 * Hidra no notebook e jogo em outro PC, ou Hidra bloqueado no firewall logo depois, passavam. Agora, quando a senha
 * sai, fica anotado qual PC liberou (hidra_settings 'partida:<campeonato>:<conta>'). Depois disso:
 *  - o jogo do campeonato não apareceu nesse PC em 5 min → alerta GAME_NOT_SEEN (médio, avisa o Discord);
 *  - o Hidra desse PC sumiu antes do jogo aparecer → APP_OFFLINE_IN_MATCH (grave). Com o jogo já visto, o vigia
 *    normal (APP_SILENT_IN_GAME) cuida da queda.
 * Cada aviso sai uma vez por partida. A anotação some depois de 6 h.
 */
const MATCH_GRACE_MS=5*60000,MATCH_KEEP_MS=6*3600000;
const matchKey=(tid,id)=>"partida:"+Number(tid)+":"+String(id);
function readMatch(key){try{return JSON.parse(store.row("SELECT value FROM hidra_settings WHERE key=?",key)?.value||"null");}catch{return null;}}
function writeMatch(key,v,now){
  store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,NULL,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,key,JSON.stringify(v),now);
}
/** A senha da sala acabou de ser mostrada para esta conta (portão ok). Só a primeira vez de cada partida conta. */
function recordDelivery(tournament,discordId,device,{now=Date.now()}={}){
  if(!tournament||!device)return;
  const key=matchKey(tournament.id,discordId);
  const cur=readMatch(key);
  if(cur&&now-Number(cur.at||0)<MATCH_KEEP_MS)return;
  writeMatch(key,{at:now,device:Number(device.id),game:String(tournament.game_id||""),seen:false,sent:[]},now);
}
function matchWatch({now=Date.now()}={}){
  if(hidra.isPaused())return 0;
  let n=0;
  for(const r of store.all("SELECT key,value FROM hidra_settings WHERE key LIKE 'partida:%'")){
    let v;try{v=JSON.parse(r.value);}catch{v=null;}
    if(!v||now-Number(v.at||0)>MATCH_KEEP_MS){store.run("DELETE FROM hidra_settings WHERE key=?",r.key);continue;}
    if(v.seen)continue;
    const d=store.row("SELECT * FROM hidra_devices WHERE id=?",Number(v.device));
    if(!d||d.revoked_at)continue;
    const want=String(v.game||"");
    if(d.game_id&&(!want||d.game_id===want)){v.seen=true;writeMatch(r.key,v,now);continue;}
    const tid=r.key.split(":")[1];
    const gameName=hidra.gameNameOf(want)||want||"o jogo";
    const sent=new Set(v.sent||[]);
    let f=null;
    if(!sent.has("offline")&&!hidra.isOnline(d,now)){
      f={code:"APP_OFFLINE_IN_MATCH",severity:"high",label:"Hidra AC sumiu depois da senha da sala",
        detail:"campeonato "+tid+" · senha às "+new Date(v.at).toISOString().slice(11,16)+"Z · "+gameName+" ainda não tinha aparecido neste PC"};
      sent.add("offline");
    }else if(!sent.has("game")&&now-Number(v.at)>=MATCH_GRACE_MS&&hidra.isOnline(d,now)){
      f={code:"GAME_NOT_SEEN",severity:"medium",label:gameName+" não abriu no PC do Hidra",
        detail:"campeonato "+tid+" · 5 min depois da senha da sala o Hidra deste PC não viu "+gameName+" aberto (jogando em outro PC?)"};
      sent.add("game");
    }
    if(!f)continue;
    v.sent=[...sent];writeMatch(r.key,v,now);
    try{hidra.addFindings(d,{findings:[f]},{now});n++;}catch(error){console.error("[HIDRA] vigia da partida:",error.message);}
  }
  return n;
}

module.exports={gate,REASON,recordDelivery,matchWatch,MATCH_GRACE_MS};
