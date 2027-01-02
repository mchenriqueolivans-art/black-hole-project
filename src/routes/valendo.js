"use strict";
/*
 * Rotas da Partida Valendo (dono, 20 Dez 2026). Ficam atrás do login da conta: account-http.js exige sessão e confere
 * o CSRF antes de chamar o POST daqui.
 *   GET  /jogo/:jogo/valendo   criar sala, procurar partida, salas abertas
 *   GET  /valendo/:id          a partida (lados, pagar, senha, resultado)
 *   POST /valendo/criar | entrar | pagar | pix | sair | resultado | squad | squad/entrar | squad/sair | squad/expulsar | convite/cancelar | procurar | parar
 *        | votar | sala/combinar | sala/aceitar (time da sala: capitão e quem paga) | revanche | chat | chat/denunciar
 *   GET  /valendo/:id/chat     mensagens novas do chat da partida (JSON)
 *        | mudar (modo/valor com o squad montado) | convidar (chama amigo: popup de 15 s) | amigo (pedido de amizade) | codigo (sala)
 */
const pv=require("../partida-valendo");
const view=require("../../web/components/valendo");

const HUB_RE=/^\/jogo\/([a-z0-9-]{2,30})\/valendo$/;
const PARTIDA_RE=/^\/valendo\/(\d{1,9})$/;
const POSTS=new Set(["/valendo/criar","/valendo/entrar","/valendo/pagar","/valendo/pix","/valendo/sair","/valendo/resultado","/valendo/negar",
  "/valendo/squad","/valendo/squad/codigo","/valendo/combinar","/valendo/squad/entrar","/valendo/squad/sair","/valendo/squad/expulsar","/valendo/convite/cancelar","/valendo/procurar","/valendo/pronto","/valendo/parar",
  "/valendo/mudar","/valendo/convidar","/valendo/amigo","/valendo/codigo",
  "/valendo/iniciar","/valendo/trocar","/valendo/remover","/valendo/lider","/valendo/cancelar","/valendo/assistir","/valendo/assistir/sair","/valendo/sala/convidar",
  "/valendo/vale","/valendo/votar","/valendo/sala/combinar","/valendo/sala/aceitar","/valendo/revanche","/valendo/chat","/valendo/chat/denunciar"]);
const CHAT_RE=/^\/valendo\/(\d{1,9})\/chat$/;
const isPath=path=>HUB_RE.test(path)||PARTIDA_RE.test(path)||CHAT_RE.test(path)||POSTS.has(path);
const json=(res,status,data)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});res.end(JSON.stringify(data));};

const saldoDe=id=>{try{return Number(require("../referrals").balance(String(id)).available)||0;}catch{return 0;}};
const msg=error=>{
  if(error&&error.expose)return String(error.message);
  console.error("[valendo]",String(error&&error.message||error).slice(0,200));
  return "Não foi possível concluir agora. Tente de novo em instantes.";
};
// A primeira frase de cada aviso vira o título (web/components/valendo.js), então ela precisa ser curta.
const PROCURANDO="Procurando adversário. A gente avisa quando achar, mesmo em outra aba.",ACHOU="Partida encontrada! Quem deu Pronto e tem saldo já pagou.";
/** paga_<id>=centavos e recebe_<id>=% do formulário viram {id: número}. */
const leMapa=(form,pre)=>{const o={};for(const [k,v] of form)if(k.startsWith(pre)&&/^\d{16,22}$/.test(k.slice(pre.length))&&/^\d{1,7}$/.test(String(v)))o[k.slice(pre.length)]=Number(v);return o;};
const q=(ok,erro)=>(ok?"?ok="+encodeURIComponent(ok):"")+(erro?(ok?"&":"?")+"erro="+encodeURIComponent(erro):"");

