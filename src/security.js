"use strict";
const { createHmac, timingSafeEqual } = require("node:crypto");

function signatureValid({ signature, requestId, dataId, secret, now = Date.now() }) {
  if (!signature || !requestId || !dataId || !secret) return false;
  const parts = Object.create(null);
  for (const part of signature.split(",")) {
    const i = part.indexOf("=");
    if (i > 0) parts[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  const { ts, v1 } = parts;
  if (!/^\d{10,13}$/.test(ts || "") || !/^[a-f0-9]{64}$/i.test(v1 || "")) return false;
  const stamp = Number(ts) * (ts.length === 10 ? 1000 : 1);
  if (Math.abs(now - stamp) > 10 * 60 * 1000) return false;
  const manifest = `id:${String(dataId).toLowerCase()};request-id:${requestId};ts:${ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest();
  return timingSafeEqual(expected, Buffer.from(v1, "hex"));
}
function verifiedWebhook({signature,requestId,queryId,body,secret,now=Date.now()}) {
  const topic=String(body?.type||"");
  if(!["payment","order"].includes(topic)) throw new Error("Tipo de webhook não suportado.");
  const bodyId=String(body?.data?.id||"").trim(),urlId=String(queryId||"").trim();
  if(!bodyId||!urlId||bodyId!==urlId) throw new Error("Identificador do webhook diverge entre query e corpo.");
  if(!signatureValid({signature,requestId,dataId:urlId,secret,now})) throw new Error("Assinatura de webhook inválida.");
  return {topic,resourceId:urlId,requestId:String(requestId)};
}
function html(input) {
  return String(input == null ? "" : input).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
}
function publicName(s) { return String(s || "").trim().replace(/@/g, "@\u200b").slice(0,100); }
// Escapa a marca\u00e7\u00e3o do Discord (negrito, links mascarados, cita\u00e7\u00f5es, cabe\u00e7alhos, emojis)
// em texto vindo de usu\u00e1rios: o texto aparece literal e nunca vira link falso.
const discordText = s => String(s == null ? "" : s).replace(/[\\*_~`|>#[\]()<:-]/g, "\\$&");
// Controles de direção (U+202A-202E, U+2066-2069, U+200E, U+200F, U+061C) saem do texto gravado: com U+202E,
// "moc.eplog" aparece como "golpe.com". Vale para a mensagem do chat, nome e TAG de guilda e nome de time.
// U+200C/U+200D e os seletores de variante ficam: fazem parte de emoji composto (revisão, 2026-12-06).
const BIDI_CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const semDirecao = s => String(s == null ? "" : s).replace(BIDI_CONTROLS, "");
function cleanName(s, max = 48) {
  const value = String(s || "").normalize("NFKC").trim().replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ");
  if (value.length < 2 || value.length > max) throw new Error(`Nome deve ter entre 2 e ${max} caracteres.`);
  return value;
}
function parseRoster(input, size, captain) {
  if (!Number.isInteger(size) || size < 1 || size > 10) throw new Error("Tamanho de equipe inválido.");
  const roster = String(input || "").split(/\r?\n|,/).map(x => x.trim()).filter(Boolean);
  if (!roster.length) roster.push(captain);
  if (roster.length > size) throw new Error(`Máximo de ${size} jogadores nesta equipe.`);
  const clean = roster.map(name => cleanName(name, 40));
  if (new Set(clean.map(x => x.toLocaleLowerCase("pt-BR"))).size !== clean.length) throw new Error("Jogadores repetidos na escalação.");
  return clean;
}
function parseLocalDate(input) {
  // Aceita o seletor do navegador (AAAA-MM-DDTHH:mm) e o que a pessoa costuma digitar
  // (10/12/2027 16:30, 10/12/2027 às 16h30, 1/2/2027, 9:05). Sempre horário da Bahia.
  const invalid = "Escolha a data e o horário do campeonato (exemplo: 10/12/2027 16:30, horário da Bahia).";
  const text = String(input==null?"":input).trim();
  // Texto longo é recusado antes da regex (nenhuma data válida passa de 40 caracteres).
  if (text.length > 40) throw new Error(invalid);
  const iso = /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(text);
  // Sem \s* repetidos em sequência: cada trecho opcional começa por um caractere fixo.
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(?:,\s*)?(?:(?:às|as)\s*)?(\d{1,2})(?::|h)(\d{2})$/i.exec(text);
  if (!iso && !br) throw new Error(invalid);
  const [dd,mm,yyyy,hh,minute] = iso ? [iso[3],iso[2],iso[1],iso[4],iso[5]].map(Number) : [br[1],br[2],br[3],br[4],br[5]].map(Number);
  const utc = Date.UTC(yyyy, mm-1, dd, hh+3, minute);
  const local = new Date(utc-3*3600*1000);
  if (local.getUTCFullYear() !== yyyy || local.getUTCMonth()+1 !== mm || local.getUTCDate() !== dd || local.getUTCHours() !== hh || local.getUTCMinutes() !== minute) {
    throw new Error("Data ou horário inválido.");
  }
  if (utc < Date.now() - 60000) throw new Error("O campeonato deve ocorrer no futuro.");
  return new Date(utc).toISOString();
}
function money(cents) { return new Intl.NumberFormat("pt-BR", {style:"currency",currency:"BRL"}).format(cents/100); }
/** Valor para <input type="datetime-local">, no horário da Bahia: "2027-12-10T16:30". */
function inputDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {timeZone:"America/Bahia", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hour12:false}).formatToParts(d).map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour==="24"?"00":p.hour}:${p.minute}`;
}
function fmtDate(iso) { return new Intl.DateTimeFormat("pt-BR", {timeZone:"America/Bahia", dateStyle:"short",timeStyle:"short"}).format(new Date(iso)); }
// Datas para LER (padrão do site): "10 Dez"; com o ano quando não é o ano corrente.
const MONTHS_SHORT = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
function dayParts(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("pt-BR", {timeZone:"America/Bahia", day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", hour12:false})
    .formatToParts(d).filter(p => p.type !== "literal").map(p => [p.type, p.value]));
  const thisYear = new Intl.DateTimeFormat("pt-BR", {timeZone:"America/Bahia", year:"numeric"}).format(new Date());
  return {day:Number(parts.day), month:MONTHS_SHORT[Number(parts.month)-1], year:parts.year, time:parts.hour+":"+parts.minute, sameYear:parts.year === thisYear};
}
function fmtDay(iso) { const p = dayParts(iso); return p ? p.day+" "+p.month+(p.sameYear ? "" : " "+p.year) : ""; }
function fmtDayTime(iso) { const p = dayParts(iso); return p ? p.day+" "+p.month+(p.sameYear ? "" : " "+p.year)+" · "+p.time : ""; }
/** Horário de uma queda (round_settings.scheduled_at): gravado no horário da Bahia, sem fuso ("2026-12-20T21:00"). */
function fmtRoundTime(s) { return s ? fmtDayTime(String(s)+":00-03:00") : ""; }
/** CURRENT_TIMESTAMP do SQLite ("2026-12-20 21:00:00"), que vem em UTC. */
function fmtSqlTime(s) { return s ? fmtDayTime(String(s).replace(" ","T")+(/[zZ]|[+-]\d\d:?\d\d$/.test(String(s)) ? "" : "Z")) || "—" : "—"; }
module.exports = {inputDateTime, signatureValid, verifiedWebhook, html, publicName, discordText, semDirecao, cleanName, parseRoster, parseLocalDate, money, fmtDate, fmtDay, fmtDayTime, fmtRoundTime, fmtSqlTime };
