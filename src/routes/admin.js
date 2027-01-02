"use strict";
// Painel da organização: páginas e ações de /admin (movido de src/http.js na
// Fase 2, sem mudar URLs nem comportamento). Quem chama já garantiu que a
// sessão existe e é de administrador; cada ação ainda confere CSRF e se o
// campeonato pertence ao servidor configurado.
const crypto=require("node:crypto");
const {URLSearchParams}=require("node:url");
const {config}=require("../config");
const store=require("../store");
const games=require("../games");
const {parseLocalDate}=require("../security");
const pages=require("../../web/views");
const blackHoleFinal=require("../../web/final");
const {uiGallery}=require("../../web/components/gallery");
const {adminDashboard,adminTournaments,adminTournamentNew,adminTournament,adminScore,adminShop,adminVerified,adminErrorScreen}=require("../../web/components/admin");
const communityData=require("../community");
const licensing=require("../licensing");

const ACTIONS=new Set(["/admin/status","/admin/teste","/admin/sala-jogo","/admin/reabrir","/admin/resultado","/admin/cancelar-inscricao","/admin/criar","/admin/editar","/admin/escalacao",
  "/admin/pontuacao/regras","/admin/excluir","/admin/salas/confirmar","/admin/times/recusar","/admin/pontuacao/resultado","/admin/pontuacao/queda","/admin/pontuacao/comecar","/admin/finalizar","/admin/pontuacao/apagar","/admin/pontuacao/jogador","/admin/pontuacao/partida","/admin/pontuacao/cronograma","/admin/oficial",
  "/admin/produto","/admin/produto/ativar","/admin/api/chave","/admin/api/revogar","/admin/premio/liberar","/admin/premio/reverter","/admin/verificado","/admin/denuncias/decidir","/admin/denuncias/liberar","/admin/valendo/decidir","/admin/valendo/senha",
  "/admin/situacoes/decidir","/admin/situacoes/punir","/admin/situacoes/tirar","/admin/situacoes/concluir","/admin/mediadores/por","/admin/mediadores/tirar",
  "/admin/boxes/entregar","/admin/boxes/desfazer","/admin/boxes/temporada"]);

