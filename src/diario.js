"use strict";
/*
 * Diário (dono, 30 Dez 2026), só no El Rush por enquanto. Nos dias que o mediador marca, seis partidas de Squad; Solo e Duo aparecem bloqueados.
 *
 *  Squad       O líder dá o nome do time e puxa três jogadores da guilda dele, sem ninguém precisar aceitar: quem joga no
 *              celular não tem o launcher. Só o líder inscreve o time, em um ou mais horários, de graça.
 *  Sala        Abre 10 minutos antes. O ID e a senha vêm do mediador (definirSala) e só quem está inscrito vê.
 *  Resultado   Quem lança é o mediador (lancarVencedor). O squad campeão recebe R$ 20, dividido igual entre os quatro.
 *              Ele também marca o 2º e o 3º lugar, que não perdem pontos no rank (src/rank.js).
 *
 *  Final       Acabaram as salas do dia: classificação dos times. Os dias marcados juntos (uma edição) somam.
 *  Mediador    Painel em web/components/diario-mediador.js: marca os dias, abre a sala, lança e corrige o resultado.
 *
 * Os jogadores ficam gravados na inscrição: quem sai do squad tira o time só das partidas cuja sala ainda não abriu.
 * Dinheiro: di_premios entra no saldo sem carência, como os prêmios de campeonato (é dinheiro da organização).
 * O dia vira às 4h de Brasília, para a partida das 22:00 não sumir da tela à meia-noite.
 */
const crypto=require("node:crypto");
const store=require("./store");
const {cleanName,semDirecao}=require("./security");

// Jogos com Diário: ligados no /admin/jogos (src/jogo-recursos.js).
const JOGOS=require("./jogo-recursos").conjunto("diario");
const HORAS=Object.freeze(["16:00","17:00","19:00","20:00","21:00","22:00"]);
const VAGAS=12;               // squads por partida
const POR_SQUAD=4;
const PREMIO_CENTS=2000;      // para o squad, por vitória
const ABRE_MS=10*60000;       // a sala abre antes de começar
const MOSTRA_MS=3*3600000;    // sem resultado depois disso, a partida deixa de prender a tela do jogador
const BRT_MS=3*3600000,VIRA_MS=4*3600000;
const relogio={agora:()=>Date.now()};

class DiarioError extends Error{constructor(message,status=400){super(message);this.expose=true;this.status=status;}}
const fail=(m,s)=>{throw new DiarioError(m,s);};
const clean=(v,max)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,max);
const sum=(sql,...a)=>Number(store.row(sql,...a).v)||0;
const checaJogo=g=>{if(!JOGOS.has(String(g)))fail("O Diário ainda não existe nesse jogo.",404);};

/* ---------------- dia e horários ---------------- */
const diaDe=(now=relogio.agora())=>new Date(now-BRT_MS-VIRA_MS).toISOString().slice(0,10);
const inicioDe=(dia,numero)=>Date.parse(`${dia}T${HORAS[numero-1]}:00Z`)+BRT_MS;
/** As seis partidas do dia (criadas na primeira leitura). */
function partidasDoDia(gameId,dia=diaDe()){
  checaJogo(gameId);
  const ler=()=>store.all("SELECT * FROM di_partidas WHERE game_id=? AND dia=? ORDER BY numero",String(gameId),dia);
  let ps=ler();
  if(ps.length<HORAS.length){HORAS.forEach((_,i)=>store.run("INSERT OR IGNORE INTO di_partidas(game_id,dia,numero) VALUES(?,?,?)",String(gameId),dia,i+1));ps=ler();}
  return ps;
}
const partida=id=>store.row("SELECT * FROM di_partidas WHERE id=?",Number(id))||null;
/** aberta (dá para inscrever) · sala (abriu) · valendo · encerrada */
function fase(p,now=relogio.agora()){
  if(p.status!=="aberta")return "encerrada";
  const t=inicioDe(p.dia,p.numero);
  return now<t-ABRE_MS?"aberta":now<t?"sala":now<t+MOSTRA_MS?"valendo":"encerrada";
}

