"use strict";
/*
 * Licenças do Hermes Optimizer (dono, 2026-12-03): "login via Discord + banco do site, ligado ao PC".
 *
 *  - A LICENÇA sai das compras pagas (orders com produto hermes-*): cada compra soma os dias do plano a partir do
 *    fim da anterior. Reembolso/cancelamento/chargeback muda o status do pedido e a licença cai sozinha — este
 *    módulo só LÊ orders (o pagamento continua todo em licensing.js / webhook). Organização (ADMIN_DISCORD_IDS)
 *    tem licença de equipe. A staff ainda pode revogar, reativar e dar dias (hermes_accounts).
 *  - O PC: o app manda 5 peças embaralhadas (sha256, nunca o valor): MachineGuid, UUID da placa-mãe e serial do
 *    disco (fortes) + processador e placa de vídeo (fracas, iguais em PCs do mesmo modelo). É o mesmo PC com 2 fortes
 *    iguais, ou placa-mãe ou disco + as 2 fracas (Windows reinstalado e disco trocado). Uma conta = 1 PC ativo; trocar de PC
 *    sozinho é 1 vez a cada 30 dias; a staff solta o PC quando precisar. O recibo vale só para o MachineGuid gravado:
 *    renovar exige o mesmo MachineGuid, e MachineGuid novo no mesmo hardware (Windows reinstalado) gasta essa troca.
 *  - O app recebe um RECIBO assinado (ECDSA P-256, formato v2 do app: conta + PC + emissão + vencimento) que vale
 *    7 dias (24 h nos 7 dias de arrependimento depois de uma compra; nunca além do fim do plano) e é conferido offline com a chave pública embutida. A cada abertura o app renova;
 *    licença revogada/vencida volta "sem_licenca" e o app trava na hora. Chave privada: HERMES_LICENSE_KEY.
 *  - Login: o site entrega ao app (pelo navegador, em 127.0.0.1) um código de uso único de 3 minutos; o app troca o
 *    código por um token de aparelho (guardado só como hash aqui) e pelo recibo.
 */
const crypto=require("node:crypto");
const store=require("./store");
const {config}=require("./config");

const DAY=86400000;
const PLAN_DAYS=Object.freeze({"hermes-15-dias":15,"hermes-30-dias":30,"hermes-3-meses":90,"hermes-6-meses":180,"hermes-1-ano":365});
// HERMES MAX (dono, 2026-12-06): vitalício. Fim fixo bem longe (o app recebe um número, nunca "infinito").
const LIFETIME_SLUGS=new Set(["hermes-max"]);
const LIFETIME_END=Date.UTC(9999,11,31);
const PLAN_NAME=Object.freeze({"hermes-max":"HIDRA MAX","hermes-15-dias":"15 dias","hermes-30-dias":"30 dias","hermes-3-meses":"3 meses","hermes-6-meses":"6 meses","hermes-1-ano":"1 ano"});
const RECEIPT_DAYS=7;
// Janela de arrependimento (7 dias, CDC art. 49): com compra paga há menos de 7 dias o recibo vale só 24 h, para um
// reembolso não deixar o app aberto offline por mais uma semana.
const REFUND_WINDOW=7*DAY;
const SHORT_RECEIPT=DAY;
const CODE_TTL=3*60000;
const SWAP_COOLDOWN=30*DAY;
const STRONG=["machine","board","disk"];
const WEAK=["cpu","gpu"];
const PARTS=[...STRONG,...WEAK];
const HEX64=/^[a-f0-9]{64}$/;
const ID=/^\d{16,22}$/;
const TOKEN=/^[a-f0-9]{64}$/;
const CODE=/^[A-Za-z0-9_-]{32}$/;

class HermesError extends Error{
  constructor(status,code,message,extra){super(message);this.status=status;this.code=code;this.extra=extra||null;}
}
const sha=value=>crypto.createHash("sha256").update(String(value)).digest("hex");
const accountId=discordId=>"discord:"+discordId;

