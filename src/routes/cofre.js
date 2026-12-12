"use strict";
// Cofre (dono, 2026-12-03): rotas do endereço secreto. Regras em src/cofre.js.
// Quem não pode entrar recebe exatamente o mesmo 404 de um endereço que não existe.
const crypto=require("node:crypto");
const {URLSearchParams}=require("node:url");
const cofre=require("../cofre");
const views=require("../../web/components/cofre");

const COOKIE="bh_cofre";
const EXTRA={"X-Robots-Tag":"noindex, nofollow, noarchive"};
const OK=new Set(["senha-criada","aberto","saque-travado","saque-pago","saque-recusado","deposito-aceito","deposito-recusado","fechado","limpo","saque-asaas","hidra-venda","comissao-cancelada"]);
const ERR=new Set(["senha","travado","resolvido","invalido","fraca","diferente","sem-senha","negado","csrf",
  "hh-codigo","hh-venda","cancelado-jogador","sem-trava","ja-travado","estorno","saldo-negativo","mp-desligado","sem-pagamento","mp-erro","mp-recusado","asaas-desligado","asaas-ja-enviado","asaas-incerto","asaas-erro","asaas-em-andamento"]);

function createCofreRoutes({send,redirect,errorPage,readBody,cookies}){
  const notFound=res=>errorPage(res,404,"Página não encontrada.");
  const setCookie=(token,age)=>`${COOKIE}=${token}; Max-Age=${age}; Path=${cofre.base()}; HttpOnly; Secure; SameSite=Strict`;
  const back=(res,kind,code,extra={})=>redirect(res,cofre.base()+"?"+kind+"="+encodeURIComponent(code),{...EXTRA,...extra});
  const csrfOk=(form,sess)=>{
    const v=String(form.get("csrf")||"");
    return /^[a-f0-9]{64}$/.test(v)&&/^[a-f0-9]{64}$/.test(String(sess.csrf||""))&&crypto.timingSafeEqual(Buffer.from(v,"hex"),Buffer.from(sess.csrf,"hex"));
  };

  async function handle(req,res,u,current){
    if(!cofre.isCofrePath(u.pathname))return false;
    const b=cofre.base(),method=req.method;
    // Sem sessão: segue o caminho de qualquer página (manda entrar), igual a um endereço inventado.
    if(!current)return false;
    if(!cofre.allowed(current.userId)){
      console.warn("[COFRE] conta sem permissão tentou abrir o cofre:",String(current.userId).slice(0,22));
      notFound(res);return true;
    }
    // Precisa da sessão de painel em dia (Discord com 2FA, 30 min sem uso derruba).
    if(!current.isAdmin){
      if(method==="GET"&&u.pathname===b){redirect(res,"/admin/login?next="+encodeURIComponent(b),EXTRA);return true;}
      errorPage(res,403,"Sua sessão de painel venceu. Entre de novo pelo Painel e volte ao cofre.");return true;
    }
    const token=cookies(req)[COOKIE]||"";
    const open=cofre.isUnlocked(token,current.userId,current.csrf);

    if(method==="GET"&&u.pathname===b){
      const ok=OK.has(u.searchParams.get("ok"))?u.searchParams.get("ok"):"";
      const err=ERR.has(u.searchParams.get("erro"))?u.searchParams.get("erro"):"";
      const page=cofre.canSetPassword()?views.setupPage(current,{err})
        :open?views.dashboard(current,cofre.overview(),{ok,err})
        :views.unlockPage(current,{ok,err});
      send(res,200,page,undefined,EXTRA);return true;
    }
    if(method!=="POST"){notFound(res);return true;}
    let form;
    try{form=new URLSearchParams(await readBody(req,4000));}
    catch{errorPage(res,413,"Envio grande demais.");return true;}
    if(!csrfOk(form,current)){back(res,"erro","csrf");return true;}
    const action=u.pathname.slice(b.length);
    const password=String(form.get("senha")||"");
    const reason=String(form.get("motivo")||"");
    try{
      if(action==="/criar-senha"){
        cofre.setPassword(current.userId,password,form.get("confirmar"));
        back(res,"ok","senha-criada");return true;
      }
      if(action==="/entrar"){
        const t=cofre.unlock(current.userId,current.csrf,password);
        back(res,"ok","aberto",{"Set-Cookie":setCookie(t,Math.floor(cofre.UNLOCK_MS/1000))});return true;
      }
      if(action==="/sair"){
        cofre.lock(token);
        back(res,"ok","fechado",{"Set-Cookie":setCookie("",0)});return true;
      }
      // Daqui para baixo o cofre precisa estar aberto.
      if(!open){back(res,"erro","negado");return true;}
      if(action==="/limpar"){
        cofre.clearRecords(current.userId,password);
        back(res,"ok","limpo");return true;
      }
      if(action==="/saque"){
        const what=String(form.get("acao")||"");
        if(what==="asaas"){await cofre.payWithAsaas(current.userId,password,form.get("id"));back(res,"ok","saque-asaas");return true;}
        cofre.decideWithdrawal(current.userId,password,form.get("id"),what,reason);
        back(res,"ok",what==="iniciar"?"saque-travado":what==="pagar"?"saque-pago":"saque-recusado");return true;
      }
      if(action==="/hidra-venda"){
        cofre.registerHidraSale(current.userId,password,{code:form.get("codigo"),amount:form.get("valor"),buyer:form.get("comprador")});
        back(res,"ok","hidra-venda");return true;
      }
      if(action==="/comissao-cancelar"){
        cofre.cancelCommission(current.userId,password,form.get("id"));
        back(res,"ok","comissao-cancelada");return true;
      }
      if(action==="/deposito"){
        const what=String(form.get("acao")||"");
        await cofre.decideDeposit(current.userId,password,form.get("id"),what,reason);
        back(res,"ok",what==="aceitar"?"deposito-aceito":"deposito-recusado");return true;
      }
    }catch(error){
      if(error&&error.expose&&ERR.has(error.code)){back(res,"erro",error.code);return true;}
      console.error("[COFRE]",String(error&&error.message||error).slice(0,200));
      back(res,"erro","invalido");return true;
    }
    notFound(res);return true;
  }
  return {handle};
}
module.exports={createCofreRoutes,COOKIE};