/* ---------------- dias (o mediador escolhe) ---------------- */
const MAX_DIAS=7,DIA_MS=86400000;
const soma=(dia,n)=>new Date(Date.parse(dia+"T00:00Z")+n*DIA_MS).toISOString().slice(0,10);
/** Partidas do dia com fase e quantos times. */
const lista=(gameId,dia,now=relogio.agora())=>partidasDoDia(gameId,dia).map(p=>({...p,hora:HORAS[p.numero-1],inicio:inicioDe(p.dia,p.numero),fase:fase(p,now),n:inscritos(p.id).length}));
/** Acabou o dia: nenhuma partida ainda vai acontecer nem espera resultado. Cancelada conta como acabada, mesmo antes da hora. */
const acabouODia=(ps,now)=>ps.every(p=>p.status!=="aberta"||(now>=p.inicio&&(p.fase==="encerrada"||!p.n)));
/** A última edição marcada: {n, dias, ativa}. Sem nenhuma, dias vazio. */
function edicaoAtual(gameId,now=relogio.agora()){
  const n=sum("SELECT MAX(edicao) v FROM di_dias WHERE game_id=?",String(gameId)),hoje=diaDe(now);
  const dias=store.all("SELECT dia FROM di_dias WHERE game_id=? AND edicao=? ORDER BY dia",String(gameId),n).map(x=>x.dia),fim=dias.at(-1)||"";
  return {n,dias,ativa:Boolean(fim)&&(fim>hoje||(fim===hoje&&!acabouODia(lista(gameId,hoje,now),now)))};
}
const marcado=(gameId,dia)=>Boolean(store.row("SELECT 1 x FROM di_dias WHERE game_id=? AND dia=?",String(gameId),String(dia)));
/** O dia que a inscrição mostra: hoje enquanto houver horário para entrar; depois, o próximo marcado. */
function diaMostrado(gameId,now=relogio.agora()){
  const {dias,ativa}=edicaoAtual(gameId,now),hoje=diaDe(now);
  if(!ativa)return null;
  const h=dias.includes(hoje);
  if(h&&lista(gameId,hoje,now).some(p=>p.fase==="aberta"||p.fase==="sala"))return hoje;
  return dias.find(d=>d>hoje)||(h?hoje:null);
}
/** Diário fechado (dono, 30 Dez 2026: "só liberar quando o mediador criar a data"): sem dia marcado ninguém monta time. */
const exigeAberto=gameId=>{if(!diaMostrado(gameId))fail("O Diário abre quando o mediador marcar o próximo dia.",409);};
/** Dia que já passou ou já rodou (sala aberta com time dentro, resultado lançado): não sai mais da edição. Partida cancelada não prende o dia. */
const travado=(gameId,dia,now=relogio.agora())=>dia<diaDe(now)||(dia===diaDe(now)&&lista(gameId,dia,now).some(p=>p.status==="finalizada"||(p.status==="aberta"&&p.n&&now>=p.inicio-ABRE_MS)));
/** Tira o dia da edição: solta as inscrições e deixa as partidas limpas, para o dia poder ser marcado de novo. */
function soltaDia(gameId,d){
  store.run("UPDATE di_inscricoes SET saiu_em=CURRENT_TIMESTAMP WHERE saiu_em IS NULL AND partida_id IN (SELECT id FROM di_partidas WHERE game_id=? AND dia=?)",String(gameId),d);
  store.run("UPDATE di_partidas SET status='aberta',sala_id=NULL,senha=NULL,decidido_por=NULL,finalizada_em=NULL WHERE game_id=? AND dia=? AND status<>'finalizada'",String(gameId),d);
  store.run("DELETE FROM di_dias WHERE game_id=? AND dia=?",String(gameId),d);
}
/** Dia de hoje em diante com todas as partidas canceladas: é como se não estivesse marcado (dá para marcar de novo). */
const soCancelado=(gameId,d,now=relogio.agora())=>d>=diaDe(now)&&partidasDoDia(gameId,d).every(p=>p.status==="cancelada");
/** Marca os dias da edição atual (ou abre outra, se a última acabou). Dia desmarcado perde as inscrições. */
function definirDias(actor,gameId,escolha){
  checaJogo(gameId);
  const now=relogio.agora(),hoje=diaDe(now),novos=[...new Set((Array.isArray(escolha)?escolha:[escolha]).map(String).filter(Boolean))];
  if(novos.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d+"T00:00Z"))||soma(d,0)!==d))fail("Dia inválido.");
  return store.tx(()=>{
    for(const x of edicaoAtual(gameId,now).dias)if(soCancelado(gameId,x,now))soltaDia(gameId,x);
    const e=edicaoAtual(gameId,now),antes=e.ativa?e.dias:[],n=e.ativa?e.n:e.n+1,presos=antes.filter(d=>travado(gameId,d,now));
    const dias=[...new Set([...presos,...novos])].sort();
    if(dias.length>MAX_DIAS)fail(`Marque no máximo ${MAX_DIAS} dias.`);
    for(const d of dias){
      if(antes.includes(d))continue;
      if(d<hoje||d>soma(hoje,60))fail("Escolha um dia de hoje até 60 dias para a frente.");
      if(marcado(gameId,d))fail("Esse dia já teve Diário. Escolha outro.",409);
      if(d===hoje&&now>=inicioDe(d,HORAS.length))fail("Hoje não dá mais tempo. Escolha outro dia.",409);
      store.run("INSERT INTO di_dias(game_id,dia,edicao,escolhido_por) VALUES(?,?,?,?)",String(gameId),d,n,String(actor));
    }
    for(const d of antes)if(!dias.includes(d)){
      // Quem joga não media: tirar o dia é cancelar as partidas dele (mesma regra de cancelarDias).
      if(!chefe(actor)&&partidasDoDia(gameId,d).some(p=>p.status==="aberta"&&minhaInscricao(p.id,actor)))fail("Você joga nesse dia: outro mediador precisa tirar.",403);
      soltaDia(gameId,d);
    }
    store.audit("diario.dias",n,String(actor),dias.join(","));
    return dias;
  });
}