// ---- licença ------------------------------------------------------------------------------------
/** "2026-12-03 15:04:05" (CURRENT_TIMESTAMP do SQLite, UTC) ou ISO → ms. */
function parseTime(value){
  if(value==null||value==="")return NaN;
  if(typeof value==="number")return value;
  const text=String(value).trim();
  return Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(text)?text:text.replace(" ","T")+"Z");
}
/** Fim da licença comprada: cada pedido pago soma os dias do plano a partir do fim do anterior (ou da compra). */
function purchasedUntil(orders){
  let end=0,plan="";
  for(const o of orders){
    const days=o.days||PLAN_DAYS[o.slug];
    const lifetime=LIFETIME_SLUGS.has(o.slug);
    if(!days&&!lifetime)continue;
    const paid=parseTime(o.paid_at||o.created_at);
    if(!Number.isFinite(paid))continue;
    if(lifetime||end===LIFETIME_END){end=LIFETIME_END;plan="hermes-max";continue;}
    end=Math.max(end,paid)+days*DAY;
    if(!o.bonus)plan=o.slug;
  }
  return {end,plan};
}
function paidOrders(discordId){
  return store.all(`SELECT p.slug,o.paid_at,o.created_at FROM orders o JOIN products p ON p.id=o.product_id
    WHERE o.discord_id=? AND o.status='paid' AND p.slug LIKE 'hermes-%' ORDER BY COALESCE(o.paid_at,o.created_at),o.id`,discordId);
}
/*
 * Dias de bônus do afiliado HH (revisão, 2026-12-06): NÃO viram data gravada. Cada comissão liberada com bônus entra
 * na fila como um "pedido" de N dias, na data em que liberou. Assim a renovação soma (não engole) e o reembolso de
 * uma compra encolhe o prazo do jeito certo; comissão estornada leva os dias junto.
 */
// Dias ganhos na Box (2 Jan 2027) seguem a mesma regra: somam na fila e não sobrevivem a uma compra reembolsada.
const BOX_HIDRA="premio_tipo IN ('hidra','kit') AND premio_valor>0 AND aberta_em IS NOT NULL AND estornada_em IS NULL AND json_extract(premio,'$.sempre') IS NULL";
const BOX_EM="datetime(aberta_em/1000,'unixepoch')";
function bonusOrders(discordId){
  return store.all(`SELECT 'bonus' slug,settled_at paid_at,settled_at created_at,bonus_days days,1 bonus FROM affiliate_commissions
    WHERE discord_id=? AND status='liberada' AND bonus_days>0
    UNION ALL SELECT 'bonus',${BOX_EM},${BOX_EM},premio_valor,1 FROM boxes WHERE discord_id=? AND ${BOX_HIDRA}`,String(discordId),String(discordId));
}
const withBonus=(orders,bonus)=>bonus.length?[...orders,...bonus].sort((a,b)=>parseTime(a.paid_at||a.created_at)-parseTime(b.paid_at||b.created_at)):orders;
const accountRow=discordId=>store.row("SELECT * FROM hermes_accounts WHERE discord_id=?",discordId);
/** A compra paga mais recente do Hermes ainda está nos 7 dias de arrependimento? */
function inRefundWindow(orders,now){
  let last=NaN;
  for(const o of orders){
    if(!PLAN_DAYS[o.slug]&&!LIFETIME_SLUGS.has(o.slug))continue;
    const paid=parseTime(o.paid_at||o.created_at);
    if(Number.isFinite(paid))last=Number.isFinite(last)?Math.max(last,paid):paid;
  }
  return Number.isFinite(last)&&now-last<REFUND_WINDOW;
}

