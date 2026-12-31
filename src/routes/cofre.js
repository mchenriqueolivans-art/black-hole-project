"use strict";
// Cofre (dono, 2026-12-03): rotas do endereço secreto. Regras em src/cofre.js.
// Desde 27 Dez 2026 tem 3 abas: Cofre (saques e depósitos), Financeiro e Jogadores.
// Quem não pode entrar recebe exatamente o mesmo 404 de um endereço que não existe.
const crypto=require("node:crypto");
const {URLSearchParams}=require("node:url");
const cofre=require("../cofre");
const views=require("../../web/components/cofre");

const COOKIE="bh_cofre";
const EXTRA={"X-Robots-Tag":"noindex, nofollow, noarchive"};
const OK=new Set(["senha-criada","aberto","saque-travado","saque-pago","saque-recusado","deposito-aceito","deposito-recusado","fechado","limpo","saque-asaas","saque-mp","saque-mp-liberado","hidra-venda","comissao-cancelada","saque-cancelado","senha-zerada"]);
const ERR=new Set(["mps-desligado","mp-ja-enviado","mp-em-andamento","mp-incerto","mps-erro","outro-meio","senha","travado","resolvido","invalido","fraca","diferente","sem-senha","negado","csrf",
  "hh-codigo","hh-venda","cancelado-jogador","cancelar-pedido","sem-trava","ja-travado","estorno","saldo-negativo","em-situacao","mp-desligado","sem-pagamento","mp-erro","mp-recusado","asaas-desligado","asaas-ja-enviado","asaas-incerto","asaas-erro","asaas-em-andamento","sem-senha-saque"]);

