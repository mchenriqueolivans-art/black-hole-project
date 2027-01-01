"use strict";
/*
 * Avisos do launcher (dono, 30 Dez 2026): a janelinha de 10 s no canto direito da tela, por cima do jogo.
 * O launcher pergunta em GET /conta/avisos.json?jogo=<id> e mostra cada aviso (id) uma vez só neste PC.
 *  fila    Partida Valendo: a fila achou adversário e a pessoa ainda não pagou (ou já pagou pelo Pronto: avisa por 1 minuto).
 *  diario  acabou o dia do Diário: quem venceu, com o botão VER (Resultado Final).
 * em = segundos até o launcher perguntar de novo: rápido só para quem está procurando partida.
 */
const crypto=require("node:crypto");
const store=require("./store"),di=require("./diario"),pv=require("./partida-valendo");
const {reais,plural}=require("../web/components/diario");
const PARADO=30,NA_FILA=5,GUARDA_MS=10000;

function fila(userId){
  const p=pv.ativaDe(userId);
  if(!p||p.origem!=="fila"||!["pagando","liberada"].includes(p.status))return null;
  const eu=store.row("SELECT pago_em,deve_cents FROM pv_jogadores WHERE partida_id=? AND discord_id=? AND saiu_em IS NULL",p.id,String(userId));
  if(!eu)return null;
  const aviso=texto=>({id:"fila-"+p.id,tipo:"fila",titulo:"Fila encontrada",texto:`${pv.NOME_FILA[p.por_time]}, ${eu&&eu.deve_cents!=null?`você paga ${reais(eu.deve_cents)}`:`${reais(p.valor_cents)} por jogador`}. ${texto}`,
    logo:"",botao:"ENTRAR",jogo:p.game_id,aba:"valendo",url:`/jogo/${p.game_id}/valendo`});
  if(eu.pago_em)return store.row("SELECT 1 x FROM pv_partidas WHERE id=? AND criado_em>=datetime('now','-1 minutes')",p.id)?aviso("A sua parte já está paga."):null;
  const s=Number(store.row("SELECT CAST(strftime('%s',?) AS INTEGER)-CAST(strftime('%s','now') AS INTEGER) v",p.prazo_pagar).v);
  if(!(s>0))return null;
  return aviso(`Você tem ${plural(Math.max(1,Math.round(s/60)),"minuto","minutos")} para entrar.`);
}
/** Igual para todo mundo: a conta do dia é feita no máximo uma vez a cada 10 s por jogo. */
const guardado=new Map();
function diario(gameId){
  if(!di.JOGOS.has(gameId))return null;
  const now=di.relogio.agora(),g=guardado.get(gameId);
  if(g&&now>=g.em&&now-g.em<GUARDA_MS)return g.aviso;
  const aviso=doDia(gameId,di.diaDe(now));
  guardado.set(gameId,{em:now,aviso});
  return aviso;
}
function doDia(gameId,hoje){
  if(!di.terminou(gameId))return null;
  const f=di.resultadoFinal("",gameId,hoje);
  if(!f)return null;
  const d=f.dias.at(-1),fim=d.n===f.de,r=fim&&f.total||d,c=r.times.filter(t=>t.pos===1&&t.v);
  if(!c.length)return null;
  const nomes=c.map(t=>t.nome),um=c.length===1;
  const qual=fim?"a diária":"a diária de hoje";
  return {id:`diario-${gameId}-${hoje}-${crypto.createHash("sha256").update(JSON.stringify(nomes)).digest("hex").slice(0,8)}`,tipo:"diario",
    titulo:um?nomes[0]:c.length===2?nomes.join(" e "):`${c.length} times empatados`,
    texto:um?`Venceu ${qual} com ${plural(c[0].v,"vitória","vitórias")} e ganhou ${reais(c[0].premio)}.`:`Empataram ${fim?"na diária":"na diária de hoje"} com ${plural(c[0].v,"vitória","vitórias")}.`,
    logo:um&&c[0].guilda?`/conta/avisos-logo/${c[0].guilda.id}.png`:"",
    botao:"VER",jogo:gameId,aba:"diario",url:`/jogo/${gameId}/diario?ver=final${fim?"":"&dia="+f.dias.length}`};
}
function para(userId,gameId){
  const avisos=[];
  // Um aviso com problema não derruba o outro.
  for(const f of [()=>fila(userId),()=>diario(String(gameId||""))])try{const a=f();if(a)avisos.push(a);}catch(e){console.error("[avisos]",String(e&&e.message||e).slice(0,200));}
  let em=PARADO;try{if((pv.filaDe(userId)||{}).status==="procurando")em=NA_FILA;}catch{}
  return {avisos,em};
}
/** Logo da guilda vencedora em PNG (o Windows de muita gente não abre WebP), no escudo do Diário. Sem logo, a sigla.
 *  Todos os launchers pedem a mesma na mesma hora: fica guardada. */
const logos=new Map();
async function logo(guildId){
  const g=store.row("SELECT id,name,tag,logo_url FROM esports_guilds WHERE id=?",Number(guildId));
  if(!g)return null;
  const url=require("./community").guildLogo(g),chave=[g.id,url,g.tag,g.name].join("|");
  if(!logos.has(chave)){
    if(logos.size>=40)logos.delete(logos.keys().next().value);
    logos.set(chave,desenha(g,url).catch(e=>{logos.delete(chave);console.error("[avisos] logo",String(e&&e.message||e).slice(0,200));return null;}));
  }
  return logos.get(chave);
}
async function desenha(g,url){
  const card=require("./player-card"),L=card.canvasLib();
  if(!L)return null;
  const N=128,cv=L.createCanvas(N,N),x=cv.getContext("2d");
  x.beginPath();[[.5,0],[1,.16],[1,.68],[.5,1],[0,.68],[0,.16]].forEach(([a,b],i)=>x[i?"lineTo":"moveTo"](a*N,b*N));x.closePath();x.clip();
  const f=x.createLinearGradient(0,0,N,N);f.addColorStop(0,"#3a2c0c");f.addColorStop(1,"#120d05");x.fillStyle=f;x.fillRect(0,0,N,N);
  const arq=url&&require("./guild-uploads").localPath(url);
  let im=null;if(arq)try{im=await L.loadImage(await require("node:fs/promises").readFile(arq));}catch{}
  if(im){const k=Math.max(N/im.width,N/im.height);x.drawImage(im,(N-im.width*k)/2,(N-im.height*k)/2,im.width*k,im.height*k);}
  else{const t=String(g.tag||g.name).slice(0,4).toUpperCase();x.font=card.font(800,t.length>3?38:t.length>2?46:58);x.fillStyle="#facc15";x.textAlign="center";x.textBaseline="middle";x.fillText(t,N/2,N*.47);}
  return cv.encode("png");
}
module.exports={para,logo,_test:{guardado}};
