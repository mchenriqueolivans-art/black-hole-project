"use strict";
/*
 * Negar partida e Resolver situação (dono, 29 Dez 2026).
 * O capitão aperta NEGAR PARTIDA na hora de dizer quem ganhou: a partida e o saque de todos os jogadores dela ficam
 * pausados até a staff resolver no painel (/admin/situacoes): dá a vitória ou devolve, suspende, bane e aperta Concluído.
 * O Concluído é o que libera o saque. Dinheiro que já estava saindo (Pix em andamento) não volta: o painel avisa.
 */
const store=require("./store");
const {config}=require("./config");
const DIAS=Object.freeze([1,3,7,15,30]);
const ID=/^\d{16,22}$/;
const fail=(m,status=400)=>{const e=new Error(m);e.expose=true;e.status=status;e.statusCode=status;throw e;};
const clean=(v,max)=>String(v??"").replace(/[\u0000-\u001f\u007f]+/g," ").trim().slice(0,max);
const PAUSADO="Seu saque está pausado: uma partida sua está sendo conferida pela staff. Fale com a gente no ticket do Discord.";
const quando=ms=>new Date(Number(ms)).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).replace(","," às");

/** Canal do Discord onde a staff atende. */
const ticketUrl=()=>"https://discord.com/channels/"+(/^\d{16,22}$/.test(config.supportGuildId||"")?config.supportGuildId:"1543646911444291637")+"/"+(config.ticketPanelChannel||"1581526389050576937");
const daPartida=pid=>store.row("SELECT * FROM pv_situacoes WHERE partida_id=?",Number(pid))||null;
const aberta=pid=>{const s=daPartida(pid);return s&&s.status==="aberta"?s:null;};
/** A conta joga uma partida negada que a staff ainda não concluiu? */
const emSituacao=userId=>store.row(`SELECT s.* FROM pv_situacoes s JOIN pv_jogadores j ON j.partida_id=s.partida_id
  WHERE s.status='aberta' AND j.discord_id=? AND j.saiu_em IS NULL ORDER BY s.id DESC LIMIT 1`,String(userId))||null;
/** Trava as saídas de dinheiro (saque, doação do saldo, aluguel). */
function exigeSaqueLivre(userId){if(emSituacao(userId))fail(PAUSADO,409);}

const suspensao=(userId,now=Date.now())=>store.row("SELECT * FROM pv_punicoes WHERE discord_id=? AND tipo='suspenso' AND tirada_em IS NULL AND ate>? ORDER BY ate DESC LIMIT 1",String(userId),now)||null;
const banido=userId=>store.row("SELECT * FROM pv_punicoes WHERE discord_id=? AND tipo='banido' AND tirada_em IS NULL ORDER BY id DESC LIMIT 1",String(userId))||null;
/** Suspenso ou banido não joga: Partida Valendo e campeonatos. */
function exigePodeJogar(userId){
  if(banido(userId))fail("Esta conta foi banida da plataforma.",403);
  const s=suspensao(userId);
  if(s)fail(`Você está suspenso e volta a jogar em ${quando(s.ate)}. Motivo: ${s.motivo}`,403);
}

/** Capitão nega a partida: pausa tudo. A partida vai para a staff (status disputa) com uma situação aberta. */
function negar(userId,partidaId,motivo=""){
  return store.tx(()=>{
    const p=store.row("SELECT * FROM pv_partidas WHERE id=?",Number(partidaId));
    if(!p)fail("Partida não encontrada.",404);
    const eu=store.row("SELECT * FROM pv_jogadores WHERE partida_id=? AND discord_id=? AND saiu_em IS NULL",p.id,String(userId));
    if(!eu||!eu.capitao)fail("Só o capitão de cada time pode negar a partida.",403);
    if(aberta(p.id))return p;                              // os dois capitães clicaram: já está pausada
    if(!["liberada","resultado"].includes(p.status))fail(p.status==="disputa"?"Essa partida já está com a staff.":"Essa partida já terminou.",409);
    store.run("INSERT INTO pv_situacoes(partida_id,aberta_por,motivo) VALUES(?,?,?)",p.id,String(userId),clean(motivo,300)||null);
    store.run("UPDATE pv_partidas SET status='disputa' WHERE id=?",p.id);
    store.audit("valendo.negada",p.id,String(userId),clean(motivo,300));
    return store.row("SELECT * FROM pv_partidas WHERE id=?",p.id);
  });
}

