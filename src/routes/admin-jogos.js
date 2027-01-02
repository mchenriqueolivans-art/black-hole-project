"use strict";
/* /admin/jogos — liga e desliga as funções de cada jogo (src/jogo-recursos.js). Login de admin já conferido em http.js. */
const crypto=require("node:crypto");
const {send,redirect,errorPage,readBody}=require("../http-kit");
const R=require("../jogo-recursos");
const {findGame}=require("../games");

const sameCsrf=(presented,expected)=>/^[a-f0-9]{64}$/.test(String(presented||""))&&/^[a-f0-9]{64}$/.test(String(expected||""))&&
  crypto.timingSafeEqual(Buffer.from(presented,"hex"),Buffer.from(expected,"hex"));

async function handle(req,res,u,session){
  const p=u.pathname;
  if(p!=="/admin/jogos"&&p!=="/admin/jogos/acao")return false;
  const view=require("../../web/components/admin-jogos");
  if(p==="/admin/jogos"&&req.method==="GET"){
    send(res,200,view.page(session,{ok:String(u.searchParams.get("ok")||"").slice(0,160),erro:String(u.searchParams.get("erro")||"").slice(0,160)}));return true;
  }
  if(p==="/admin/jogos/acao"&&req.method==="POST"){
    const form=new URLSearchParams(await readBody(req,4096));
    if(!sameCsrf(form.get("csrf"),session.csrf)||req.headers["sec-fetch-site"]==="cross-site"){errorPage(res,403,"Token de segurança expirado. Abra o painel de novo.");return true;}
    const jogo=String(form.get("jogo")||""),recurso=String(form.get("recurso")||""),ligado=form.get("ligado")==="1";
    const g=findGame(jogo),r=R.RECURSOS.find(x=>x.id===recurso);
    if(!g||g.retired||!r){redirect(res,"/admin/jogos?erro="+encodeURIComponent("Jogo ou função inválida."));return true;}
    R.ligar(g.id,r.id,ligado,String(session.userId));
    redirect(res,"/admin/jogos?ok="+encodeURIComponent(`${r.nome} ${ligado?"ligada":"desligada"} em ${g.name}.`));return true;
  }
  errorPage(res,405,"Método não permitido.");return true;
}
module.exports={handle};
