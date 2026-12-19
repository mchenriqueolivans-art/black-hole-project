"use strict";
/*
 * Guildas: times, sublíderes, taxa da guilda e plano mensal (dono, 2026-12-05).
 *
 *  - Cada guilda tem até 12 integrantes (community.guildMemberLimit).
 *  - O líder escolhe até 2 sublíderes. Líder e sublíderes montam os times.
 *  - O tamanho do time vem do jogo da guilda (FORMATS): titulares + reservas.
 *    Cada jogador fica em UM time da guilda (titular ou reserva).
 *  - Taxa da guilda: de 0% a 30% do prêmio que os times da guilda ganham. Só o líder
 *    define e divide a taxa entre integrantes; a soma da divisão fecha na taxa.
 *  - Plano mensal: só dois (dono, 2026-12-05, 15:54): Livre e Pro. O Pro libera os campeonatos
 *    exclusivos (tournaments.exclusive_tier='pro'). 'elite' ficou no banco só por compatibilidade
 *    e é lido como Pro.
 *    Assinatura de verdade ainda não existe: no teste local (pagamento simulado) o botão
 *    "Assinar (teste)" liga o plano por 30 dias. Fora do teste, assinar fica bloqueado.
 */
const store=require("./store");
const community=require("./community");
const {config}=require("./config");
const {findGame}=require("./games");

const FORMATS=Object.freeze({
  "free-fire":{starters:4,reserves:2},
  valorant:{starters:5,reserves:2},
  superhero:{starters:4,reserves:1},
  "capa-hero":{starters:4,reserves:1},
  "el-rush":{starters:4,reserves:1},
  fortnite:{starters:4,reserves:1},
  "fate-trigger":{starters:4,reserves:1},
  "gta-vi":{starters:4,reserves:1}
});
const DEFAULT_FORMAT=Object.freeze({starters:4,reserves:1});
const FEE_MAX=30,MAX_VICES=2,MAX_SPLIT=4;
const PLANS=Object.freeze([
  {id:"livre",name:"Livre",rank:0},
  {id:"pro",name:"Pro",rank:1}
]);
// Sem protótipo (auditoria, 2026-12-06): "constructor", "__proto__" e "toString" não são plano.
const planById=Object.freeze(Object.assign(Object.create(null),Object.fromEntries(PLANS.map(p=>[p.id,p]))));
// Planos antigos (Elite) e campeonatos marcados 'elite' contam como Pro.
const normalTier=t=>t==="elite"?"pro":String(t||"");

function fail(message,status=400){const e=new Error(message);e.statusCode=status;throw e;}
const id=v=>String(v==null?"":v).trim();

function format(gameId){return FORMATS[gameId]||DEFAULT_FORMAT;}
function formatLabel(gameId){const f=format(gameId);return `${f.starters} titulares + ${f.reserves} ${f.reserves===1?"reserva":"reservas"}`;}

function requireGuild(guildId){const g=community.guild(guildId);if(!g)fail("Guilda inexistente.",404);return g;}
const isOwner=(g,userId)=>Boolean(g&&userId&&g.owner_discord_id===String(userId));
const isVice=(guildId,userId)=>Boolean(store.row("SELECT 1 x FROM guild_vices v JOIN esports_guild_members m ON m.guild_id=v.guild_id AND m.discord_id=v.discord_id WHERE v.guild_id=? AND v.discord_id=?",Number(guildId),String(userId)));
function canManage(guildOrId,userId){
  const g=typeof guildOrId==="object"?guildOrId:community.guild(guildOrId);
  return Boolean(g&&userId&&(isOwner(g,userId)||isVice(g.id,userId)));
}
function requireOwner(guildId,userId){const g=requireGuild(guildId);if(!isOwner(g,userId))fail("Só o líder pode fazer isso.",403);return g;}
function requireManager(guildId,userId){const g=requireGuild(guildId);if(!canManage(g,userId))fail("Só o líder e os sublíderes montam os times.",403);return g;}