/** Estado da licença de uma conta. Puro a partir das linhas (testável): ver licenseOf. */
function decideLicense({orders,account,staff,now=Date.now()}){
  if(account&&account.revoked_at)return {active:false,reason:"revogada",message:account.revoked_reason||"Licença revogada pela organização.",endsAt:0,plan:""};
  if(staff)return {active:true,staff:true,endsAt:0,plan:"Equipe"};
  const bought=purchasedUntil(orders||[]);
  const granted=Number(account?.granted_until||0);
  const endsAt=Math.max(bought.end,granted);
  const plan=bought.end>=granted?(PLAN_NAME[bought.plan]||""):"Liberado pela organização";
  if(endsAt>now)return {active:true,staff:false,endsAt,plan,refundWindow:inRefundWindow(orders||[],now)};
  return {active:false,reason:endsAt?"vencida":"sem_plano",message:endsAt?"O seu plano do HIDRA venceu.":"Esta conta não tem plano do HIDRA.",endsAt,plan};
}
function licenseOf(discordId,now=Date.now()){
  return decideLicense({orders:withBonus(paidOrders(discordId),bonusOrders(discordId)),account:accountRow(discordId),staff:config.adminIds.has(String(discordId)),now});
}

// ---- peças do PC ----------------------------------------------------------------------------------
/** Peças vindas do app: só sha256 em hex (64); o resto vira "". A do Windows (machine) é obrigatória. */
function cleanHardware(hw){
  const src=hw&&typeof hw==="object"&&!Array.isArray(hw)?hw:{};
  const out={};
  for(const part of PARTS){const v=String(src[part]||"").toLowerCase();out[part]=HEX64.test(v)?v:"";}
  if(!out.machine)throw new HermesError(400,"pc_invalido","O app não conseguiu identificar este PC. Atualize o HIDRA e tente de novo.");
  return out;
}
const fromRow=row=>({machine:row.hw_machine,board:row.hw_board,disk:row.hw_disk,cpu:row.hw_cpu,gpu:row.hw_gpu});
const same=(a,b,part)=>Boolean(a[part])&&a[part]===b[part];
/** Mesmo PC: 2 peças fortes iguais, ou placa-mãe/disco + processador e placa de vídeo iguais. */
function samePc(stored,now){
  const strong=STRONG.filter(p=>same(stored,now,p)).length;
  const weak=WEAK.filter(p=>same(stored,now,p)).length;
  // O MachineGuid se edita no registro: sozinho com as fracas (iguais em PCs do mesmo modelo) não basta.
  const hardware=same(stored,now,"board")||same(stored,now,"disk");
  return strong>=2||(hardware&&weak===WEAK.length);
}
/**
 * O token já ligado a este aparelho só vale com o MESMO MachineGuid gravado (é o que vai assinado no recibo).
 * MachineGuid novo (Windows reinstalado) passa pelo login de novo e conta como troca (activate).
 */
const sameDevice=(stored,now)=>same(stored,now,"machine")&&samePc(stored,now);
const cleanLabel=v=>String(v||"").replace(/[\u0000-\u001f\u007f<>]/g,"").trim().slice(0,90);
const cleanVersion=v=>/^\d{1,3}(\.\d{1,4}){1,3}$/.test(String(v||""))?String(v):"";

