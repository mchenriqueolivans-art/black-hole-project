"use strict";
/*
 * Hidra Controle (dono, 16 Dez 2026): painel do anti-cheat para o responsável pelo campeonato, aberto na 4ª aba
 * do launcher (/hidra/controle). Sem o login de 30 min do /admin: vale a sessão normal do site (14 dias).
 *
 * Quem entra:
 *  - quem tem o cargo do Discord HIDRA_CONTROLE_ROLE_ID (padrão 1578908108766322848) e a organização (ADMIN_IDS):
 *    vê todos os campeonatos;
 *  - quem tem a assinatura "hidra-controle-7-dias" paga e em dia: vê só os campeonatos que ele criou.
 *
 * O que dá para fazer (sempre só no campeonato escolhido):
 *  - acompanhar ao vivo (PCs conectados, alertas, sem sinal) e a lista de jogadores com o código de cada um;
 *  - liberação manual dos códigos: ligada, cada jogador só pega o código na sala depois de liberado;
 *  - banir do campeonato: o jogador não pega mais código NESTE campeonato. O banimento geral do Hidra (todos os
 *    campeonatos, PC e conta) continua só no /admin/hidra, com a organização.
 */
const store=require("./store");
const {config}=require("./config");
const hidra=require("./hidra-ac");

const SLUG="hidra-controle-7-dias";
const DAYS=7;
const SLUG_VIDA="hidra-controle-vitalicio",VIDA=Date.parse("2999-12-31T00:00:00Z");
const DAY=86400000;
const ID=/^\d{16,22}$/;
const cargo=()=>String(process.env.HIDRA_CONTROLE_ROLE_ID??"1578908108766322848").trim();

class PainelError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(msg,status=400)=>{throw new PainelError(status,msg);};

// ---- acesso ---------------------------------------------------------------------------------------
const cache=new Map(); // discordId -> {ok, ate}
const CACHE_MS=60*1000;
let testeCargo=null;
async function temCargo(discordId){
  const id=String(discordId||"");
  if(!ID.test(id))return false;
  if(testeCargo)return Boolean(await testeCargo(id));
  if(config.adminIds.has(id))return true;
  const role=cargo();
  if(!role)return false;
  const salvo=cache.get(id);
  if(salvo&&salvo.ate>Date.now())return salvo.ok;
  let ok=false;
  try{
    const {client}=require("./discord");
    if(!client.isReady())return false;
    const guild=await client.guilds.fetch(config.guildId);
    if(guild.ownerId===id)ok=true;
    else{
      const membro=await guild.members.fetch({user:id,force:true}).catch(()=>null);
      ok=Boolean(membro?.roles.cache.has(role));
    }
  }catch(e){console.warn("[Hidra Controle] conferir cargo:",e.message);return false;}
  const agora=Date.now();
  cache.set(id,{ok,ate:agora+CACHE_MS});
  for(const [k,v] of cache)if(v.ate<=agora)cache.delete(k);
  return ok;
}

const paidMs=v=>{const t=Date.parse(String(v||"").replace(" ","T")+(/Z$|[+-]\d\d:?\d\d$/.test(String(v||""))?"":"Z"));return Number.isFinite(t)?t:0;};
/** Até quando a assinatura vale (ms; 0 = sem assinatura). Cada pagamento soma 7 dias (semanal), encadeados. */
function assinaturaAte(discordId){
  const rows=store.all(`SELECT o.paid_at FROM orders o JOIN products p ON p.id=o.product_id
      WHERE o.discord_id=? AND p.slug=? AND o.status='paid' AND o.paid_at IS NOT NULL ORDER BY o.paid_at`,String(discordId),SLUG);
  let end=0;
  for(const r of rows){const t=paidMs(r.paid_at);if(t)end=Math.max(end,t)+DAYS*DAY;}
  // Vital\u00edcio (dono, 16 Dez 2026): uma compra paga libera para sempre.
  if(store.row(`SELECT 1 x FROM orders o JOIN products p ON p.id=o.product_id WHERE o.discord_id=? AND p.slug=? AND o.status='paid'`,String(discordId),SLUG_VIDA))return VIDA;
  return end;
}
/** {ok, staff, ate}: staff = cargo/organização (todos os campeonatos); senão a assinatura em dia (só os dele). */
async function acesso(discordId,now=Date.now()){
  const id=String(discordId||"");
  if(!ID.test(id))return {ok:false,staff:false,ate:0};
  if(hidra.activeBan({discordId:id}))return {ok:false,staff:false,ate:0,banido:true};
  const staff=await temCargo(id);
  const ate=assinaturaAte(id);
  return {ok:staff||ate>now,staff,ate};
}