async function get(res,path,u,session,{send,errorPage}){
  const hub=HUB_RE.exec(path);
  if(hub){
    if(!pv.JOGOS.has(hub[1])){errorPage(res,404,"Partida Valendo ainda não existe nesse jogo.");return true;}
    res.setHeader("Cache-Control","no-store");
    // Partida já aberta/valendo: vai direto para a página dela (senha, resultado). Pagando: o lobby mostra o VS.
    const ativa=pv.ativaDe(session.userId);
    if(ativa&&ativa.status!=="pagando"){res.writeHead(303,{Location:"/valendo/"+ativa.id});res.end();return true;}
    // Fila de cada jogo é só dele (dono, 2 Jan 2027): quem tem squad ou partida em outro jogo volta para a tela daquele
    // jogo (a busca já só junta squads do mesmo jogo; assim a tela do Free Fire nunca mostra um squad do El Rush).
    const doJogo=(ativa&&ativa.game_id)||(pv.filaDe(session.userId)||{}).game_id;
    if(doJogo&&doJogo!==hub[1]&&pv.JOGOS.has(doJogo)){
      const g=require("../games").findGame(doJogo),msg=`Você já está na fila do ${g?g.name:doJogo}. Saia dela para jogar em outro jogo.`;
      res.writeHead(303,{Location:"/jogo/"+doJogo+"/valendo?erro="+encodeURIComponent(msg)});res.end();return true;}
    send(res,200,view.hubPage(session,hub[1],{saldo:saldoDe(session.userId),ok:String(u.searchParams.get("ok")||"").slice(0,200),erro:String(u.searchParams.get("erro")||"").slice(0,200),
      modo:String(u.searchParams.get("modo")||""),valor:String(u.searchParams.get("valor")||""),filtro:String(u.searchParams.get("f")||""),
      abrir:["amigos","criar"].includes(u.searchParams.get("abrir"))?u.searchParams.get("abrir"):""}));
    return true;
  }
  const ch=CHAT_RE.exec(path);
  if(ch){
    try{json(res,200,require("../chat-partida").ler(session.userId,Number(ch[1]),u.searchParams.get("apos")));}
    catch(error){json(res,error&&error.expose?error.status||400:500,{erro:msg(error)});}
    return true;
  }
  const m=PARTIDA_RE.exec(path);
  if(m){
    const abrir=["amigos","resultado"].includes(u.searchParams.get("abrir"))?u.searchParams.get("abrir"):"";
    pv.expirar();
    const p=pv.partida(Number(m[1]));
    if(!p){errorPage(res,404,"Partida não encontrada.");return true;}
    res.setHeader("Cache-Control","no-store");
    // A revanche desta partida já começou: quem joga vai direto para ela.
    const nova=p.status==="finalizada"?pv.revancheDe(p.id):null;
    if(nova&&pv.ATIVAS.includes(nova.status)&&pv.naSala(nova.id,session.userId)){res.writeHead(303,{Location:"/valendo/"+nova.id});res.end();return true;}
    send(res,200,view.partidaPage(session,pv.ver(p,session.userId),{saldo:saldoDe(session.userId),ok:String(u.searchParams.get("ok")||"").slice(0,200),erro:String(u.searchParams.get("erro")||"").slice(0,200),abrir}));
    return true;
  }
  return false;
}

