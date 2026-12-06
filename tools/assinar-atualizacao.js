#!/usr/bin/env node
// Assina o indice da atualizacao automatica do Hidra AC (data/hidra/HidraAC.json) com a chave PRIVADA do dono.
//
// Uso:
//   node tools/assinar-atualizacao.js <caminho/HidraAC.json> [chave-privada.pem]
//   node tools/assinar-atualizacao.js --conferir-chave [chave-privada.pem]   (so confere se a chave e a certa)
//
// Chave padrao: C:\Users\Henrique\Videos\Black-Hole-Cup\Backups\HIDRA_UPDATE_KEY-GUARDAR-FORA-DO-SERVIDOR.pem
// (ou a variavel HIDRA_UPDATE_KEY_FILE). A chave NUNCA vai para o servidor, o GitHub ou o chat, e este script
// nunca imprime a chave.
//
// O que faz: le version/sha256/size do indice, confere (se as partes HidraAC.exe.NNN estiverem na mesma pasta) que
// o sha256 e o tamanho batem com elas, assina o texto
//   hidra-update|v1|{versao com 3 partes}|{sha256 hex minusculo}|{tamanho decimal}
// com ECDSA P-256/SHA-256 (formato IEEE P1363, base64) e grava no campo "sig" do proprio indice. Grava de volta
// tambem a versao com 3 partes, o sha256 em minusculas e o size como numero: o site confere a assinatura com o que
// esta no indice, entao "1.17.0.0" no indice com assinatura de "1.17.0" seria recusado.
// O app (Core/UpdateRules.cs) recusa oferta sem "sig" valida antes de baixar qualquer coisa.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Igual a UpdateRules.UpdatePublicKey no app. Se a chave privada nao gerar esta publica, nada e assinado.
const PUBLIC_KEY_SPKI_B64 =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE2y4Gm15lPqzmC6YuYglF6VZ/8uTxCrkYWxU/+lNimlReoCCuhR+U5PbAuQ6uyN2CVLpCG/fzdreO8Zh4ARvhbg==';

const DEFAULT_KEY = 'C:\\Users\\Henrique\\Videos\\Black-Hole-Cup\\Backups\\HIDRA_UPDATE_KEY-GUARDAR-FORA-DO-SERVIDOR.pem';

function fail(msg) {
  console.error('ERRO: ' + msg);
  process.exit(1);
}

/** "1.17" / "1.17.0" / "1.17.0.0" -> "1.17.0" (mesma regra do app: Version com 3 partes). */
function normalizeVersion(v) {
  const parts = String(v || '').trim().split('.');
  if (parts.length < 2 || parts.length > 4 || !parts.every((p) => /^\d+$/.test(p))) return null;
  const n = parts.map((p) => parseInt(p, 10));
  if (n.some((x) => !Number.isSafeInteger(x) || x > 2147483647)) return null;
  return `${n[0]}.${n[1]}.${parts.length >= 3 ? n[2] : 0}`;
}

/**
 * Normaliza version/sha256/size E grava de volta no proprio indice: o site monta o texto assinado com o que esta no
 * indice (m.version cru), entao "1.17.0.0" no indice com assinatura de "1.17.0" seria recusado pelo site sem aviso.
 */
function normalizeIndex(m) {
  const version = normalizeVersion(m.version);
  if (!version) fail('versao invalida no indice');
  const sha256 = String(m.sha256 || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) fail('sha256 invalido no indice');
  const size = Number(m.size);
  if (!Number.isSafeInteger(size) || size <= 0) fail('size invalido no indice');
  m.version = version;
  m.sha256 = sha256;
  m.size = size;
  return { version, sha256, size };
}

function signedText(version, sha256, size) {
  return `hidra-update|v1|${version}|${sha256}|${size}`;
}

