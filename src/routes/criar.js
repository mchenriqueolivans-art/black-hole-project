"use strict";
/*
 * Rotas de /criar (dono, 17 Dez 2026): o jogador cria o próprio campeonato. Ficam atrás do login da conta
 * (account-http.js já exige sessão e confere o CSRF antes de chamar o POST daqui).
 *   GET  /criar            -> tela com as abas Campeonato e Anti-cheat
 *   GET  /criar/meu/:id    -> campeonato criado (publicar, anti-cheat, chave e prompt da API)
 *   POST /criar            -> cria (gasta o crédito de R$ 1,00)
 *   POST /criar/publicar   -> abre as inscrições
 *   POST /criar/chave      -> gera outra chave da API
 *   POST /criar/queda      -> lançamento rápido da queda da vez (colocação e abates de cada time)
 * A taxa é paga em /loja/carteira ou /loja/comprar com origem=criar (account-http.js), como o Hidra Controle.
 */
const C=require("../criar-campeonato");
const P=require("../hidra-painel");
const licensing=require("../licensing");
const referrals=require("../referrals");
const view=require("../../web/components/criar");

const PLANOS=["hidra-controle-7-dias","hidra-controle-vitalicio"];
// Jogos com criação de campeonato pelo site: ligados no /admin/jogos (função criarSite). No launcher, todos.
const R=require("../jogo-recursos");
const jogoDoSite=v=>R.tem(String(v||""),"criarSite")?String(v):"";
const MEU_RE=/^\/criar\/meu\/(\d{1,9})$/;

// Pix do prêmio do campeonato (dono, 18 Dez 2026): /loja/premio/:id abre no navegador (o launcher manda /loja para fora).
const PREMIO_RE=/^\/loja\/premio\/(\d{1,9})$/;
const isCriarPath=path=>path==="/criar"||path==="/crie-seu-campeonato"||path==="/criar/publicar"||path==="/criar/cancelar"||path==="/criar/chave"||path==="/criar/queda"||MEU_RE.test(path)||PREMIO_RE.test(path);
function paginaPremio(session,id,extra={}){
  const PC=require("../painel-campeonato");
  let t;
  try{t=PC.dono(session.userId,id);}catch{return null;}
  const caixa=require("../camp-pagamentos").caixa(require("../store").tournament(t.id));
  return require("../../web/components/checkout").premioPixPage(session,{t,caixa,...extra});
}

async function dados(session,extra={}){
  const userId=session.userId;
  const planos=PLANOS.map(s=>licensing.product(s)).map(p=>p&&p.active?p:null);
  let saldo=0;
  try{saldo=Number(referrals.balance(userId).available)||0;}catch{/* carteira indisponível: mostra R$ 0 */}
  return {credito:C.creditoLivre(userId),saldo,acesso:await P.acesso(userId),lista:C.meus(userId).filter(t=>t.status!=="cancelled"),planos,...extra};
}
const mensagem=error=>{
  if(error instanceof C.CriarError)return error.message;
  console.error("[criar]",String(error&&error.message||error).slice(0,200));
  return "Não foi possível concluir agora. Tente de novo em instantes.";
};

function paginaMeu(session,id,extra={}){
  const t=C.meu(session.userId,id);
  if(!t||t.status==="cancelled")return null;   // apagado no painel: não aparece mais em lugar nenhum
  let quedas=null;
  try{quedas=C.quedas(t);}catch(error){console.error("[criar] quedas",String(error&&error.message||error).slice(0,200));}
  return view.meuPage(session,t,{...extra,quedas,eventos:t.resultado==="api"?C.envios(t.id):[]});
}

/** GET. Devolve true quando atendeu. */
async function get(res,path,u,session,{send,errorPage}){
  res.setHeader("Cache-Control","no-store");
  const pm=PREMIO_RE.exec(path);
  if(pm){
    const html=paginaPremio(session,Number(pm[1]),{ok:u.searchParams.get("ok")==="1"});
    if(!html){errorPage(res,404,"Campeonato não encontrado.");return true;}
    send(res,200,html);return true;
  }
  // Tela de entrada no site (dono, 19 Dez 2026): igual à aba CRIAR do launcher; pelo site só o El Rush.
  if(path==="/crie-seu-campeonato"){
    const store=require("../store");
    const criou=Boolean(store.row(`SELECT 1 x FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id WHERE c.owner_id=? AND t.status<>'cancelled' LIMIT 1`,String(session.userId)));
    let ativo=false;try{ativo=require("../painel-campeonato").temAtivo(session.userId);}catch{ativo=false;}
    const preco=Number((C.produto()||{}).price_cents||100);
    const jid=jogoDoSite(u.searchParams.get("jogo"))||R.primeiro("criarSite");
    send(res,200,require("../../web/components/crie").crieSeuCampeonatoPage({preco,criou,ativo,jogo:require("../games").findGame(jid),gratis:C.gratis(jid)}));
    return true;
  }
  if(path==="/criar"){
    const aba=u.searchParams.get("aba")==="anticheat"?"anticheat":"campeonato";
    const ok="";
    const erro=u.searchParams.get("erro")?"Não foi possível pagar a taxa agora. Confira o seu saldo e tente de novo.":"";
    // ?jogo=el-rush (vindo do site): o formulário mostra só esse jogo, já escolhido.
    const soJogo=jogoDoSite(u.searchParams.get("jogo"));
    const livre=soJogo&&C.gratis(soJogo)?{credito:"gratis"}:{};
    send(res,200,view.criarPage(session,await dados(session,{aba,ok,erro,soJogo,...livre})));
    return true;
  }
  const m=MEU_RE.exec(path);
  if(m){
    const n=Number(u.searchParams.get("queda"))||0;
    const adiou=Number(u.searchParams.get("adiou"))||0;
    const ok=u.searchParams.get("publicado")==="1"?"Campeonato publicado: as inscrições estão abertas."+(adiou>0&&adiou<=99999?" O horário do Dia 1 já tinha passado, então todos os dias foram adiados "+adiou+" min.":""):n>0&&n<=50?"Queda "+n+" lançada e publicada no ranking.":"";
    const html=paginaMeu(session,Number(m[1]),{ok});
    if(!html){errorPage(res,404,"Campeonato não encontrado.");return true;}
    send(res,200,html);
    return true;
  }
  return false;
}