// ---- recibo -----------------------------------------------------------------------------------------
let cachedKey;
function signingKey(){
  if(cachedKey!==undefined)return cachedKey;
  const raw=String(process.env.HERMES_LICENSE_KEY||"").trim();
  cachedKey=null;
  if(!raw)return null;
  try{
    cachedKey=raw.includes("BEGIN")?crypto.createPrivateKey(raw.replace(/\\n/g,"\n"))
      :crypto.createPrivateKey({key:Buffer.from(raw,"base64"),format:"der",type:"pkcs8"});
    if(cachedKey.asymmetricKeyType!=="ec"||cachedKey.asymmetricKeyDetails?.namedCurve!=="prime256v1"){console.error("[HERMES] HERMES_LICENSE_KEY não é P-256.");cachedKey=null;}
  }catch(error){console.error("[HERMES] HERMES_LICENSE_KEY inválida:",error.message);cachedKey=null;}
  return cachedKey;
}
/** Para os testes trocarem a chave. */
function resetKeyCache(){cachedKey=undefined;}
const isoSeconds=ms=>new Date(Math.floor(ms/1000)*1000).toISOString().replace(/\.\d{3}Z$/,"Z");
/** Recibo v2 do app (SubscriptionReceipt.cs): mesmo texto canônico, assinatura IEEE P1363 em Base64. */
function issueReceipt(discordId,machine,license,now=Date.now()){
  const key=signingKey();
  if(!key)throw new HermesError(503,"licencas_desligadas","As licenças do HIDRA estão em manutenção. Tente de novo em alguns minutos.");
  const issued=isoSeconds(now);
  let expiresMs=now+(license.refundWindow?SHORT_RECEIPT:RECEIPT_DAYS*DAY);
  if(license.endsAt)expiresMs=Math.min(expiresMs,license.endsAt);
  const expires=isoSeconds(expiresMs);
  const account=accountId(discordId);
  const payload=["BLACKHOLE-RECIBO-v2",account,machine,issued,expires].join("\n");
  const signature=crypto.sign("sha256",Buffer.from(payload,"utf8"),{key,dsaEncoding:"ieee-p1363"}).toString("base64");
  return {accountId:account,machineId:machine,issuedAtUtc:issued,expiresAtUtc:expires,signature};
}
/** Assina um texto com a chave dos recibos (IEEE P1363, Base64); null sem chave. Usado pela atualização do app. */
function signText(text){
  const key=signingKey();
  return key?crypto.sign("sha256",Buffer.from(String(text),"utf8"),{key,dsaEncoding:"ieee-p1363"}).toString("base64"):null;
}
/**
 * Download da atualização: o mesmo crivo da renovação (token deste PC, mesmo PC, licença ativa), sem gravar nada.
 * Lança HermesError como a renovação.
 */
function authorizeDevice(header,body,{now=Date.now()}={}){
  const device=deviceByToken(header);
  if(!sameDevice(fromRow(device),cleanHardware(body?.pc)))throw new HermesError(409,"outro_pc","Este login pertence a outro PC. Entre de novo com o Discord.");
  const license=licenseOf(device.discord_id,now);
  if(!license.active)noLicense(device.discord_id,license);
  return device;
}
/** Chave pública (SubjectPublicKeyInfo em Base64) para embutir no app. */
function publicKeyBase64(){
  const key=signingKey();
  return key?crypto.createPublicKey(key).export({type:"spki",format:"der"}).toString("base64"):"";
}

// ---- login pelo navegador ---------------------------------------------------------------------------
/** Código de uso único (3 min) que o navegador leva ao app em 127.0.0.1. */
function createLoginCode(discordId,now=Date.now()){
  if(!ID.test(String(discordId||"")))throw new HermesError(400,"conta_invalida","Conta inválida.");
  store.run("DELETE FROM hermes_login_codes WHERE expires_at<? OR used_at IS NOT NULL",now);
  const code=crypto.randomBytes(24).toString("base64url");
  store.run("INSERT INTO hermes_login_codes(code_hash,discord_id,expires_at) VALUES(?,?,?)",sha("hermes-code:"+code),String(discordId),now+CODE_TTL);
  return code;
}
function codeOwner(code,now){
  if(!CODE.test(String(code||"")))throw new HermesError(400,"codigo_invalido","Login expirado. Clique em Entrar com Discord de novo.");
  const row=store.row("SELECT * FROM hermes_login_codes WHERE code_hash=?",sha("hermes-code:"+code));
  if(!row||row.used_at||row.expires_at<now)throw new HermesError(400,"codigo_invalido","Login expirado. Clique em Entrar com Discord de novo.");
  return row;
}