// ---- sublíderes -----------------------------------------------------------------
function vices(guildId){
  return store.all(`SELECT v.discord_id FROM guild_vices v JOIN esports_guild_members m ON m.guild_id=v.guild_id AND m.discord_id=v.discord_id
    WHERE v.guild_id=? ORDER BY v.created_at`,Number(guildId)).map(r=>r.discord_id);
}
function setVice(guildId,ownerId,targetId,on){
  const g=requireOwner(guildId,ownerId);
  targetId=id(targetId);
  if(targetId===g.owner_discord_id)fail("O líder já manda na guilda.");
  if(!community.member(g.id,targetId))fail("Jogador não é integrante desta guilda.");
  if(on){
    const current=vices(g.id);
    if(!current.includes(targetId)&&current.length>=MAX_VICES)fail(`A guilda já tem ${MAX_VICES} sublíderes. Tire um antes de escolher outro.`);
    store.run("INSERT OR IGNORE INTO guild_vices(guild_id,discord_id) VALUES(?,?)",g.id,targetId);
  }else store.run("DELETE FROM guild_vices WHERE guild_id=? AND discord_id=?",g.id,targetId);
  store.audit("guild.vice."+(on?"add":"remove"),g.id,String(ownerId),targetId);
  return vices(g.id);
}

// ---- times ---------------------------------------------------------------------
/** Jogos em que a guilda pode montar time (os jogos ativos; o principal primeiro). */
function teamGames(g){const list=community.guildGames(g.id);return [g.game_id,...list.filter(x=>x!==g.game_id)].filter((x,i,a)=>x&&a.indexOf(x)===i);}
function teams(guildId,gameId=null){
  const g=community.guild(guildId);if(!g)return [];
  const list=store.all("SELECT id,name,captain_id,created_at,COALESCE(game_id,?) game_id FROM guild_teams WHERE guild_id=? ORDER BY id",g.game_id,g.id)
    .filter(t=>!gameId||t.game_id===gameId);
  return list.map(t=>{
    const f=format(t.game_id);
    const people=store.all(`SELECT tm.discord_id,tm.slot,tm.position,a.display_name,a.username,a.avatar_hash
      FROM guild_team_members tm
      JOIN esports_guild_members m ON m.guild_id=tm.guild_id AND m.discord_id=tm.discord_id
      JOIN user_accounts a ON a.discord_id=tm.discord_id
      WHERE tm.team_id=? ORDER BY tm.slot DESC,tm.position,a.display_name`,t.id);
    const starters=people.filter(p=>p.slot==="starter"),reserves=people.filter(p=>p.slot==="reserve");
    const missing=[];
    if(starters.length<f.starters)missing.push(`${f.starters-starters.length} ${f.starters-starters.length===1?"titular":"titulares"}`);
    if(reserves.length<1)missing.push("1 reserva");
    return {...t,game_name:findGame(t.game_id,{includeLegacy:true})?.name||t.game_id,starters,reserves,format:f,complete:missing.length===0,missing};
  });
}
function teamOf(guildId,userId){
  return store.row("SELECT t.id,t.name,tm.slot FROM guild_team_members tm JOIN guild_teams t ON t.id=tm.team_id WHERE tm.guild_id=? AND tm.discord_id=?",Number(guildId),String(userId))||null;
}
function cleanTeamName(value){
  const name=String(value==null?"":value).replace(/[\u0000-\u001f\u007f<>]+/g," ").replace(/\s+/g," ").trim();
  if(name.length<2||name.length>24)fail("Nome do time: de 2 a 24 caracteres.");
  return name;
}
function idList(value){
  const list=(Array.isArray(value)?value:String(value||"").split(",")).map(id).filter(Boolean);
  return [...new Set(list)];
}
/**
 * Cria (sem teamId) ou atualiza um time. starters/reserves: listas de discord_id.
 * O time pode ficar incompleto (aparece "falta X"); só não passa do formato do jogo.
 */