/** POST (CSRF já conferido). Devolve true quando atendeu. */
async function post(res,path,form,session,{send,redirect,payHandoff=null}){
  res.setHeader("Cache-Control","no-store");
  const userId=session.userId;
  const pm=PREMIO_RE.exec(path);
  if(pm){
    const id=Number(pm[1]);
    try{
      const out=await require("../camp-pagamentos").iniciarPix(userId,id,String(form.get("valor")||""));
      // A CSP (form-action 'self') bloqueia o redirect do formulário para fora: página de passagem, como a loja.
      if(out&&out.url){
        if(!/^https:\/\/[^\s"'<>]+$/i.test(String(out.url)))throw new Error("Endereço do pagamento inválido.");
        if(payHandoff)payHandoff(out.url,"Mercado Pago");else redirect(res,out.url);
        return true;
      }
      redirect(res,`/loja/premio/${id}?ok=1`);return true;
    }catch(error){
      const known=error&&(error.expose||error instanceof require("../painel-campeonato").PainelCampError||error instanceof require("../camp-pagamentos").CampPagError);
      if(!known)console.error("[premio-pix]",String(error&&error.message||error).slice(0,200));
      const html=paginaPremio(session,id,{error:known?String(error.message).slice(0,200):"O Pix não abriu agora. Tente de novo em instantes."});
      if(!html){send(res,404,"Campeonato não encontrado.");return true;}
      send(res,200,html);return true;
    }
  }
  if(path==="/criar"){
    try{
      const r=C.criar(userId,form,{acesso:await P.acesso(userId)});
      // O token só existe agora: a resposta é a própria página do campeonato (sem redirecionar).
      send(res,200,paginaMeu(session,r.tournament.id,{token:r.token||"",ok:"Campeonato criado como rascunho. Revise e publique quando quiser."}));
    }catch(error){
      send(res,error instanceof C.CriarError?error.status:500,view.criarPage(session,await dados(session,{erro:mensagem(error),aba:"campeonato"})));
    }
    return true;
  }
  if(path==="/criar/publicar"){
    const id=Number(form.get("id"));
    try{
      const pub=C.publicar(userId,id);
      redirect(res,"/criar/meu/"+id+"?publicado=1"+(pub&&pub.adiouMin?"&adiou="+Math.min(99999,Number(pub.adiouMin)||0):""));
    }catch(error){
      const html=paginaMeu(session,id,{erro:error instanceof C.CriarError?error.message:String(error&&error.message||"Não foi possível publicar agora.").slice(0,200)});
      send(res,html?422:404,html||view.criarPage(session,await dados(session,{erro:"Campeonato não encontrado."})));
    }
    return true;
  }
  // Cancelar o rascunho na prévia (dono, 18 Dez 2026): mesma regra do "Apagar campeonato" do painel (devolve a taxa).
  if(path==="/criar/cancelar"){
    const id=Number(form.get("id"));
    const t=C.meu(userId,id);
    if(!t||t.status!=="draft"){
      const html=paginaMeu(session,id,{erro:"Só dá para cancelar aqui enquanto o campeonato é rascunho. Depois de publicado, use o Painel Hidra Controle."});
      send(res,html?422:404,html||view.criarPage(session,await dados(session,{erro:"Campeonato não encontrado."})));
      return true;
    }
    try{
      const msg=require("../painel-campeonato").executar(userId,"apagar",form);
      send(res,200,view.criarPage(session,await dados(session,{ok:msg.replace("Campeonato apagado.","Campeonato cancelado.").replace(" As inscrições pagas voltaram para a carteira de cada jogador.",""),aba:"campeonato"})));
    }catch(error){
      send(res,422,paginaMeu(session,id,{erro:mensagem(error)}));
    }
    return true;
  }
  if(path==="/criar/queda"){
    const id=Number(form.get("id"));
    try{
      const n=C.lancarQueda(userId,id,form);
      redirect(res,"/criar/meu/"+id+"?queda="+n+"#quedas");
    }catch(error){
      const html=paginaMeu(session,id,{erro:mensagem(error)});
      send(res,html?422:404,html||view.criarPage(session,await dados(session,{erro:"Campeonato não encontrado."})));
    }
    return true;
  }
  if(path==="/criar/chave"){
    const id=Number(form.get("id"));
    try{
      const token=C.girarToken(userId,id);
      send(res,200,paginaMeu(session,id,{token,ok:"Chave nova criada. A anterior deixou de valer."}));
    }catch(error){
      const html=paginaMeu(session,id,{erro:mensagem(error)});
      send(res,html?422:404,html||view.criarPage(session,await dados(session,{erro:"Campeonato não encontrado."})));
    }
    return true;
  }
  return false;
}

module.exports={isCriarPath,get,post,dados};