// ---- conta e PC -------------------------------------------------------------------------------------
function profile(discordId){
  return profileFrom(discordId,require("./community").account(discordId));
}
/** Mesma ficha de profile(), a partir da linha de user_accounts já lida (painel lê todas de uma vez). */
function profileFrom(discordId,acc){
  return {id:String(discordId),nome:acc?.display_name||acc?.username||"Conta do Discord",usuario:acc?.username||"",avatar:acc?require("./community").avatarUrl(acc):""};
}
const licenseView=license=>({ativa:Boolean(license.active),ate:license.endsAt?new Date(license.endsAt).toISOString():null,plano:license.plan||"",equipe:Boolean(license.staff)});
const activeDevice=discordId=>store.row("SELECT * FROM hermes_devices WHERE discord_id=? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1",discordId);
function noLicense(discordId,license){
  const extra={conta:profile(discordId),licenca:licenseView(license),motivo:license.reason};
  throw new HermesError(license.reason==="revogada"?403:402,"sem_licenca",license.message,extra);
}
function touchAccount(discordId,fields,now){
  store.run("INSERT OR IGNORE INTO hermes_accounts(discord_id,updated_at) VALUES(?,?)",discordId,now);
  const keys=Object.keys(fields);
  if(keys.length)store.run(`UPDATE hermes_accounts SET ${keys.map(k=>k+"=?").join(",")},updated_at=? WHERE discord_id=?`,...keys.map(k=>fields[k]),now,discordId);
}
function newToken(){const token=crypto.randomBytes(32).toString("hex");return {token,hash:sha("hermes-token:"+token)};}

/**
 * POST /api/hermes/ativar {codigo, pc:{machine,board,disk,cpu,gpu}, nome_pc, versao, trocar}
 * Troca o código do navegador por um token deste PC + recibo. O código só é gasto quando dá certo
 * (o app pode repetir com trocar:true depois de "outro_pc").
 */
