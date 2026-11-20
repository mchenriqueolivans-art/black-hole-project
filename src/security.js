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
  const match = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/.exec(String(input).trim());
  if (!match) throw new Error("Data deve estar no formato DD/MM/AAAA HH:mm (horário da Bahia).");
  const [,dd,mm,yyyy,hh,minute] = match.map(Number);
  const utc = Date.UTC(yyyy, mm-1, dd, hh+3, minute);
  const local = new Date(utc-3*3600*1000);
  if (local.getUTCFullYear() !== yyyy || local.getUTCMonth()+1 !== mm || local.getUTCDate() !== dd || local.getUTCHours() !== hh || local.getUTCMinutes() !== minute) {
    throw new Error("Data ou horário inválido.");
  }
  if (utc < Date.now() - 60000) throw new Error("O campeonato deve ocorrer no futuro.");
  return new Date(utc).toISOString();
}
function money(cents) { return new Intl.NumberFormat("pt-BR", {style:"currency",currency:"BRL"}).format(cents/100); }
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
module.exports = { signatureValid, verifiedWebhook, html, publicName, cleanName, parseRoster, parseLocalDate, money, fmtDate, fmtDay, fmtDayTime };
