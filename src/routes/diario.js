"use strict";
/*
 * Rotas do Diário (dono, 30 Dez 2026), atrás do login da conta: account-http.js exige sessão e confere o CSRF antes do POST.
 *   GET  /jogo/:jogo/diario            a tela do momento (?ver=modos | time | horarios | final escolhe outra)
 *   GET  /jogo/:jogo/diario/estado     versão da tela, para ela se atualizar sozinha
 *   POST /diario/squad (cria ou troca o nome) | squad/puxar | squad/sair | squad/remover | inscrever | sair |  na-sala | visto
 *   GET  /jogo/:jogo/mediador          painel do mediador, no site e fora do launcher (?ver=dias | placar, ?dia, ?p)
 *   POST /mediador/ dias | sala | resultado | cancelar | cancelar-dia (dia, ou todos sem dia) | corrigir (quem é mediador: só o dono, em /admin/mediadores)
 */
const di=require("../diario");
const view=require("../../web/components/diario");
const med=require("../../web/components/diario-mediador");

const GET_RE=/^\/jogo\/([a-z0-9-]{2,30})\/diario(\/estado)?$/,MED_RE=/^\/jogo\/([a-z0-9-]{2,30})\/mediador(\/estado)?$/;
const POSTS=new Set(["squad","squad/puxar","squad/sair","squad/remover","inscrever","sair","na-sala","visto"].map(x=>"/diario/"+x).concat(["dias","sala","resultado","cancelar","cancelar-dia","corrigir"].map(x=>"/mediador/"+x)));
const isPath=path=>GET_RE.test(path)||MED_RE.test(path)||POSTS.has(path);
const msg=error=>{
  if(error&&error.expose)return String(error.message);
  console.error("[diario]",String(error&&error.message||error).slice(0,200));
  return "Não foi possível concluir agora. Tente de novo em instantes.";
};