/* ---------------- quem é mediador ---------------- */
/** Chefe = conta da organização (ADMIN_DISCORD_IDS): sempre pode mediar. */
const chefe=id=>require("./config").config.adminIds.has(String(id));
/** Só o dono (quem abre o Cofre) escolhe os mediadores, em /admin/mediadores. Outro ADM ou mediador nem vê (dono, 30 Dez 2026). */
const dono=id=>chefe(id)&&require("./cofre").allowed(id);
const podeMediar=id=>chefe(id)||Boolean(store.row("SELECT 1 x FROM di_mediadores WHERE discord_id=?",String(id)));
const mediadores=()=>store.all("SELECT m.discord_id id,a.display_name name,a.username FROM di_mediadores m JOIN user_accounts a ON a.discord_id=m.discord_id ORDER BY m.criado_em,m.discord_id");
function porMediador(actor,quem){
  if(!dono(actor))fail("Só o dono escolhe os mediadores.",403);
  const q=String(quem||"").trim().replace(/^@/,"");
  const a=q&&store.all("SELECT discord_id FROM user_accounts WHERE discord_id=? OR username=? COLLATE NOCASE LIMIT 2",q,q);
  if(!a||a.length!==1)fail("Conta não encontrada. Use o @usuário do Discord de quem já entrou no site.",404);
  store.run("INSERT OR IGNORE INTO di_mediadores(discord_id,posto_por) VALUES(?,?)",a[0].discord_id,String(actor));
  store.audit("diario.mediador.pos",null,String(actor),a[0].discord_id);
}
function tirarMediador(actor,quem){
  if(!dono(actor))fail("Só o dono escolhe os mediadores.",403);
  store.run("DELETE FROM di_mediadores WHERE discord_id=?",String(quem||""));
  store.audit("diario.mediador.tirou",null,String(actor),String(quem||"").slice(0,30));
}
/** Antes de cada ação na partida: é mediador e não joga nela (vale dinheiro). A organização pode sempre. */
function checaMediador(userId,partidaId){
  if(!podeMediar(userId))fail("Só o mediador faz isso.",403);
  if(partidaId!=null&&!chefe(userId)&&minhaInscricao(partidaId,userId))fail("Você joga essa partida. Peça para outro mediador.",403);
}

/* ---------------- squad ---------------- */
const squad=id=>store.row("SELECT * FROM di_squads WHERE id=? AND desfeito_em IS NULL",Number(id))||null;
const membros=id=>store.all("SELECT * FROM di_membros WHERE squad_id=? AND saiu_em IS NULL ORDER BY id",Number(id));
function squadDe(userId){
  return store.row(`SELECT s.* FROM di_squads s JOIN di_membros m ON m.squad_id=s.id
    WHERE m.discord_id=? AND m.saiu_em IS NULL AND s.desfeito_em IS NULL`,String(userId))||null;
}
const nomeOk=nome=>{try{return cleanName(semDirecao(String(nome||"")),20);}catch{return fail("O nome do time precisa ter de 2 a 20 letras.");}};
function criarSquad(userId,{gameId,nome}={}){
  checaJogo(gameId);const n=nomeOk(nome);
  return store.tx(()=>{
    if(squadDe(userId))fail("Você já está num time.",409);
    const id=Number(store.run("INSERT INTO di_squads(game_id,nome,capitao_id) VALUES(?,?,?)",String(gameId),n,String(userId)).lastInsertRowid);
    store.run("INSERT INTO di_membros(squad_id,discord_id) VALUES(?,?)",id,String(userId));
    store.audit("diario.squad.criado",id,String(userId),"");
    return squad(id);
  });
}
function doCapitao(userId){
  const s=squadDe(userId);
  if(!s)fail("Monte o seu time primeiro.",409);
  if(s.capitao_id!==String(userId))fail("Só o líder do time faz isso.",403);
  return s;
}
const abertas=sid=>store.all("SELECT id,partida_id FROM di_inscricoes WHERE squad_id=? AND saiu_em IS NULL",Number(sid)).filter(i=>fase(partida(i.partida_id))!=="encerrada");
function renomear(userId,nome){
  const n=nomeOk(nome);
  store.tx(()=>{const s=doCapitao(userId);store.run("UPDATE di_squads SET nome=? WHERE id=?",n,s.id);
    for(const i of abertas(s.id))store.run("UPDATE di_inscricoes SET nome=? WHERE id=?",n,i.id);});
}
/**
 * Preso em outro time? Só conta quem lidera um time com mais gente ou está num time com partida marcada: quem joga no
 * celular não abre o launcher para sair, então um time parado não pode segurar a pessoa.
 */
function ocupado(alvo,meuSquadId){
  const s=squadDe(alvo);
  if(!s||s.id===Number(meuSquadId))return false;
  return abertas(s.id).length>0||(s.capitao_id===String(alvo)&&membros(s.id).length>1);
}
/** Gente das guildas do líder nesse jogo (dá para liderar uma e participar de outra), para puxar. Sem guilda: guilda "". */
function daGuilda(userId){
  const me=String(userId),s=squadDe(me),jogo=s?s.game_id:[...JOGOS][0],social=require("./social"),community=require("./community");
  const gs=community.guildsFor(me).filter(g=>g.game_id===jogo),no=new Set(s?membros(s.id).map(m=>m.discord_id):[]),p=new Map();
  for(const g of gs)for(const {discord_id:id} of community.guildMembers(g.id))
    if(id!==me&&!p.has(id)&&!social.isBlocked(me,id)){const x=social.person(id,jogo);
      p.set(id,{id,name:x.name,avatar:x.avatar||"",online:Boolean(x.online),estado:no.has(id)?"time":ocupado(id,s&&s.id)?"ocupado":"livre"});}
  return {guilda:gs.map(g=>g.name).join(" e "),pessoas:[...p.values()].sort((a,b)=>Number(b.online)-Number(a.online)||a.name.localeCompare(b.name,"pt-BR"))};
}
/** O líder puxa alguém da guilda dele. Entra na hora, sem aceitar (dono: quem joga no celular não tem o launcher). */
function puxar(userId,alvo){
  const id=String(alvo||"");
  return store.tx(()=>{
    const s=doCapitao(userId),p=daGuilda(userId).pessoas.find(x=>x.id===id);
    if(!p)fail("Só dá para puxar quem é da sua guilda.",403);
    if(p.estado==="time")return s;
    if(p.estado==="ocupado")fail(`${p.name} já está em outro time.`,409);
    if(membros(s.id).length>=POR_SQUAD)fail("O time já está completo.",409);
    const outro=squadDe(id);if(outro)tirar(outro,id,userId);
    store.run("INSERT INTO di_membros(squad_id,discord_id) VALUES(?,?)",s.id,id);
    store.audit("diario.squad.puxou",s.id,String(userId),JSON.stringify({alvo:id}));
    return s;
  });
}
/** Tira alguém do time. As inscrições em partidas cuja sala não abriu caem (o time ficou incompleto). Líder saindo desfaz o time. */
function tirar(s,alvo,actor){
  const lider=s.capitao_id===String(alvo);
  if(lider)store.run("UPDATE di_membros SET saiu_em=CURRENT_TIMESTAMP WHERE squad_id=? AND saiu_em IS NULL",s.id);
  else store.run("UPDATE di_membros SET saiu_em=CURRENT_TIMESTAMP WHERE squad_id=? AND discord_id=? AND saiu_em IS NULL",s.id,String(alvo));
  for(const i of abertas(s.id))if(fase(partida(i.partida_id))==="aberta")store.run("UPDATE di_inscricoes SET saiu_em=CURRENT_TIMESTAMP WHERE id=?",i.id);
  if(lider)store.run("UPDATE di_squads SET desfeito_em=CURRENT_TIMESTAMP WHERE id=?",s.id);
  store.audit("diario.squad.saiu",s.id,String(actor),JSON.stringify({alvo:String(alvo)}));
}
function sairSquad(userId){
  return store.tx(()=>{const s=squadDe(userId);if(!s)fail("Você não está num time.",409);tirar(s,userId,userId);});
}
function remover(userId,alvo){
  return store.tx(()=>{
    const s=doCapitao(userId);
    if(String(alvo)===String(userId)||!membros(s.id).some(m=>m.discord_id===String(alvo)))fail("Escolha um jogador do time.");
    tirar(s,alvo,userId);
  });
}

