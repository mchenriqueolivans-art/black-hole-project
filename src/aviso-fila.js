"use strict";
/*
 * Partida encontrada no privado do Discord (dono, 29 Dez 2026). A fila fica no banco e continua procurando com o site
 * fechado; quando alguém entra para jogar contra, cada jogador dos dois times recebe o próprio @, quem entrou, o cartão
 * TIME 1 VS TIME 2 e o botão que volta para a tela de pagar. DM fechada ou bot fora do ar nunca atrapalha a partida.
 */
const store=require("./store");
const {config}=require("./config");
const ROXO=0x8b5cf6;
const reais=c=>(Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const nomeDe=(id,jogo)=>{try{return require("./social").person(id,jogo).name;}catch{return "Jogador";}};
const semMarca=s=>String(s||"Jogador").replace(/[\\*_~`|>#@<[\]()]/g,"").replace(/\s+/g," ").trim().slice(0,32)||"Jogador";

function mensagem(p,{base=config.publicBaseUrl,para="",contra=[],imagem=null,pago=false,parte=null}={}){
  const pv=require("./partida-valendo"),{emoji}=require("./bot/emojis");
  const site=String(base||"https://blackholecup.com.br").replace(/\/$/,"");
  const jogo=(()=>{try{return require("./games").findGame(p.game_id)?.name||"El Rush";}catch{return "El Rush";}})();
  const premio=pv.premioDe(p.valor_cents*p.por_time*2,p.taxa_pct);
  const fim=p.status!=="pagando"?0:Math.floor(Date.parse(String(p.prazo_pagar).replace(" ","T")+"Z")/1000);
  const nomes=contra.map(semMarca),quem=nomes.length>1?nomes.slice(0,-1).join(", ")+" e "+nomes.at(-1):nomes[0];
  return {
    // O texto fora do cartão é o que aparece na notificação do celular.
    content:`${para?`<@${para}> `:""}🎮 ${quem?`**${quem} ${nomes.length>1?"entraram":"entrou"} para jogar contra ${p.por_time>1?"o seu time":"você"}!**`:"**Sua partida foi encontrada!**"}${pago?" A sua parte já saiu da carteira. Volte para a partida.":` Volte para o site e pague a sua parte em até ${pv.PRAZO_PAGAR_MIN} minutos.`}`,
    embeds:[{color:ROXO,title:`${emoji("galaxia")} PARTIDA ENCONTRADA`,
      description:`**${emoji("dinheiro")} ${parte==null||parte===Number(p.valor_cents)?"Valor por jogador":"Você paga (combinado do time)"}:** ${reais(parte==null?p.valor_cents:parte)}\n**${emoji("premio")} Prêmio do time:** ${reais(premio)}\n**${emoji("jogo")} Modo:** ${jogo} · ${pv.NOME_FORMATO[p.por_time]}${fim?`\n**⏱️ O tempo acaba:** <t:${fim}:R>`:""}`,
      image:{url:imagem?"attachment://partida.png":`${site}/images/${p.game_id&&p.game_id!=="el-rush"&&/^[a-z0-9-]{1,32}$/.test(p.game_id)?`jogo-${p.game_id}-destaque`:"jogo-el-rush-banner"}.webp`},footer:{text:"BLACK HOLE"}}],
    files:imagem?[{attachment:imagem,name:"partida.png"}]:[],
    components:[{type:1,components:[{type:2,style:5,label:"Voltar para a partida",emoji:{name:"🎮"},url:`${site}/jogo/${p.game_id}/valendo`}]}],
    allowedMentions:para?{users:[String(para)]}:{parse:[]}
  };
}
/** Avisa todos os jogadores da partida que a fila achou. Nunca lança. */
async function avisar(partidaId,{client=require("./discord").client}={}){
  try{
    const p=require("./partida-valendo").partida(partidaId);
    if(!p||p.origem!=="fila"||!["pagando","liberada"].includes(p.status))return {enviados:0,falhas:0};
    if(!client.isReady()){console.warn("[fila] bot fora do ar: partida",p.id,"sem aviso no privado");return {enviados:0,falhas:0};}
    const js=store.all("SELECT discord_id,lado,pago_em,deve_cents FROM pv_jogadores WHERE partida_id=? AND saiu_em IS NULL ORDER BY lado,capitao DESC,id",p.id);
    let imagem=null;
    try{const f=require("./bot/fila-discord");imagem=await f.imagem(client,f.dados(null,p));}catch(error){console.warn("[fila] cartão:",error.message);}
    const r=await Promise.allSettled(js.map(async j=>(await client.users.fetch(j.discord_id)).send(
      mensagem(p,{para:j.discord_id,pago:Boolean(j.pago_em),parte:j.deve_cents,contra:js.filter(x=>x.lado!==j.lado).map(x=>nomeDe(x.discord_id,p.game_id)),imagem}))));
    const falhas=r.filter(x=>x.status==="rejected");
    console.info("[fila] partida",p.id,"avisos no privado:",r.length-falhas.length,"de",r.length,falhas.length?"| motivo: "+[...new Set(falhas.map(f=>String(f.reason&&(f.reason.code||f.reason.message)||"erro").slice(0,60)))].join(", "):"");
    return {enviados:r.length-falhas.length,falhas:falhas.length};
  }catch(error){console.error("[fila] aviso no privado:",String(error&&error.message||error).slice(0,160));return {enviados:0,falhas:0};}
}
module.exports={avisar,mensagem};