// ---- campeonatos ----------------------------------------------------------------------------------
const COLS="id,title,status,starts_at,game_id,owner_id,hidra_liberacao_manual,require_hidra";
function campeonatos(acc,discordId){
  if(!acc?.ok)return [];
  return acc.staff
    ?store.all(`SELECT ${COLS} FROM tournaments WHERE status!='cancelled' ORDER BY id DESC LIMIT 40`)
    :store.all(`SELECT ${COLS} FROM tournaments WHERE status!='cancelled' AND owner_id=? ORDER BY id DESC LIMIT 40`,String(discordId));
}
/** O campeonato, se esta pessoa pode vê-lo; senão erro 403/404 (nunca mostra campeonato de outro dono). */
function campeonato(acc,discordId,tournamentId){
  const t=store.row(`SELECT ${COLS} FROM tournaments WHERE id=?`,Number(tournamentId));
  if(!t||t.status==="cancelled")fail("Campeonato não encontrado.",404);
  if(!acc?.ok||(!acc.staff&&String(t.owner_id)!==String(discordId)))fail("Este campeonato não é seu.",403);
  return t;
}

// ---- jogadores ------------------------------------------------------------------------------------
/** Contas do campeonato: inscritos (capitão, jogadores, guilda) + quem está nas salas dos times. */
function contas(tournamentId){
  const ids=new Set(hidra.participants(tournamentId));
  for(const m of store.all(`SELECT m.discord_id FROM squad_members m JOIN squad_rooms r ON r.id=m.room_id
      WHERE r.tournament_id=? AND r.status!='cancelled'`,Number(tournamentId)))if(ID.test(String(m.discord_id)))ids.add(String(m.discord_id));
  return ids;
}
function banCampeonato(tournamentId,discordId){
  return store.row("SELECT * FROM hidra_controle_bans WHERE tournament_id=? AND discord_id=? AND lifted_at IS NULL ORDER BY id DESC LIMIT 1",
    Number(tournamentId),String(discordId))||null;
}
function liberado(tournamentId,discordId){
  return Boolean(store.row("SELECT 1 x FROM hidra_controle_liberados WHERE tournament_id=? AND discord_id=?",Number(tournamentId),String(discordId)));
}
/** Lista do painel: um item por jogador, com time, código, PC e alertas. */
function jogadores(tournamentId,now=Date.now()){
  const t=store.row("SELECT id,hidra_liberacao_manual FROM tournaments WHERE id=?",Number(tournamentId));
  if(!t)return [];
  const ids=contas(t.id);
  const salas=new Map(store.all(`SELECT m.discord_id,r.name FROM squad_members m JOIN squad_rooms r ON r.id=m.room_id
      WHERE r.tournament_id=? AND r.status!='cancelled'`,t.id).map(x=>[String(x.discord_id),x.name]));
  const board=hidra.liveBoard({tournamentId:t.id,now});
  const pcs=new Map();
  for(const d of board.devices)if(!pcs.has(String(d.discord_id)))pcs.set(String(d.discord_id),d);
  const manual=Number(t.hidra_liberacao_manual)===1;
  return [...ids].map(id=>{
    const code=store.row("SELECT created_at,used_at,expires_at FROM hidra_pair_codes WHERE discord_id=? ORDER BY created_at DESC LIMIT 1",id);
    const pc=pcs.get(id)||null;
    const ban=banCampeonato(t.id,id);
    const geral=hidra.activeBan({discordId:id});
    // Código: "conectado" quando o PC já está pareado; "pegou" quando pegou o código há pouco (últimas 12 h).
    const recente=code&&now-Number(code.created_at)<12*3600000;
    const codigo=pc?"conectado":recente?(Number(code.expires_at)>now&&!code.used_at?"pegou":"vencido"):"nao-pegou";
    return {discord_id:id,name:hidra.accountName(id),time:salas.get(id)||"",
      liberado:!manual||liberado(t.id,id),manual,banido:Boolean(ban),motivo:ban?.reason||"",banGeral:Boolean(geral),
      codigo,codigoEm:code?Number(code.created_at):null,
      pc:pc?{status:pc.status,online:pc.online,last_seen:pc.last_seen,game_id:pc.game_id,alerts:pc.open_alerts}:null};
  }).sort((a,b)=>String(a.time).localeCompare(String(b.time),"pt-BR")||String(a.name).localeCompare(String(b.name),"pt-BR"));
}
/** Resumo "Ao vivo" do campeonato: telas ao vivo, alertas esperando revisão e sem sinal. */
function resumo(tournamentId,now=Date.now()){
  const ids=contas(tournamentId);
  const board=hidra.liveBoard({tournamentId,now});
  const devices=board.devices.filter(d=>ids.has(String(d.discord_id)));
  const alertas=hidra.findings({status:"open",limit:5000}).filter(f=>ids.has(String(f.discord_id)));
  return {
    aoVivo:devices.filter(d=>d.online).length,
    semSinal:devices.filter(d=>!d.online).length,
    alertas:alertas.length,
    faltando:[...ids].filter(id=>!devices.some(d=>String(d.discord_id)===id)).length,
    jogadores:ids.size,
    devices,
    listaAlertas:alertas.slice(0,60).map(f=>({id:f.id,discord_id:f.discord_id,name:f.name,severity:f.severity,title:f.label||f.code||"Alerta",last_seen:f.last_seen,device_name:f.device_name}))
  };
}