async function post(res,path,form,session,{redirect,payHandoff}){
  const me=session.userId,id=Number(form.get("id"));
  const jogo=String(form.get("jogo")||require("../jogo-recursos").primeiro("valendo"));
  const hub="/jogo/"+(pv.JOGOS.has(jogo)?jogo:require("../jogo-recursos").primeiro("valendo"))+"/valendo";
  const hubModo=hub+(form.get("por_time")?"?modo="+encodeURIComponent(String(form.get("por_time")).slice(0,2))+"&valor="+encodeURIComponent(String(form.get("valor")||"").slice(0,6)):"");
  const back=pid=>"/valendo/"+Number(pid);
  // Chat da partida: responde em JSON, a tela não recarrega.
  if(path==="/valendo/chat"||path==="/valendo/chat/denunciar"){
    try{
      if(path==="/valendo/chat")json(res,200,{id:require("../chat-partida").mandar(me,id,form.get("texto"),form.get("time")==="1")});
      else{require("../social").report(me,Number(form.get("msg")),"chat da partida "+id);json(res,200,{ok:true});}
    }catch(error){json(res,400,{erro:msg(error)});}
    return true;
  }
  try{
    if(path==="/valendo/criar"){
      const p=pv.criarSala(me,{gameId:jogo,nome:form.get("nome"),senha:form.get("senha"),modoJogo:"clash",porTime:form.get("por_time"),   // só Clash (dono, 31 Dez 2026)
        rodadas:form.get("rodadas"),opcoes:form.getAll("opcoes"),valor:form.get("valor"),salaJogo:form.get("sala"),
        paga:form.get("paga"),premioModo:form.get("premio_modo"),patrocinio:form.get("patrocinio")},
        {sairDaFila:form.get("sair_fila")==="1"});
      redirect(res,back(p.id)+q(p.paga==="capitao"?"Sala criada! O seu time inteiro está pago. Chame os amigos em Convidar amigos.":"Sala criada! A sua parte está paga. Chame a galera em Convidar amigos."));return true;
    }
    if(path==="/valendo/entrar"){const p=pv.entrar(me,id,form.get("lado"));redirect(res,back(p.id)+q(p.status==="liberada"?"Todos pagaram! A senha está liberada.":p.paga!=="capitao"?"Você entrou! A sua parte está paga."
      :pv.custoVaga(p,form.get("lado"))===0&&pv.ver(p,me).eu?.capitao?"Time aberto! Você pagou por todos. Chame os seus amigos.":"Você entrou! O capitão já pagou a sua vaga."));return true;}
    if(path==="/valendo/pagar"){const p=pv.pagar(me,id,{vale:form.get("vale")==="1"});redirect(res,(p.status==="pagando"?"/jogo/"+p.game_id+"/valendo":back(p.id))+q(p.status==="liberada"?"Todos pagaram! A senha está liberada.":"Pago. Esperando os outros jogadores."));return true;}
    if(path==="/valendo/pix"){
      const p=pv.partida(id);
      if(!p)throw Object.assign(new Error("Partida não encontrada."),{expose:true});
      const lado=Number(form.get("lado"))||null;
      // Capitão pagando tudo: o Pix é do time inteiro; vaga que ele já pagou entra direto, sem Pix.
      const custo=p.status==="aberta"?pv.custoVaga(p,lado):(pv.ver(p,me).eu||{parte:p.valor_cents}).parte;
      if(!custo&&p.status!=="aberta"){pv.pagar(me,p.id);redirect(res,"/jogo/"+p.game_id+"/valendo"+q("Pago. Esperando os outros jogadores."));return true;}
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
    if(path==="/valendo/squad"){const f=pv.montarSquad(me,{gameId:jogo,porTime:form.get("por_time"),valor:form.get("valor"),vale:form.get("vale")==="1"});
      redirect(res,hub+q(f.status==="procurando"?PROCURANDO:f.status==="achou"?ACHOU:"Squad criado. Chame seus amigos no +."));return true;}
    // Código da minha equipe (dono, 31 Dez 2026): cria o squad só quando a pessoa pede para ver ou copiar.
    if(path==="/valendo/squad/codigo"){pv.meuCodigo(me,{gameId:jogo,porTime:form.get("por_time"),valor:form.get("valor")});redirect(res,hub);return true;}
    // Pagar para outro jogador: paga_<id> em centavos e recebe_<id> em % (ou recebe_modo=igual). padrao=1 volta ao normal.
    if(path==="/valendo/combinar"){
      const le=pre=>leMapa(form,pre);
      const f=pv.combinar(me,form.get("padrao")==="1"?{}:{paga:le("paga_"),recebe:form.get("recebe_modo")==="igual"?null:le("recebe_")});
      redirect(res,hub+q(f.combinado?"Combinado salvo. Cada jogador confere e aperta Pronto.":"Cada um paga a sua parte de novo."));return true;}
    if(path==="/valendo/mudar"){const f=pv.mudarSquad(me,{porTime:form.get("por_time"),valor:form.get("valor")});
      redirect(res,hub+q(form.get("por_time")?"Modo trocado para "+pv.NOME_FILA[f.por_time]+".":"Valor trocado."));return true;}
    if(path==="/valendo/convidar"){const r=pv.convidar(me,form.get("para"),{gameId:jogo,porTime:form.get("por_time"),valor:form.get("valor")});
      redirect(res,hub+q("Chamamos "+r.para.name+". Quando aceitar, o cartão aparece aqui."));return true;}
    if(path==="/valendo/amigo"){const r=require("../social").requestFriend(me,null,String(form.get("alvo")||"").slice(0,40));
      redirect(res,hubModo+(hubModo.includes("?")?"&":"?")+"abrir=amigos&ok="+encodeURIComponent(r.status==="friend"?r.friend.name+" já é seu amigo. Agora é só chamar.":"Pedido enviado para "+r.friend.name+". Quando aceitar, aparece aqui."));return true;}
    // Time da sala e revanche (dono, 31 Dez 2026).
    if(path==="/valendo/votar"){pv.votar(me,id,form.get("alvo"));redirect(res,back(id));return true;}
    if(path==="/valendo/sala/combinar"){
      const le=pre=>leMapa(form,pre);
      pv.combinarSala(me,id,form.get("padrao")==="1"?{}:{paga:le("paga_"),recebe:form.get("recebe_modo")==="igual"?null:le("recebe_")});
      redirect(res,back(id)+q(pv.ver(pv.partida(id),me).time?.proposta?"Divisão enviada. Vale quando todos do time aceitarem.":"Cada um paga a sua parte de novo."));return true;}
    if(path==="/valendo/sala/aceitar"){
      const sim=form.get("sim")==="1",p=pv.responderProposta(me,id,sim,form.get("termo"));
      redirect(res,back(id)+q(!sim?"Você recusou. Nada mudou.":pv.ver(p,me).time?.proposta?"Você aceitou. Falta o resto do time.":"Combinado! Todos aceitaram."));return true;}
    if(path==="/valendo/revanche"){
      const sim=form.get("sim")!=="0",o=pv.pedirRevanche(me,id,sim);
      redirect(res,o.nova?back(o.nova.id)+q("Revanche valendo! Mesmos times, mesmo valor."):back(id)+(o.sem?q("",o.sem.nome+" "+o.sem.motivo+". A revanche não começou."):q(sim?"Você quer revanche. Começa quando todos aceitarem.":"Você desistiu da revanche.")));return true;}
    // Sala personalizada: dono aperta JOGAR, troca de vaga, passa liderança, remove, edita, cancela; espectadores; convite.
    if(path==="/valendo/iniciar"){pv.iniciar(me,id);redirect(res,back(id)+q("Valendo! A senha da sala apareceu para todos."));return true;}
    if(path==="/valendo/trocar"){pv.trocar(me,id,form.get("lado"));redirect(res,back(id));return true;}
    if(path==="/valendo/remover"){pv.remover(me,id,form.get("alvo"));redirect(res,back(id)+q("Jogador expulso. O que ele pagou voltou para a carteira dele."));return true;}
    if(path==="/valendo/lider"){pv.passarLideranca(me,id,form.get("alvo"));redirect(res,back(id)+q("Sala passada. Agora ele aperta JOGAR."));return true;}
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
    if(path==="/valendo/pronto"){const sim=form.get("sim")!=="0";pv.marcarPronto(me,id,sim,{valor:form.get("valor_cents"),porTime:form.get("por_time"),combinado:form.get("combinado")});redirect(res,hub+q(sim?"Você está pronto.":"Pronto retirado."));return true;}
    if(path==="/valendo/vale"){const sim=form.get("sim")==="1";pv.usarVale(me,sim);redirect(res,hub+q(sim?"Vale ligado. Ele paga a sua parte ao achar partida.":"Vale guardado. A sua parte sai da carteira."));return true;}
    if(path==="/valendo/parar"){pv.pararBusca(me);redirect(res,hub+q("Busca parada."));return true;}
  }catch(error){
    const where=path==="/valendo/criar"?hub+"?modo=sala&abrir=criar"
      :path==="/valendo/sala/convidar"?back(id)+"?abrir=amigos":path==="/valendo/codigo"?hub+"?modo=sala"
      :path==="/valendo/amigo"||path==="/valendo/convidar"?hubModo+(hubModo.includes("?")?"&":"?")+"abrir=amigos"
      :path==="/valendo/squad"?hubModo:path.startsWith("/valendo/squad")||path==="/valendo/convite/cancelar"||["/valendo/procurar","/valendo/pronto","/valendo/parar","/valendo/mudar","/valendo/combinar"].includes(path)||!id?hub:back(id);
    redirect(res,where+(where.includes("?")?"&":"?")+"erro="+encodeURIComponent(msg(error)));return true;
  }
  return false;
}

module.exports={isPath,get,post};
