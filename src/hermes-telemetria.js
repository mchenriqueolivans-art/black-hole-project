"use strict";
/*
 * Telemetria do HIDRA Optimizer (dono, 14 Dez 2026): botão "Ativar Telemetria" nas Configurações do app.
 * Desligada por padrão; ligada, o app manda os erros do próprio HIDRA, a lista do que ele mudou no PC (sem os
 * valores) e o modelo do PC/versão do Windows, para a equipe corrigir bugs e um dia ajustar por PC.
 *
 * Segurança e privacidade:
 *  - Só aceita o app com login e licença ativa (mesmo crivo do download: token deste PC + mesmo PC).
 *  - Tudo é limitado (quantidade, tamanho, caracteres de controle) antes de gravar; nada vira HTML sem escapar.
 *  - Até REPORTS_PER_DAY envios por PC por dia; fica TTL_DAYS dias e só os KEEP_PER_DEVICE mais novos por PC.
 *  - O app já tira nome de usuário, SID e nome do PC do texto; aqui ainda se tira de novo o que escapar.
 */
const store=require("./store");

const TTL_DAYS=30;
const KEEP_PER_DEVICE=50;
const REPORTS_PER_DAY=24;
const MAX_ERRORS=10, MAX_ERROR_CHARS=8000;
const MAX_CHANGES=200, MAX_FIELD=300;

class TelemetryError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}

/** Texto limpo: sem caracteres de controle (exceto quebra de linha/tab), com o perfil do Windows escondido, cortado. */
function clean(value,max,{multiline=false}={}){
  let s=String(value??"");
  s=multiline?s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g," "):s.replace(/[\u0000-\u001f\u007f]/g," ");
  s=scrub(s);
  return s.length>max?s.slice(0,max):s;
}
/** Segunda barreira de privacidade: pastas de perfil e SIDs de conta do Windows. */
function scrub(s){
  return String(s)
    .replace(/([A-Za-z]:\\+Users\\+)[^\\/\r\n"'<>|]+/gi,"$1<usuario>")
    .replace(/(\/Users\/)[^\/\r\n"'<>|]+/g,"$1<usuario>")
    .replace(/S-1-5-21(-\d+){3,4}/g,"S-1-5-21-<conta>");
}
const STATUS=new Set(["Pending","Applied","Restored","Kept","Failed","Obsolete"]);

/** Valida o corpo do app e devolve só o que pode ser gravado. Lança TelemetryError 400 se vier torto. */
function sanitize(body){
  if(!body||typeof body!=="object")throw new TelemetryError(400,"pedido_invalido","Corpo inválido.");
  const r=body.resumo&&typeof body.resumo==="object"&&!Array.isArray(body.resumo)?body.resumo:{};
  const resumo={
    windows:clean(r.windows,120),build:clean(r.build,40),cpu:clean(r.cpu,120),
    gpu:(Array.isArray(r.gpu)?r.gpu:[]).slice(0,4).map(g=>clean(g,120)).filter(Boolean),
    ram_gb:Number.isFinite(Number(r.ram_gb))?Math.max(0,Math.min(4096,Math.round(Number(r.ram_gb)))):0,
    idioma:clean(r.idioma,10),
  };
  const erros=(Array.isArray(body.erros)?body.erros:[]).slice(0,MAX_ERRORS)
    .map(e=>clean(typeof e==="string"?e:"",MAX_ERROR_CHARS,{multiline:true})).filter(Boolean);
  const mudancas=(Array.isArray(body.mudancas)?body.mudancas:[]).slice(0,MAX_CHANGES).map(m=>{
    m=m&&typeof m==="object"&&!Array.isArray(m)?m:{};
    const status=STATUS.has(String(m.status))?String(m.status):"";
    const quando=Number.isFinite(Date.parse(String(m.quando||"")))?new Date(Date.parse(String(m.quando))).toISOString():"";
    return {acao:clean(m.acao,80),titulo:clean(m.titulo,MAX_FIELD),tipo:clean(m.tipo,40),alvo:clean(m.alvo,MAX_FIELD),
      status,quando,nota:clean(m.nota,MAX_FIELD)};
  }).filter(m=>m.acao||m.titulo);
  if(!erros.length&&!mudancas.length&&!resumo.windows&&!resumo.cpu)throw new TelemetryError(400,"vazio","Nada para enviar.");
  return {resumo,erros,mudancas};
}

/** Grava o relatório deste PC. device = linha de hermes_devices (já autorizada). */
function record(device,body,{now=Date.now(),version=""}={}){
  const data=sanitize(body);
  const today=store.row("SELECT COUNT(*) n FROM hermes_telemetry WHERE device_id=? AND created_at>?",Number(device.id),now-86400000).n;
  if(today>=REPORTS_PER_DAY)throw new TelemetryError(429,"muitos_envios","Limite de envios de hoje atingido.");
  const info=store.run(`INSERT INTO hermes_telemetry(device_id,discord_id,app_version,windows,cpu,errors_count,changes_count,payload,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`,Number(device.id),String(device.discord_id),clean(version,24),
    [data.resumo.windows,data.resumo.build].filter(Boolean).join(" · ").slice(0,160),data.resumo.cpu,
    data.erros.length,data.mudancas.length,JSON.stringify(data),now);
  // Só os mais novos por PC.
  store.run(`DELETE FROM hermes_telemetry WHERE device_id=? AND id NOT IN
    (SELECT id FROM hermes_telemetry WHERE device_id=? ORDER BY id DESC LIMIT ?)`,Number(device.id),Number(device.id),KEEP_PER_DEVICE);
  return {id:Number(info.lastInsertRowid),erros:data.erros.length,mudancas:data.mudancas.length};
}

/** Limpeza de hora em hora (src/http.js). */
function purgeOld(now=Date.now()){
  return store.run("DELETE FROM hermes_telemetry WHERE created_at<?",now-TTL_DAYS*86400000).changes||0;
}

/** Painel: últimos relatórios (com conta e PC). */
function adminList({limit=80}={}){
  return store.all(`SELECT t.id,t.device_id,t.discord_id,t.app_version,t.windows,t.cpu,t.errors_count,t.changes_count,t.created_at,
      d.label pc_label,a.display_name,a.username
    FROM hermes_telemetry t LEFT JOIN hermes_devices d ON d.id=t.device_id LEFT JOIN user_accounts a ON a.discord_id=t.discord_id
    ORDER BY t.id DESC LIMIT ?`,Math.max(1,Math.min(200,Number(limit)||80)));
}
/** Painel: um relatório inteiro. */
function adminGet(id){
  if(!/^\d{1,12}$/.test(String(id||"")))return null;
  const row=store.row(`SELECT t.*,d.label pc_label,a.display_name,a.username FROM hermes_telemetry t
    LEFT JOIN hermes_devices d ON d.id=t.device_id LEFT JOIN user_accounts a ON a.discord_id=t.discord_id WHERE t.id=?`,Number(id));
  if(!row)return null;
  let data={resumo:{},erros:[],mudancas:[]};
  try{data=JSON.parse(row.payload);}catch{/* fica vazio */}
  return {...row,data};
}

module.exports={TelemetryError,sanitize,record,purgeOld,adminList,adminGet,scrub,TTL_DAYS,KEEP_PER_DEVICE,REPORTS_PER_DAY};