function eventForm(form,sess){
  const mode=form.get("mode");
  const teamSize=Number(form.get("team_size"));
  const capacity=Number(form.get("capacity"));
  const rounds=Number(form.get("rounds"));
  const feeString=String(form.get("fee")||"").replace(",",".");
  if(!/^\d+(?:\.\d{1,2})?$/.test(feeString)) throw new Error("Valor incorreto. Use reais com até 2 casas decimais.");
  const feeCents=Math.round(Number(feeString)*100);
  if(!["solo","duo","squad"].includes(mode)||!Number.isInteger(teamSize)||teamSize<1||teamSize>10||
      (mode==="solo"&&teamSize!==1)||(mode==="duo"&&teamSize!==2)) throw new Error("Formato e quantidade de jogadores incompatíveis.");
  if(!Number.isInteger(capacity)||capacity<2||capacity>512||!Number.isInteger(rounds)||rounds<1||rounds>50||
      !Number.isSafeInteger(feeCents)||feeCents<0||feeCents>10000000) throw new Error("Vagas, rodadas ou valor inválidos.");
  // Campeonatos pagos podem ser preparados como rascunho; abertura exige homologação financeira.
  const banner=String(form.get("banner")||"").trim();
  if(banner && (!/^https:\/\//i.test(banner)||banner.length>1000)) throw new Error("Banner deve ser URL HTTPS com até 1000 caracteres.");
  // Tipo e chave por jogo (2026-12-01): tipo de outro jogo é recusado; tipo com chave fixa manda na chave.
  const types=require("../tournament-types");
  const gameId=games.requireGame(form.get("game"));
  const category=String(form.get("category")||"")||null;
  const chosen=category?types.findType(category,gameId):null;
  // Sem chave escolhida: a do jogo (FPS não tem quedas).
  let format=form.get("format")?(form.get("format")==="mata-mata"?"mata-mata":"quedas"):(types.genreOf(gameId)==="fps"?"mata-mata":"quedas");
  if(chosen&&chosen.format)format=chosen.format;
  const bad=types.checkFor(gameId,category,format);
  if(bad)throw new Error(bad);
  return {guildId:config.guildId,gameId,ownerId:sess.userId,title:form.get("title"),startsAt:parseLocalDate(form.get("starts_at")),
    mode,teamSize,capacity,feeCents,rounds,vehicle:form.get("vehicle")||"Livre",
    first:String(form.get("first")||"A definir").slice(0,90),second:String(form.get("second")||"A definir").slice(0,90),third:String(form.get("third")||"A definir").slice(0,90),
    mvp:String(form.get("mvp")||"A definir").slice(0,90),banner:banner||null,
    // Formato da chave (2026-12-01): 'quedas' (pontos por queda) ou 'mata-mata' (chave espelhada).
    format,category:chosen?chosen.id:null,
    // Exclusivo para guildas com plano Pro ou Elite (dono, 2026-12-05).
    exclusiveTier:String(form.get("exclusive_tier")||"")};
}

// Erro de banco, disco ou programação nunca vai para a tela: lá aparece só uma
// mensagem genérica, e o detalhe fica no log do servidor.
const INTERNAL_ERR=/SQLITE|constraint|database|ENOENT|EACCES|ENOSPC|EPERM|no such|syntax error/i;
const GENERIC_ADMIN_ERROR="Não foi possível salvar. Verifique os dados e tente novamente.";
function adminErrorMessage(error){
  const text=error instanceof Error?String(error.message||""):"";
  const code=error&&typeof error==="object"?error.code:undefined;
  const internal=!(error instanceof Error)||error.constructor!==Error||code==="ERR_SQLITE_ERROR"||INTERNAL_ERR.test(text)||!text.trim();
  if(!internal)return text;
  console.error("[ADMIN]",code||"",text.slice(0,300));
  return GENERIC_ADMIN_ERROR;
}

/**
 * Retorno depois da ação (P7): acrescenta ?ok=<código> (ou &ok=) e o extra (ex.: "&n=2") ANTES do #,
 * e devolve o #hash no fim. O texto mostrado vem de um mapa fixo na tela, nunca da URL.
 */
function withOk(url,code,extra=""){
  const at=String(url).indexOf("#");
  const path=at<0?String(url):String(url).slice(0,at),hash=at<0?"":String(url).slice(at);
  return path+(path.includes("?")?"&":"?")+"ok="+encodeURIComponent(code)+extra+hash;
}
const OFFICIAL_OK={"publish-round":"publicada","reopen-round":"queda-reaberta","publish-final":"final-publicado","reopen-final":"final-reaberto"};

/**
 * Para onde o botão "Voltar" da tela de erro leva (P7). Nunca confia no id sem conferir que o
 * campeonato é deste servidor; na dúvida, a lista da área.
 */
function backFor(pathname,id,form){
  const area=(backUrl,backLabel,active,crumbs)=>({backUrl,backLabel,active,crumbs});
  if(pathname==="/admin/produto"||pathname==="/admin/produto/ativar")
    return area(pathname==="/admin/produto"?"/admin/loja?aba=novo":"/admin/loja","Ir para a Loja","shop",[["Loja","/admin/loja"]]);
  if(pathname.startsWith("/admin/denuncias/"))return area("/admin/denuncias","Ir para Denúncias","reports",[["Administração","/admin"],["Denúncias","/admin/denuncias"]]);
  if(pathname==="/admin/verificado")return area("/admin/verificados","Ir para Verificados","verified",[["Verificados","/admin/verificados"]]);
  if(pathname==="/admin/criar")return area("/admin/campeonatos/novo","Começar de novo","new",[["Campeonatos","/admin/campeonatos"],["Novo campeonato","/admin/campeonatos/novo"]]);
  let tid=Number.isSafeInteger(id)&&id>0?id:0;
  // Liberar reserva manda o id da inscrição, não o do campeonato.
  if(tid&&pathname==="/admin/cancelar-inscricao"){
    try{tid=Number(store.registration(tid)?.tournament_id)||0;}catch{tid=0;}
  }
  let t=null;
  if(tid){try{t=store.tournamentInGuild(tid,config.guildId)||null;}catch{t=null;}}
  if(t){
    const camp=[["Campeonatos","/admin/campeonatos"],[String(t.title||"Campeonato"),"/admin/torneio/"+t.id]];
    // Mata-mata não tem tela de quedas: o erro volta para a gestão.
    if((pathname.startsWith("/admin/pontuacao/")||pathname==="/admin/resultado"||pathname==="/admin/oficial")&&t.format!=="mata-mata")
      return area("/admin/torneio/"+t.id+"/pontuacao","Ir para Quedas e placar","events",camp);
    return area("/admin/torneio/"+t.id,"Ir para o campeonato","events",camp);
  }
  return area("/admin/campeonatos","Ir para Campeonatos","events",[["Campeonatos","/admin/campeonatos"]]);
}

function createAdminRoutes({send,redirect,errorPage,readBody,refreshAnnouncement}){
  // Erro de ação: mesma regra de status e de mensagem de antes, agora dentro do painel (P7).
  const adminError=(res,error,sess,back)=>{
    const status=Number.isInteger(error?.statusCode)&&error.statusCode>=400&&error.statusCode<600?error.statusCode:400;
    const message=adminErrorMessage(error);
    if(!sess)return errorPage(res,status,message);
    return send(res,status,adminErrorScreen(sess,{message,status,...(back||backFor("",0,null))}));
  };
  const fail=(res,status,message,sess,back)=>send(res,status,adminErrorScreen(sess,{message,status,...back}));
  async function onPost(req,res,u,sess){
    if(!ACTIONS.has(u.pathname)) return fail(res,404,"Ação não encontrada.",sess,backFor(u.pathname,0,null));
    const raw=await readBody(req,20000),form=new URLSearchParams(raw);
    const presented=form.get("csrf")||"";
    if(!/^[a-f0-9]{64}$/.test(presented)||!crypto.timingSafeEqual(Buffer.from(presented,"hex"),Buffer.from(sess.csrf,"hex"))) {
      return errorPage(res,403,"Token de formulário inválido ou sessão expirada.");
    }
    // API dos jogos (dono, 2026-12-12): a chave nova aparece uma vez, na pr\u00f3pria resposta (sem redirect).
    if(u.pathname==="/admin/api/chave"||u.pathname==="/admin/api/revogar"){
      const view=require("../../web/components/admin-api"),api=require("../resultados-api");
      try{
        if(u.pathname==="/admin/api/chave"){const token=api.createKey(form.get("game"),form.get("label"),sess.userId);return send(res,200,view.adminApiKeys(sess,{token}));}
        api.revokeKey(Number(form.get("id")),sess.userId);return redirect(res,"/admin/campeonatos/api");
      }catch(error){return send(res,400,view.adminApiKeys(sess,{error:String(error.message||error)}));}
    }
    // Ações da loja do Otimizador (Fase 10). Produto não tem "id" numérico na criação.
    if(u.pathname==="/admin/produto"){
      try{
        const price=String(form.get("price")||"").replace(",",".");
        if(!/^\d+(?:\.\d{1,2})?$/.test(price)) throw new Error("Preço inválido.");
        licensing.createProduct({slug:form.get("slug"),name:form.get("name"),description:form.get("description")||"",priceCents:Math.round(Number(price)*100),category:form.get("category")||"otimizador",actor:sess.userId});
        return redirect(res,"/admin/loja");
      }catch(error){return adminError(res,error,sess,backFor(u.pathname,0,form));}
    }
    if(u.pathname==="/admin/produto/ativar"){
      const pid=Number(form.get("id"));
      if(!Number.isSafeInteger(pid)||pid<1) return fail(res,400,"Produto inválido.",sess,backFor(u.pathname,0,form));
      licensing.setProductActive(pid,form.get("active")==="1",sess.userId);
      return redirect(res,"/admin/loja");
    }
    // Mediadores do Diário (dono, 30 Dez 2026): só o dono põe e tira; src/diario.js confere de novo.
    if(u.pathname.startsWith("/admin/mediadores/")){
      const di=require("../diario"),por=u.pathname.endsWith("/por");
      try{if(por)di.porMediador(sess.userId,form.get("quem"));else di.tirarMediador(sess.userId,form.get("quem"));}
      catch(error){
        if(!error||!error.expose)console.error("[mediadores]",String(error&&error.message||error).slice(0,200));
        return redirect(res,"/admin/mediadores?erro="+encodeURIComponent(error&&error.expose?String(error.message).slice(0,160):"Não deu certo. Tente de novo."));
      }
      return redirect(res,"/admin/mediadores?ok="+(por?"por":"tirar"));
    }
    // Boxes (dono, 2 Jan 2027): só o dono registra para onde foi o dinheiro e entrega as Box do fim da temporada.
    if(u.pathname.startsWith("/admin/boxes/")){
      if(!require("../diario").dono(sess.userId))return fail(res,403,"Só o dono mexe nas Boxes.",sess,backFor(u.pathname,0,form));
      const bx=require("../boxes"),acao=u.pathname.slice("/admin/boxes/".length);
      try{
        if(acao==="entregar"){
          const bruto=String(form.get("valor")||"").trim(),v=(bruto.includes(",")?bruto.replace(/\./g,""):bruto).replace(",",".");
          if(!/^\d+(?:\.\d{1,2})?$/.test(v)){const e=new Error("Digite o valor em reais, como 25,00.");e.expose=true;throw e;}
          bx.registrarEntrega(sess.userId,{valorCents:Math.round(Number(v)*100),para:form.get("para"),comprovante:form.get("comprovante")});
        }else if(acao==="desfazer")bx.desfazerEntrega(sess.userId,form.get("id"));
        else bx.entregar(sess.userId,form.get("para"),form.get("raridade"));
      }catch(error){
        if(!error||!error.expose)console.error("[boxes]",String(error&&error.message||error).slice(0,200));
        return redirect(res,"/admin/boxes?erro="+encodeURIComponent(error&&error.expose?String(error.message).slice(0,160):"Não deu certo. Tente de novo."));
      }
      return redirect(res,"/admin/boxes?ok="+(acao==="entregar"?"entrega":acao==="desfazer"?"desfeita":"temporada"));
    }
    // Resolver situação (dono, 29 Dez 2026): partida negada, punições e Concluído.
    if(u.pathname.startsWith("/admin/situacoes/")){
      const sit=require("../situacoes"),sid=Number(form.get("id")),acao=String(form.get("acao")||"");
      try{
        if(u.pathname.endsWith("/decidir"))sit.decidir(sess.userId,sid,acao);
        else if(u.pathname.endsWith("/punir"))sit.punir(sess.userId,sid,form.get("alvo"),acao);
        else if(u.pathname.endsWith("/tirar"))sit.tirarPunicao(sess.userId,sid);
        else sit.concluir(sess.userId,sid);
      }catch(error){
        if(!error||!error.expose)console.error("[situacoes]",String(error&&error.message||error).slice(0,200));
        return redirect(res,"/admin/situacoes?erro="+encodeURIComponent(error&&error.expose?String(error.message).slice(0,160):"Não deu certo. Tente de novo."));
      }
      return redirect(res,"/admin/situacoes?ok=1");
    }
    // Partida Valendo (dono, 20 Dez 2026): a staff decide disputas e coloca a senha da sala da fila.
    if(u.pathname==="/admin/valendo/decidir"||u.pathname==="/admin/valendo/senha"){
      const pv=require("../partida-valendo"),pid=Number(form.get("id"));
      try{
        if(u.pathname==="/admin/valendo/decidir")pv.decidir(sess.userId,pid,String(form.get("acao")||""),String(form.get("motivo")||""));
        else pv.definirSenha(sess.userId,pid,form.get("senha"),form.get("sala"));
      }catch(error){return redirect(res,"/admin/valendo?erro="+encodeURIComponent(String(error&&error.message||error).slice(0,160)));}
      return redirect(res,"/admin/valendo?ok=1");
    }
    // Saque (pagar/recusar) saiu do painel (dono, 2026-12-03): só no Cofre, com senha própria.
    // Denúncias do chat (dono, 2026-12-01): descartar, remover a mensagem ou silenciar quem abusou.
    if(u.pathname==="/admin/denuncias/decidir"){
      try{require("../social").decideReport(sess.userId,Number(form.get("report_id")),String(form.get("acao")||""));}
      catch(error){return adminError(res,error,sess,backFor(u.pathname,0,form));}
      return redirect(res,"/admin/denuncias");
    }
    if(u.pathname==="/admin/denuncias/liberar"){
      const target=String(form.get("discord_id")||"");
      if(!/^\d{16,22}$/.test(target)) return fail(res,400,"Conta inválida.",sess,backFor(u.pathname,0,form));
      require("../social").unmute(sess.userId,target);
      return redirect(res,"/admin/denuncias");
    }
    // Selo de verificado: só chega aqui quem tem sessão de administrador.
    if(u.pathname==="/admin/verificado"){
      const target=String(form.get("discord_id")||"");
      if(!/^\d{16,22}$/.test(target)) return fail(res,400,"Conta inválida.",sess,backFor(u.pathname,0,form));
      try{communityData.adminSetVerified(target,form.get("on")==="1",sess.userId);}
      catch(error){return adminError(res,error,sess,backFor(u.pathname,0,form));}
      const q=String(form.get("q")||"").slice(0,80);
      return redirect(res,"/admin/verificados"+(q?"?q="+encodeURIComponent(q):""));
    }
    const id=Number(form.get("id"));
    if(u.pathname!=="/admin/criar"&&(!Number.isSafeInteger(id)||id<1)) return fail(res,400,"Identificador inválido.",sess,backFor(u.pathname,0,form));
    try {
      if(u.pathname==="/admin/oficial") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato não encontrado neste servidor.");
        const operation=String(form.get("operation")||"");
        if(form.get("ack")!=="yes") throw new Error("Confirme a revisão do resultado antes de alterar a publicação oficial.");
        const round=Number(form.get("round"));
        if(operation==="publish-round") store.publishRound(id,round,sess.userId);
        else if(operation==="reopen-round") store.reopenRound(id,round,sess.userId);
        else if(operation==="publish-final") {store.publishFinal(id,sess.userId);try{require("../referrals").syncTournament(id);}catch(error){console.error("[afiliados] sync",error?.message);}}
        else if(operation==="reopen-final") store.reopenFinal(id,sess.userId);
        else throw new Error("Ação oficial desconhecida.");
        await refreshAnnouncement(id);
        return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao",OFFICIAL_OK[operation]));
      }
      // Reabrir campeonato (dono, 2026-12-02): desfaz a finalização ou reinicia do zero (xiter).
      if(u.pathname==="/admin/reabrir") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato não encontrado neste servidor.");
        if(form.get("ack")!=="yes") throw new Error("Marque a confirmação para reabrir o campeonato.");
        const mode=String(form.get("modo")||"");
        store.reopenTournament(id,mode,sess.userId);
        await refreshAnnouncement(id);
        // Mata-mata não tem tela de quedas: volta para a gestão.
        return redirect(res,withOk("/admin/torneio/"+id+(mode==="andamento"&&t.format!=="mata-mata"?"/pontuacao":""),"reaberto"));
      }
      // Pr\u00eamio pela carteira (Fase 3): senha do Cofre, uma vez s\u00f3 (regras em src/premios.js).
      if(u.pathname==="/admin/premio/liberar"||u.pathname==="/admin/premio/reverter"){
        const P=require("../premios"),pw=String(form.get("senha")||"");
        if(u.pathname==="/admin/premio/liberar"){P.release(id,sess.userId,pw,{guildId:config.guildId});return redirect(res,withOk("/admin/torneio/"+id,"premio-pago"));}
        P.revert(id,sess.userId,pw,form.get("motivo"),{guildId:config.guildId});return redirect(res,withOk("/admin/torneio/"+id,"premio-revertido"));
      }
      if(u.pathname==="/admin/finalizar") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato não encontrado neste servidor.");
        if(form.get("ack")!=="yes") throw new Error("Marque a confirmação para finalizar o campeonato.");
        store.finishTournament(id,sess.userId);
        try{require("../referrals").syncTournament(id);}catch(error){console.error("[afiliados] sync",error?.message);}
        await refreshAnnouncement(id);
        return redirect(res,withOk("/admin/torneio/"+id,"finalizado"));
      }
      // Teste em todos os jogos (dono, 2026-12-04): um campeonato igual em cada jogo, já com
      // inscrições abertas e modo teste ligado. O tipo e a chave voltam ao padrão de cada jogo.
      if(u.pathname==="/admin/criar"&&form.get("todos_jogos")==="1") {
        const made=[],failed=[];
        for(const g of games.GAMES){
          const f=new URLSearchParams(form);
          f.set("game",g.id);f.delete("category");f.delete("format");
          try{
            const event=store.createTournament(eventForm(f,sess));
            made.push(event.id);
            try{store.setTestMode(event.id,true,sess.userId);}catch(error){console.error("[todos os jogos] teste",error?.message);}
            try{store.updateStatus(event.id,"open",sess.userId);}catch(error){console.error("[todos os jogos] abrir",g.id,error?.message);failed.push(g.name);}
          }catch(error){console.error("[todos os jogos] criar",g.id,error?.message);failed.push(g.name);}
        }
        if(!made.length) throw new Error("Não foi possível criar os campeonatos de teste.");
        return redirect(res,withOk("/admin/campeonatos",failed.length?"todos-jogos-parcial":"todos-jogos","&n="+made.length));
      }
      if(u.pathname==="/admin/criar") {
        // Rel\u00e2mpago (dono, 12 Dez): uma queda s\u00f3; o p\u00f3dio sai da coloca\u00e7\u00e3o, sem kills nem tabela de pontos.
        const relampago=form.get("modalidade")==="relampago"&&form.get("format")!=="mata-mata";
        if(relampago)form.set("rounds","1");
        const data=eventForm(form,sess);
        // Eliminat\u00f3ria BR e Profissional (12 Dez): regras da fase conferidas ANTES de criar.
        let stage=null;
        if(data.category==="br-eliminatoria"){
          if(data.rounds<2) throw new Error("Eliminat\u00f3ria precisa de pelo menos 2 quedas (a \u00faltima \u00e9 a Final).");
          const adv=require("../formatos").parseAdvance(form.get("advance"),data.rounds);
          stage=adv?{advance:adv}:{};
        }else if(data.category==="profissional"){
          if(data.capacity<4) throw new Error("Modo Profissional precisa de pelo menos 4 vagas (os 4 melhores v\u00e3o para a final).");
          stage={cut:4};
        }
        // Nova edição (P5): as regras de pontuação da base são lidas ANTES de criar e gravadas depois,
        // cada passo no seu try/catch. O redirect é o mesmo: uma falha nas regras não duplica o campeonato.
        let copy=null;
        if(form.get("copiar_regras")==="1"){
          try{
            const srcId=Number(form.get("regras_de"));
            const src=Number.isSafeInteger(srcId)&&srcId>0?store.tournamentInGuild(srcId,config.guildId):null;
            if(src){
              const scoring=require("../scoring"),rules=scoring.scoringRules(src);
              copy={killPoints:rules.killPoints,deathPenalty:rules.deathPenalty,placements:scoring.formatPlacement(rules.placements)};
            }
          }catch(error){console.error("[nova edição] regras",error?.message);copy=null;}
        }
        // Cronograma no passo a passo (dono, 12 Dez 2026): hor\u00e1rio e mapa de cada queda j\u00e1 na cria\u00e7\u00e3o.
        // Conferido ANTES de criar (formato e n\u00famero de quedas); gravado depois, cada queda no seu try/catch.
        const sched=[];
        const nRounds=Math.max(1,Math.min(50,Number(form.get("rounds"))||0));
        for(let i=1;i<=nRounds;i++){
          const when=String(form.get("when_"+i)||"").trim(),map=String(form.get("map_"+i)||"").trim();
          if(!when&&!map)continue;
          if(when&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)) throw new Error("Hor\u00e1rio da Queda "+i+" inv\u00e1lido: informe data e hora.");
          if(map.length>50) throw new Error("Mapa da Queda "+i+" muito longo.");
          sched.push({round:i,when,map});
        }
        const event=store.createTournament(data);
        if(stage)try{store.run("UPDATE tournaments SET stage_rules=? WHERE id=?",JSON.stringify(stage),event.id);}catch(error){console.error("[criar] regras da fase",error?.message);}
        // No Profissional a final \u00e9 a chave; nos outros, a \u00faltima queda \u00e9 a Final.
        const finalLabel=data.category!=="profissional"&&nRounds>1;
        if(event.format!=="mata-mata")for(const q of sched){
          // A \u00faltima \u00e9 sempre a Final (dono, 12 Dez): \u00e9 ali que se marca a data da final.
          try{store.editRound(event.id,q.round,{label:finalLabel&&q.round===nRounds?"Final":"Queda "+q.round,mapName:q.map||"Livre",status:"scheduled",scheduledAt:q.when},sess.userId);}
          catch(error){console.error("[criar] cronograma",q.round,error?.message);}
        }
        if(relampago&&event.format!=="mata-mata"){
          const places=Array.from({length:Math.min(100,Math.max(3,Number(event.capacity)||3))},(_,i)=>(i+1)+":"+(100-i)).join(",");
          try{store.editScoring(event.id,{killPoints:0,deathPenalty:0,placements:places},sess.userId);}catch(error){console.error("[criar] rel\u00e2mpago",error?.message);}
        }
        if(copy){
          try{store.editScoring(event.id,copy,sess.userId);}catch(error){console.error("[nova edição] regras",error?.message);}
        }
        return redirect(res,withOk("/admin/torneio/"+event.id,"criado"));
      }
      if(u.pathname==="/admin/editar") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato não encontrado.");
        store.editTournament(id,eventForm(form,sess),sess.userId);
        await refreshAnnouncement(id);
        return redirect(res,withOk("/admin/torneio/"+id+"?aba=editar","salvo"));
      }
      if(u.pathname==="/admin/escalacao") {
        const reg=store.registration(Number(form.get("registration_id")));
        if(!reg||reg.tournament_id!==id||!store.tournamentInGuild(id,config.guildId)) throw new Error("Inscrição não pertence ao campeonato.");
        store.editRoster(reg.id,form.get("players"),sess.userId);
        return redirect(res,withOk("/admin/torneio/"+id+"?aba=inscritos","escalacao"));
      }
      if(u.pathname==="/admin/status") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato inexistente.");
        if(!["open","closed"].includes(form.get("status"))) throw new Error("Estado inválido.");
        store.updateStatus(t.id,form.get("status"),sess.userId);
        await refreshAnnouncement(t.id);
        return redirect(res,withOk("/admin/torneio/"+id+(form.get("voltar")==="pontuacao"&&t.format!=="mata-mata"?"/pontuacao":""),form.get("status")==="open"?"inscricoes-abertas":"inscricoes-fechadas"));
      }
      if(u.pathname==="/admin/excluir") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato inexistente.");
        store.deleteTournament(t.id,sess.userId);
        return redirect(res,withOk("/admin/campeonatos","excluido"));
      }
      if(u.pathname==="/admin/salas/confirmar") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato inexistente.");
        const sala=store.row("SELECT id FROM squad_rooms WHERE id=? AND tournament_id=?",Number(form.get("sala")),t.id);
        if(!sala) throw new Error("Sala não encontrada neste campeonato.");
        require("../squads").adminConfirm(sala.id,sess.userId);
        await refreshAnnouncement(t.id);
        return redirect(res,withOk("/admin/torneio/"+id+(form.get("voltar")==="resumo"?"#conferir-times":"/pontuacao"),"confirmado"));
      }
      // Conferência antes de iniciar (dono, 2026-12-03): recusar um time inscrito ou uma sala montando.
      if(u.pathname==="/admin/times/recusar") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato inexistente.");
        const regId=Number(form.get("inscricao"))||0,roomId=Number(form.get("sala"))||0;
        if(regId&&!store.row("SELECT 1 x FROM registrations WHERE id=? AND tournament_id=?",regId,t.id)) throw new Error("Time não encontrado neste campeonato.");
        if(roomId&&!store.row("SELECT 1 x FROM squad_rooms WHERE id=? AND tournament_id=?",roomId,t.id)) throw new Error("Sala não encontrada neste campeonato.");
        require("../squads").adminRefuse({roomId,registrationId:regId},sess.userId);
        await refreshAnnouncement(t.id);
        return redirect(res,withOk("/admin/torneio/"+id+(form.get("voltar")==="inscritos"?"?aba=inscritos":"#conferir-times"),"recusado"));
      }
      // Modo teste (dono, 2026-12-01): time de 1 jogador já se inscreve e o campeonato roda com 1 time.
      if(u.pathname==="/admin/teste") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato inexistente.");
        store.setTestMode(t.id,form.get("ligar")==="1",sess.userId);
        return redirect(res,withOk("/admin/torneio/"+id,form.get("ligar")==="1"?"teste-on":"teste-off"));
      }
      // Sala do jogo + Exigir Hidra AC (Frente 4 do Hidra, dono, 2026-12-02).
      if(u.pathname==="/admin/sala-jogo") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato inexistente.");
        store.setRoomAccess(t.id,{password:form.get("senha")||"",requireHidra:form.get("hidra")==="1"},sess.userId);
        // Na tela de quedas (cartão "Queda da vez"), volta para ela.
        return redirect(res,withOk("/admin/torneio/"+id+(form.get("voltar")==="pontuacao"?"/pontuacao":""),"sala"));
      }
      if(u.pathname==="/admin/cancelar-inscricao") {
        const reg=store.registration(id);
        if(!reg||!store.tournamentInGuild(reg.tournament_id,config.guildId)) throw new Error("Inscrição não encontrada.");
        if(!store.cancelUnpaid(reg.id,sess.userId)) throw new Error("Só é possível liberar reservas ainda pendentes; pagas exigem reembolso no Mercado Pago.");
        await refreshAnnouncement(reg.tournament_id);
        return redirect(res,withOk("/admin/torneio/"+reg.tournament_id+(form.get("voltar")==="pontuacao"?"/pontuacao":"?aba=inscritos"),"liberada"));
      }
      if(u.pathname.startsWith("/admin/pontuacao/")) {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato não encontrado neste servidor.");
        const rid=Number(form.get("registration_id"));
        const round=Number(form.get("round"));
        // Lançamento rápido: kills e colocação de todos os times, confirma a queda e vai para a próxima.
        if(u.pathname==="/admin/pontuacao/queda") {
          const rows=store.registrations(id,true).map(r=>({registrationId:r.id,placement:form.get("placement_"+r.id),kills:form.get("kills_"+r.id),
            players:store.playersForRegistration(r.id).map(p=>({playerId:p.id,kills:form.get("pk_"+p.id)}))}));
          store.saveRound(id,round,rows,sess.userId);
          await refreshAnnouncement(id);
          return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao","queda","&n="+round));
        }
        // Começar a queda da vez (P3): marca "Ao vivo" para os jogadores verem no site. O estado
        // nunca vem do formulário; só a próxima queda ainda não confirmada pode começar.
        if(u.pathname==="/admin/pontuacao/comecar") {
          if(t.format==="mata-mata") throw new Error("Mata-mata não tem quedas: os resultados vão na chave.");
          if(t.status!=="closed") throw new Error("Inicie o campeonato antes de começar uma queda.");
          const done=new Set(store.officialState(id).rounds.map(r=>r.round_no));
          let next=1;while(done.has(next)&&next<=t.rounds)next++;
          if(next>t.rounds) throw new Error("Todas as quedas já foram confirmadas.");
          if(round!==next) throw new Error("Só dá para começar a Queda "+next+".");
          const meta=store.roundsForTournament(id)[round-1];
          // Queda reaberta para correção (já jogada) não volta a "Ao vivo"; clicar de novo numa
          // queda que já está ao vivo (página velha, outro organizador) não muda nada.
          // "Jogada" = tem resultado salvo; queda marcada como terminada sem nenhum resultado pode começar.
          if(meta.status==="finished"&&store.row("SELECT 1 x FROM matches WHERE tournament_id=? AND round_no=? LIMIT 1",id,round)) throw new Error("Esta queda já foi jogada: corrija em Lançar resultados.");
          if(meta.status==="live") return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao","comecou","&n="+round));
          store.editRound(id,round,{label:meta.label,mapName:meta.map_name,status:"live",scheduledAt:meta.scheduled_at||""},sess.userId);
          await refreshAnnouncement(id);
          return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao","comecou","&n="+round));
        }
        if(u.pathname==="/admin/pontuacao/partida") {
          store.editRound(id,round,{label:form.get("label"),mapName:form.get("map_name"),status:form.get("status"),scheduledAt:form.get("scheduled_at")},sess.userId);
          return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao?secao=cronograma","cronograma"));
        }
        // Cronograma (P4): nome, mapa e horário de todas as quedas num formulário só. Quedas confirmadas
        // ou já jogadas ficam de fora (reabra para editar) e o estado sempre vem do banco, nunca do form.
        if(u.pathname==="/admin/pontuacao/cronograma") {
          if(t.format==="mata-mata") throw new Error("Mata-mata não tem quedas: os resultados vão na chave.");
          if(store.officialState(id).published) throw new Error("Resultado final publicado: volte para Em andamento no Resumo para mudar o cronograma.");
          const locked=new Set(store.officialState(id).rounds.map(r=>r.round_no));
          // Mesma limpeza do cleanName: só grava (e só audita) a queda que mudou de verdade.
          const same=(a,b)=>String(a??"").normalize("NFKC").trim().replace(/\s+/g," ")===String(b??"").normalize("NFKC").trim().replace(/\s+/g," ");
          store.tx(()=>{
            for(const meta of store.roundsForTournament(id)){
              const n=meta.round_no;
              if(locked.has(n)||meta.status==="finished") continue;
              // Campo ausente no POST (formulário parcial/antigo) mantém o que estava; vazio vira "Livre".
              const label=form.get("label_"+n)||meta.label;
              const mapName=form.has("map_"+n)?((form.get("map_"+n)||"").trim()||"Livre"):(meta.map_name||"Livre");
              const scheduledAt=form.get("when_"+n)??meta.scheduled_at??"";
              if(same(label,meta.label)&&same(mapName,meta.map_name||"Livre")&&same(scheduledAt,meta.scheduled_at||"")) continue;
              try{
                store.editRound(id,n,{label,mapName,status:meta.status,scheduledAt},sess.userId);
              }catch(error){
                // Diz em qual queda está o problema ("Queda 2: Data da queda inválida...").
                if(error instanceof Error&&error.constructor===Error&&!error.code) throw new Error(meta.label+": "+error.message);
                throw error;
              }
            }
          });
          await refreshAnnouncement(id);
          return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao?secao=cronograma","cronograma"));
        }
        if(u.pathname==="/admin/pontuacao/regras") {
          store.editScoring(id,{killPoints:form.get("kill_points"),deathPenalty:form.get("death_penalty"),placements:form.get("placements")},sess.userId);
          return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao?secao=regras","regras"));
        }
        if(u.pathname==="/admin/pontuacao/resultado") {
          store.result(id,rid,round,Number(form.get("placement")),Number(form.get("kills")),sess.userId,
            Number(form.get("deaths")),Number(form.get("bonus")),form.get("manual_score"),form.get("note"));
        } else if(u.pathname==="/admin/pontuacao/apagar") {
          store.deleteResult(id,rid,round,sess.userId);
        } else if(u.pathname==="/admin/pontuacao/jogador") {
          store.setPlayerResult(id,rid,round,Number(form.get("player_id")),Number(form.get("kills")),Number(form.get("deaths")),sess.userId,form.get("replace_team")==="yes");
        }
        return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao?queda="+round,u.pathname==="/admin/pontuacao/apagar"?"resultado-apagado":"resultado"));
      }
      if(u.pathname==="/admin/resultado") {
        const t=store.tournamentInGuild(id,config.guildId);
        if(!t) throw new Error("Campeonato inexistente.");
        store.result(t.id,Number(form.get("registration_id")),Number(form.get("round")),Number(form.get("placement")),Number(form.get("kills")),sess.userId);
        return redirect(res,withOk("/admin/torneio/"+id+"/pontuacao","resultado"));
      }
    } catch(error) {return adminError(res,error,sess,backFor(u.pathname,id,form));}
  }

  // ?ok= e &n= da URL para o aviso da tela (P7); a tela só aceita códigos conhecidos.
  const okMsg=u=>({ok:u.searchParams.get("ok"),n:u.searchParams.get("n")});
  const csv=(res,body,filename)=>send(res,200,body,"text/csv; charset=utf-8",{"Content-Disposition":`attachment; filename="${filename}"`});
  // Páginas e exportações que recebem /admin/.../<id do campeonato>.
  const GET_BY_TOURNAMENT=[
    [/^\/admin\/torneio\/(\d+)$/,(res,t,s,u)=>send(res,200,adminTournament(t,s,u.searchParams.get("aba")||"",okMsg(u)))], // uma aba por assunto
    [/^\/admin\/torneio\/(\d+)\/resultado-final$/,(res,t,s,u)=>{
      const round=u.searchParams.has("queda")?Number(u.searchParams.get("queda")):null;
      send(res,200,blackHoleFinal.resultPage(round?store.roundReport(t.id,round):store.finalReport(t.id),{preview:true}));
    }],
    [/^\/admin\/torneio\/(\d+)\/pontuacao$/,(res,t,s,u)=>send(res,200,adminScore(t,s,u.searchParams.get("queda"),u.searchParams.get("secao")||"",okMsg(u)))],
    [/^\/admin\/score\/export\/(\d+)$/,(res,t)=>csv(res,store.scoreCsv(t.id),`quedas-${t.id}.csv`)],
    [/^\/admin\/ranking\/export\/(\d+)$/,(res,t)=>csv(res,store.standingsCsv(t.id),`classificacao-${t.id}.csv`)],
    [/^\/admin\/export\/(\d+)$/,(res,t)=>csv(res,store.csvRows(t.id),`inscritos-${t.id}.csv`)],
    [/^\/admin\/export-financeiro\/(\d+)$/,(res,t)=>csv(res,store.financialCsv(t.id),`financeiro-${t.id}.csv`)]
  ];

  /** Trata /admin*. Retorna false quando nenhuma rota corresponde (o chamador responde 404). */
  async function handle(req,res,u,sess){
    if(req.method==="POST"&&u.pathname==="/admin/campeonatos/banner"){
      // Banner pr\u00f3prio na cria\u00e7\u00e3o (dono, 12 Dez): s\u00f3 PNG/JPEG/WebP de verdade, at\u00e9 8 MB, guardado no site.
      const out=(code,body)=>send(res,code,JSON.stringify(body),"application/json; charset=utf-8");
      try{
        const {form:f,file}=await require("../guild-uploads").readImageForm(req,"banner",{maxImageBytes:8*1024*1024});
        const presented=String(f.get("csrf")||"");
        if(!/^[a-f0-9]{64}$/.test(presented)||!crypto.timingSafeEqual(Buffer.from(presented,"hex"),Buffer.from(sess.csrf,"hex")))return out(403,{ok:false,erro:"Sess\u00e3o expirada. Recarregue a p\u00e1gina."}),true;
        if(!file)return out(400,{ok:false,erro:"Escolha uma imagem."}),true;
        return out(200,{ok:true,url:require("../banner-cache").saveUploadedBanner(file.data,file.contentType)}),true;
      }catch(error){
        const status=error.statusCode||400;
        return out(status,{ok:false,erro:status===413?"Imagem grande demais (m\u00e1ximo 8 MB).":status===415?"Use PNG, JPEG ou WebP.":String(error.message||"N\u00e3o deu para enviar.").slice(0,120)}),true;
      }
    }
    if(req.method==="POST"){await onPost(req,res,u,sess);return true;}
    if(req.method!=="GET")return false;
    if(u.pathname==="/admin"){send(res,200,adminDashboard(sess));return true;} // visão geral
    // Financeiro e Jogadores moram dentro do Cofre (dono, 27 Dez 2026). Link antigo: leva quem pode abrir o Cofre;
    // para os outros é uma página que não existe.
    const mudou=/^\/admin(\/financeiro|\/jogadores(?:\/\d{16,22})?)$/.exec(u.pathname);
    if(mudou){
      let cofre=null;try{cofre=require("../cofre");}catch{/* sem cofre */}
      if(!cofre||!cofre.base()||!cofre.allowed(sess.userId))return false;
      redirect(res,cofre.base()+mudou[1]);return true;
    }
    if(u.pathname==="/admin/campeonatos"){send(res,200,adminTournaments(sess,u.searchParams.get("filtro")||"",okMsg(u)));return true;}
    if(u.pathname==="/admin/campeonatos/api"){send(res,200,require("../../web/components/admin-api").adminApiKeys(sess));return true;}
    if(u.pathname==="/admin/campeonatos/novo"){
      // Nova edição (P5): ?base=id preenche com os dados de um campeonato deste servidor; base inválida = formulário vazio.
      const b=Number(u.searchParams.get("base"));
      const base=Number.isSafeInteger(b)&&b>0?store.tournamentInGuild(b,config.guildId)||null:null;
      send(res,200,adminTournamentNew(sess,base));return true;
    }
    // Gestão do Otimizador (Fase 10).
    if(u.pathname==="/admin/loja"){send(res,200,adminShop(sess,u.searchParams.get("aba")||""));return true;}
    if(u.pathname==="/admin/verificados"){send(res,200,adminVerified(sess,u.searchParams.get("q")||""));return true;}
    if(u.pathname==="/admin/afiliados"){send(res,200,require("../../web/components/admin").adminReferrals(sess));return true;}
    if(u.pathname==="/admin/denuncias"){send(res,200,require("../../web/components/admin").adminReports(sess));return true;}
    if(u.pathname==="/admin/mediadores"&&require("../diario").dono(sess.userId)){send(res,200,require("../../web/components/admin-mediadores").adminMediadores(sess,{ok:u.searchParams.get("ok")||"",erro:String(u.searchParams.get("erro")||"").slice(0,200)}));return true;}
    if(u.pathname==="/admin/boxes"&&require("../diario").dono(sess.userId)){send(res,200,require("../../web/components/admin-boxes").adminBoxes(sess,{ok:u.searchParams.get("ok")||"",erro:String(u.searchParams.get("erro")||"").slice(0,200),jogador:u.searchParams.get("jogador")||""}));return true;}
    if(u.pathname==="/admin/situacoes"){send(res,200,require("../../web/components/admin-situacoes").adminSituacoes(sess,{ok:u.searchParams.get("ok")==="1",erro:String(u.searchParams.get("erro")||"").slice(0,200)}));return true;}
    if(u.pathname==="/admin/valendo"){send(res,200,require("../../web/components/admin").adminValendo(sess,{ok:u.searchParams.get("ok")==="1",erro:String(u.searchParams.get("erro")||"").slice(0,200)}));return true;}
    // Referência interna do design system (Fase 4).
    if(u.pathname==="/admin/ui"){send(res,200,uiGallery());return true;}
    for(const [pattern,render] of GET_BY_TOURNAMENT){
      const match=pattern.exec(u.pathname);
      if(!match)continue;
      const t=store.tournamentInGuild(Number(match[1]),config.guildId);
      if(!t)errorPage(res,404,"Campeonato não encontrado.");
      else render(res,t,sess,u);
      return true;
    }
    return false;
  }
  return {handle};
}
module.exports={createAdminRoutes,eventForm,withOk,backFor};