/* ---------------- inscrição ---------------- */
const inscritos=pid=>store.all("SELECT * FROM di_inscricoes WHERE partida_id=? AND saiu_em IS NULL ORDER BY id",Number(pid));
const jogadores=iid=>store.all("SELECT * FROM di_jogadores WHERE inscricao_id=? ORDER BY capitao DESC,id",Number(iid));
const minhaInscricao=(pid,userId)=>store.row(`SELECT i.* FROM di_inscricoes i JOIN di_jogadores j ON j.inscricao_id=i.id
  WHERE i.partida_id=? AND i.saiu_em IS NULL AND j.discord_id=?`,Number(pid),String(userId))||null;
/** Inscreve o squad em um ou mais horários dos dias marcados. Horário lotado ou que já começou é pulado e volta em `fora`. */
function inscrever(userId,ids){
  const lista=[...new Set((Array.isArray(ids)?ids:[ids]).map(Number).filter(Number.isInteger))].slice(0,HORAS.length*MAX_DIAS);
  if(!lista.length)fail("Marque pelo menos um horário.");
  return store.tx(()=>{
    const s=doCapitao(userId),ms=membros(s.id);
    if(ms.length<POR_SQUAD)fail(`Faltam ${POR_SQUAD-ms.length} no time.`,409);
    // Suspenso ou banido na Partida Valendo também não joga o Diário (regra de 29 Dez 2026, src/situacoes.js).
    const sit=require("./situacoes");
    sit.exigePodeJogar(userId);
    if(ms.some(m=>sit.banido(m.discord_id)||sit.suspensao(m.discord_id)))fail("Tem alguém do time suspenso ou banido. Troque esse jogador para se inscrever.",403);
    const dentro=[],fora=[];
    for(const id of lista){
      const p=partida(id);
      if(!p||p.game_id!==s.game_id||p.dia<diaDe()||!marcado(p.game_id,p.dia))fail("Horário não encontrado.",404);
      const hora=HORAS[p.numero-1];
      if(ms.some(m=>minhaInscricao(p.id,m.discord_id))){if(!inscritos(p.id).some(i=>i.squad_id===s.id))fora.push(`${hora}: alguém do time já joga por outro time`);continue;}
      if(!["aberta","sala"].includes(fase(p))){fora.push(`${hora}: já começou`);continue;}
      if(inscritos(p.id).length>=VAGAS){fora.push(`${hora}: lotado`);continue;}
      const iid=Number(store.run("INSERT INTO di_inscricoes(partida_id,squad_id,nome) VALUES(?,?,?)",p.id,s.id,s.nome).lastInsertRowid);
      for(const m of ms)store.run("INSERT INTO di_jogadores(inscricao_id,discord_id,capitao) VALUES(?,?,?)",iid,m.discord_id,m.discord_id===s.capitao_id?1:0);
      dentro.push(hora);
    }
    if(dentro.length)store.audit("diario.inscrito",s.id,String(userId),dentro.join(","));
    else if(fora.length)fail("Não deu para inscrever. "+fora.join(". ")+".",409);
    return {dentro,fora};
  });
}
function desinscrever(userId,partidaId){
  return store.tx(()=>{
    const s=doCapitao(userId),i=inscritos(partidaId).find(x=>x.squad_id===s.id);
    if(!i)fail("O time não está nesse horário.",409);
    if(fase(partida(partidaId))!=="aberta")fail("A sala já abriu: não dá mais para sair desse horário.",409);
    store.run("UPDATE di_inscricoes SET saiu_em=CURRENT_TIMESTAMP WHERE id=?",i.id);
    store.audit("diario.desinscrito",s.id,String(userId),String(partidaId));
  });
}
/** O líder confirma pelo time inteiro: os outros podem estar no celular, sem o launcher. */
function entramosNaSala(userId,partidaId){
  const p=partida(partidaId),i=p&&minhaInscricao(p.id,userId);
  if(!i)fail("O seu time não está nessa partida.",403);
  if(!jogadores(i.id).some(j=>j.discord_id===String(userId)&&j.capitao))fail("Só o líder do time confirma.",403);
  if(fase(p)!=="sala"||!p.sala_id)fail("A sala não está aberta agora.",409);
  store.run("UPDATE di_inscricoes SET na_sala_em=COALESCE(na_sala_em,CURRENT_TIMESTAMP) WHERE id=?",i.id);
}
/** Fechou a tela de resultado. */
function viu(userId,partidaId){
  const i=minhaInscricao(partidaId,userId);
  if(i&&partida(partidaId).status==="finalizada")store.run("UPDATE di_jogadores SET visto_em=CURRENT_TIMESTAMP WHERE inscricao_id=? AND discord_id=?",i.id,String(userId));
}