function loadKey(keyPath) {
  if (!fs.existsSync(keyPath)) fail('chave privada nao encontrada em ' + keyPath);
  let key;
  try {
    key = crypto.createPrivateKey(fs.readFileSync(keyPath));
  } catch (e) {
    fail('nao deu para ler a chave privada (PEM): ' + e.message);
  }
  if (key.asymmetricKeyType !== 'ec' || (key.asymmetricKeyDetails || {}).namedCurve !== 'prime256v1') {
    fail('a chave precisa ser ECDSA P-256');
  }
  const pub = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
  if (pub !== PUBLIC_KEY_SPKI_B64) fail('esta chave NAO e a do app (a publica nao bate com a embutida no Hidra)');
  return key;
}

/** Confere sha256/size com as partes ao lado do indice, quando estao la. */
function checkParts(indexPath, m) {
  const parts = Array.isArray(m.parts) ? m.parts : null;
  if (!parts || parts.length === 0) {
    console.log('aviso: o indice nao lista "parts"; sha256/size nao conferidos com o arquivo');
    return;
  }
  const dir = path.dirname(indexPath);
  const names = parts.map((p) => (typeof p === 'string' ? p : p && (p.name || p.file)));
  if (names.some((n) => typeof n !== 'string' || n !== path.basename(n))) fail('nome de parte invalido no indice');
  const files = names.map((n) => path.join(dir, n));
  if (!files.every((f) => fs.existsSync(f))) {
    console.log('aviso: as partes nao estao ao lado do indice; sha256/size nao conferidos com o arquivo');
    return;
  }
  const h = crypto.createHash('sha256');
  let total = 0;
  for (const f of files) {
    const buf = fs.readFileSync(f);
    total += buf.length;
    h.update(buf);
  }
  const sha = h.digest('hex');
  if (sha !== m.sha256 || total !== m.size) fail(`as partes nao batem com o indice (sha ${sha.slice(0, 12)}..., ${total} bytes)`);
  console.log('partes conferidas: sha256 e tamanho batem');
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--conferir-chave') {
    loadKey(args[1] || process.env.HIDRA_UPDATE_KEY_FILE || DEFAULT_KEY);
    console.log('ok: a chave privada corresponde a chave publica embutida no Hidra');
    return;
  }
  const indexPath = args[0];
  if (!indexPath) fail('uso: node tools/assinar-atualizacao.js <caminho/HidraAC.json> [chave-privada.pem]');
  const keyPath = args[1] || process.env.HIDRA_UPDATE_KEY_FILE || DEFAULT_KEY;

  let raw;
  let m;
  try {
    raw = fs.readFileSync(indexPath, 'utf8');
    m = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (e) {
    fail('nao deu para ler o indice ' + indexPath + ': ' + e.message);
  }
  const before = m.version;
  const { version, sha256, size } = normalizeIndex(m);
  if (String(before) !== version) console.log(`versao do indice gravada como ${version} (era ${before})`);
  checkParts(indexPath, m);

  const key = loadKey(keyPath);
  const text = signedText(version, sha256, size);
  const sig = crypto.sign('sha256', Buffer.from(text, 'utf8'), { key, dsaEncoding: 'ieee-p1363' });
  const pub = crypto.createPublicKey({ key: Buffer.from(PUBLIC_KEY_SPKI_B64, 'base64'), format: 'der', type: 'spki' });
  if (!crypto.verify('sha256', Buffer.from(text, 'utf8'), { key: pub, dsaEncoding: 'ieee-p1363' }, sig)) {
    fail('a assinatura gerada nao confere (nada gravado)');
  }
  m.sig = sig.toString('base64');

  const indent = /\n[ \t]+"/.test(raw) ? 2 : 0;
  const out = JSON.stringify(m, null, indent) + (raw.endsWith('\n') ? '\n' : '');
  const tmp = indexPath + '.assinando';
  fs.writeFileSync(tmp, out, 'utf8');
  fs.renameSync(tmp, indexPath);
  console.log(`assinado: ${text}`);
  console.log('campos "version", "sha256", "size" e "sig" gravados em ' + indexPath);
}

if (require.main === module) main();

module.exports = { normalizeVersion, normalizeIndex, signedText };
