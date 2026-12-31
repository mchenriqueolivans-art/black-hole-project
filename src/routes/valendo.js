"use strict";
/*
 * Rotas da Partida Valendo (dono, 20 Dez 2026). Ficam atrás do login da conta: account-http.js exige sessão e confere
 * o CSRF antes de chamar o POST daqui.
 *   GET  /jogo/:jogo/valendo   criar sala, procurar partida, salas abertas
 *   GET  /valendo/:id          a partida (lados, pagar, senha, resultado)
 *   POST /valendo/criar | entrar | pagar | pix | sair | resultado | squad | squad/entrar | squad/sair | squad/expulsar | convite/cancelar | procurar | parar
 *        | mudar (modo/valor com o squad montado) | convidar (chama amigo: popup de 15 s) | amigo (pedido de amizade) | codigo (sala)
 */
const pv=require("../partida-valendo");
const view=require("../../web/components/valendo");

const HUB_RE=/^\/jogo\/([a-z0-9-]{2,30})\/valendo$/;
const PARTIDA_RE=/^\/valendo\/(\d{1,9})$/;
const POSTS=new Set(["/valendo/criar","/valendo/entrar","/valendo/pagar","/valendo/pix","/valendo/sair","/valendo/resultado","/valendo/negar",
  "/valendo/squad","/valendo/squad/entrar","/valendo/squad/sair","/valendo/squad/expulsar","/valendo/convite/cancelar","/valendo/procurar","/valendo/pronto","/valendo/parar",
  "/valendo/mudar","/valendo/convidar","/valendo/amigo","/valendo/codigo",
  "/valendo/iniciar","/valendo/trocar","/valendo/remover","/valendo/lider","/valendo/editar","/valendo/cancelar","/valendo/assistir","/valendo/assistir/sair","/valendo/sala/convidar"]);
const isPath=path=>HUB_RE.test(path)||PARTIDA_RE.test(path)||POSTS.has(path);

const saldoDe=id=>{try{return Number(require("../referrals").balance(String(id)).available)||0;}catch{return 0;}};
const msg=error=>{
  if(error&&error.expose)return String(error.message);
  console.error("[valendo]",String(error&&error.message||error).slice(0,200));
  return "Não foi possível concluir agora. Tente de novo em instantes.";
};
// A primeira frase de cada aviso vira o título (web/components/valendo.js), então ela precisa ser curta.
const PROCURANDO="Procurando adversário. A gente avisa quando achar, mesmo em outra aba.",ACHOU="Partida encontrada! Quem deu Pronto e tem saldo já pagou.";
const q=(ok,erro)=>(ok?"?ok="+encodeURIComponent(ok):"")+(erro?(ok?"&":"?")+"erro="+encodeURIComponent(erro):"");

async function get(res,path,u,session,{send,errorPage}){
  const hub=HUB_RE.exec(path);
  if(hub){
    if(!pv.JOGOS.has(hub[1])){errorPage(res,404,"Partida Valendo ainda não existe nesse jogo.");return true;}
    res.setHeader("Cache-Control","no-store");
    // Partida já aberta/valendo: vai direto para a página dela (senha, resultado). Pagando: o lobby mostra o VS.
    const ativa=pv.ativaDe(session.userId);
    if(ativa&&ativa.status!=="pagando"){res.writeHead(303,{Location:"/valendo/"+ativa.id});res.end();return true;}
    send(res,200,view.hubPage(session,hub[1],{saldo:saldoDe(session.userId),ok:String(u.searchParams.get("ok")||"").slice(0,200),erro:String(u.searchParams.get("erro")||"").slice(0,200),
      modo:String(u.searchParams.get("modo")||""),valor:String(u.searchParams.get("valor")||""),filtro:String(u.searchParams.get("f")||""),
      abrir:["amigos","criar"].includes(u.searchParams.get("abrir"))?u.searchParams.get("abrir"):""}));
    return true;
  }
  const m=PARTIDA_RE.exec(path);
  if(m){
    const abrir=["amigos","editar","resultado"].includes(u.searchParams.get("abrir"))?u.searchParams.get("abrir"):"";
    pv.expirar();
    const p=pv.partida(Number(m[1]));
    if(!p){errorPage(res,404,"Partida não encontrada.");return true;}
    res.setHeader("Cache-Control","no-store");
    send(res,200,view.partidaPage(session,pv.ver(p,session.userId),{saldo:saldoDe(session.userId),ok:String(u.searchParams.get("ok")||"").slice(0,200),erro:String(u.searchParams.get("erro")||"").slice(0,200),abrir}));
    return true;
  }
  return false;
}