/* ---------------- mediador ---------------- */
function definirSala(actor,partidaId,salaId,senha){
  const p=partida(partidaId);
  if(!p)fail("Partida não encontrada.",404);
  if(p.status!=="aberta")fail("Essa partida já foi encerrada.",409);
  const s=clean(salaId,32),k=clean(senha,24);
  if(!s||!k)fail("Preencha o ID e a senha da sala.");
  store.run("UPDATE di_partidas SET sala_id=?,senha=? WHERE id=?",s,k,p.id);
  store.audit("diario.sala",p.id,String(actor),"");
  return partida(p.id);
}
/** Paga o prêmio uma única vez, dividido igual; o centavo que sobrar vai para o capitão. 2º e 3º são opcionais: pode haver menos de três squads. */
function lancarVencedor(actor,partidaId,inscricaoId,{segundo,terceiro}={}){
  return store.tx(()=>{
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    if(p.status!=="aberta")fail("O resultado dessa partida já foi lançado.",409);
    if(relogio.agora()<inicioDe(p.dia,p.numero))fail("A partida ainda não começou.",409);
    const is=inscritos(p.id),i=is.find(x=>x.id===Number(inscricaoId));
    if(!i)fail("Escolha um squad dessa partida.");
    const lugar=(v,nome)=>{if(v==null||v==="")return null;const x=is.find(y=>y.id===Number(v));if(!x)fail(`Escolha um squad dessa partida para o ${nome} lugar.`);return x.id;};
    const s2=lugar(segundo,"2º"),s3=lugar(terceiro,"3º");
    if(s3&&!s2)fail("Marque o 2º lugar antes do 3º.");
    if([s2,s3].includes(i.id)||(s2&&s2===s3))fail("O mesmo squad não pode ficar em dois lugares.");
    const js=jogadores(i.id),parte=Math.floor(PREMIO_CENTS/js.length),resto=PREMIO_CENTS-parte*js.length;
    js.forEach((j,n)=>store.run("INSERT INTO di_premios(partida_id,discord_id,amount_cents) VALUES(?,?,?)",p.id,j.discord_id,parte+(n?0:resto)));
    store.run("UPDATE di_partidas SET status='finalizada',vencedor_id=?,segundo_id=?,terceiro_id=?,decidido_por=?,finalizada_em=CURRENT_TIMESTAMP WHERE id=?",i.id,s2,s3,String(actor),p.id);
    store.audit("diario.vencedor",p.id,String(actor),JSON.stringify({inscricao:i.id,segundo:s2,terceiro:s3,premio:PREMIO_CENTS}));
    return partida(p.id);
  });
}
const anula=(actor,p)=>{
  store.run("UPDATE di_partidas SET status='cancelada',decidido_por=?,finalizada_em=CURRENT_TIMESTAMP WHERE id=?",String(actor),p.id);
  store.audit("diario.cancelada",p.id,String(actor),"");
};
/** Cancela uma partida. Se era a última do dia e nenhuma teve resultado, o dia desliga sozinho (dono, 31 Dez 2026). Devolve true nesse caso. */
function cancelar(actor,partidaId){
  return store.tx(()=>{
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    if(p.status!=="aberta")fail("Essa partida já foi encerrada.",409);
    anula(actor,p);
    if(p.dia<diaDe()||!marcado(p.game_id,p.dia)||partidasDoDia(p.game_id,p.dia).some(x=>x.status!=="cancelada"))return false;
    soltaDia(p.game_id,p.dia);store.audit("diario.dia.desligado",null,String(actor),p.dia);
    return true;
  });
}
/** Botão de desligar: um dia, ou todos os marcados de hoje em diante (sem dia). Resultado já lançado fica valendo; o resto é cancelado. */
function cancelarDias(actor,gameId,dia=""){
  checaJogo(gameId);
  return store.tx(()=>{
    const e=edicaoAtual(gameId),hoje=diaDe(),dias=e.dias.filter(d=>d>=hoje&&(!dia||d===String(dia)));
    if(!dias.length)fail("Não tem Diário marcado para cancelar.",409);
    for(const d of dias){
      const ps=partidasDoDia(gameId,d);
      for(const p of ps)if(p.status==="aberta"){checaMediador(actor,p.id);anula(actor,p);}
      if(!ps.some(p=>p.status==="finalizada"))soltaDia(gameId,d);
      store.audit("diario.dia.desligado",null,String(actor),d);
    }
    return dias;
  });
}
/** Lançou errado: a partida volta a esperar resultado. O prêmio sai da carteira, se ninguém já gastou. */
function corrigir(actor,partidaId){
  return store.tx(()=>{
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    if(p.status==="aberta")fail("Essa partida ainda não tem resultado.",409);
    for(const x of store.all("SELECT discord_id,amount_cents FROM di_premios WHERE partida_id=?",p.id))
      if(require("./referrals").balance(x.discord_id).available<x.amount_cents)fail(`${pessoa(x.discord_id,p.game_id).name} já usou o prêmio dessa partida: não dá mais para corrigir.`,409);
    store.run("DELETE FROM di_premios WHERE partida_id=?",p.id);
    store.run("UPDATE di_partidas SET status='aberta',vencedor_id=NULL,segundo_id=NULL,terceiro_id=NULL,decidido_por=NULL,finalizada_em=NULL WHERE id=?",p.id);
    store.run("UPDATE di_jogadores SET visto_em=NULL WHERE inscricao_id IN (SELECT id FROM di_inscricoes WHERE partida_id=?)",p.id);
    store.audit("diario.corrigida",p.id,String(actor),JSON.stringify({era:p.status,vencedor:p.vencedor_id,segundo:p.segundo_id,terceiro:p.terceiro_id}));
    return partida(p.id);
  });
}
/** O que a partida pede do mediador: sala (falta ID e senha), resultado, ou nada. */
function pede(p,now){
  if(p.status!=="aberta"||!p.n)return "";
  return now>=p.inicio?"resultado":!p.sala_id&&now>=p.inicio-3*ABRE_MS?"sala":"";
}
/** Tudo do painel. dia e pid escolhem a partida; sem escolha, a primeira que pede algo. */
function mediar(userId,gameId,{dia="",pid=0}={}){
  checaJogo(gameId);checaMediador(userId);
  const now=relogio.agora(),hoje=diaDe(now),e=edicaoAtual(gameId,now);
  const dias=e.dias.filter(d=>!soCancelado(gameId,d,now)).map(d=>{const ps=lista(gameId,d,now).map(p=>({...p,pede:pede(p,now)}));return {dia:d,preso:e.ativa&&travado(gameId,d,now),n:ps.reduce((n,p)=>n+p.n,0),ps};});
  const D=dias.find(d=>d.dia===dia)||dias.find(d=>d.ps.some(p=>p.id===Number(pid)))||dias.find(d=>d.ps.some(p=>p.pede))||dias.find(d=>d.dia>=hoje)||dias.at(-1)||null;
  const P=D&&(D.ps.find(p=>p.id===Number(pid))||D.ps.find(p=>p.pede)||D.ps.find(p=>p.fase!=="encerrada")||D.ps[0]);
  const times=P?inscritos(P.id).map(i=>{const js=jogadores(i.id);return {id:i.id,nome:i.nome,naSala:Boolean(i.na_sala_em),lugar:i.id===P.vencedor_id?1:i.id===P.segundo_id?2:i.id===P.terceiro_id?3:0,
    guilda:guildaDoTime(js.map(j=>j.discord_id),(js.find(j=>j.capitao)||{}).discord_id||"",gameId),jogadores:js.map(j=>pessoa(j.discord_id,gameId).name)};}):[];
  // Calendário: cinco semanas, a partir da segunda-feira desta.
  const seg=soma(hoje,-((new Date(hoje+"T00:00Z").getUTCDay()+6)%7)),usados=new Set(store.all("SELECT dia FROM di_dias WHERE game_id=?",String(gameId)).map(x=>x.dia).filter(d=>!soCancelado(gameId,d,now)));
  const calendario=Array.from({length:35},(_,n)=>{const d=soma(seg,n),x=e.ativa&&dias.find(y=>y.dia===d);
    return {dia:d,hoje:d===hoje,marcado:Boolean(x),preso:Boolean(x&&x.preso),n:x?x.n:0,livre:x?!x.preso:d>=hoje&&!usados.has(d)&&(d>hoje||now<inicioDe(d,HORAS.length))};});
  return {game:String(gameId),agora:now,hoje,chefe:chefe(userId),ativa:e.ativa,dias,dia:D&&D.dia,partida:P||null,times,joga:Boolean(P&&!chefe(userId)&&minhaInscricao(P.id,userId)),calendario,placar:e.dias.length?placar(gameId,e.dias,userId).times:[]};
}
/** Prêmios do Diário, para referrals.balance(). */
const premiosDe=discordId=>sum("SELECT COALESCE(SUM(amount_cents),0) v FROM di_premios WHERE discord_id=?",String(discordId));

