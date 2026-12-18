"use strict";
/*
 * Prêmio pago pela carteira do site (dono, 2026-12-12 — reforma do painel, Fase 3).
 *  - A divisão sai do resultado FINAL (campeonato finalizado): 1º/2º/3º pela classificação oficial,
 *    MVP = quem mais matou. Dentro do time vale a divisão escolhida na sala (igual, capitão, avançada);
 *    time sem sala divide igual entre os jogadores com conta do Discord ligada.
 *  - Liberar pede a senha do Cofre (só quem pode abrir o Cofre) e acontece UMA vez por campeonato
 *    (índice único no banco). Cada jogador ganha a própria linha, rastreável.
 *  - Reverter também pede a senha e só passa se ninguém já gastou ou sacou o valor.
 *  - Prêmio é dinheiro da organização (não tem estorno de Pix/cartão): entra sacável, sem a carência.
 * Prêmio em texto sem valor em reais (ex.: "Skin") fica de fora e continua pago por fora.
 */
const store=require("./store");

function fail(message){const e=new Error(message);e.expose=true;throw e;}
const PLACES=[["1","1º lugar","prize_first"],["2","2º lugar","prize_second"],["3","3º lugar","prize_third"]];
const validId=id=>/^\d{16,22}$/.test(String(id||""));

/** Divide `cents` por pesos (base 10000); os centavos que sobram do arredondamento vão para o 1º da lista. */
function splitCents(cents,items){
  const totalBp=items.reduce((a,x)=>a+x.bp,0);
  if(!totalBp)return [];
  const out=items.map(x=>({...x,amount:Math.floor(cents*x.bp/totalBp)}));
  const rest=cents-out.reduce((a,x)=>a+x.amount,0);
  if(out.length)out[0].amount+=rest;
  return out.filter(x=>x.amount>0);
}

/** Quem do time recebe e com que peso (base 10000). Capitão primeiro. */
function teamShares(reg){
  const wallet=require("./wallet");
  const room=store.row("SELECT * FROM squad_rooms WHERE registration_id=? AND status!='cancelled' ORDER BY id DESC LIMIT 1",reg.id);
  if(room){
    const tits=store.all("SELECT discord_id FROM squad_members WHERE room_id=? AND reserve=0 ORDER BY slot",room.id).map(m=>String(m.discord_id)).filter(validId);
    const list=tits.map(id=>({discordId:id,bp:Math.round(wallet.sharePct(room,id,tits.length)*100)})).filter(x=>x.bp>0);
    list.sort((a,b)=>(b.discordId===String(room.captain_id))-(a.discordId===String(room.captain_id)));
    if(list.length)return {mode:room.prize_mode||"equal",list};
  }
  const ids=[...new Set(store.all("SELECT discord_id FROM players WHERE registration_id=? ORDER BY id",reg.id).map(p=>String(p.discord_id||"")).filter(validId))];
  if(!ids.length&&validId(reg.captain_discord_id))ids.push(String(reg.captain_discord_id));
  return {mode:"equal",list:ids.map(id=>({discordId:id,bp:Math.round(10000/ids.length)}))};
}

/**
 * Prévia do pagamento: {ready, reason, items:[{place,label,team,discordId,name,pct,amount}], skipped:[...], total}.
 * Não grava nada.
 */
function plan(tid){
  const wallet=require("./wallet");
  const t=store.tournament(Number(tid));
  if(!t)return {ready:false,reason:"Campeonato não encontrado.",items:[],skipped:[],total:0};
  if(t.status==="cancelled")return {ready:false,reason:"Campeonato cancelado.",items:[],skipped:[],total:0};
  if(!store.officialState(t.id).published)return {ready:false,reason:"A divisão aparece quando o campeonato for finalizado.",items:[],skipped:[],total:0};
  // Quedas: classifica\u00e7\u00e3o oficial por pontos. Mata-mata: campe\u00e3o e vice saem da chave (n\u00e3o h\u00e1 disputa de 3\u00ba).
  const isMM=(t.format||"quedas")==="mata-mata";
  let table;
  if(isMM){
    const b=require("./brackets").build(t.id),fin=b.rounds.length?b.rounds[b.rounds.length-1].matches[0]:null;
    const vice=b.champion&&fin?(fin.a&&fin.a.reg!==b.champion.reg?fin.a:fin.b):null;
    table=[b.champion?{registration_id:b.champion.reg}:null,vice?{registration_id:vice.reg}:null];
  }else table=store.standings(t.id).filter(s=>Number(s.rounds_played)>0);
  const nameOf=id=>{const p=store.row("SELECT game_name FROM players WHERE discord_id=? AND registration_id IN (SELECT id FROM registrations WHERE tournament_id=?) LIMIT 1",id,t.id);return p?p.game_name:"";};
  const items=[],skipped=[];
  PLACES.forEach(([key,label,col],i)=>{
    const text=String(t[col]||"").trim();
    if(!text||text==="-"||/^a definir$/i.test(text))return;
    if(isMM&&key==="3"){skipped.push({place:key,label,why:"Mata-mata n\u00e3o tem disputa de 3\u00ba lugar: pague por fora."});return;}
    const cents=wallet.prizeCents(text);
    const row=table[i];
    if(!cents){skipped.push({place:key,label,why:`"${text}" não é um valor em reais: pague por fora.`});return;}
    if(!row){skipped.push({place:key,label,why:isMM?"A chave ainda n\u00e3o tem este resultado (marque os vencedores at\u00e9 a final).":"Sem time nesta colocação."});return;}
    const reg=store.row("SELECT * FROM registrations WHERE id=?",row.registration_id);
    const sh=teamShares(reg);
    if(!sh.list.length){skipped.push({place:key,label,why:`${reg.team_name}: nenhum jogador com conta ligada.`});return;}
    for(const x of splitCents(cents,sh.list))
      items.push({place:key,label,team:reg.team_name,registrationId:reg.id,discordId:x.discordId,name:nameOf(x.discordId),bp:Math.round(x.amount*10000/cents)||1,amount:x.amount});
  });
  const mvpText=String(t.prize_mvp||"").trim();
  if(mvpText&&mvpText!=="-"&&!/^a definir$/i.test(mvpText)){
    const cents=wallet.prizeCents(mvpText);
    const top=require("./cup-center").build(t.id).summary.topKiller;
    if(!cents)skipped.push({place:"mvp",label:"MVP",why:`"${mvpText}" não é um valor em reais: pague por fora.`});
    else if(!top)skipped.push({place:"mvp",label:"MVP",why:"Sem kills registradas."});
    else if(!validId(top.discordId))skipped.push({place:"mvp",label:"MVP",why:`${top.name}: sem conta do Discord ligada.`});
    else items.push({place:"mvp",label:"MVP",team:top.team,registrationId:top.registrationId,discordId:String(top.discordId),name:top.name,bp:10000,amount:cents});
  }
  const total=items.reduce((a,x)=>a+x.amount,0);
  return {ready:items.length>0,reason:items.length?"":"Nenhum prêmio em reais para pagar pelo site.",items,skipped,total};
}

