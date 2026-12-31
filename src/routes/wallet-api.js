"use strict";
/*
 * Carteira (dono, 2026-12-03): rotas JSON da janela do saldo no menu do topo. Entram em
 * routes/api.js: sessão obrigatória, CSRF e limite nas escritas. Erro de regra vira 400 com a
 * mensagem para a pessoa; erro do Mercado Pago vira 503 (o Cloudflare troca o corpo das respostas 502) sem detalhes internos.
 */
const wallet=require("../wallet");
const {HttpError}=require("../validate");

function safe(fn){
  return async ctx=>{
    try{return await fn(ctx);}
    catch(error){
      if(error instanceof HttpError)throw error;
      if(/Mercado Pago|Asaas|Checkout|Pagamentos desativados/i.test(String(error&&error.message||""))){
        console.error("[carteira]",String(error.message).slice(0,160));
        throw new HttpError(503,"payment_unavailable","O Pix ainda não está ligado no site. Fale com a organização.");
      }
      if(error&&(error.expose||/^[A-ZÀ-Ú]/.test(String(error.message||""))&&!/SQLITE|constraint|undefined|null|TypeError/i.test(String(error.message))))
        throw new HttpError(error.status||400,"rule",String(error.message).slice(0,200));
      throw error;
    }
  };
}
const me=ctx=>ctx.session.userId;
const body=ctx=>ctx.body||{};

const WALLET_ROUTES=[
  {method:"GET",pattern:/^\/api\/carteira$/,access:"member",run:safe(ctx=>wallet.summary(me(ctx)))},
  // Pix da parte da inscri\u00e7\u00e3o (dono, 12 Dez 2026): checkout do valor exato; ao cair, paga a parte sozinho.
  {method:"POST",pattern:/^\/api\/salas\/([1-9]\d{0,9})\/pagar-pix$/,access:"member",write:true,run:safe(ctx=>(wallet.requireMove(me(ctx)),require("../squads").payWithPix(me(ctx),Number(ctx.params[0]))))},
  // Doar para um jogador (dono, 13 Dez 2026): via=saldo desconta na hora; via=pix abre o checkout do valor exato.
  {method:"POST",pattern:/^\/api\/doar\/(\d{16,22})$/,access:"member",write:true,run:safe(ctx=>{const b=body(ctx);wallet.requireMove(me(ctx));
    const d=require("../doacoes");return b.via==="pix"?d.startPix(me(ctx),ctx.params[0],b.valor):d.give(me(ctx),ctx.params[0],b.valor,{senha:b.senha});})},
  {method:"POST",pattern:/^\/api\/carteira\/deposito$/,access:"member",write:true,run:safe(ctx=>(wallet.requireMove(me(ctx)),wallet.startDeposit(me(ctx),body(ctx).valor)))},
  {method:"POST",pattern:/^\/api\/carteira\/saque\/(\d{1,12})\/cancelar$/,access:"member",write:true,run:safe(ctx=>wallet.pedirCancelamento(me(ctx),ctx.params[0]))},
  {method:"POST",pattern:/^\/api\/carteira\/saque$/,access:"member",write:true,run:safe(ctx=>(wallet.requireMove(me(ctx)),wallet.withdraw(me(ctx),{amount:body(ctx).valor,pixKey:body(ctx).chave,senha:body(ctx).senha})))},
  // Primeiro uso do saque (dono, 29 Dez 2026): liga o CPF e cria a senha; o saldo pode sair 24 h depois.
  {method:"POST",pattern:/^\/api\/carteira\/senha$/,access:"member",write:true,run:safe(ctx=>(wallet.requireMove(me(ctx)),require("../senha-saque").cadastrar(me(ctx),{cpf:body(ctx).chave,senha:body(ctx).senha,repetir:body(ctx).repetir})))}
];
module.exports={WALLET_ROUTES};