/* ---------------- resultado final ---------------- */
/** Guilda do time: a do líder nesse jogo. Se ele está em mais de uma, vale a que tem mais jogadores do time. */
function guildaDoTime(ids,liderId,gameId){
  const l=[...new Set(ids.map(String))];if(!l.length)return null;
  const g=store.row(`SELECT g.id,g.name,g.tag,g.logo_url,COUNT(*) n FROM esports_guild_members m JOIN esports_guilds g ON g.id=m.guild_id
    WHERE g.game_id=? AND m.discord_id IN (${l.map(()=>"?").join(",")})
    AND EXISTS(SELECT 1 FROM esports_guild_members x WHERE x.guild_id=g.id AND x.discord_id=?) GROUP BY g.id ORDER BY n DESC,g.id LIMIT 1`,String(gameId),...l,String(liderId));
  return g?{id:g.id,nome:g.name,tag:g.tag,logo:require("./community").guildLogo(g)}:null;
}
/**
 * Classificação de um ou mais dias. O time é o do líder: desfazer e montar de novo não zera.
 * Ordem: mais vitórias, depois mais 2º e mais 3º lugares; igual em tudo, divide a posição.
 * casas (uma por partida): 1, 2, 3 (lugar), "j" jogou, "f" faltou, "" não estava inscrito.
 */