const active=tid=>store.row("SELECT * FROM prize_releases WHERE tournament_id=? AND reverted_at IS NULL",Number(tid))||null;
function status(tid){
  const r=active(tid);
  if(!r)return {released:false,release:null,payouts:[],history:store.all("SELECT * FROM prize_releases WHERE tournament_id=? ORDER BY id DESC",Number(tid))};
  return {released:true,release:r,payouts:store.all("SELECT * FROM prize_payouts WHERE release_id=? ORDER BY CASE place WHEN 'mvp' THEN 9 ELSE place END,id",r.id),history:[]};
}

/** Libera o pagamento: senha do Cofre, uma vez só. Devolve {total, count}. */
function release(tid,actor,password,{guildId}={}){
  const t=guildId?store.tournamentInGuild(Number(tid),guildId):store.tournament(Number(tid));
  if(!t)fail("Campeonato não encontrado.");
  require("./cofre").verify(String(actor),password);
  return store.tx(()=>{
    if(active(t.id))fail("O prêmio deste campeonato já foi pago.");
    const p=plan(t.id);
    if(!p.ready)fail(p.reason);
    const rel=Number(store.run("INSERT INTO prize_releases(tournament_id,total_cents,released_by) VALUES(?,?,?)",t.id,p.total,String(actor)).lastInsertRowid);
    for(const x of p.items)
      store.run("INSERT INTO prize_payouts(release_id,tournament_id,discord_id,place,registration_id,share_bp,amount_cents) VALUES(?,?,?,?,?,?,?)",
        rel,t.id,x.discordId,x.place,x.registrationId||null,Math.min(10000,Math.max(1,x.bp)),x.amount);
    store.audit("premio.liberado",t.id,actor,JSON.stringify({release:rel,total:p.total,jogadores:p.items.length}));
    return {total:p.total,count:p.items.length};
  });
}

/** Reverte (senha do Cofre). Recusa se algum jogador já gastou ou sacou o prêmio. */
function revert(tid,actor,password,reason,{guildId}={}){
  const t=guildId?store.tournamentInGuild(Number(tid),guildId):store.tournament(Number(tid));
  if(!t)fail("Campeonato não encontrado.");
  const why=String(reason||"").trim().slice(0,200);
  if(why.length<5)fail("Escreva o motivo da reversão.");
  require("./cofre").verify(String(actor),password);
  const referrals=require("./referrals");
  return store.tx(()=>{
    const r=active(t.id);
    if(!r)fail("Não há pagamento ativo para reverter.");
    const pays=store.all("SELECT discord_id,SUM(amount_cents) v FROM prize_payouts WHERE release_id=? AND reverted_at IS NULL GROUP BY discord_id",r.id);
    const short=pays.filter(p=>referrals.balance(p.discord_id).available<Number(p.v));
    if(short.length)fail(`Não dá para reverter: ${short.length} jogador(es) já usaram ou pediram saque do prêmio. Resolva com eles por fora.`);
    store.run("UPDATE prize_payouts SET reverted_at=CURRENT_TIMESTAMP WHERE release_id=?",r.id);
    store.run("UPDATE prize_releases SET reverted_at=CURRENT_TIMESTAMP,reverted_by=?,revert_reason=? WHERE id=?",String(actor),why,r.id);
    store.audit("premio.revertido",t.id,actor,JSON.stringify({release:r.id,motivo:why}));
    return {total:r.total_cents};
  });
}

/** Total de prêmios na carteira da pessoa (sem os revertidos). */
const totalFor=discordId=>Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM prize_payouts WHERE discord_id=? AND reverted_at IS NULL",String(discordId)).v);
const paidFor=(discordId,tid)=>Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM prize_payouts WHERE discord_id=? AND tournament_id=? AND reverted_at IS NULL",String(discordId),Number(tid)).v);

module.exports={plan,status,release,revert,totalFor,paidFor,splitCents,teamShares};