/* ---------------- staff ---------------- */
function situacaoAberta(id){
  const s=store.row("SELECT * FROM pv_situacoes WHERE id=?",Number(id));
  if(!s)fail("Situação não encontrada.",404);
  if(s.status!=="aberta")fail("Essa situação já foi concluída.",409);
  return s;
}
function decidir(adminId,id,acao){
  return store.tx(()=>{const s=situacaoAberta(id);return require("./partida-valendo").decidir(adminId,s.partida_id,acao,"Partida negada: a staff cancelou e todos receberam de volta.");});
}
/** Suspende por alguns dias ou bane um jogador DESTA partida. */
function punir(adminId,id,alvo,acao,motivo=""){
  const who=String(alvo||"");
  return store.tx(()=>{
    const s=situacaoAberta(id);
    if(!ID.test(who)||!store.row("SELECT 1 x FROM pv_jogadores WHERE partida_id=? AND discord_id=? AND saiu_em IS NULL",s.partida_id,who))fail("Esse jogador não é desta partida.");
    if(who===String(adminId)||config.adminIds.has(who))fail("Conta da organização não pode ser punida.");
    const why=clean(motivo,200)||`Partida valendo #${s.partida_id}`;
    if(acao==="banir"){
      if(!banido(who))store.run("INSERT INTO pv_punicoes(discord_id,tipo,ate,motivo,situacao_id,por) VALUES(?,'banido',NULL,?,?,?)",who,why,s.id,String(adminId));
      store.run("DELETE FROM account_sessions WHERE discord_id=?",who);
      store.audit("situacao.banido",s.partida_id,String(adminId),JSON.stringify({quem:who,motivo:why}));
      return {tipo:"banido"};
    }
    const dias=Number(acao);
    if(!DIAS.includes(dias))fail("Escolha por quantos dias.");
    // Punir de novo troca o prazo, não soma.
    store.run("UPDATE pv_punicoes SET tirada_em=CURRENT_TIMESTAMP,tirada_por=? WHERE discord_id=? AND tipo='suspenso' AND tirada_em IS NULL",String(adminId),who);
    store.run("INSERT INTO pv_punicoes(discord_id,tipo,ate,motivo,situacao_id,por) VALUES(?,'suspenso',?,?,?,?)",who,Date.now()+dias*86400000,why,s.id,String(adminId));
    store.audit("situacao.suspenso",s.partida_id,String(adminId),JSON.stringify({quem:who,dias,motivo:why}));
    return {tipo:"suspenso",dias};
  });
}
function tirarPunicao(adminId,punicaoId){
  const r=store.run("UPDATE pv_punicoes SET tirada_em=CURRENT_TIMESTAMP,tirada_por=? WHERE id=? AND tirada_em IS NULL",String(adminId),Number(punicaoId));
  if(!r.changes)fail("Essa punição já foi tirada.");
  store.audit("situacao.punicao.tirada",Number(punicaoId),String(adminId),"");
}
/** Concluído: só depois de a partida ter um fim. É aqui que o saque dos jogadores volta. */
function concluir(adminId,id){
  return store.tx(()=>{
    const s=situacaoAberta(id);
    const p=store.row("SELECT status FROM pv_partidas WHERE id=?",s.partida_id);
    if(!["finalizada","cancelada"].includes(p&&p.status))fail("Antes de concluir, diga quem ganhou ou cancele e devolva.",409);
    store.run("UPDATE pv_situacoes SET status='concluida',concluida_por=?,concluida_em=CURRENT_TIMESTAMP WHERE id=?",String(adminId),s.id);
    store.audit("situacao.concluida",s.partida_id,String(adminId),"");
  });
}
const pendentes=()=>Number(store.row("SELECT COUNT(*) n FROM pv_situacoes WHERE status='aberta'").n);
function paraStaff(){
  const pv=require("./partida-valendo");
  return store.all("SELECT * FROM pv_situacoes WHERE status='aberta' ORDER BY id").map(s=>{
    const v=pv.ver(pv.partida(s.partida_id),null,{staff:true});
    const saques={},pun={};
    for(const j of v.lados.flatMap(l=>l.jogadores)){
      const w=store.row("SELECT amount_cents,paying_at FROM referral_withdrawals WHERE discord_id=? AND status='requested' ORDER BY id DESC LIMIT 1",j.id);
      if(w)saques[j.id]={valor:Number(w.amount_cents),saindo:Boolean(w.paying_at)};
      const b=banido(j.id),u=suspensao(j.id);
      if(b||u)pun[j.id]=b?"Banido":"Suspenso até "+quando(u.ate);
    }
    return {id:Number(s.id),motivo:s.motivo,abertaPor:s.aberta_por,criadaEm:s.criada_em,v,saques,pun};
  });
}
const punidos=(now=Date.now())=>store.all(`SELECT p.*,a.display_name,a.username FROM pv_punicoes p LEFT JOIN user_accounts a ON a.discord_id=p.discord_id
  WHERE p.tirada_em IS NULL AND (p.tipo='banido' OR p.ate>?) ORDER BY p.id DESC LIMIT 200`,now)
  .map(p=>({id:Number(p.id),nome:p.display_name||p.username||"Jogador",discordId:p.discord_id,motivo:p.motivo,texto:p.tipo==="banido"?"Banido da plataforma":"Suspenso até "+quando(p.ate)}));

module.exports={DIAS,PAUSADO,ticketUrl,daPartida,aberta,emSituacao,exigeSaqueLivre,suspensao,banido,exigePodeJogar,negar,decidir,punir,tirarPunicao,concluir,pendentes,paraStaff,punidos};
