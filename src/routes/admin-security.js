"use strict";
/*
 * /admin/security — HIDRA Security no painel da organização (dono, 16 Dez 2026: "liberar os dias free pros mano,
 * igual otimizador"). Lista quem tem acesso ao Hidra Controle e dá/tira dias grátis. O login de admin e a hora do
 * painel já foram conferidos em http.js antes de chegar aqui.
 */
const crypto=require("node:crypto");
const {send,redirect,errorPage,readBody}=require("../http-kit");
const P=require("../hidra-painel");

const ID=/^\d{16,22}$/;
const sameCsrf=(presented,expected)=>/^[a-f0-9]{64}$/.test(String(presented||""))&&/^[a-f0-9]{64}$/.test(String(expected||""))&&
  crypto.timingSafeEqual(Buffer.from(presented,"hex"),Buffer.from(expected,"hex"));

async function handle(req,res,u,session){
  const p=u.pathname;
  if(p!=="/admin/security"&&p!=="/admin/security/acao")return false;
  const view=require("../../web/components/admin-security");
  if(p==="/admin/security"&&req.method==="GET"){
    send(res,200,view.page(session,{q:String(u.searchParams.get("q")||"").slice(0,60),ok:u.searchParams.get("ok")||"",erro:String(u.searchParams.get("erro")||"").slice(0,120)}));return true;
  }
  if(p==="/admin/security/acao"&&req.method==="POST"){
    const form=new URLSearchParams(await readBody(req,4096));
    if(!sameCsrf(form.get("csrf"),session.csrf)||req.headers["sec-fetch-site"]==="cross-site"){errorPage(res,403,"Token de segurança expirado. Abra o painel de novo.");return true;}
    const acao=String(form.get("acao")||""),id=String(form.get("conta")||"").trim();
    const q=String(form.get("q")||"").slice(0,60),back=q?"&q="+encodeURIComponent(q):"";
    if(!ID.test(id)||(acao!=="dias"&&acao!=="tirar-dias")){redirect(res,"/admin/security?erro="+encodeURIComponent("Confira o ID do Discord (só números).")+back);return true;}
    try{
      if(acao==="dias")P.darDias(id,form.get("dias"),String(session.userId));
      else P.tirarDias(id,String(session.userId));
    }catch(error){
      if(error instanceof P.PainelError){redirect(res,"/admin/security?erro="+encodeURIComponent(error.message)+back);return true;}
      throw error;
    }
    redirect(res,"/admin/security?ok="+encodeURIComponent(acao)+back);return true;
  }
  errorPage(res,405,"Método não permitido.");return true;
}

module.exports={handle};
