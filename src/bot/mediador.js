"use strict";
/*
 * Chat do mediador (dono, 29 Dez 2026): partida negada por um capitão, ou capitães que disseram vencedores diferentes, aparece
 * na hora no canal com o @ do cargo Mediador. Uma mensagem por partida: quando a staff resolve no painel, a mesma mensagem
 * muda para resolvida (sem marcar de novo). Só avisa: quem decide e mexe em dinheiro continua sendo o painel do site.
 * O estado fica em hidra_settings ("mediador:<partida>"): reinício não repete a marcação.
 */
const {EmbedBuilder,AttachmentBuilder,escapeMarkdown}=require("discord.js");
const store=require("../store");
const pv=require("../partida-valendo");
const cartoes=require("./cartoes");
const fila=require("./fila-discord");

const servidor=()=>String(process.env.CARTEIRA_GUILD_ID??"1543646911444291637").trim();
const canalId=()=>String(process.env.MEDIADOR_CHANNEL_ID??"1587665221089108110").trim();
const cargoId=()=>String(process.env.MEDIADOR_ROLE_ID??"1587665471967199352").trim();
const CH="mediador:",AMARELO=0xfacc15,VERDE=0x22c55e;
const gravar=(pid,v)=>store.run(`INSERT INTO hidra_settings(key,value,updated_by,updated_at) VALUES(?,?,'sistema',?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`,CH+pid,JSON.stringify(v),Date.now());
const apagar=pid=>store.run("DELETE FROM hidra_settings WHERE key=?",CH+pid);
const lidos=()=>store.all("SELECT key,value FROM hidra_settings WHERE key LIKE 'mediador:%'").map(r=>{try{return {pid:Number(r.key.slice(CH.length)),...JSON.parse(r.value)};}catch{return null;}}).filter(Boolean);
const texto=(s,max)=>escapeMarkdown(cartoes.limpo(s).slice(0,max));

function situacao(p){
  const s=require("../situacoes").daPartida(p.id),fim=["finalizada","cancelada"].includes(p.status);
  const decisao=p.status==="finalizada"?`Vitória do Time ${p.vencedor}`:p.status==="cancelada"?"Cancelada, todos receberam de volta":"";
  const estado=!fim?"aberta":s&&s.status==="aberta"?"falta-concluir":"resolvida";
  return {negada:s||null,decisao,estado};
}
async function tela(client,p,x,{marcar=false}={}){
  const js=store.all("SELECT discord_id,lado,capitao FROM pv_jogadores WHERE partida_id=? AND saiu_em IS NULL ORDER BY lado,capitao DESC,id",p.id);
  const lados=[...new Set(js.map(j=>j.lado))];
  const l=[`**Partida:** #${p.id} · El Rush · ${pv.NOME_FORMATO[p.por_time]||p.por_time+" por time"}`,`**Valor por jogador:** ${cartoes.reais(p.valor_cents)}`,""];
  for(const n of lados.slice(0,12))l.push(`**Time ${n}:** ${js.filter(j=>j.lado===n).map(j=>`<@${j.discord_id}>${j.capitao?" (capitão)":""}`).join(", ")}`);
  if(lados.length>12)l.push(`e mais ${lados.length-12} times`);
  l.push("");
  if(x.negada){l.push(`**Quem negou:** <@${x.negada.aberta_por}>`);if(x.negada.motivo)l.push(`**Motivo:** ${texto(x.negada.motivo,300)}`);}
  for(const r of store.all("SELECT * FROM pv_resultados WHERE partida_id=? ORDER BY lado",p.id).slice(0,8))
    l.push(`**Capitão do Time ${r.lado} disse:** Time ${r.vencedor} venceu${r.prova?` · prova: ${String(r.prova).replace(/[\s<>]/g,"").slice(0,300)}`:""}`);
  l.push("",x.estado==="aberta"?(x.negada?"O saque dos jogadores está pausado. ":"")+"Decida no painel do site, em **Resolver situação**.":`**Decisão:** ${x.decisao}`);
  if(x.estado==="falta-concluir")l.push("Falta apertar **Concluído** no painel para liberar o saque.");
  const e=new EmbedBuilder().setColor(x.estado==="resolvida"?VERDE:AMARELO)
    .setTitle(x.estado==="resolvida"?"Resolvida":x.negada?"Partida negada":"Capitães discordam do resultado").setDescription(l.join("\n").slice(0,4000)).setFooter({text:"BLACK HOLE"});
  const files=[];
  if(lados.every(n=>n<=2))try{files.push(new AttachmentBuilder(await fila.imagem(client,{...fila.dados(null,p),status:x.estado==="aberta"?"EM ANÁLISE":"RESOLVIDA"}),{name:"partida.png"}));e.setImage("attachment://partida.png");}
  catch(error){console.warn("[mediador] desenho:",error.message);}
  return {content:marcar?`<@&${cargoId()}> ${x.negada?"negaram uma partida no site.":"uma partida precisa de decisão."}`:x.estado==="resolvida"?"Essa partida já foi resolvida.":"Partida esperando a staff.",
    embeds:[e],files,allowedMentions:marcar?{roles:[cargoId()]}:{parse:[]}};
}

let andando=false,avisado=0;
function avisa(error){if(Date.now()-avisado<60_000)return;avisado=Date.now();console.warn("[mediador]",String(error&&error.message||error).slice(0,160));}
/** Uma volta: posta o que apareceu e atualiza o que mudou. Nunca lança. */
async function volta(client){
  if(andando||!canalId()||!client.isReady())return;
  andando=true;
  try{
    const novas=store.all("SELECT * FROM pv_partidas p WHERE status='disputa' AND NOT EXISTS(SELECT 1 FROM hidra_settings s WHERE s.key='mediador:'||p.id) ORDER BY id LIMIT 5"),cards=lidos();
    if(!novas.length&&!cards.length)return;
    const ch=await client.channels.fetch(canalId());
    if(!ch?.isTextBased()||ch.guildId!==servidor())throw new Error("canal do mediador não é do servidor oficial");
    for(const p of novas)try{
      const x=situacao(p),m=await ch.send(await tela(client,p,x,{marcar:true}));
      gravar(p.id,{msg:m.id,ass:JSON.stringify([x.estado,x.decisao,Boolean(x.negada)])});
    }catch(error){avisa(error);}
    for(const c of cards)try{
      const p=pv.partida(c.pid);if(!p){apagar(c.pid);continue;}
      const x=situacao(p),ass=JSON.stringify([x.estado,x.decisao,Boolean(x.negada)]);
      if(ass!==c.ass){
        let m=null;try{m=await ch.messages.fetch(c.msg);}catch(e){if(e.code!==10008)throw e;}
        if(m)await m.edit({...await tela(client,p,x),attachments:[]});
        gravar(c.pid,{msg:c.msg,ass});
      }
      if(x.estado==="resolvida")apagar(c.pid);
    }catch(error){avisa(error);}
  }catch(error){avisa(error);}
  finally{andando=false;}
}
function iniciar(client){
  if(!canalId())return;
  void volta(client);
  setInterval(()=>void volta(client),4000).unref();
  console.info("[mediador] ligado");
}
module.exports={iniciar,volta,_test:{lidos}};