function activate(body,{ip="",now=Date.now()}={}){
  const src=body&&typeof body==="object"?body:{};
  const hw=cleanHardware(src.pc);
  return store.tx(()=>{
    const code=codeOwner(src.codigo,now);
    const discordId=code.discord_id;
    const license=licenseOf(discordId,now);
    if(!license.active)noLicense(discordId,license);
    const current=activeDevice(discordId);
    const label=cleanLabel(src.nome_pc),version=cleanVersion(src.versao);
    const {token,hash}=newToken();
    if(current&&!samePc(fromRow(current),hw)){
      const acc=accountRow(discordId);
      const nextSwap=Number(acc?.last_swap_at||0)+SWAP_COOLDOWN;
      const canSwap=nextSwap<=now;
      if(src.trocar!==true||!canSwap)
        throw new HermesError(409,"outro_pc","Esta conta já está ligada a outro PC.",{conta:profile(discordId),pc_atual:current.label||"Outro PC",pode_trocar:canSwap,troca_em:canSwap?null:new Date(nextSwap).toISOString()});
      store.run("UPDATE hermes_devices SET revoked_at=?,revoked_reason='troca de PC pelo jogador',token_hash=NULL WHERE id=?",now,current.id);
      touchAccount(discordId,{last_swap_at:now},now);
      store.audit("hermes.troca_pc",discordId,discordId,JSON.stringify({de:current.label||"",para:label}));
    }
    if(current&&samePc(fromRow(current),hw)){
      if(current.hw_machine!==hw.machine){
        // MachineGuid novo com o mesmo hardware (Windows reinstalado, ou outro PC repetindo a placa e o disco deste):
        // o recibo passa a valer para outra máquina, então conta como a troca de PC (1 a cada 30 dias).
        const nextSwap=Number(accountRow(discordId)?.last_swap_at||0)+SWAP_COOLDOWN;
        if(nextSwap>now)
          throw new HermesError(409,"outro_pc","O Windows deste PC mudou e a troca de PC desta conta já foi usada nos últimos 30 dias. Espere a data ou peça para a organização soltar o PC.",
            {conta:profile(discordId),pc_atual:current.label||"Este PC",pode_trocar:false,troca_em:new Date(nextSwap).toISOString()});
        touchAccount(discordId,{last_swap_at:now},now);
        store.audit("hermes.pc_mudou",discordId,discordId,JSON.stringify({pc:label||current.label||""}));
      }
      store.run(`UPDATE hermes_devices SET token_hash=?,hw_machine=?,hw_board=?,hw_disk=?,hw_cpu=?,hw_gpu=?,label=?,app_version=?,last_seen_at=?,last_ip=? WHERE id=?`,
        hash,hw.machine,hw.board,hw.disk,hw.cpu,hw.gpu,label||current.label,version||current.app_version,now,String(ip).slice(0,64),current.id);
    }else{
      store.run(`INSERT INTO hermes_devices(discord_id,token_hash,hw_machine,hw_board,hw_disk,hw_cpu,hw_gpu,label,app_version,created_at,last_seen_at,last_ip)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,discordId,hash,hw.machine,hw.board,hw.disk,hw.cpu,hw.gpu,label,version,now,now,String(ip).slice(0,64));
    }
    store.run("UPDATE hermes_login_codes SET used_at=? WHERE code_hash=?",now,code.code_hash);
    // Cada ativação fica na auditoria com o IP: muitas por semana, ou IPs alternando, é sinal de PC clonado
    // (o MachineGuid vem do app e dá para copiar). O /admin/hermes mostra a contagem dos últimos 7 dias.
    store.audit("hermes.ativar",null,discordId,JSON.stringify({ip:String(ip).slice(0,64),pc:label}));
    return {token,recibo:issueReceipt(discordId,hw.machine,license,now),conta:profile(discordId),licenca:licenseView(license)};
  });
}

function deviceByToken(header){
  const m=/^Bearer ([a-f0-9]{64})$/.exec(String(header||""));
  if(!m||!TOKEN.test(m[1]))throw new HermesError(401,"sessao_encerrada","Entre de novo com o Discord.");
  const row=store.row("SELECT * FROM hermes_devices WHERE token_hash=?",sha("hermes-token:"+m[1]));
  if(!row)throw new HermesError(401,"sessao_encerrada","Entre de novo com o Discord.");
  if(row.revoked_at)throw new HermesError(401,"sessao_encerrada",row.revoked_reason==="troca de PC pelo jogador"?"A sua conta foi ligada a outro PC.":"O acesso deste PC foi encerrado pela organização.");
  return row;
}

/** POST /api/hermes/renovar (Bearer) {pc, versao}: confere PC e licença e devolve um recibo novo. */
function renew(header,body,{ip="",now=Date.now()}={}){
  const device=deviceByToken(header);
  const hw=cleanHardware(body?.pc);
  if(!sameDevice(fromRow(device),hw))throw new HermesError(409,"outro_pc","Este login pertence a outro PC. Entre de novo com o Discord.",{conta:profile(device.discord_id),pc_atual:device.label||"Outro PC",pode_trocar:false});
  const license=licenseOf(device.discord_id,now);
  if(!license.active)noLicense(device.discord_id,license);
  const version=cleanVersion(body?.versao);
  // O MachineGuid fica o do login (é o que vai assinado no recibo). Placa-mãe e disco acompanham o PC
  // (troca de SSD ou de placa aos poucos, com o mesmo Windows), mas peça vazia (leitura do Windows que
  // falhou) nunca apaga o valor gravado.
  store.run("UPDATE hermes_devices SET hw_board=?,hw_disk=?,hw_cpu=?,hw_gpu=?,app_version=?,last_seen_at=?,last_ip=? WHERE id=?",
    hw.board||device.hw_board,hw.disk||device.hw_disk,hw.cpu,hw.gpu,version||device.app_version,now,String(ip).slice(0,64),device.id);
  return {recibo:issueReceipt(device.discord_id,device.hw_machine,license,now),conta:profile(device.discord_id),licenca:licenseView(license)};
}

/** POST /api/hermes/sair (Bearer): apaga o token deste PC. O PC continua sendo o da conta (sair não libera troca). */
function logout(header){
  let device;
  try{device=deviceByToken(header);}catch{return {saiu:true};}
  store.run("UPDATE hermes_devices SET token_hash=NULL WHERE id=?",device.id);
  return {saiu:true};
}

// ---- painel da staff -----------------------------------------------------------------------------------
// Contas do painel: compra do Hermes, PC ligado ou decisão da staff.
const PANEL_IDS=`SELECT o.discord_id AS id FROM orders o JOIN products p ON p.id=o.product_id WHERE p.slug LIKE 'hermes-%' AND o.status IN ('paid','refunded','cancelled')
  UNION SELECT discord_id FROM hermes_devices UNION SELECT discord_id FROM hermes_accounts`;
function panelIds(){
  return new Set([
    ...store.all("SELECT DISTINCT o.discord_id AS id FROM orders o JOIN products p ON p.id=o.product_id WHERE p.slug LIKE 'hermes-%' AND o.status IN ('paid','refunded','cancelled')").map(r=>r.id),
    ...store.all("SELECT DISTINCT discord_id AS id FROM hermes_devices").map(r=>r.id),
    ...store.all("SELECT discord_id AS id FROM hermes_accounts").map(r=>r.id),
    ...store.all(`SELECT DISTINCT discord_id AS id FROM boxes WHERE ${BOX_HIDRA}`).map(r=>r.id),
  ].filter(id=>ID.test(String(id||""))));
}
/**
 * Licença de cada conta do painel lida em lote (otimização do servidor, 2026-12-06): antes eram 2 consultas por
 * conta só para a licença. A decisão é a MESMA função decideLicense de licenseOf, com as mesmas linhas: compras
 * pagas na mesma ordem (COALESCE(paid_at,created_at), id) e a linha de hermes_accounts. Sem cache: lido na hora.
 */
function licensesFor(ids,now=Date.now()){
  const orders=new Map(),accounts=new Map();
  for(const o of store.all(`SELECT o.discord_id,p.slug,o.paid_at,o.created_at FROM orders o JOIN products p ON p.id=o.product_id
    WHERE o.status='paid' AND p.slug LIKE 'hermes-%' ORDER BY COALESCE(o.paid_at,o.created_at),o.id`)){
    if(!orders.has(o.discord_id))orders.set(o.discord_id,[]);
    orders.get(o.discord_id).push({slug:o.slug,paid_at:o.paid_at,created_at:o.created_at});
  }
  for(const a of store.all("SELECT * FROM hermes_accounts"))accounts.set(a.discord_id,a);
  // Auditoria 2026-12-12: os dias de bônus de afiliado entram aqui também (como em licenseOf).
  const bonus=new Map();
  for(const b of store.all(`SELECT discord_id,'bonus' slug,settled_at paid_at,settled_at created_at,bonus_days days,1 bonus FROM affiliate_commissions
    WHERE status='liberada' AND bonus_days>0
    UNION ALL SELECT discord_id,'bonus',${BOX_EM},${BOX_EM},premio_valor,1 FROM boxes WHERE ${BOX_HIDRA}`)){if(!bonus.has(b.discord_id))bonus.set(b.discord_id,[]);const {discord_id,...row}=b;bonus.get(discord_id).push(row);}
  const out=new Map();
  for(const id of ids)out.set(id,{license:decideLicense({orders:withBonus(orders.get(id)||[],bonus.get(id)||[]),account:accounts.get(id),staff:config.adminIds.has(String(id)),now}),account:accounts.get(id)});
  return out;
}
/** Quantas contas têm licença ativa comprada ou dada (sem contar a equipe). Card do /admin. */
function activeCount(now=Date.now()){
  let n=0;
  for(const {license} of licensesFor(panelIds(),now).values())if(license.active&&!license.staff)n++;
  return n;
}
/** Contas com compra do Hermes, PC ligado ou decisão da staff (mais recentes primeiro). */
function adminList({q="",now=Date.now()}={}){
  const ids=panelIds();
  const term=String(q||"").trim().toLowerCase();
  // Ativações dos últimos 7 dias por conta (uma leitura só da auditoria): quantas e de quantos IPs.
  const recent=new Map();
  for(const a of store.all("SELECT actor,metadata FROM audit_logs WHERE event='hermes.ativar' AND created_at>=datetime('now','-7 days')")){
    const entry=recent.get(a.actor)||{count:0,ips:new Set()};
    entry.count++;
    try{const ip=JSON.parse(a.metadata).ip;if(ip)entry.ips.add(String(ip));}catch{}
    recent.set(a.actor,entry);
  }
  // Uma leitura por tabela para o painel inteiro (antes: 6 consultas por conta).
  const users=new Map(store.all(`SELECT * FROM user_accounts WHERE discord_id IN (${PANEL_IDS})`).map(u=>[u.discord_id,u]));
  const devices=new Map();
  for(const d of store.all("SELECT * FROM hermes_devices WHERE revoked_at IS NULL ORDER BY id DESC"))if(!devices.has(d.discord_id))devices.set(d.discord_id,d);
  const refunds=new Map(store.all(`SELECT o.discord_id,COUNT(*) AS n FROM orders o JOIN products p ON p.id=o.product_id
    WHERE p.slug LIKE 'hermes-%' AND o.status IN ('refunded','cancelled') GROUP BY o.discord_id`).map(r=>[r.discord_id,r.n]));
  const licenses=licensesFor(ids,now);
  const rows=[];
  for(const id of ids){
    const who=profileFrom(id,users.get(id));
    if(term&&!id.includes(term)&&!who.nome.toLowerCase().includes(term)&&!who.usuario.toLowerCase().includes(term))continue;
    const act=recent.get(id);
    const {license,account}=licenses.get(id);
    rows.push({id,who,license,device:devices.get(id),account,ativacoes_7d:act?act.count:0,ips_7d:act?act.ips.size:0,refunds:refunds.get(id)||0});
  }
  rows.sort((a,b)=>Number(b.device?.last_seen_at||0)-Number(a.device?.last_seen_at||0)||a.who.nome.localeCompare(b.who.nome));
  return rows;
}
/** HIDRA Optimizer permanente dado pela organização (prêmio da Box Singularidade). Não mexe em licença revogada. */
function liberarParaSempre(discordId,now=Date.now()){
  if(!ID.test(String(discordId||"")))throw new HermesError(400,"conta_invalida","Conta inválida.");
  touchAccount(String(discordId),{granted_until:LIFETIME_END},now);
}
function adminAction(action,discordId,{days=0,reason="",actor="",now=Date.now()}={}){
  if(!ID.test(String(discordId||"")))throw new HermesError(400,"conta_invalida","Conta inválida.");
  const id=String(discordId);
  if(action==="revogar"){
    // O token do PC continua: a próxima renovação recebe "sem licença" com o motivo (o app mostra o porquê).
    touchAccount(id,{revoked_at:now,revoked_reason:cleanLabel(reason)||"Licença revogada pela organização."},now);
  }else if(action==="reativar"){
    touchAccount(id,{revoked_at:null,revoked_reason:""},now);
  }else if(action==="dias"){
    const n=Math.trunc(Number(days));
    if(!(n>=1&&n<=3650))throw new HermesError(400,"dias_invalidos","Escolha de 1 a 3650 dias.");
    const base=Math.max(Number(accountRow(id)?.granted_until||0),licenseOf(id,now).endsAt||0,now);
    // Vitalício (HERMES MAX) já não vence: não passa do fim fixo (o app não lê data depois do ano 9999).
    touchAccount(id,{granted_until:Math.min(base+n*DAY,LIFETIME_END)},now);
  }else if(action==="tirar-dias"){
    touchAccount(id,{granted_until:0},now);
  }else if(action==="soltar-pc"){
    store.run("UPDATE hermes_devices SET revoked_at=?,revoked_reason='PC solto pela organização',token_hash=NULL WHERE discord_id=? AND revoked_at IS NULL",now,id);
    touchAccount(id,{last_swap_at:0},now);
  }else throw new HermesError(400,"acao_invalida","Ação desconhecida.");
  store.audit("hermes."+action,id,actor||"staff",JSON.stringify({...(action==="dias"?{dias:Math.trunc(Number(days))}:{}),...(reason?{motivo:cleanLabel(reason)}:{})}));
  return true;
}

module.exports={liberarParaSempre,HermesError,PLAN_DAYS,LIFETIME_SLUGS,LIFETIME_END,bonusOrders,RECEIPT_DAYS,REFUND_WINDOW,SHORT_RECEIPT,CODE_TTL,SWAP_COOLDOWN,parseTime,purchasedUntil,decideLicense,licenseOf,cleanHardware,samePc,
  issueReceipt,publicKeyBase64,resetKeyCache,signText,authorizeDevice,createLoginCode,activate,renew,logout,adminList,activeCount,adminAction,profile,licenseView,accountId};
