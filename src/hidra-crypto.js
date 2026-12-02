"use strict";
/*
 * Hidra AC — prints e telagens criptografados no disco (dono, 2026-12-02: "foca na segurança").
 * AES-256-GCM com a chave da variável HIDRA_DATA_KEY (64 caracteres hex = 32 bytes), que fica nas
 * variáveis do app na Square Cloud — fora do disco e fora dos snapshots. Quem copiar a pasta data/
 * não abre os prints nem os relatórios dos jogadores sem a chave.
 *
 * Formato do arquivo: "HAC1" + IV (12 bytes) + tag (16 bytes) + dados cifrados. Arquivo sem o prefixo
 * é antigo (sem criptografia) e continua abrindo. Sem a variável, grava sem criptografia (como antes)
 * e o painel avisa.
 */
const crypto=require("node:crypto");
const MAGIC=Buffer.from("HAC1");

function key(){
  const hex=String(process.env.HIDRA_DATA_KEY||"").trim();
  return /^[a-f0-9]{64}$/i.test(hex)?Buffer.from(hex,"hex"):null;
}
const enabled=()=>Boolean(key());

/** Cifra (se houver chave). */
function seal(plain){
  const k=key();
  if(!k)return plain;
  const iv=crypto.randomBytes(12);
  const c=crypto.createCipheriv("aes-256-gcm",k,iv);
  const body=Buffer.concat([c.update(plain),c.final()]);
  return Buffer.concat([MAGIC,iv,c.getAuthTag(),body]);
}
/** Decifra arquivo cifrado; arquivo antigo (sem prefixo) volta como está. Lança se a chave faltar ou não bater. */
function open(buf){
  if(!Buffer.isBuffer(buf)||buf.length<MAGIC.length||!buf.subarray(0,4).equals(MAGIC))return buf;
  const k=key();
  if(!k)throw new Error("Arquivo criptografado e HIDRA_DATA_KEY não configurada.");
  const iv=buf.subarray(4,16),tag=buf.subarray(16,32);
  const d=crypto.createDecipheriv("aes-256-gcm",k,iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(32)),d.final()]);
}

module.exports={seal,open,enabled};
