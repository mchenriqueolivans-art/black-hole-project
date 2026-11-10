"use strict";
// Validação de entrada centralizada para as rotas (Plano Mestre, Fase 2).
// Uma entrada inválida vira HttpError com status e código estáveis; a rota
// nunca repassa mensagem interna (SQL, stack) ao cliente.
const games=require("./games");

class HttpError extends Error{
  constructor(status,code,message){
    super(message);
    this.status=status;
    this.code=code;
  }
}
const bad=(code,message)=>new HttpError(400,code,message);

/** Inteiro positivo vindo de URL ou formulário. */
function positiveId(value,label="Identificador"){
  const text=String(value??"");
  const n=Number(text);
  if(!/^\d{1,15}$/.test(text)||!Number.isSafeInteger(n)||n<1)throw bad("invalid_id",`${label} inválido.`);
  return n;
}
function discordId(value){
  const text=String(value??"");
  if(!/^\d{16,22}$/.test(text))throw bad("invalid_discord_id","Identificador Discord inválido.");
  return text;
}
/** Jogo obrigatório. 'legacy' só passa quando a rota pede explicitamente. */
function gameId(value,{allowLegacy=false}={}){
  const game=games.findGame(value,{includeLegacy:allowLegacy});
  if(!game)throw bad("invalid_game","Jogo inválido.");
  return game.id;
}
/** Filtro opcional ?game=. Ausente => null. */
function optionalGame(value,options){
  return value===null||value===undefined||value===""?null:gameId(value,options);
}
/** Corpo JSON que precisa ser um objeto simples. */
function jsonObject(raw){
  let parsed;
  try{parsed=JSON.parse(raw);}catch{throw bad("invalid_json","Corpo JSON inválido.");}
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw bad("invalid_json","O corpo deve ser um objeto JSON.");
  return parsed;
}

module.exports={HttpError,positiveId,discordId,gameId,optionalGame,jsonObject};