function placar(gameId,dias,userId){
  const ps=dias.flatMap(d=>partidasDoDia(gameId,d)),T=new Map();
  ps.forEach((p,n)=>{
    if(p.status!=="finalizada")return;
    for(const i of store.all("SELECT i.*,s.capitao_id lider FROM di_inscricoes i JOIN di_squads s ON s.id=i.squad_id WHERE i.partida_id=? AND i.saiu_em IS NULL ORDER BY i.id",p.id)){
      const t=T.get(i.lider)||{lider:i.lider,casas:ps.map(()=>""),v:0,s:0,t:0,jogos:0,meu:false};
      const c=i.id===p.vencedor_id?1:i.id===p.segundo_id?2:i.id===p.terceiro_id?3:i.na_sala_em?"j":"f";
      t.nome=i.nome;t.casas[n]=c;if(c!=="f")t.jogos++;if(c===1)t.v++;if(c===2)t.s++;if(c===3)t.t++;
      t.js=jogadores(i.id).map(j=>j.discord_id);if(t.js.includes(String(userId)))t.meu=true;
      T.set(i.lider,t);
    }
  });
  const igual=(a,b)=>a.v===b.v&&a.s===b.s&&a.t===b.t;
  const times=[...T.values()].sort((a,b)=>b.v-a.v||b.s-a.s||b.t-a.t||b.jogos-a.jogos||a.nome.localeCompare(b.nome,"pt-BR"));
  times.forEach((t,n)=>{t.pos=n&&igual(t,times[n-1])?times[n-1].pos:n+1;t.premio=t.v*PREMIO_CENTS;t.guilda=guildaDoTime(t.js,t.lider,gameId);});
  const campeoes=times.filter(t=>t.pos===1&&t.v);
  return {partidas:ps.map(p=>({dia:p.dia,numero:p.numero,hora:HORAS[p.numero-1]})),pago:times.reduce((n,t)=>n+t.premio,0),
    campeoes:campeoes.length,craques:campeoes.length===1?campeoes[0].js.map(id=>({...pessoa(id,gameId),...cartao(id,gameId)})):[],
    times:times.map(({js,lider,...t})=>t)};
}
/** Resultado Final do dia (ou do último dia que teve partida): cada dia da edição e, com mais de um, o total. */
function resultadoFinal(userId,gameId,dia=diaDe()){
  checaJogo(gameId);
  const u=store.row("SELECT d.edicao FROM di_dias d JOIN di_partidas p ON p.game_id=d.game_id AND p.dia=d.dia WHERE d.game_id=? AND p.status='finalizada' AND d.dia<=? ORDER BY d.dia DESC LIMIT 1",String(gameId),dia);
  if(!u)return null;
  const todos=store.all("SELECT dia FROM di_dias WHERE game_id=? AND edicao=? ORDER BY dia",String(gameId),u.edicao).map(x=>x.dia);
  const dias=todos.filter(d=>d<=dia&&store.row("SELECT 1 x FROM di_partidas WHERE game_id=? AND dia=? AND status='finalizada' LIMIT 1",String(gameId),d));
  return {de:todos.length,dias:dias.map(d=>({dia:d,n:todos.indexOf(d)+1,...placar(gameId,[d],userId)})),total:dias.length>1?placar(gameId,dias,userId):null};
}

/* ---------------- telas ---------------- */
function pessoa(id,gameId){try{return {...require("./social").person(id,gameId),id};}catch{return {id,name:"Jogador"};}}
/** Cartão da partida iniciada: o card do Perfil competitivo (foto, apelido e ID no jogo, selo de profissional) e o rank.
 *  Sem perfil ou sem foto neste jogo, a tela usa a arte padrão do jogo (dono, 30 Dez 2026). */