/** Conta da organização usa o painel só com a sessão de painel em dia (Discord com 2FA, 30 min sem uso derruba), como no /admin: aqui se paga prêmio. */
const semPainel=session=>di.chefe(session.userId)&&session.isAdmin!==true;
function get(res,path,u,session,{send,json,errorPage,redirect}){
  const med0=MED_RE.exec(path),m=med0||GET_RE.exec(path);
  if(!m)return false;
  const jogo=m[1];
  if(!di.JOGOS.has(jogo)){errorPage(res,404,"O Diário ainda não existe nesse jogo.");return true;}
  const q=k=>String(u.searchParams.get(k)||"").slice(0,300);
  res.setHeader("Cache-Control","no-store");
  if(med0){
    if(!di.podeMediar(session.userId)){errorPage(res,403,"Esse painel é só do mediador do Diário.");return true;}
    if(semPainel(session)){if(m[2])json(res,403,{error:"painel"});else redirect(res,"/admin/login?next="+encodeURIComponent(path+u.search));return true;}
    const v=di.mediar(session.userId,jogo,{dia:q("dia"),pid:Number(q("p"))||0});
    if(m[2])json(res,200,{v:di.versao(v),tela:""});else send(res,200,med.mediadorPage(session,v,{ver:q("ver"),ok:q("ok"),erro:q("erro")}));
    return true;
  }
  // Cada jogo tem o seu Diário (dono, 2 Jan 2027): quem tem time em outro jogo volta para a tela daquele jogo.
  const meu=di.squadDe(session.userId);
  if(meu&&meu.game_id!==jogo&&di.JOGOS.has(meu.game_id)){
    const g=require("../games").findGame(meu.game_id),msg=`Você já está num time do Diário do ${g?g.name:meu.game_id}. Saia dele para jogar em outro jogo.`;
    if(m[2]){json(res,200,{v:"outro-jogo",tela:""});return true;}
    redirect(res,"/jogo/"+meu.game_id+"/diario?erro="+encodeURIComponent(msg));return true;}
  const v=di.ver(session.userId,jogo);
  if(m[2]){json(res,200,{v:di.versao(v),tela:v.tela});return true;}
  send(res,200,view.diarioPage(session,v,{ver:q("ver"),dia:q("dia"),ok:q("ok"),erro:q("erro"),puxar:q("puxar")==="1"}));
  return true;
}
function postMediador(res,path,form,session,redirect){
  const me=session.userId,id=Number(form.get("id")),jogo=di.JOGOS.has(String(form.get("jogo")))?String(form.get("jogo")):require("../jogo-recursos").primeiro("diario"),rota=path.slice("/mediador/".length);
  const vai=o=>{const q=new URLSearchParams(Object.entries(o).filter(([,x])=>x));redirect(res,`/jogo/${jogo}/mediador${String(q)?"?"+q:""}`);return true;};
  const ver=rota==="dias"||rota==="cancelar-dia"?"dias":"",onde=ver?{ver}:{p:id||""};
  if(semPainel(session)){redirect(res,"/admin/login?next="+encodeURIComponent(`/jogo/${jogo}/mediador`));return true;}
  try{
    di.checaMediador(me,ver?null:id);
    if(rota==="dias"){const d=di.definirDias(me,jogo,form.getAll("dia"));return vai(d.length?{ok:"Dias salvos e inscrições abertas. Aqui você cuida das partidas."}:{ver,ok:"Nenhum dia marcado. O Diário fica fechado."});}
    if(rota==="sala"){di.definirSala(me,id,form.get("sala"),form.get("senha"));return vai({...onde,ok:"Sala salva. Os times veem 10 minutos antes."});}
    if(rota==="resultado"){di.lancarVencedor(me,id,form.get("campeao"),{segundo:form.get("segundo"),terceiro:form.get("terceiro")});return vai({...onde,ok:"Resultado lançado e prêmio pago."});}
    if(rota==="cancelar")return vai(di.cancelar(me,id)?{ver:"dias",ok:"Era a última partida: o dia foi desligado."}:{...onde,ok:"Partida cancelada."});
    if(rota==="cancelar-dia"){const dia=String(form.get("dia")||""),d=di.cancelarDias(me,jogo,dia);return vai({ver,ok:dia||d.length===1?"Dia cancelado.":"Diário desligado. Todos os dias foram cancelados."});}
    if(rota==="corrigir"){di.corrigir(me,id);return vai({...onde,ok:"Pode lançar de novo."});}
  }catch(error){return vai({...onde,erro:msg(error)});}
  return false;
}
function post(res,path,form,session,{redirect}){
  if(path.startsWith("/mediador/"))return postMediador(res,path,form,session,redirect);
  const me=session.userId,id=Number(form.get("id")),jogo=di.JOGOS.has(String(form.get("jogo")))?String(form.get("jogo")):require("../jogo-recursos").primeiro("diario");
  const base=`/jogo/${jogo}/diario`,vai=(ver,ok,erro,puxar)=>{
    const q=new URLSearchParams();if(ver)q.set("ver",ver);if(ok)q.set("ok",ok);if(erro)q.set("erro",erro);if(puxar)q.set("puxar","1");
    if(ver==="horarios"&&/^\d{4}-\d{2}-\d{2}$/.test(String(form.get("dia"))))q.set("dia",form.get("dia"));
    redirect(res,base+(String(q)?"?"+q:""));return true;
  };
  try{
    if(path==="/diario/squad"){if(di.squadDe(me)){di.renomear(me,form.get("nome"));return vai("time");}
      di.exigeAberto(jogo);
      // Time criado: a lista da guilda abre sozinha para já puxar os jogadores.
      di.criarSquad(me,{gameId:jogo,nome:form.get("nome")});return vai("time","","",true);}
    // Ainda falta gente: a lista da guilda continua aberta.
    if(path==="/diario/squad/puxar"){di.exigeAberto(jogo);di.puxar(me,form.get("alvo"));return vai("time","","",di.ver(me,jogo).squad.membros.length<di.POR_SQUAD);}
    if(path==="/diario/squad/sair"){di.sairSquad(me);return vai("time");}
    if(path==="/diario/squad/remover"){di.remover(me,form.get("alvo"));return vai("time");}
    if(path==="/diario/inscrever"){
      const r=di.inscrever(me,form.getAll("id"));
      if(form.get("visto"))di.viu(me,form.get("visto"));
      return vai(form.get("visto")&&di.ver(me,jogo).tela?"":"horarios",r.dentro.length?"Time inscrito: "+r.dentro.join(", ")+".":"",r.fora.length?"Ficou de fora: "+r.fora.join(". ")+".":"");
    }
    if(path==="/diario/sair"){di.desinscrever(me,id);return vai("horarios","O time saiu desse horário.");}
    if(path==="/diario/na-sala"){di.entramosNaSala(me,id);return vai("");}
    if(path==="/diario/visto"){di.viu(me,id);return vai(di.ver(me,jogo).tela?"":"horarios");}
  }catch(error){return vai(path==="/diario/na-sala"?"":path.startsWith("/diario/squad")?"time":"horarios","",msg(error));}
  return false;
}
module.exports={isPath,get,post};