function createCofreRoutes({send,redirect,errorPage,readBody,cookies}){
  // As 3 abas (dono, 27 Dez 2026): Cofre (endereço puro), Financeiro e Jogadores. Só estas voltam depois da senha.
  const ABA=/^\/(?:financeiro|jogadores(?:\/\d{16,22})?)$/;
  const abaOk=v=>ABA.test(String(v||""))?String(v):"";
  const notFound=res=>errorPage(res,404,"Página não encontrada.");
  const setCookie=(token,age)=>`${COOKIE}=${token}; Max-Age=${age}; Path=${cofre.base()}; HttpOnly; Secure; SameSite=Strict`;
  const back=(res,kind,code,extra={},{aba="",q=""}={})=>redirect(res,cofre.base()+abaOk(aba)+"?"+kind+"="+encodeURIComponent(code)+q,{...EXTRA,...extra});
  const csrfOk=(form,sess)=>{
    const v=String(form.get("csrf")||"");
    return /^[a-f0-9]{64}$/.test(v)&&/^[a-f0-9]{64}$/.test(String(sess.csrf||""))&&crypto.timingSafeEqual(Buffer.from(v,"hex"),Buffer.from(sess.csrf,"hex"));
  };

  /** Financeiro e Jogadores: só com o cofre aberto. Fechado, pede a senha e volta para a aba pedida. */
  function aba(req,res,u,current,open){
    const b=cofre.base(),sub=u.pathname.slice(b.length),detalhe=sub==="/financeiro/detalhe";
    if(!detalhe&&!abaOk(sub)){notFound(res);return true;}
    if(!open||cofre.canSetPassword()){
      if(detalhe)send(res,401,"fechado","text/plain; charset=utf-8",EXTRA);
      else redirect(res,b+"?volta="+encodeURIComponent(sub),EXTRA);
      return true;
    }
    // Fundo Preto ou Branco: o botão grava o cookie bh_fin_tema e a página já vem no tema certo (sem piscar).
    const tema=/(?:^|;\s*)bh_fin_tema=branco(?:;|$)/.test(String(req.headers.cookie||""))?"branco":"preto";
    const p=String(u.searchParams.get("p")||"");
    const ok=OK.has(u.searchParams.get("ok"))?u.searchParams.get("ok"):"",err=ERR.has(u.searchParams.get("erro"))?u.searchParams.get("erro"):"";
    if(detalhe){
      const d=require("../fin-detalhe").detalhe(String(u.searchParams.get("t")||""),p);
      if(!d){notFound(res);return true;}
      send(res,200,require("../../web/components/financeiro").detalheHtml(d),undefined,EXTRA);return true;
    }
    if(sub==="/financeiro"){
      const te=u.searchParams.get("taxa_erro"),TE=require("../fin-taxas").ERROS;
      const taxaMsg=u.searchParams.get("taxa")==="ok"?{ok:"Taxa salva. O lucro já foi recalculado."}:te?{erro:Object.hasOwn(TE,te)?TE[te]:"Não deu para salvar a taxa."}:null;
      send(res,200,require("../../web/components/financeiro").adminFinanceiro(current,require("../financeiro").painel(p),{tema,taxaMsg,ok,err,pagar:Number(u.searchParams.get("pagar"))||0}),undefined,EXTRA);return true;
    }
    const J=require("../jogador-adm"),V=require("../../web/components/jogador-adm"),id=sub.split("/")[2];
    if(!id){send(res,200,V.adminJogadores(current,J.lista({filtro:String(u.searchParams.get("f")||"todos"),q:String(u.searchParams.get("q")||""),pagina:Number(u.searchParams.get("pag"))||1}),{tema}),undefined,EXTRA);return true;}
    const d=J.perfil(id,{periodo:p||"mes"});
    if(!d){send(res,404,V.semConta(current,{tema}),undefined,EXTRA);return true;}
    J.registraVisita(current.userId,d.id);
    send(res,200,V.adminJogador(current,d,{tema,ok,err}),undefined,EXTRA);return true;
  }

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
      if(method==="GET"&&(u.pathname===b||abaOk(u.pathname.slice(b.length)))){redirect(res,"/admin/login?next="+encodeURIComponent(u.pathname),EXTRA);return true;}
      errorPage(res,403,"Sua sessão de painel venceu. Entre de novo pelo Painel e volte ao cofre.");return true;
    }
    const token=cookies(req)[COOKIE]||"";
    const open=cofre.isUnlocked(token,current.userId,current.csrf);

    if(method==="GET"&&u.pathname===b){
      const ok=OK.has(u.searchParams.get("ok"))?u.searchParams.get("ok"):"";
      const err=ERR.has(u.searchParams.get("erro"))?u.searchParams.get("erro"):"";
      const page=cofre.canSetPassword()?views.setupPage(current,{err})
        :open?views.dashboard(current,cofre.overview(),{ok,err,pagar:Number(u.searchParams.get("pagar"))||0})
        :views.unlockPage(current,{ok,err,volta:abaOk(u.searchParams.get("volta"))});
      send(res,200,page,undefined,EXTRA);return true;
    }
    if(method==="GET")return aba(req,res,u,current,open);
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
        const t=cofre.unlock(current.userId,current.csrf,password),volta=abaOk(form.get("volta"));
        const cookie={"Set-Cookie":setCookie(t,Math.floor(cofre.UNLOCK_MAX_MS/1000))};
        if(volta)redirect(res,b+volta,{...EXTRA,...cookie});else back(res,"ok","aberto",cookie);return true;
      }
      if(action==="/sair"){
        cofre.lock(token);
        back(res,"ok","fechado",{"Set-Cookie":setCookie("",0)});return true;
      }
      // Daqui para baixo o cofre precisa estar aberto.
      if(!open){back(res,"erro","negado",{},{q:abaOk(form.get("volta"))?"&volta="+encodeURIComponent(form.get("volta")):""});return true;}
      // Taxas do Financeiro (dono, 22 Dez 2026): adicionar (+), mudar o valor ou apagar.
      if(action==="/financeiro/taxa"){
        const T=require("../fin-taxas"),p=/^(dia|semana|ano)$/.test(String(form.get("p")||""))?"&p="+form.get("p"):"";
        const volta=q=>redirect(res,b+"/financeiro?"+q+p,EXTRA);
        try{
          const acao=String(form.get("acao")||"");
          if(acao==="adicionar")T.adicionar(current.userId,{nome:form.get("nome"),tipo:form.get("tipo"),valor:form.get("valor")});
          else if(acao==="mudar")T.editar(current.userId,Number(form.get("id")),{valor:form.get("valor"),nome:form.get("nome")});
          else if(acao==="apagar")T.remover(current.userId,Number(form.get("id")));
          else throw Object.assign(new Error("Ação inválida."),{codigo:"acao"});
          volta("taxa=ok");
        }catch(error){volta("taxa_erro="+encodeURIComponent(error&&T.ERROS[error.codigo]?error.codigo:"falhou"));}
        return true;
      }
      if(action==="/limpar"){
        cofre.clearRecords(current.userId,password);
        back(res,"ok","limpo");return true;
      }
      if(action==="/saque"){
        const what=String(form.get("acao")||""),wid=Number(form.get("id"))||0;
        const onde={aba:form.get("volta"),q:/^(dia|semana|ano)$/.test(String(form.get("p")||""))?"&p="+form.get("p"):""};
        const fim=(code,reabre=false)=>back(res,"ok",code,{},{...onde,q:onde.q+(reabre?"&pagar="+wid:"")});
        try{
          if(what==="asaas"){await cofre.payWithAsaas(current.userId,password,wid);fim("saque-asaas");return true;}
          // Saque automático pelo Mercado Pago (22 Dez 2026).
          if(what==="mercadopago"){await cofre.payWithMercadoPago(current.userId,password,wid);fim("saque-mp");return true;}
          if(what==="mp-tentar"){await cofre.retryMercadoPago(current.userId,password,wid);fim("saque-mp");return true;}
          if(what==="mp-caiu"||what==="mp-nao-saiu"){cofre.resolveMercadoPago(current.userId,password,wid,what.slice(3));fim(what==="mp-caiu"?"saque-pago":"saque-mp-liberado");return true;}
          cofre.decideWithdrawal(current.userId,password,form.get("id"),what,reason);
          // Travou: a janela abre de novo no 2º passo, agora com o CPF para fazer o Pix.
          fim(what==="iniciar"?"saque-travado":what==="pagar"?"saque-pago":what==="cancelar"?"saque-cancelado":"saque-recusado",what==="iniciar");return true;
        }catch(error){
          if(!(error&&error.expose&&ERR.has(error.code)))throw error;
          back(res,"erro",error.code,{},{...onde,q:onde.q+(error.code==="senha"&&["iniciar","pagar","asaas","mercadopago"].includes(what)?"&pagar="+wid:"")});return true;
        }
      }
      // Senha de saque esquecida ou conta invadida (dono, 29 Dez 2026): zera; as 24 h começam de novo no próximo cadastro.
      if(action==="/senha-saque"){
        const alvo=String(form.get("id")||""),onde={aba:"/jogadores/"+alvo};
        try{
          cofre.verify(current.userId,password);
          require("../senha-saque").zerar(current.userId,alvo,{tirarCpf:form.get("tirar_cpf")==="1"});
          back(res,"ok","senha-zerada",{},onde);
        }catch(error){
          const code=error&&error.codigo==="sem-senha"?"sem-senha-saque":error&&error.code;
          if(!ERR.has(code))throw error;
          back(res,"erro",code,{},onde);
        }
        return true;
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