function cartao(id,gameId){
  const r={foto:null,nick:"",idJogo:"",pro:false,elo:require("./rank").calcula([])};
  try{
    const {localPlayerPhoto}=require("./player-profile-uploads");
    const p=store.row("SELECT nickname,ingame_id,photo_url FROM player_profiles WHERE discord_id=? AND game_id=?",String(id),String(gameId));
    if(p){r.nick=p.nickname;r.idJogo=p.ingame_id;r.foto=localPlayerPhoto(p.photo_url)||null;}
  }catch{}
  try{const f=require("./community").account(id).profile;r.pro=Array.isArray(f.roles)&&f.roles.includes("pro");}catch{}
  try{r.elo=require("./rank").de(id);}catch{}
  return r;
}
/** Horários de um dia, do jeito que a tela de inscrição mostra. */
function horariosDe(userId,gameId,dia){
  const hoje=diaDe();
  return lista(gameId,dia).map(p=>({id:p.id,dia:p.dia,hoje:p.dia===hoje,numero:p.numero,hora:p.hora,inicio:p.inicio,fase:p.fase,status:p.status,n:p.n,lotado:p.n>=VAGAS,inscrito:Boolean(minhaInscricao(p.id,userId))}));
}
/** Tudo que a tela precisa. `tela`: sala, valendo, resultado ou "" (sem partida agora: modos e inscrição). */
function ver(userId,gameId){
  const now=relogio.agora(),me=String(userId),s=squadDe(me);
  const hoje=diaDe(now),ps=(marcado(gameId,hoje)?partidasDoDia(gameId,hoje):[]).map(p=>{
    const is=inscritos(p.id),minha=minhaInscricao(p.id,me);
    return {id:p.id,numero:p.numero,hora:HORAS[p.numero-1],inicio:inicioDe(p.dia,p.numero),fase:fase(p,now),status:p.status,n:is.length,minha,bruto:p,is};
  });
  const jog=i=>store.row("SELECT * FROM di_jogadores WHERE inscricao_id=? AND discord_id=?",i.id,me);
  const minhas=ps.filter(p=>p.minha);
  const sala=minhas.find(p=>p.fase==="sala");
  const fim=minhas.filter(p=>p.status==="finalizada"&&!jog(p.minha).visto_em).pop();
  const valendo=minhas.filter(p=>p.fase==="valendo").pop();
  // A sala aberta vem primeiro (tem hora para entrar); a partida rolando vem antes de um resultado antigo.
  // Acabou uma partida (dono: "a sala aberta sempre aparece ao fim de cada partida"): já mostra a sala da próxima, mesmo antes de abrir.
  const espera=minhas.some(p=>p.inicio<=now)&&minhas.find(p=>p.fase==="aberta");
  const atual=sala||(valendo&&(!fim||valendo.inicio>fim.inicio)?valendo:fim)||espera||null;
  // Acabaram todas as salas do dia: o Resultado Final é a tela do Diário até o dia virar (dono, 30 Dez 2026).
  const terminou=acabouODia(ps,now),temFinal=ps.some(p=>p.status==="finalizada");
  const tela=!atual?(terminou&&temFinal?"final":""):atual===sala||atual===espera?"sala":atual===valendo?"valendo":"resultado";
  const dia=diaMostrado(gameId,now),horarios=dia?horariosDe(me,gameId,dia):[],prox=horarios.find(p=>p.fase==="aberta"||p.fase==="sala");
  let partidaV=null;
  if(atual){
    const b=atual.bruto,venc=b.vencedor_id&&atual.is.find(i=>i.id===b.vencedor_id);
    partidaV={id:atual.id,numero:atual.numero,hora:atual.hora,inicio:atual.inicio,
      aberta:atual===sala,salaId:atual===sala?b.sala_id:null,senha:atual===sala?b.senha:null,lider:jogadores(atual.minha.id).some(j=>j.capitao&&j.discord_id===me),naSala:Boolean(atual.minha.na_sala_em),venceu:Boolean(venc&&venc.id===atual.minha.id),campeao:venc?venc.nome:"",
      time:atual.minha.nome,guilda:tela==="resultado"?guildaDoTime(jogadores(atual.minha.id).map(j=>j.discord_id),(jogadores(atual.minha.id).find(j=>j.capitao)||{}).discord_id||me,gameId):null,
      jogadores:jogadores(atual.minha.id).map(j=>({...pessoa(j.discord_id,gameId),eu:j.discord_id===me,capitao:Boolean(j.capitao),...(tela!=="sala"?cartao(j.discord_id,gameId):{})})),
      squads:atual.is.map(i=>({nome:i.nome,meu:i.id===atual.minha.id,naSala:Boolean(i.na_sala_em)}))};
  }
  return {game:String(gameId),agora:now,tela,partida:partidaV,terminou:terminou&&temFinal,final:tela==="final"?resultadoFinal(me,gameId):null,
    temFinal:Boolean(store.row(`SELECT 1 x FROM di_partidas WHERE game_id=? AND status='finalizada' AND dia${terminou?"<=":"<"}? LIMIT 1`,String(gameId),diaDe(now))),
    horarios,dia,dias:dia?edicaoAtual(gameId,now).dias.filter(d=>d>=hoje&&!soCancelado(gameId,d,now)):[],proxima:prox?prox.inicio:null,
    marcado:Boolean(s&&abertas(s.id).some(i=>fase(partida(i.partida_id))==="aberta")),
    squad:s?{nome:s.nome,capitao:s.capitao_id===me,membros:membros(s.id).map(m=>({...pessoa(m.discord_id,gameId),eu:m.discord_id===me,capitao:m.discord_id===s.capitao_id}))}:null};
}
/** Muda quando algo na tela da pessoa muda (a página pergunta de tempos em tempos e só recarrega se mudou). */
function versao(v){
  // Quem está online não aparece nestas telas: não pode recarregar a página (a contagem do resultado voltava ao início).
  const {agora,...resto}=v;
  return crypto.createHash("sha256").update(JSON.stringify(resto,(k,x)=>k==="online"?undefined:x)).digest("base64url").slice(0,16);
}

/** O dia de hoje acabou e teve resultado (é quando o launcher avisa quem venceu). */
function terminou(gameId,now=relogio.agora()){
  const hoje=diaDe(now);if(!marcado(gameId,hoje))return false;
  const ps=lista(gameId,hoje,now);
  // Partida com time e sem resultado segura o aviso (o mediador esqueceu ou está corrigindo).
  return acabouODia(ps,now)&&ps.every(p=>p.status!=="aberta"||!p.n)&&ps.some(p=>p.status==="finalizada");
}
module.exports={PREMIO_CENTS,terminou,MAX_DIAS,lista,edicaoAtual,definirDias,diaMostrado,exigeAberto,horariosDe,chefe,dono,podeMediar,mediadores,porMediador,tirarMediador,checaMediador,corrigir,cancelarDias,mediar,placar,resultadoFinal,JOGOS,HORAS,VAGAS,POR_SQUAD,PREMIO_CENTS,ABRE_MS,DiarioError,relogio,diaDe,inicioDe,partidasDoDia,partida,fase,squadDe,inscritos,
  criarSquad,renomear,daGuilda,puxar,sairSquad,remover,inscrever,desinscrever,entramosNaSala,viu,definirSala,lancarVencedor,cancelar,premiosDe,ver,versao};