function saveTeam(guildId,userId,{teamId=null,name,captainId,starters=[],reserves=[],gameId=null}={}){
  return store.tx(()=>{
    const g=requireManager(guildId,userId);
    const game=String(gameId||g.game_id);
    if(!teamGames(g).includes(game))fail("Escolha um dos jogos da guilda.");
    const f=format(game);
    const title=cleanTeamName(name);
    const s=idList(starters),r=idList(reserves);
    if(!s.length)fail("Escolha pelo menos um titular.");
    const gname=findGame(game,{includeLegacy:true})?.name||"jogo";
    if(s.length>f.starters)fail(`No ${gname} o time tem ${f.starters} titulares.`);
    if(r.length>f.reserves)fail(`No ${gname} o time tem até ${f.reserves} ${f.reserves===1?"reserva":"reservas"}.`);
    if(s.some(x=>r.includes(x)))fail("O mesmo jogador não pode ser titular e reserva.");
    for(const p of [...s,...r]){
      if(!community.member(g.id,p))fail("Só integrantes da guilda entram nos times.");
      // Jogador entra no time de um jogo que ele representa pela guilda (o líder escolhe em Organizar jogos).
      if(p!==g.owner_discord_id&&!community.memberGames(g.id,p).includes(game)){
        const who=store.row("SELECT display_name FROM user_accounts WHERE discord_id=?",p);
        fail(`${who?who.display_name:"Um jogador"} não joga ${gname} por esta guilda.`);
      }
    }
    const captain=id(captainId)||s[0];
    if(!s.includes(captain))fail("O capitão precisa ser um dos titulares.");
    let tid=null;
    if(teamId){
      const old=store.row("SELECT id FROM guild_teams WHERE id=? AND guild_id=?",Number(teamId),g.id);
      if(!old)fail("Time inexistente.",404);
      tid=old.id;
    }
    const clash=store.row("SELECT id FROM guild_teams WHERE guild_id=? AND name=? COLLATE NOCASE AND id<>?",g.id,title,tid||0);
    if(clash)fail("A guilda já tem um time com esse nome.");
    for(const p of [...s,...r]){
      const other=store.row("SELECT t.name FROM guild_team_members tm JOIN guild_teams t ON t.id=tm.team_id WHERE tm.guild_id=? AND tm.discord_id=? AND COALESCE(tm.game_id,t.game_id)=? AND tm.team_id<>?",g.id,p,game,tid||0);
      if(other){
        const who=store.row("SELECT display_name FROM user_accounts WHERE discord_id=?",p);
        fail(`${who?who.display_name:"Um jogador"} já está no time ${other.name}. Cada jogador fica em um time por jogo da guilda.`);
      }
    }
    if(tid){
      store.run("UPDATE guild_teams SET name=?,captain_id=?,game_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",title,captain,game,tid);
      store.run("DELETE FROM guild_team_members WHERE team_id=?",tid);
    }else{
      tid=Number(store.run("INSERT INTO guild_teams(guild_id,name,captain_id,created_by,game_id) VALUES(?,?,?,?,?)",g.id,title,captain,String(userId),game).lastInsertRowid);
    }
    s.forEach((p,i)=>store.run("INSERT INTO guild_team_members(team_id,guild_id,discord_id,slot,position,game_id) VALUES(?,?,?,'starter',?,?)",tid,g.id,p,i,game));
    r.forEach((p,i)=>store.run("INSERT INTO guild_team_members(team_id,guild_id,discord_id,slot,position,game_id) VALUES(?,?,?,'reserve',?,?)",tid,g.id,p,i,game));
    store.audit(teamId?"guild.team.edit":"guild.team.create",g.id,String(userId),title);
    return teams(g.id).find(t=>t.id===tid);
  });
}
function deleteTeam(guildId,userId,teamId){
  const g=requireManager(guildId,userId);
  const t=store.row("SELECT id,name FROM guild_teams WHERE id=? AND guild_id=?",Number(teamId),g.id);
  if(!t)fail("Time inexistente.",404);
  store.tx(()=>{store.run("DELETE FROM guild_team_members WHERE team_id=?",t.id);store.run("DELETE FROM guild_teams WHERE id=?",t.id);});
  store.audit("guild.team.delete",g.id,String(userId),t.name);
}
/** Quem sai ou é removido da guilda sai também do time e da divisão da taxa. */
function forgetMember(guildId,userId){
  store.run("DELETE FROM guild_team_members WHERE guild_id=? AND discord_id=?",Number(guildId),String(userId));
  store.run("DELETE FROM guild_vices WHERE guild_id=? AND discord_id=?",Number(guildId),String(userId));
  const split=store.row("SELECT pct FROM guild_fee_split WHERE guild_id=? AND discord_id=?",Number(guildId),String(userId));
  if(split){
    // A parte dele volta para o líder, para a soma continuar fechando na taxa.
    const g=community.guild(guildId);
    store.run("DELETE FROM guild_fee_split WHERE guild_id=? AND discord_id=?",Number(guildId),String(userId));
    if(g)store.run(`INSERT INTO guild_fee_split(guild_id,discord_id,pct) VALUES(?,?,?)
      ON CONFLICT(guild_id,discord_id) DO UPDATE SET pct=MIN(30,pct+excluded.pct)`,g.id,g.owner_discord_id,split.pct);
  }
}

