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

// Caminhos que iniciam/encerram sessão: voltar para eles após o login criaria um laço.
const NO_RETURN=["/entrar","/entrar/discord","/login","/cadastrar","/sair","/admin/login","/admin/callback","/admin/logout","/recuperar-conta"];
/**
 * Destino de retorno após o login. Só aceita caminho INTERNO do próprio site;
 * qualquer coisa que possa levar a outro domínio vira null (sem open redirect).
 */
function safeReturnPath(value){
  if(typeof value!=="string"||value.length<1||value.length>300)return null;
  // "/x" sim; "//host", "/\host", barras invertidas, espaços e caracteres de controle não.
  if(value[0]!=="/"||value[1]==="/"||/[\\\s\u0000-\u001f\u007f]/.test(value))return null;
  let url;
  try{url=new URL(value,"http://interno.invalid");}catch{return null;}
  if(url.origin!=="http://interno.invalid"||url.username||url.password)return null;
  const path=url.pathname;
  // A normalização pode transformar "/..//host" em "//host": confere o resultado, não só a entrada.
  if(path.startsWith("//")||path.startsWith("/api/")||NO_RETURN.includes(path))return null;
  // /@nick/ir/LINK leva direto (302) para um site de fora escolhido pelo dono do @: depois do login
  // isso viraria "entrou no site oficial e caiu numa página falsa". Nunca é destino de retorno.
  if(/^\/@[^/]*\/ir(?:\/|$)/i.test(path))return null;
  return path+url.search;
}

module.exports={HttpError,positiveId,discordId,gameId,optionalGame,jsonObject,safeReturnPath};
