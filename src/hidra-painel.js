"use strict";
/*
 * Hidra Controle (dono, 16 Dez 2026): painel do anti-cheat para o responsável pelo campeonato, aberto na 4ª aba
 * do launcher (/hidra/controle). Sem o login de 30 min do /admin: vale a sessão normal do site (14 dias).
 *
 * Não depende dos campeonatos do site (dono, 16 Dez): o responsável escreve o nome do campeonato dele no topo do
 * painel e gera, na hora, um código para cada jogador (uso único, vale 30 min). O jogador cola o código no launcher
 * (HIDRA SECURITY): baixa o anti-cheat (ou só ativa, se já tem) e o launcher mostra um código novo, só dele, para
 * conectar o PC no app. Nesse momento ele aparece no painel. Quem entra no painel: cargo HIDRA_CONTROLE_ROLE_ID (padrão 1578908108766322848), a
 * organização (ADMIN_IDS) ou quem paga a assinatura (semanal ou vitalícia). Cada um vê só o campeonato dele.
 *
 * Banir aqui vale só para este campeonato (o jogador não pega mais código dele). O banimento geral do Hidra
 * (todos os campeonatos, PC e conta) continua só no /admin/hidra, com a organização.
 */
const crypto=require("node:crypto");
const store=require("./store");
const {config}=require("./config");
const hidra=require("./hidra-ac");

const SLUG="hidra-controle-7-dias";
const DAYS=7;
const SLUG_VIDA="hidra-controle-vitalicio",VIDA=Date.parse("2999-12-31T00:00:00Z");
const SLUGS=Object.freeze([SLUG,SLUG_VIDA]);
const DAY=86400000;
const ID=/^\d{16,22}$/;
const cargo=()=>String(process.env.HIDRA_CONTROLE_ROLE_ID??"1578908108766322848").trim();
const CODE_ALPHABET="ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // o mesmo do launcher e do app (sem 0/O/1/I/L)
const CODIGO_MS=30*60*1000;  // o responsável manda pelo Discord: 30 min para o jogador usar
const CODIGOS_POR_HORA=120;  // por responsável
const PAREAR_MS=30*60*1000;  // depois de ativar no launcher: tempo para baixar, instalar e conectar o app
const VER_MS=24*60*60*1000;   // o organizador vê telas e alertas do jogador por até 24 h depois que ele entrou
const REPETIR_MS=30*60*1000; // o mesmo jogador pode repetir o código (download caiu) por este tempo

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
  // Dias grátis dados pela organização (/admin/security): somam com o que a conta já tem.
  return Math.max(end,cortesiaAte(discordId));
}
const cortesiaAte=id=>Number(store.row("SELECT ate FROM hidra_controle_cortesia WHERE discord_id=?",String(id))?.ate||0);