// ---- taxa da guilda --------------------------------------------------------------
function fee(guildId){
  const g=community.guild(guildId);
  const row=store.row("SELECT fee_pct,updated_at FROM guild_fees WHERE guild_id=?",Number(guildId));
  const pct=row?Number(row.fee_pct):0;
  let split=store.all(`SELECT s.discord_id,s.pct,a.display_name FROM guild_fee_split s
    JOIN esports_guild_members m ON m.guild_id=s.guild_id AND m.discord_id=s.discord_id
    JOIN user_accounts a ON a.discord_id=s.discord_id WHERE s.guild_id=? ORDER BY s.pct DESC,a.display_name`,Number(guildId));
  if(pct>0&&!split.length&&g){
    const owner=store.row("SELECT display_name FROM user_accounts WHERE discord_id=?",g.owner_discord_id);
    split=[{discord_id:g.owner_discord_id,pct,display_name:owner?owner.display_name:"Líder"}];
  }
  return {pct,split,updated_at:row?row.updated_at:null,max:FEE_MAX};
}
/** split: [{id,pct}] (inteiros). Sem divisão, a taxa toda vai para o líder. */
function setFee(guildId,ownerId,pctValue,split=[]){
  return store.tx(()=>{
    const g=requireOwner(guildId,ownerId);
    const pct=Number(pctValue);
    if(!Number.isInteger(pct)||pct<0||pct>FEE_MAX)fail(`A taxa vai de 0% a ${FEE_MAX}%.`);
    const parts=[];
    for(const item of Array.isArray(split)?split:[]){
      const who=id(item&&item.id),p=Number(item&&item.pct);
      if(!who&&!p)continue;
      if(!who||!Number.isInteger(p)||p<1)fail("Cada pessoa da divisão precisa de uma porcentagem inteira, a partir de 1%.");
      if(!community.member(g.id,who))fail("Só integrantes da guilda recebem a taxa.");
      if(parts.some(x=>x.id===who))fail("A mesma pessoa aparece duas vezes na divisão.");
      parts.push({id:who,pct:p});
    }
    if(parts.length>MAX_SPLIT)fail(`Divida a taxa entre no máximo ${MAX_SPLIT} pessoas.`);
    const sum=parts.reduce((a,x)=>a+x.pct,0);
    if(pct>0&&parts.length&&sum!==pct)fail(`A divisão soma ${sum}%, mas a taxa é ${pct}%. Ajuste para fechar em ${pct}%.`);
    if(pct===0&&parts.length)fail("Com taxa 0%, não há o que dividir.");
    store.run(`INSERT INTO guild_fees(guild_id,fee_pct,updated_by,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(guild_id) DO UPDATE SET fee_pct=excluded.fee_pct,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,g.id,pct,String(ownerId));
    store.run("DELETE FROM guild_fee_split WHERE guild_id=?",g.id);
    const final=pct>0?(parts.length?parts:[{id:g.owner_discord_id,pct}]):[];
    for(const x of final)store.run("INSERT INTO guild_fee_split(guild_id,discord_id,pct) VALUES(?,?,?)",g.id,x.id,x.pct);
    store.audit("guild.fee.set",g.id,String(ownerId),pct+"%");
    return fee(g.id);
  });
}
/** Simulação do prêmio: taxa (por pessoa) e a parte de cada titular, em centavos. */
function simulate(guildId,prizeCents,starters){
  const f=fee(guildId),total=Math.max(0,Math.round(Number(prizeCents)||0));
  const feeCents=Math.floor(total*f.pct/100);
  const players=total-feeCents,n=Math.max(1,Number(starters)||1);
  return {total,feeCents,players,each:Math.floor(players/n),split:f.split.map(s=>({...s,cents:Math.floor(total*s.pct/100)}))};
}

// ---- plano mensal --------------------------------------------------------------------
function plan(guildId){
  const row=store.row("SELECT plan,renews_at,simulated FROM guild_plans WHERE guild_id=?",Number(guildId));
  if(!row)return {...planById.livre,renews_at:null,simulated:false,active:true};
  const expired=row.plan!=="livre"&&row.renews_at&&new Date(row.renews_at).getTime()<Date.now();
  const p=expired?planById.livre:planById[normalTier(row.plan)]||planById.livre;
  return {...p,renews_at:expired?null:row.renews_at,simulated:Boolean(row.simulated),active:true};
}
/*
 * Plano Pro pago (dono, 15 Dez 2026): o líder paga com o saldo da carteira (ou Pix, que cai na carteira e paga
 * sozinho). Cada pagamento soma 30 dias a partir do vencimento atual. Benefícios: campeonatos exclusivos,
 * selo Pro na guilda, o dobro de vagas e o selo de verificado no perfil do líder enquanto estiver em dia.
 * Preço em GUILD_PRO_PRICE_CENTS (R$ 1 a R$ 1.000); padrão R$ 29,90.
 */
const PRO_DAYS=30;
function proPriceCents(){
  const n=Number(String(process.env.GUILD_PRO_PRICE_CENTS??"").trim());
  return Number.isInteger(n)&&n>=100&&n<=100000?n:2990;
}
function payPro(guildId,ownerId,{depositId=null}={}){
  const referrals=require("./referrals");
  return store.tx(()=>{
    const g=requireOwner(guildId,ownerId);
    const price=proPriceCents();
    const bal=referrals.balance(String(ownerId));
    if(bal.available<price)fail(`Saldo insuficiente: o Pro custa ${referrals.money(price)} por mês. Pague com Pix ou deposite pela carteira.`);
    const cur=store.row("SELECT plan,renews_at FROM guild_plans WHERE guild_id=?",g.id);
    const curEnd=cur&&normalTier(cur.plan)==="pro"&&cur.renews_at?new Date(cur.renews_at).getTime():0;
    const from=Math.max(Date.now(),Number.isFinite(curEnd)?curEnd:0);
    const renews=new Date(from+PRO_DAYS*864e5).toISOString();
    const pid=Number(store.run("INSERT INTO guild_plan_payments(guild_id,discord_id,plan,amount_cents,days,deposit_id) VALUES(?,?,'pro',?,?,?)",g.id,String(ownerId),price,PRO_DAYS,depositId?Number(depositId):null).lastInsertRowid);
    store.run(`INSERT INTO guild_plans(guild_id,plan,renews_at,simulated,updated_by,updated_at) VALUES(?,'pro',?,0,?,CURRENT_TIMESTAMP)
      ON CONFLICT(guild_id) DO UPDATE SET plan='pro',renews_at=excluded.renews_at,simulated=0,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,g.id,renews,String(ownerId));
    store.audit("guild.plan.paid",g.id,String(ownerId),JSON.stringify({payment:pid,amount_cents:price,renews_at:renews,deposit:depositId||null}));
    return {payment:pid,amount:price,renews_at:renews,plan:plan(g.id)};
  });
}
/** Pagamentos do Pro de quem ficou sem saldo por estorno de Pix: voltam e tiram os dias. */
function reverseProForChargeback(dep,enough){
  const out=[];
  const rows=store.all("SELECT * FROM guild_plan_payments WHERE discord_id=? AND status='approved' AND created_at>=COALESCE(?,created_at) ORDER BY id DESC",String(dep.discord_id),dep.approved_at||null);
  for(const r of rows){
    if(enough())break;
    store.run("UPDATE guild_plan_payments SET status='reversed',reversed_at=CURRENT_TIMESTAMP WHERE id=? AND status='approved'",r.id);
    const cur=store.row("SELECT renews_at FROM guild_plans WHERE guild_id=?",r.guild_id);
    if(cur&&cur.renews_at){
      const end=new Date(new Date(cur.renews_at).getTime()-Number(r.days)*864e5);
      store.run("UPDATE guild_plans SET renews_at=?,updated_at=CURRENT_TIMESTAMP WHERE guild_id=?",end.toISOString(),r.guild_id);
    }
    store.audit("guild.plan.reversed",r.guild_id,r.discord_id,JSON.stringify({payment:r.id,deposit:dep.id}));
    out.push(r.id);
  }
  return out;
}
function proSpentCents(discordId){return Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM guild_plan_payments WHERE discord_id=? AND status='approved'",String(discordId)).v);}
/** Líder de guilda com o Pro pago em dia: ganha o selo de verificado no perfil. */
function proLeader(discordId){
  if(!discordId)return false;
  return Boolean(store.row(`SELECT 1 x FROM guild_plans p JOIN esports_guilds g ON g.id=p.guild_id
    WHERE g.owner_discord_id=? AND p.plan IN ('pro','elite') AND p.simulated=0 AND p.renews_at>? LIMIT 1`,String(discordId),new Date().toISOString()));
}
function canSubscribe(){return Boolean(config.simulatedPayments);}
function subscribe(guildId,ownerId,planId){
  const g=requireOwner(guildId,ownerId);
  const p=planById[String(planId||"")];
  if(!p)fail("Plano inválido.");
  // Livre: não corta o Pro já pago (os dias pagos continuam até vencer).
  if(p.id==="livre"&&store.row("SELECT 1 x FROM guild_plans WHERE guild_id=? AND plan IN ('pro','elite') AND simulated=0 AND renews_at>?",g.id,new Date().toISOString()))
    fail("O Pro já pago vale até o vencimento e não renova sozinho. Nada a cancelar.");
  if(p.id!=="livre"&&!canSubscribe())fail("A assinatura abre quando o pagamento for ligado. Nenhuma cobrança foi feita.");
  const renews=p.id==="livre"?null:new Date(Date.now()+30*864e5).toISOString();
  store.run(`INSERT INTO guild_plans(guild_id,plan,renews_at,simulated,updated_by,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(guild_id) DO UPDATE SET plan=excluded.plan,renews_at=excluded.renews_at,simulated=excluded.simulated,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`,
    g.id,p.id,renews,p.id==="livre"?0:1,String(ownerId));
  store.audit("guild.plan.set",g.id,String(ownerId),p.id);
  return plan(g.id);
}
function planRank(guildId){return plan(guildId).rank;}

// ---- campeonatos exclusivos ------------------------------------------------------------
function tierName(tier){tier=normalTier(tier);return planById[tier]?planById[tier].name:"";}
/** Guildas do jogador neste jogo que têm plano suficiente para o campeonato. */
function qualifyingGuilds(userId,t){
  const tier=normalTier(t&&t.exclusive_tier);
  if(!tier)return [];
  const need=planById[tier]?planById[tier].rank:99;
  return community.guildsForGame(String(userId),t.game_id).filter(g=>planRank(g.id)>=need);
}
/** Barra a sala de quem não tem guilda com o plano do campeonato exclusivo. */
function exclusiveGate(userId,t){
  const tier=normalTier(t&&t.exclusive_tier);
  if(!tier)return null;
  const ok=qualifyingGuilds(userId,t);
  if(!ok.length)fail("Campeonato exclusivo para guildas com plano Pro. Peça ao líder da sua guilda para assinar.",403);
  return ok[0];
}

// ---- histórico e conquistas (dono, 2026-12-05: layout "Escalação + histórico embaixo") ----
/** Campeonatos da guilda com o time que jogou e a posição. Usa o histórico oficial da guilda
 *  (community.guildChampionships) e completa o nome do time pela inscrição ou pelo arquivo. */
function history(guildId){
  const g=community.guild(guildId);if(!g)return [];
  const archives=new Map(store.archivesForGuild(g.id).map(a=>[Number(a.tournament_id),a]));
  return community.guildChampionships(g.id).map(t=>{
    const a=archives.get(Number(t.id));
    let team=a&&a.team_name?a.team_name:"";
    if(!team){const r=store.row("SELECT team_name FROM registrations WHERE tournament_id=? AND esports_guild_id=? AND status='confirmed' ORDER BY id LIMIT 1",Number(t.id),g.id);team=r?r.team_name:"";}
    const rounds=a?Number(a.rounds)||0:0;
    return {...t,team,rounds,mvp:a?String(a.mvp_name||""):""};
  });
}
const sameTeam=(x,y)=>String(x||"").trim().toLowerCase()===String(y||"").trim().toLowerCase();
/** Títulos e pódios: da guilda inteira ou de um time (pelo nome com que o time jogou). */
function record(list,teamName=null){
  const rows=teamName?list.filter(t=>sameTeam(t.team,teamName)):list;
  const done=rows.filter(t=>t.placement);
  return {played:rows.length,titles:done.filter(t=>t.placement===1).length,podiums:done.filter(t=>t.placement<=3).length,
    best:done.length?Math.min(...done.map(t=>t.placement)):null};
}
/** Conquistas reais (sem número inventado): troféus de 1º, 2º e 3º e selos tirados do histórico. */
function achievements(guildId,list=history(guildId)){
  const trophies=list.filter(t=>t.placement&&t.placement<=3).sort((x,y)=>x.placement-y.placement||String(y.starts_at).localeCompare(String(x.starts_at)));
  const r=record(list),badges=[];
  const firstTitle=list.filter(t=>t.placement===1).sort((x,y)=>String(x.starts_at).localeCompare(String(y.starts_at)))[0];
  if(firstTitle)badges.push({icon:"⚑",title:"Primeiro título",text:firstTitle.title});
  if(r.played)badges.push({icon:"◆",title:`${r.played} ${r.played===1?"campeonato":"campeonatos"}`,text:"disputados pela guilda"});
  if(r.podiums)badges.push({icon:"★",title:`${r.podiums} ${r.podiums===1?"pódio":"pódios"}`,text:r.best?`Melhor posição: ${r.best}º`:""});
  const teamsCount=store.row("SELECT COUNT(*) n FROM guild_teams WHERE guild_id=?",Number(guildId)).n;
  if(teamsCount)badges.push({icon:"✓",title:`${teamsCount} ${teamsCount===1?"time montado":"times montados"}`,text:"dentro da guilda"});
  return {trophies,badges,record:r};
}
/** Campeonatos exclusivos (Pro) abertos no jogo da guilda. */
function openExclusives(gameId,limit=3){
  return store.all(`SELECT t.id,t.title,t.starts_at,t.capacity,(SELECT COUNT(*) FROM registrations r WHERE r.tournament_id=t.id AND r.status IN ('pending','confirmed')) taken
    FROM tournaments t WHERE t.game_id=? AND t.exclusive_tier<>'' AND t.status='open' ORDER BY t.starts_at LIMIT ?`,String(gameId),limit);
}

module.exports={teamGames,payPro,proPriceCents,proLeader,proSpentCents,reverseProForChargeback,PRO_DAYS,history,record,achievements,openExclusives,FORMATS,FEE_MAX,MAX_VICES,PLANS,format,formatLabel,canManage,isVice,vices,setVice,teams,teamOf,saveTeam,deleteTeam,forgetMember,
  fee,setFee,simulate,plan,canSubscribe,subscribe,tierName,qualifyingGuilds,exclusiveGate};