// ---- ações ----------------------------------------------------------------------------------------
function jogadorDoCampeonato(t,discordId){
  const id=String(discordId||"");
  if(!ID.test(id)||!contas(t.id).has(id))fail("Esse jogador não está neste campeonato.");
  return id;
}
function modoManual(by,t,ligar){
  store.run("UPDATE tournaments SET hidra_liberacao_manual=? WHERE id=?",ligar?1:0,t.id);
  store.audit("hidra.controle.manual",t.id,String(by),ligar?"ligada":"desligada");
}
function liberar(by,t,discordId,now=Date.now()){
  const id=jogadorDoCampeonato(t,discordId);
  store.run("INSERT OR IGNORE INTO hidra_controle_liberados(tournament_id,discord_id,liberado_por,liberado_em) VALUES(?,?,?,?)",t.id,id,String(by),now);
  store.audit("hidra.controle.liberar",t.id,String(by),id);
}
function liberarTodos(by,t,now=Date.now()){
  let n=0;
  store.tx(()=>{for(const id of contas(t.id))n+=store.run("INSERT OR IGNORE INTO hidra_controle_liberados(tournament_id,discord_id,liberado_por,liberado_em) VALUES(?,?,?,?)",t.id,id,String(by),now).changes;});
  store.audit("hidra.controle.liberar-todos",t.id,String(by),String(n));
  return n;
}
function bloquear(by,t,discordId){
  const id=jogadorDoCampeonato(t,discordId);
  store.run("DELETE FROM hidra_controle_liberados WHERE tournament_id=? AND discord_id=?",t.id,id);
  store.audit("hidra.controle.bloquear",t.id,String(by),id);
}
function banir(by,t,discordId,reason,now=Date.now()){
  const id=jogadorDoCampeonato(t,discordId);
  const why=String(reason||"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,200);
  if(why.length<3)fail("Escreva o motivo do banimento (pelo menos 3 letras).");
  if(id===String(by))fail("Você não pode banir a si mesmo.");
  if(banCampeonato(t.id,id))fail("Esse jogador já está banido deste campeonato.");
  store.tx(()=>{
    store.run("INSERT INTO hidra_controle_bans(tournament_id,discord_id,reason,created_by,created_at) VALUES(?,?,?,?,?)",t.id,id,why,String(by),now);
    store.run("DELETE FROM hidra_controle_liberados WHERE tournament_id=? AND discord_id=?",t.id,id);
  });
  store.audit("hidra.controle.banir",t.id,String(by),JSON.stringify({jogador:id,motivo:why}));
}
function desbanir(by,t,discordId,now=Date.now()){
  const id=jogadorDoCampeonato(t,discordId);
  const r=store.run("UPDATE hidra_controle_bans SET lifted_by=?,lifted_at=? WHERE tournament_id=? AND discord_id=? AND lifted_at IS NULL",String(by),now,t.id,id);
  if(!r.changes)fail("Esse jogador não está banido deste campeonato.");
  store.audit("hidra.controle.desbanir",t.id,String(by),id);
}

/**
 * Portão do código da sala (squads.hidraCode): banido do campeonato não pega; com a liberação manual ligada,
 * só quem o responsável liberou.
 */
/** O dono do campeonato ainda manda no painel? (organização, assinatura em dia ou cargo já conferido.) */
function donoAtivo(ownerId,now=Date.now()){
  const id=String(ownerId||"");
  if(config.adminIds.has(id)||assinaturaAte(id)>now)return true;
  const c=cache.get(id);
  return Boolean(c&&c.ok);
}
function checarCodigo(tournamentId,discordId,now=Date.now()){
  const t=store.row("SELECT id,owner_id,hidra_liberacao_manual FROM tournaments WHERE id=?",Number(tournamentId));
  if(!t)return;
  // Assinatura vencida ou estornada: ninguém mais abre o painel, então nada do painel trava os jogadores.
  if(!donoAtivo(t.owner_id,now))return;
  if(banCampeonato(t.id,discordId))fail("Você foi banido deste campeonato pelo responsável. Fale com a organização para contestar.",403);
  if(Number(t.hidra_liberacao_manual)===1&&!liberado(t.id,discordId))
    fail("Aguarde: o responsável pelo campeonato ainda não liberou o seu código do anti-cheat.",403);
}

module.exports={SLUG,DAYS,cargo,PainelError,temCargo,assinaturaAte,acesso,campeonatos,campeonato,contas,jogadores,resumo,
  modoManual,liberar,liberarTodos,bloquear,banir,desbanir,banCampeonato,checarCodigo,
  _teste:{cargo(fn){testeCargo=fn;cache.clear();}}};
