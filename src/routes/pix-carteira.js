"use strict";
// Página do Pix da carteira (dono, 29 Dez 2026): /carteira/pix/N e /carteira/pix/N/status. Só quem abriu o
// depósito vê; para os outros é o mesmo 404 de um endereço que não existe.
const kit=require("../http-kit");
const mpPix=require("../mp-pix");
const pixAsaas=require("../asaas-carteira");
const PATH=/^\/carteira\/pix\/([1-9]\d{0,14})(\/status)?$/;

/** Para onde a pessoa volta depois de pagar: o mesmo lugar do Pix de sempre. */
function volta(d){
  if(d.donate_to)return "/perfil/"+encodeURIComponent(d.donate_to)+"?doacao=ok";
  if(d.room_id)return "/sala/"+Number(d.room_id);
  if(d.plan_guild_id)return "/guilda/"+Number(d.plan_guild_id)+"/plano";
  if(d.valendo_id)return "/valendo/"+Number(d.valendo_id);
  return "/?carteira=deposito";
}
function situacao(d,p){
  if(d.status==="approved")return "pago";
  if(d.status==="review")return "analise";
  if(d.status!=="pending")return "cancelado";
  return p&&Date.now()<Number(p.ate)?"aberto":"vencido";
}
function pagina(d,p){
  const c=require("../../web/components/index");
  const {html:h,money}=require("../security");
  const s=situacao(d,p),aberto=s==="aberto";
  const TEXTO={pago:["Pix recebido","Pronto, seu pagamento caiu."],analise:["Pix em análise","Recebemos o seu Pix e a equipe está conferindo."],
    vencido:["Pix vencido","Não pague este código. Se você já pagou, espere: esta tela confirma sozinha."],cancelado:["Pix cancelado","Este pagamento não vale mais."]};
  const pagar=aberto?`<img class="bh-pix-qr" src="data:image/png;base64,${h(p.img)}" alt="QR Code do Pix" width="240" height="240">
      <label class="bh-pix-code"><span>Pix copia e cola</span><textarea readonly rows="3" data-pix-codigo>${h(p.copia)}</textarea></label>
      <button type="button" class="bh-btn bh-pix-copy" data-pix-copiar>Copiar código</button>
      <p class="bh-pix-wait" role="status" data-pix-aviso>Esperando o pagamento. Confirma sozinho.</p>
      <p class="bh-pix-time">Vale por <b data-pix-tempo>30:00</b></p>`:"";
  const [t,sub]=aberto?["Pague com Pix","Abra o app do seu banco e leia o QR Code, ou copie o código."]:TEXTO[s];
  const body=`<section class="bh-pix" data-pix="${Number(d.id)}" data-pix-estado="${s}" data-pix-ate="${Number(p&&p.ate)||0}" data-pix-volta="${h(volta(d))}">
    <h1 data-pix-titulo>${h(t)}</h1><p class="bh-pix-valor">${h(money(d.amount_cents))}</p><p class="bh-pix-sub" data-pix-sub>${h(sub)}</p>
    <div class="bh-pix-pagar" data-pix-pagar>${pagar}</div>
    <a class="bh-pix-volta" href="${h(volta(d).split("?")[0])}">Voltar</a></section>`;
  return c.page({title:"Pix",body,styles:["pix.css"],scripts:["ui/pix.js"],motion:false});
}
async function handle(req,res,u,current){
  const m=PATH.exec(u.pathname);
  if(!m)return false;
  if(req.method!=="GET"&&req.method!=="HEAD"){kit.errorPage(res,405,"Método não permitido.");return true;}
  const eu=current&&current.userId;
  const ler=()=>pixAsaas.deposito(m[1],eu)||mpPix.deposito(m[1],eu);
  let d=ler(),p=null;
  const doAsaas=Boolean(d&&String(d.preference_id).startsWith("asaasqr:"));
  if(!d){m[2]?kit.json(res,404,{error:"not_found"}):kit.errorPage(res,404,"Página não encontrada.");return true;}
  if(doAsaas){
    if(d.status==="pending"){
      try{await pixAsaas.conferir(d);}catch(e){console.error("[Asaas] página do Pix",d.id,String(e&&e.message||e).slice(0,120));}
      d=ler()||d;
    }
    p=pixAsaas.pix(d.id);
  }else if(d.status==="pending"){
    try{p=await mpPix.conferir(d);}
    catch(e){console.error("[Pix no site] conferir",d.id,String(e&&e.message||e).slice(0,120));
      if(m[2])kit.json(res,503,{error:"unavailable"});else kit.errorPage(res,503,"Não deu para abrir o Pix agora. Atualize a página.");return true;}
    d=ler()||d;
  }
  if(m[2])kit.json(res,200,{estado:situacao(d,p)});
  else kit.send(res,200,pagina(d,p));
  return true;
}
module.exports={handle,volta,situacao};