async function post(res,path,form,session,{redirect,payHandoff}){
  const me=session.userId,id=Number(form.get("id"));
  const jogo=String(form.get("jogo")||"el-rush");
  const hub="/jogo/"+(pv.JOGOS.has(jogo)?jogo:"el-rush")+"/valendo";
  const hubModo=hub+(form.get("por_time")?"?modo="+encodeURIComponent(String(form.get("por_time")).slice(0,2))+"&valor="+encodeURIComponent(String(form.get("valor")||"").slice(0,6)):"");
  const back=pid=>"/valendo/"+Number(pid);
  try{
    if(path==="/valendo/criar"){
      const p=pv.criarSala(me,{gameId:jogo,nome:form.get("nome"),senha:form.get("senha"),modoJogo:form.get("modo_jogo"),porTime:form.get("por_time"),
        jogadores:form.get("jogadores"),rodadas:form.get("rodadas"),opcoes:form.getAll("opcoes"),valor:form.get("valor"),salaJogo:form.get("sala"),
        paga:form.get("paga"),premioModo:form.get("premio_modo"),patrocinio:form.get("patrocinio")},
        {sairDaFila:form.get("sair_fila")==="1"});
      redirect(res,back(p.id)+q(p.paga==="capitao"?"Sala criada! O seu time inteiro está pago. Chame os amigos em Convidar amigos.":"Sala criada! A sua parte está paga. Chame a galera em Convidar amigos."));return true;
    }
    if(path==="/valendo/entrar"){const p=pv.entrar(me,id,form.get("lado"));redirect(res,back(p.id)+q(p.status==="liberada"?"Todos pagaram! A senha está liberada.":p.paga!=="capitao"?"Você entrou! A sua parte está paga."
      :pv.custoVaga(p,form.get("lado"))===0&&pv.ver(p,me).eu?.capitao?"Time aberto! Você pagou por todos. Chame os seus amigos.":"Você entrou! O capitão já pagou a sua vaga."));return true;}
    if(path==="/valendo/pagar"){const p=pv.pagar(me,id);redirect(res,(p.status==="pagando"?"/jogo/"+p.game_id+"/valendo":back(p.id))+q(p.status==="liberada"?"Todos pagaram! A senha está liberada.":"Pago. Esperando os outros jogadores."));return true;}
    if(path==="/valendo/pix"){
      const p=pv.partida(id);
      if(!p)throw Object.assign(new Error("Partida não encontrada."),{expose:true});
      const lado=Number(form.get("lado"))||null;
      // Capitão pagando tudo: o Pix é do time inteiro; vaga que ele já pagou entra direto, sem Pix.
      const custo=p.status==="aberta"?pv.custoVaga(p,lado):p.valor_cents;
      if(!custo){pv.entrar(me,p.id,lado);redirect(res,back(p.id)+q("Você entrou! O capitão já pagou a sua vaga."));return true;}
      const out=await require("../wallet").startDeposit(me,custo,{valendoId:p.id,valendoLado:lado,minCents:Math.min(500,custo)});
      if(out.simulated){const now=pv.partida(p.id);redirect(res,(now&&now.status==="pagando"?"/jogo/"+now.game_id+"/valendo":back(p.id))+q("Pix confirmado (teste)."));return true;}
      payHandoff(out.url,"pagamento com Pix");return true;
    }
    if(path==="/valendo/sair"){const p=pv.sair(me,id);redirect(res,(p.origem==="sala"?hub+"?modo=sala&":p.status==="cancelada"?back(p.id)+"?":hub+"?")+"ok="+encodeURIComponent("Você saiu da partida. O que você pagou voltou para a carteira."));return true;}
    if(path==="/valendo/resultado"){const p=pv.reportar(me,id,form.get("vencedor"),form.get("prova"));
      redirect(res,back(p.id)+q(p.status==="finalizada"?"Resultado confirmado. O prêmio já caiu na carteira de quem ganhou.":p.status==="disputa"?"Os capitães discordaram. A staff vai decidir.":"Resultado enviado. Esperando o outro capitão."));return true;}
    // Negar partida (dono, 29 Dez 2026): pausa a partida e o saque dos jogadores e leva para o ticket do Discord.
    if(path==="/valendo/negar"){const sit=require("../situacoes");sit.negar(me,id,form.get("motivo"));payHandoff(sit.ticketUrl(),"ticket do Discord");return true;}
    if(path==="/valendo/squad"){const f=pv.montarSquad(me,{gameId:jogo,porTime:form.get("por_time"),valor:form.get("valor")});
      redirect(res,hub+q(f.status==="procurando"?PROCURANDO:f.status==="achou"?ACHOU:"Squad criado. Chame seus amigos no +."));return true;}
    if(path==="/valendo/mudar"){const f=pv.mudarSquad(me,{porTime:form.get("por_time"),valor:form.get("valor")});
      redirect(res,hub+q(form.get("por_time")?"Modo trocado para "+pv.NOME_FILA[f.por_time]+".":"Valor trocado."));return true;}
    if(path==="/valendo/convidar"){const r=pv.convidar(me,form.get("para"),{gameId:jogo,porTime:form.get("por_time"),valor:form.get("valor")});
      redirect(res,hub+q("Chamamos "+r.para.name+". Quando aceitar, o cartão aparece aqui."));return true;}
    if(path==="/valendo/amigo"){const r=require("../social").requestFriend(me,null,String(form.get("alvo")||"").slice(0,40));
      redirect(res,hubModo+(hubModo.includes("?")?"&":"?")+"abrir=amigos&ok="+encodeURIComponent(r.status==="friend"?r.friend.name+" já é seu amigo. Agora é só chamar.":"Pedido enviado para "+r.friend.name+". Quando aceitar, aparece aqui."));return true;}
    // Sala personalizada: dono aperta JOGAR, troca de vaga, passa liderança, remove, edita, cancela; espectadores; convite.
    if(path==="/valendo/iniciar"){pv.iniciar(me,id);redirect(res,back(id)+q("Valendo! A senha da sala apareceu para todos."));return true;}
    if(path==="/valendo/trocar"){pv.trocar(me,id,form.get("lado"));redirect(res,back(id));return true;}
    if(path==="/valendo/remover"){pv.remover(me,id,form.get("alvo"));redirect(res,back(id)+q("Jogador removido. O que ele pagou voltou para a carteira dele."));return true;}
    if(path==="/valendo/lider"){pv.passarLideranca(me,id,form.get("alvo"));redirect(res,back(id)+q("Liderança passada."));return true;}
    if(path==="/valendo/editar"){pv.editarSala(me,id,{nome:form.get("nome"),senha:form.get("senha"),salaJogo:form.get("sala"),jogadores:form.get("jogadores"),
        rodadas:form.get("rodadas"),opcoes:form.getAll("opcoes")});redirect(res,back(id)+q("Sala atualizada."));return true;}
    if(path==="/valendo/cancelar"){pv.cancelarSala(me,id);redirect(res,hub+"?modo=sala&ok="+encodeURIComponent("Sala cancelada. Todos receberam de volta."));return true;}
    if(path==="/valendo/assistir"){pv.assistir(me,id);redirect(res,back(id)+q("Você está assistindo. A senha aparece quando o dono apertar JOGAR."));return true;}
    if(path==="/valendo/assistir/sair"){pv.pararDeAssistir(me,id);redirect(res,hub+"?modo=sala");return true;}
    if(path==="/valendo/sala/convidar"){const r=pv.convidarSala(me,id,form.get("para"));redirect(res,back(id)+q("Chamamos "+r.para.name+". O convite aparece para ele por 15 segundos."));return true;}
    if(path==="/valendo/codigo"){const p=pv.partidaPorCodigo(form.get("codigo"));redirect(res,back(p.id));return true;}
    if(path==="/valendo/squad/entrar"){pv.entrarSquad(me,form.get("codigo"));redirect(res,hub+q("Você entrou no squad."));return true;}
    if(path==="/valendo/squad/sair"){pv.sairSquad(me);redirect(res,hub+q("Você saiu do squad."));return true;}
    // Capitão (dono, 30 Dez 2026): tirar alguém do squad e cancelar um convite ainda sem resposta.
    if(path==="/valendo/squad/expulsar"){const r=pv.expulsarDoSquad(me,form.get("alvo"));redirect(res,hub+q(r.alvo.name+" saiu do squad. A vaga está livre de novo."));return true;}
    if(path==="/valendo/convite/cancelar"){const r=pv.cancelarConvite(me,form.get("para"));redirect(res,hub+q("Convite cancelado. "+r.para.name+" não vai mais ver o seu chamado."));return true;}
    if(path==="/valendo/procurar"){const f=pv.procurar(me,id);redirect(res,hub+q(f&&f.status==="achou"?ACHOU:PROCURANDO));return true;}
    if(path==="/valendo/pronto"){const sim=form.get("sim")!=="0";pv.marcarPronto(me,id,sim,{valor:form.get("valor_cents"),porTime:form.get("por_time")});redirect(res,hub+q(sim?"Você está pronto.":"Pronto retirado."));return true;}
    if(path==="/valendo/parar"){pv.pararBusca(me);redirect(res,hub+q("Busca parada."));return true;}
  }catch(error){
    const where=path==="/valendo/criar"?hub+"?modo=sala&abrir=criar":path==="/valendo/editar"?back(id)+"?abrir=editar"
      :path==="/valendo/sala/convidar"?back(id)+"?abrir=amigos":path==="/valendo/codigo"?hub+"?modo=sala"
      :path==="/valendo/amigo"||path==="/valendo/convidar"?hubModo+(hubModo.includes("?")?"&":"?")+"abrir=amigos"
      :path==="/valendo/squad"?hubModo:path.startsWith("/valendo/squad")||path==="/valendo/convite/cancelar"||["/valendo/procurar","/valendo/pronto","/valendo/parar","/valendo/mudar"].includes(path)||!id?hub:back(id);
    redirect(res,where+(where.includes("?")?"&":"?")+"erro="+encodeURIComponent(msg(error)));return true;
  }
  return false;
}

module.exports={isPath,get,post};