// ---- dias grátis (painel da organização, igual ao Optimizer) ------------------------------------------------
/** Soma dias ao acesso da conta (a partir de hoje ou do fim do que ela já tem). */
function darDias(discordId,dias,actor,now=Date.now()){
  const id=String(discordId||""),n=Math.trunc(Number(dias));
  if(!ID.test(id))fail("ID do Discord inválido.");
  if(!(n>=1&&n<=3650))fail("Escolha de 1 a 3650 dias.");
  const atual=assinaturaAte(id);
  if(atual>=VIDA)fail("Essa conta já tem o vitalício.");
  const ate=Math.max(atual,now)+n*DAY;
  store.run(`INSERT INTO hidra_controle_cortesia(discord_id,ate,dado_por,atualizado_em) VALUES(?,?,?,?)
    ON CONFLICT(discord_id) DO UPDATE SET ate=excluded.ate,dado_por=excluded.dado_por,atualizado_em=excluded.atualizado_em`,id,ate,String(actor||""),now);
  store.audit("hidra.controle.dias",id,String(actor||"staff"),JSON.stringify({dias:n,ate}));
  return ate;
}
/** Desconta dias de teste que vieram de uma Box estornada; o resto dos dias dados continua. */
function descontarDias(discordId,dias,actor,now=Date.now()){
  const id=String(discordId||""),n=Math.max(0,Math.trunc(Number(dias))||0);
  store.run("UPDATE hidra_controle_cortesia SET ate=ate-?,atualizado_em=? WHERE discord_id=?",n*DAY,now,id);
  store.audit("hidra.controle.descontar-dias",id,String(actor||""),JSON.stringify({dias:n}));
}
/** Tira só os dias dados pela organização (o que a conta comprou continua). */
function tirarDias(discordId,actor){
  const id=String(discordId||"");
  if(!ID.test(id))fail("ID do Discord inválido.");
  store.run("DELETE FROM hidra_controle_cortesia WHERE discord_id=?",id);
  store.audit("hidra.controle.tirar-dias",id,String(actor||"staff"),"");
  return true;
}
// ---- visão da BLACK HOLE (painel principal do Hidra AC e /admin/security, dono 17 Dez 2026) --------------------
const nomeConta=id=>{const a=store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",String(id));return a?.display_name||a?.username||"Conta do Discord";};
/** Campeonatos dos organizadores: abertos e os encerrados nos últimos 3 dias, com números para a staff. */
function salasStaff(now=Date.now()){
  return store.all(`SELECT s.*,
      (SELECT COUNT(*) FROM hidra_controle_membros m WHERE m.sala_id=s.id) jogadores,
      (SELECT COUNT(*) FROM hidra_controle_membros m WHERE m.sala_id=s.id AND m.banido_em IS NOT NULL) banidos,
      (SELECT COUNT(*) FROM hidra_controle_codigos c WHERE c.sala_id=s.id) codigos
    FROM hidra_controle_salas s WHERE s.encerrada_em IS NULL OR s.encerrada_em>? ORDER BY s.encerrada_em IS NOT NULL,s.id DESC LIMIT 100`,now-3*DAY)
    .map(s=>{
      const ids=membrosSala(s.id);
      const alertas=ids.length?Number(store.row(`SELECT COUNT(*) n FROM hidra_findings f JOIN hidra_devices d ON d.id=f.device_id
        WHERE f.status='open' AND f.severity IN ('medium','high') AND d.discord_id IN (SELECT value FROM json_each(?))`,JSON.stringify(ids))?.n||0):0;
      return {id:s.id,nome:s.nome,owner_id:s.owner_id,dono:nomeConta(s.owner_id),criada_em:s.criada_em,encerrada_em:s.encerrada_em,
        jogadores:Number(s.jogadores),banidos:Number(s.banidos),codigos:Number(s.codigos),alertas};
    });
}
/** IDs do Discord de quem entrou no campeonato do organizador (para o filtro do painel principal). */
function membrosSala(salaId){
  return store.all("SELECT discord_id FROM hidra_controle_membros WHERE sala_id=?",Number(salaId)).map(r=>String(r.discord_id));
}
/** De onde veio cada jogador: o campeonato de organizador mais recente em que entrou. Map id → {sala,nome,dono}. */
function origens(){
  const out=new Map();
  for(const r of store.all(`SELECT m.discord_id,s.id sala,s.nome,s.owner_id FROM hidra_controle_membros m JOIN hidra_controle_salas s ON s.id=m.sala_id
      ORDER BY m.entrou_em DESC`))
    if(!out.has(String(r.discord_id)))out.set(String(r.discord_id),{sala:r.sala,nome:r.nome,dono:nomeConta(r.owner_id)});
  return out;
}
/** Contas com compra paga ou dias dados, para o painel da organização. */
function contasAdmin({q="",now=Date.now()}={}){
  const ids=new Set([
    ...store.all(`SELECT DISTINCT o.discord_id id FROM orders o JOIN products p ON p.id=o.product_id WHERE p.slug IN (?,?) AND o.status='paid'`,SLUG,SLUG_VIDA).map(r=>String(r.id)),
    ...store.all("SELECT discord_id id FROM hidra_controle_cortesia").map(r=>String(r.id))]);
  const term=String(q||"").trim().toLowerCase();
  const out=[];
  for(const id of ids){
    const acc=store.row("SELECT * FROM user_accounts WHERE discord_id=?",id);
    const nome=acc?.display_name||acc?.username||"Conta do Discord",usuario=acc?.username||"";
    if(term&&!id.includes(term)&&!nome.toLowerCase().includes(term)&&!usuario.toLowerCase().includes(term))continue;
    const ate=assinaturaAte(id);
    out.push({id,nome,usuario,avatar:acc?require("./community").avatarUrl(acc):"",ate,ativo:ate>now,vitalicio:ate>=VIDA,cortesia:cortesiaAte(id)});
  }
  out.sort((a,b)=>Number(b.ativo)-Number(a.ativo)||b.ate-a.ate);
  return out;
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

// ---- campeonato (sala) do responsável -------------------------------------------------------------
const clean=(v,max)=>String(v||"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max);
const hashCodigo=code=>crypto.createHash("sha256").update("controle:"+code).digest("hex");
function normalizeCode(raw){
  const code=String(raw||"").toUpperCase().replace(/[\s-]/g,"");
  if(code.length!==8)return null;
  for(const ch of code)if(!CODE_ALPHABET.includes(ch))return null;
  return code;
}
const fmt=code=>code.slice(0,4)+"-"+code.slice(4);

/** O campeonato aberto do responsável (um por vez), ou null. */
function salaAtiva(ownerId){
  return store.row("SELECT * FROM hidra_controle_salas WHERE owner_id=? AND encerrada_em IS NULL ORDER BY id DESC LIMIT 1",String(ownerId))||null;
}
function criarSala(ownerId,nome,now=Date.now()){
  const n=clean(nome,60);
  if(n.length<3)fail("Escreva o nome do campeonato (pelo menos 3 letras).");
  let id=0;
  store.tx(()=>{
    // Um campeonato aberto por vez: o anterior é encerrado (os códigos dele param de valer). A sala de um campeonato
    // criado no CRIAR que ainda está rodando fica (rodada de testes, 19 Dez 2026: ela era encerrada e o anti-cheat travava).
    store.run(`UPDATE hidra_controle_salas SET encerrada_em=? WHERE owner_id=? AND encerrada_em IS NULL
      AND id NOT IN (SELECT c.sala_id FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id
        WHERE c.owner_id=? AND c.sala_id IS NOT NULL AND t.status IN ('draft','open','closed')
          AND NOT EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id))`,now,String(ownerId),String(ownerId));
    id=Number(store.run("INSERT INTO hidra_controle_salas(owner_id,nome,criada_em) VALUES(?,?,?)",String(ownerId),n,now).lastInsertRowid);
  });
  store.audit("hidra.controle.sala",id,String(ownerId),n);
  return store.row("SELECT * FROM hidra_controle_salas WHERE id=?",id);
}
function encerrarSala(ownerId,sala,now=Date.now()){
  store.run("UPDATE hidra_controle_salas SET encerrada_em=? WHERE id=? AND owner_id=? AND encerrada_em IS NULL",now,sala.id,String(ownerId));
  store.audit("hidra.controle.encerrar",sala.id,String(ownerId),sala.nome);
}

// Último código gerado por responsável, para mostrar depois do redirect (só na memória: nunca no endereço nem no banco).
const ultimo=new Map(); // ownerId -> {salaId, code, ate}
function gerarCodigo(ownerId,sala,now=Date.now()){
  const n=store.row("SELECT COUNT(*) n FROM hidra_controle_codigos WHERE criado_por=? AND criado_em>?",String(ownerId),now-3600000).n;
  if(n>=CODIGOS_POR_HORA)fail("Você gerou muitos códigos na última hora. Espere um pouco.",429);
  let code="";
  for(let tries=0;tries<5;tries++){
    code="";for(const b of crypto.randomBytes(8))code+=CODE_ALPHABET[b%CODE_ALPHABET.length];
    const ok=store.run("INSERT OR IGNORE INTO hidra_controle_codigos(code_hash,sala_id,criado_por,criado_em,expira_em) VALUES(?,?,?,?,?)",
      hashCodigo(code),sala.id,String(ownerId),now,now+CODIGO_MS).changes;
    if(ok)break;
    code="";
  }
  if(!code)fail("Não deu para gerar o código. Tente de novo.",500);
  ultimo.set(String(ownerId),{salaId:sala.id,code:fmt(code),ate:now+CODIGO_MS});
  store.audit("hidra.controle.codigo",sala.id,String(ownerId),"gerado");
  return {code:fmt(code),expiresAt:now+CODIGO_MS};
}
function codigoNaTela(ownerId,sala,now=Date.now()){
  const u=ultimo.get(String(ownerId));
  if(!u||u.salaId!==sala.id||u.ate<=now)return null;
  const row=store.row("SELECT usado_por FROM hidra_controle_codigos WHERE code_hash=?",hashCodigo(normalizeCode(u.code)));
  return {code:u.code,ate:u.ate,usado:Boolean(row&&row.usado_por)};
}
function contagemCodigos(sala,now=Date.now()){
  return store.row(`SELECT SUM(CASE WHEN usado_por IS NULL AND expira_em>? THEN 1 ELSE 0 END) abertos,
      SUM(CASE WHEN usado_por IS NOT NULL THEN 1 ELSE 0 END) usados FROM hidra_controle_codigos WHERE sala_id=?`,now,sala.id)||{abertos:0,usados:0};
}

/** O dono do campeonato ainda tem o painel (organização, cargo ou assinatura em dia)? */
async function donoAtivo(ownerId,now=Date.now()){
  const id=String(ownerId||"");
  if(config.adminIds.has(id)||assinaturaAte(id)>now)return true;
  return temCargo(id);
}

/**
 * O jogador usou no launcher um código gerado no painel: entra no campeonato e ganha um código NOVO, só dele, para
 * conectar o app (o launcher mostra e copia). O código do painel nunca conecta o app: o organizador e quem viu a
 * mensagem no Discord sabem ele, e poderiam ligar outro PC "limpo" na conta do jogador (revisão de segurança, 16 Dez).
 * Uso único: só o primeiro jogador. O mesmo jogador pode repetir por 30 min (download caiu) e ganha outro código.
 * Devolve {sala, parear:"ABCD-EFGH"} ou lança PainelError. Código que não é do painel: null (o chamador tenta os outros).
 */
async function resgatarCodigo(discordId,raw,now=Date.now()){
  const id=String(discordId||"");
  const code=normalizeCode(raw);
  if(!ID.test(id)||!code)return null;
  const row=store.row("SELECT * FROM hidra_controle_codigos WHERE code_hash=?",hashCodigo(code));
  if(!row)return resgatarDoTime(id,code,now);
  const repetindo=row.usado_por===id&&Number(row.usado_em)>now-REPETIR_MS;
  if(row.usado_por&&!repetindo)fail("Esse código já foi usado. Peça um código novo ao organizador do campeonato.",403);
  if(!row.usado_por&&row.expira_em<=now)fail("Esse código venceu. Peça um código novo ao organizador do campeonato.",403);
  const sala=store.row("SELECT * FROM hidra_controle_salas WHERE id=?",row.sala_id);
  if(id===String(sala&&sala.owner_id))fail("Esse código é para os jogadores. Mande para quem vai jogar o campeonato.",403);
  // Tudo que pode mudar é conferido de novo dentro da transação (depois do await).
  const conferir=()=>{
    const s=store.row("SELECT * FROM hidra_controle_salas WHERE id=?",row.sala_id);
    if(!s||s.encerrada_em)fail("Esse campeonato foi encerrado pelo organizador.",403);
    if(hidra.activeBan({discordId:id}))fail("Sua conta está banida do Hidra. Fale com a organização para contestar.",403);
    if(banido(s.id,id))fail("Você foi banido deste campeonato pelo organizador.",403);
    return s;
  };
  conferir();
  if(!(await donoAtivo(sala.owner_id,now)))fail("O painel do organizador deste campeonato não está ativo. Fale com ele.",403);
  let parear="";
  store.tx(()=>{
    conferir();
    if(!repetindo){
      const took=store.run("UPDATE hidra_controle_codigos SET usado_por=?,usado_em=? WHERE code_hash=? AND usado_por IS NULL",id,now,row.code_hash).changes;
      if(!took)fail("Esse código já foi usado. Peça um código novo ao organizador do campeonato.",403);
      store.run(`INSERT INTO hidra_controle_membros(sala_id,discord_id,entrou_em) VALUES(?,?,?)
        ON CONFLICT(sala_id,discord_id) DO UPDATE SET entrou_em=excluded.entrou_em`,sala.id,id,now);
    }
    // Código de conectar o app: novo, aleatório, só o jogador vê (o anterior que não foi usado deixa de valer).
    for(const b of crypto.randomBytes(8))parear+=CODE_ALPHABET[b%CODE_ALPHABET.length];
    store.run("UPDATE hidra_pair_codes SET used_at=? WHERE discord_id=? AND used_at IS NULL",now,id);
    store.run("INSERT INTO hidra_pair_codes(code_hash,discord_id,expires_at,created_at) VALUES(?,?,?,?)",
      crypto.createHash("sha256").update("code:"+parear).digest("hex"),id,now+PAREAR_MS,now);
  });
  if(!repetindo)store.audit("hidra.controle.entrou",sala.id,id,sala.nome);
  return {sala,parear:fmt(parear)};
}

// ---- código do TIME na Sala de Espera (dono, 19 Dez 2026) ----------------------------------------------
// "Cada time terá o seu na Sala de Espera... oculto, com botão de copiar... vale apenas pro campeonato gerado" e
// "cada equipe poderá ver o mesmo código". Um código por time, igual para todos do time, só do campeonato do CRIAR
// com anti-cheat ligado. Só quem está no time consegue usar; cada um ganha o seu código de conectar o app.
// O código vem de uma chave do servidor (HMAC): o banco guarda só o hash.
let tabelasTime=false;
function tabelasDoTime(){
  if(tabelasTime)return;
  store.db.exec(`CREATE TABLE IF NOT EXISTS hidra_time_codigos(code_hash TEXT PRIMARY KEY,sala_id INTEGER NOT NULL,room_id INTEGER NOT NULL,criado_em INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS hidra_time_segredo(k INTEGER PRIMARY KEY CHECK(k=1),v TEXT NOT NULL);`);
  tabelasTime=true;
}
function segredoTime(){
  tabelasDoTime();
  if(process.env.HIDRA_TIME_SECRET&&process.env.HIDRA_TIME_SECRET.length>=32)return process.env.HIDRA_TIME_SECRET;
  store.run("INSERT OR IGNORE INTO hidra_time_segredo(k,v) VALUES(1,?)",crypto.randomBytes(32).toString("hex"));
  return store.row("SELECT v FROM hidra_time_segredo WHERE k=1").v;
}
/** O código do time nesta sala do anti-cheat ("ABCD-EFGH"). Sempre o mesmo para o mesmo time. */
function codigoDoTime(sala,roomId,now=Date.now()){
  if(!sala||sala.encerrada_em)return null;
  const mac=crypto.createHmac("sha256",segredoTime()).update("time:"+Number(sala.id)+":"+Number(roomId)).digest();
  let code="";for(let i=0;i<8;i++)code+=CODE_ALPHABET[mac[i]%CODE_ALPHABET.length];
  store.run("INSERT OR IGNORE INTO hidra_time_codigos(code_hash,sala_id,room_id,criado_em) VALUES(?,?,?,?)",hashCodigo("time:"+code),Number(sala.id),Number(roomId),now);
  return fmt(code);
}
/** Código do launcher colado no app do anti-cheat? Diz de onde ele é, para o erro explicar ("time" ou "organizador"). */
function tipoDoCodigo(raw){
  const code=normalizeCode(raw);
  if(!code)return null;
  tabelasDoTime();
  if(store.row("SELECT 1 x FROM hidra_time_codigos WHERE code_hash=?",hashCodigo("time:"+code)))return "time";
  if(store.row("SELECT 1 x FROM hidra_controle_codigos WHERE code_hash=?",hashCodigo(code)))return "organizador";
  return null;
}
async function resgatarDoTime(id,code,now){
  tabelasDoTime();
  const row=store.row("SELECT * FROM hidra_time_codigos WHERE code_hash=?",hashCodigo("time:"+code));
  if(!row)return null;
  const doTime=()=>Boolean(store.row(`SELECT 1 x FROM squad_members m JOIN squad_rooms r ON r.id=m.room_id
    WHERE m.room_id=? AND m.discord_id=? AND r.status='confirmed'`,Number(row.room_id),id));
  if(!doTime())fail("Esse código é de outro time. Use o código da Sala de Espera do seu time.",403);
  const conferir=()=>{
    const s=store.row("SELECT * FROM hidra_controle_salas WHERE id=?",row.sala_id);
    if(!s||s.encerrada_em)fail("Esse campeonato foi encerrado pelo organizador.",403);
    if(hidra.activeBan({discordId:id}))fail("Sua conta está banida do Hidra. Fale com a organização para contestar.",403);
    if(banido(s.id,id))fail("Você foi banido deste campeonato pelo organizador.",403);
    if(!doTime())fail("Você não está mais neste time.",403);
    return s;
  };
  const sala=conferir();
  if(!(await donoAtivo(sala.owner_id,now)))fail("O painel do organizador deste campeonato não está ativo. Fale com ele.",403);
  let parear="",novo=false;
  store.tx(()=>{
    conferir();
    novo=!store.row("SELECT 1 x FROM hidra_controle_membros WHERE sala_id=? AND discord_id=?",sala.id,id);
    if(novo)store.run("INSERT INTO hidra_controle_membros(sala_id,discord_id,entrou_em) VALUES(?,?,?)",sala.id,id,now);
    for(const b of crypto.randomBytes(8))parear+=CODE_ALPHABET[b%CODE_ALPHABET.length];
    store.run("UPDATE hidra_pair_codes SET used_at=? WHERE discord_id=? AND used_at IS NULL",now,id);
    store.run("INSERT INTO hidra_pair_codes(code_hash,discord_id,expires_at,created_at) VALUES(?,?,?,?)",
      crypto.createHash("sha256").update("code:"+parear).digest("hex"),id,now+PAREAR_MS,now);
  });
  if(novo)store.audit("hidra.controle.entrou",sala.id,id,sala.nome+" (código do time)");
  return {sala,parear:fmt(parear)};
}

// ---- jogadores do campeonato ----------------------------------------------------------------------
function banido(salaId,discordId){
  return Boolean(store.row("SELECT 1 x FROM hidra_controle_membros WHERE sala_id=? AND discord_id=? AND banido_em IS NOT NULL",Number(salaId),String(discordId)));
}
function membros(sala){
  return store.all("SELECT * FROM hidra_controle_membros WHERE sala_id=? ORDER BY entrou_em",sala.id);
}
function devicesDe(ids,now){
  if(!ids.size)return [];
  return hidra.liveBoard({now,ids}).devices.filter(d=>ids.has(String(d.discord_id)));
}
/** Lista do painel: um item por jogador que ativou um código deste campeonato. */
function jogadores(sala,now=Date.now()){
  const ms=membros(sala);
  const ids=new Set(ms.map(m=>String(m.discord_id)));
  const pcs=new Map();
  for(const d of devicesDe(ids,now))if(!pcs.has(String(d.discord_id)))pcs.set(String(d.discord_id),d);
  return ms.map(m=>{
    const pc=pcs.get(String(m.discord_id))||null;
    return {discord_id:String(m.discord_id),name:hidra.accountName(m.discord_id),entrou:Number(m.entrou_em),
      banido:Boolean(m.banido_em),motivo:m.motivo||"",banGeral:Boolean(hidra.activeBan({discordId:m.discord_id})),
      pc:pc?{status:pc.status,online:pc.online,last_seen:pc.last_seen,alerts:pc.open_alerts,device_name:pc.device_name}:null};
  }).sort((a,b)=>Number(b.banido)-Number(a.banido)||Number(Boolean(b.pc&&b.pc.online))-Number(Boolean(a.pc&&a.pc.online))||String(a.name).localeCompare(String(b.name),"pt-BR"));
}
/** Resumo "Ao vivo": telas ao vivo, alertas esperando revisão e sem sinal. */
function resumo(sala,now=Date.now()){
  const ativos=membros(sala).filter(m=>!m.banido_em);
  const ids=new Set(ativos.map(m=>String(m.discord_id)));
  const entrou=new Map(ativos.map(m=>[String(m.discord_id),Number(m.entrou_em)]));
  const devices=devicesDe(ids,now);
  // Só alertas vistos depois que o jogador entrou neste campeonato (como as telas).
  const alertas=ids.size?hidra.findings({status:"open",limit:1000,ids}).filter(f=>ids.has(String(f.discord_id))&&naJanela(f.last_seen,entrou.get(String(f.discord_id)))):[];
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
/** Na janela do campeonato: depois que entrou e até 24 h depois (revisão de segurança, 16 Dez). */
const naJanela=(t,entrou)=>Number(t)>=Number(entrou)&&Number(t)<=Number(entrou)+VER_MS;
/** Telas: o último print de cada PC dos jogadores não banidos, só os tirados na janela do campeonato. */
function telas(sala,now=Date.now()){
  const entrou=new Map(membros(sala).filter(m=>!m.banido_em).map(m=>[String(m.discord_id),Number(m.entrou_em)]));
  if(!entrou.size)return [];
  return hidra.latestScreens({now,ids:new Set(entrou.keys())}).filter(r=>entrou.has(String(r.discord_id))&&naJanela(r.created_at,entrou.get(String(r.discord_id))));
}
/** O print pode ser aberto por este responsável? (jogador do campeonato aberto dele, print depois que entrou.) */
function telaPermitida(ownerId,printId){
  const sala=salaAtiva(ownerId);
  if(!sala)return false;
  const row=store.row("SELECT p.created_at,d.discord_id FROM hidra_prints p JOIN hidra_devices d ON d.id=p.device_id WHERE p.id=?",Number(printId));
  if(!row)return false;
  const m=store.row("SELECT entrou_em FROM hidra_controle_membros WHERE sala_id=? AND discord_id=? AND banido_em IS NULL",sala.id,String(row.discord_id));
  return Boolean(m&&naJanela(row.created_at,m.entrou_em));
}

// ---- banir do campeonato --------------------------------------------------------------------------
function membro(sala,discordId){
  const id=String(discordId||"");
  if(!ID.test(id)||!store.row("SELECT 1 x FROM hidra_controle_membros WHERE sala_id=? AND discord_id=?",sala.id,id))fail("Esse jogador não está neste campeonato.");
  return id;
}
function banir(by,sala,discordId,reason,now=Date.now()){
  const id=membro(sala,discordId);
  const why=clean(reason,200);
  if(why.length<3)fail("Escreva o motivo do banimento (pelo menos 3 letras).");
  if(banido(sala.id,id))fail("Esse jogador já está banido deste campeonato.");
  store.run("UPDATE hidra_controle_membros SET banido_em=?,banido_por=?,motivo=? WHERE sala_id=? AND discord_id=?",now,String(by),why,sala.id,id);
  store.audit("hidra.controle.banir",sala.id,String(by),JSON.stringify({jogador:id,motivo:why}));
}
function desbanir(by,sala,discordId){
  const id=membro(sala,discordId);
  if(!banido(sala.id,id))fail("Esse jogador não está banido deste campeonato.");
  store.run("UPDATE hidra_controle_membros SET banido_em=NULL,banido_por=NULL,motivo='' WHERE sala_id=? AND discord_id=?",sala.id,id);
  store.audit("hidra.controle.desbanir",sala.id,String(by),id);
}

module.exports={descontarDias,SLUG,SLUG_VIDA,SLUGS,DAYS,CODIGO_MS,cargo,PainelError,temCargo,assinaturaAte,acesso,donoAtivo,
  darDias,tirarDias,contasAdmin,salasStaff,membrosSala,origens,
  salaAtiva,criarSala,encerrarSala,gerarCodigo,codigoNaTela,contagemCodigos,resgatarCodigo,normalizeCode,codigoDoTime,tipoDoCodigo,
  jogadores,resumo,telas,telaPermitida,banir,desbanir,banido,
  _teste:{cargo(fn){testeCargo=fn;cache.clear();},limpar(){ultimo.clear();}}};
