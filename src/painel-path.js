"use strict";
/*
 * Painel em endereço secreto (dono, 2026-12-03). Com PAINEL_PATH definido (24 a 64 letras/números):
 * - /PAINEL_PATH/... é atendido como /admin/... (o código do painel continua o mesmo por dentro);
 * - /admin e /admin/... digitados direto viram página inexistente (mesma resposta de endereço inventado);
 * - só /admin/callback continua: é o retorno do login do Discord, cadastrado no app do Discord;
 * - nas respostas para a organização, todo link/redirecionamento "/admin" sai trocado pelo endereço secreto.
 * Sem PAINEL_PATH (teste local) tudo segue em /admin como antes.
 */
function slug(){
  const s=String(process.env.PAINEL_PATH||"").trim().replace(/^\/+|\/+$/g,"");
  return /^[A-Za-z0-9_-]{24,64}$/.test(s)?s:"";
}
const base=()=>{const s=slug();return s?"/"+s:"";};
const HIDDEN="/__pagina-inexistente";

/** Troca o caminho de entrada. Devolve true quando o pedido veio pelo endereço secreto. */
function inbound(u){
  const b=base();
  if(!b)return false;
  const p=u.pathname;
  if(p===b||p.startsWith(b+"/")){u.pathname="/admin"+p.slice(b.length);return true;}
  if((p==="/admin"||p.startsWith("/admin/"))&&p!=="/admin/callback")u.pathname=HIDDEN;
  return false;
}
/** Troca "/admin" pelo endereço secreto em links do HTML e em redirecionamentos. */
function outward(text){
  const b=base();
  if(!b)return text;
  return String(text).replace(/(^|["'(=\s>])\/admin(?=[/"'?#\s)<]|$)/g,(_,pre)=>pre+b);
}
function outwardLocation(loc){
  const b=base();
  if(!b)return loc;
  return String(loc).replace(/^\/admin(?=[/?#]|$)/,b);
}
/** Liga a troca na resposta; ela só acontece se req.__painel ficar true. */
function attach(req,res){
  if(!base())return;
  const writeHead=res.writeHead.bind(res),end=res.end.bind(res);
  let html=false;
  res.writeHead=(code,headers,...rest)=>{
    if(req.__painel&&headers&&typeof headers==="object"&&!Array.isArray(headers)){
      if(headers.Location)headers.Location=outwardLocation(headers.Location);
      html=/text\/html/i.test(String(headers["Content-Type"]||""));
    }
    return writeHead(code,headers,...rest);
  };
  res.end=(body,...rest)=>{
    if(req.__painel&&html&&typeof body==="string")body=outward(body);
    return end(body,...rest);
  };
}
module.exports={base,inbound,outward,outwardLocation,attach,HIDDEN};
