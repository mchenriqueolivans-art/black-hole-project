"use strict";
/*
 * Partida Valendo (dono, 20 Dez 2026), só no El Rush por enquanto.
 *
 *  Criar sala   O jogador escolhe o valor por jogador, quantos contra quantos (1x1 a 4x4) e a senha da sala do jogo.
 *               Quem cria e quem entra paga a parte na hora (carteira ou Pix). Quando todas as vagas estão pagas,
 *               a senha aparece para os jogadores da partida.
 *  Procurar     O capitão monta o squad (x1, duo ou trio) com um código, escolhe o valor e entra na fila. Achou outro
 *               squad igual: os dois times têm 5 minutos para pagar. Todos pagaram: a senha da sala vem da API de
 *               salas (src/partida-sala-api.js, configurada depois) ou a staff coloca no painel.
 *  Resultado    Os dois capitães informam quem ganhou. Iguais: o vencedor recebe; diferentes: a staff decide.
 *               Sem taxa (dono): o time vencedor leva tudo, dividido igual entre os jogadores.
 *
 * Dinheiro: pv_jogadores.pago_cents sai do saldo enquanto devolvido_em IS NULL; pv_premios entra no saldo de quem
 * ganhou (com a carência de saque, como a doação: o dinheiro veio de Pix de outros jogadores).
 */
const crypto=require("node:crypto");
const store=require("./store");

const JOGOS=new Set(["el-rush"]);
const MIN_CENTS=100;          // R$ 1 por jogador
const MAX_CENTS=50000;        // R$ 500 por jogador
const VALORES_FILA=Object.freeze([200,500,1000,2000,5000]);
const PRAZO_PAGAR_MIN=5;      // fila: minutos para todos pagarem depois de achar a partida
const SALA_ABERTA_HORAS=3;    // sala criada que não completou nesse tempo é cancelada e devolve
const ATIVAS=["aberta","pagando","liberada","resultado","disputa"];
const NOME_FORMATO={1:"1x1",2:"2x2",3:"3x3",4:"4x4"};
const NOME_FILA={1:"X1",2:"Duo",3:"Trio",4:"Squad"};

class ValendoError extends Error{constructor(message,status=400){super(message);this.expose=true;this.status=status;}}
const fail=(m,s)=>{throw new ValendoError(m,s);};
const money=c=>require("./referrals").money(c);
const clean=(v,max)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,max);
const sum=(sql,...a)=>Number(store.row(sql,...a).v)||0;

function codigo(prefix){
  const A="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for(let i=0;i<20;i++){
    const bytes=crypto.randomBytes(6);let c=prefix+"-";for(const b of bytes)c+=A[b%A.length];
    if(!store.row("SELECT 1 FROM pv_partidas WHERE codigo=? UNION SELECT 1 FROM pv_fila WHERE codigo=?",c,c))return c;
  }
  fail("Tente de novo em instantes.",503);
}
function cents(valor){
  if(typeof valor==="number")return Math.round(valor);
  let v=String(valor??"").trim().replace(/^R\$\s*/i,"").replace(/\s+/g,"");
  if(v.includes(","))v=v.replace(/\./g,"").replace(",",".");
  if(!/^\d{1,4}(?:\.\d{1,2})?$/.test(v))fail("Valor inválido. Use reais, por exemplo 5 ou 5,50.");
  return Math.round(Number(v)*100);
}
function checaJogo(gameId){if(!JOGOS.has(String(gameId)))fail("Partida Valendo ainda não existe nesse jogo.",404);}
function checaValor(c){
  if(!Number.isSafeInteger(c)||c<MIN_CENTS)fail(`O valor mínimo é ${money(MIN_CENTS)} por jogador.`);
  if(c>MAX_CENTS)fail(`O valor máximo é ${money(MAX_CENTS)} por jogador.`);
}
const saldo=id=>Number(require("./referrals").balance(String(id)).available)||0;

/* ---------------- carteira ---------------- */
/** Somas para referrals.balance(): out = partes pagas e não devolvidas; in = prêmios; held = prêmios na carência. */
function walletTotals(discordId,holdArg){
  const id=String(discordId);
  return {
    out:sum("SELECT COALESCE(SUM(pago_cents),0) v FROM pv_jogadores WHERE discord_id=? AND pago_em IS NOT NULL AND devolvido_em IS NULL",id),
    in:sum("SELECT COALESCE(SUM(amount_cents),0) v FROM pv_premios WHERE discord_id=? AND revertido_em IS NULL",id),
    held:sum("SELECT COALESCE(SUM(amount_cents),0) v FROM pv_premios WHERE discord_id=? AND revertido_em IS NULL AND criado_em>datetime('now',?)",id,holdArg)
  };
}

/* ---------------- consultas ---------------- */
const partida=id=>store.row("SELECT * FROM pv_partidas WHERE id=?",Number(id))||null;
const jogadores=pid=>store.all("SELECT * FROM pv_jogadores WHERE partida_id=? AND saiu_em IS NULL ORDER BY lado,capitao DESC,id",Number(pid));
/** Partida em andamento da conta (uma por vez). */
function ativaDe(userId){
  expirar();
  return store.row(`SELECT p.* FROM pv_partidas p JOIN pv_jogadores j ON j.partida_id=p.id
    WHERE j.discord_id=? AND j.saiu_em IS NULL AND p.status IN (${ATIVAS.map(()=>"?").join(",")}) ORDER BY p.id DESC LIMIT 1`,String(userId),...ATIVAS)||null;
}
/** Squad da fila em que a conta está (montando ou procurando). */
function filaDe(userId){
  return store.row(`SELECT f.* FROM pv_fila f JOIN pv_fila_membros m ON m.fila_id=f.id
    WHERE m.discord_id=? AND f.status IN ('montando','procurando') ORDER BY f.id DESC LIMIT 1`,String(userId))||null;
}
function livre(userId){
  if(ativaDe(userId))fail("Você já está numa Partida Valendo. Termine ou saia dela antes.",409);
  if(filaDe(userId))fail("Você já está num squad da fila. Saia dele antes.",409);
}

/* ---------------- dinheiro ---------------- */
function cobra(userId,valor,{depositoId=null}={}){
  if(saldo(userId)<valor)fail(`Saldo insuficiente: a sua parte é ${money(valor)}. Pague com Pix ou deposite na carteira.`,402);
  return {pago_cents:valor,deposito_id:depositoId?Number(depositoId):null};
}
function devolveTodos(pid){
  store.run("UPDATE pv_jogadores SET devolvido_em=CURRENT_TIMESTAMP WHERE partida_id=? AND pago_em IS NOT NULL AND devolvido_em IS NULL",Number(pid));
}

/* ---------------- sala personalizada (criada por jogador) ----------------
 * Dono, 20 Dez 2026: no jeito da sala personalizada do jogo. Nome, senha opcional (vazia: a API cria quando todos
 * pagarem), Battle Royale (8 a 48 jogadores em times de 1, 2 ou 4) ou Clash (2 times, 1 a 13 rodadas para vencer),
 * opções da partida. Cada um paga a parte ao escolher a vaga; o dono aperta JOGAR e a senha aparece. */
const MODOS_JOGO={br:"Battle Royale",clash:"Clash"};
const EQUIPES={1:"Solo",2:"Duo",3:"Trio",4:"Squad"};
const QTD_BR=Object.freeze([8,16,24,32,40,48]);
const OPCOES={construcao:"Construção infinita",municao:"Munição infinita",dinheiro:"Dinheiro 99.999",competitivo:"Modo competitivo"};
const OPCOES_DO={br:["construcao","municao","competitivo"],clash:["construcao","municao","dinheiro","competitivo"]};
const MAX_ESPECTADORES=16;
const lista=v=>Array.isArray(v)?v:String(v??"").split(",");
function configSala({nome,senha,modoJogo="clash",porTime,jogadores:qtd,rodadas=1,opcoes=[]}={},{criando=true,atual=null}={}){
  const modo=String(modoJogo||"clash");
  if(!MODOS_JOGO[modo])fail("Escolha Battle Royale ou Clash.");
  const n=Number(porTime);
  if(![1,2,3,4].includes(n))fail("Escolha Solo, Duo ou Squad.");
  const nm=clean(nome,20);
  if(nm&&nm.length<3)fail("O nome da sala precisa ter de 3 a 20 letras.");
  const pass=clean(senha,24);
  if(pass&&pass.length<3)fail("A senha precisa ter pelo menos 3 caracteres (ou deixe vazia).");
  let times=2,rod=null;
  if(modo==="br"){
    const q=Number(qtd)||16;
    if(!QTD_BR.includes(q))fail("Escolha 8, 16, 24, 32, 40 ou 48 jogadores.");
    if(q%n)fail("A quantidade de jogadores precisa dividir certinho nos times.");
    times=q/n;
    if(times<2)fail("O Battle Royale precisa de pelo menos 2 times.");
  }else{
    rod=Number(rodadas)||1;
    if(!(rod>=1&&rod<=13))fail("Rodadas para vencer: de 1 a 13.");
  }
  const ops=[...new Set(lista(opcoes).map(o=>String(o).trim()).filter(o=>OPCOES_DO[modo].includes(o)))];
  return {nome:nm||(atual&&atual.nome)||null,senha:pass||null,modo,porTime:n,times,rodadas:rod,opcoes:ops.join(",")};
}
/**
 * Criar sala estando num squad da fila (dono, 20 Dez 2026): montando, sai do squad sem perguntar; procurando partida,
 * só sai se a pessoa confirmar (sairDaFila). Partida já achada/paga continua bloqueando (livre()).
 */
function saiDoSquadParaSala(userId,sairDaFila){
  const f=filaDe(userId);
  if(!f)return;
  if(f.status==="procurando"&&!sairDaFila)fail("Você está na fila procurando partida. Saia da fila para criar uma sala.",409);
  if(f.status==="procurando"&&f.capitao_id===String(userId))pararBusca(userId);
  sairSquad(userId);
}
function criarSala(userId,dados={},{depositoId=null,sairDaFila=false}={}){
  const {gameId,valor,salaJogo=""}=dados;
  checaJogo(gameId);
  const v=cents(valor);
  checaValor(v);
  const cfg=configSala(dados);
  const sala=clean(salaJogo,32);
  return store.tx(()=>{
    saiDoSquadParaSala(userId,sairDaFila);
    livre(userId);
    const pay=cobra(userId,v,{depositoId});
    const cod=codigo("PV");
    const id=Number(store.run(`INSERT INTO pv_partidas(game_id,origem,criador_id,por_time,valor_cents,codigo,senha,sala_jogo,nome,modo_jogo,times,rodadas,opcoes)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,String(gameId),"sala",String(userId),cfg.porTime,v,cod,cfg.senha,sala||null,
      cfg.nome||("Sala "+cod.slice(3)),cfg.modo,cfg.times,cfg.rodadas,cfg.opcoes).lastInsertRowid);
    store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,capitao,pago_cents,pago_em,deposito_id) VALUES(?,?,1,1,?,CURRENT_TIMESTAMP,?)",id,String(userId),pay.pago_cents,pay.deposito_id);
    store.audit("valendo.sala.criada",id,String(userId),JSON.stringify({modo:cfg.modo,por_time:cfg.porTime,times:cfg.times,valor_cents:v}));
    return partida(id);
  });
}
const salaAberta=pid=>{
  expirar();
  const p=partida(pid);
  if(!p||p.origem!=="sala")fail("Sala não encontrada.",404);
  if(p.status!=="aberta")fail("Essa sala já começou ou foi encerrada.",409);
  return p;
};
const doDono=(p,userId)=>{if(p.criador_id!==String(userId))fail("Só o dono da sala faz isso.",403);};
const naSala=(pid,userId)=>store.row("SELECT * FROM pv_jogadores WHERE partida_id=? AND discord_id=? AND saiu_em IS NULL",Number(pid),String(userId))||null;
function passaCapitao(pid,lado){
  if(store.row("SELECT 1 FROM pv_jogadores WHERE partida_id=? AND lado=? AND saiu_em IS NULL AND capitao=1",pid,lado))return;
  const prox=store.row("SELECT id FROM pv_jogadores WHERE partida_id=? AND lado=? AND saiu_em IS NULL ORDER BY id LIMIT 1",pid,lado);
  if(prox)store.run("UPDATE pv_jogadores SET capitao=1 WHERE id=?",prox.id);
}

/** Entrar numa vaga livre (um time) e pagar a parte. */
function entrar(userId,partidaId,lado,{depositoId=null}={}){
  return store.tx(()=>{
    const p=salaAberta(partidaId);
    const l=Number(lado);if(!(Number.isInteger(l)&&l>=1&&l<=p.times))fail("Escolha uma vaga livre.");
    livre(userId);
    const noLado=jogadores(p.id).filter(j=>j.lado===l);
    if(noLado.length>=p.por_time)fail("Esse time já está completo. Escolha outra vaga.",409);
    const pay=cobra(userId,p.valor_cents,{depositoId});
    store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,capitao,pago_cents,pago_em,deposito_id) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP,?)",
      p.id,String(userId),l,noLado.length?0:1,pay.pago_cents,pay.deposito_id);
    store.run("DELETE FROM pv_espectadores WHERE partida_id=? AND discord_id=?",p.id,String(userId));
    store.audit("valendo.sala.entrou",p.id,String(userId),JSON.stringify({lado:l}));
    return partida(p.id);
  });
}
/** Já está na sala: clicar numa vaga livre troca de lugar (sem pagar de novo). */
function trocar(userId,partidaId,lado){
  return store.tx(()=>{
    const p=salaAberta(partidaId);
    const eu=naSala(p.id,userId);if(!eu)fail("Você não está nessa sala.",403);
    const l=Number(lado);if(!(Number.isInteger(l)&&l>=1&&l<=p.times))fail("Escolha uma vaga livre.");
    if(l===eu.lado)return partida(p.id);
    if(jogadores(p.id).filter(j=>j.lado===l).length>=p.por_time)fail("Esse time já está completo.",409);
    store.run("UPDATE pv_jogadores SET lado=?,capitao=0 WHERE id=?",l,eu.id);
    passaCapitao(p.id,eu.lado);passaCapitao(p.id,l);
    store.audit("valendo.sala.trocou",p.id,String(userId),JSON.stringify({de:eu.lado,para:l}));
    return partida(p.id);
  });
}
/** Dono pode começar: Clash com os 2 times completos; Battle Royale com pelo menos 2 times com gente. */
function podeIniciar(p,js=jogadores(p.id)){
  if(p.origem!=="sala"||p.status!=="aberta")return false;
  const ocupados=new Set(js.map(j=>j.lado));
  if(p.modo_jogo==="br")return ocupados.size>=2;
  return js.length>=p.por_time*p.times;
}
function iniciar(userId,partidaId){
  return store.tx(()=>{
    const p=salaAberta(partidaId);doDono(p,userId);
    if(!podeIniciar(p))fail(p.modo_jogo==="br"?"Faltam jogadores: o Battle Royale precisa de pelo menos 2 times com gente.":"Faltam jogadores: os dois times precisam estar completos.",409);
    liberar(p.id);
    store.audit("valendo.sala.jogar",p.id,String(userId),"");
    return partida(p.id);
  });
}
function passarLideranca(userId,partidaId,alvoId){
  return store.tx(()=>{
    const p=salaAberta(partidaId);doDono(p,userId);
    if(!naSala(p.id,alvoId)||String(alvoId)===String(userId))fail("Escolha um jogador da sala.");
    store.run("UPDATE pv_partidas SET criador_id=? WHERE id=?",String(alvoId),p.id);
    store.audit("valendo.sala.lider",p.id,String(userId),JSON.stringify({para:String(alvoId)}));
    return partida(p.id);
  });
}
function remover(userId,partidaId,alvoId){
  return store.tx(()=>{
    const p=salaAberta(partidaId);doDono(p,userId);
    const j=naSala(p.id,alvoId);
    if(!j||String(alvoId)===String(userId))fail("Escolha um jogador da sala.");
    store.run("UPDATE pv_jogadores SET saiu_em=CURRENT_TIMESTAMP,devolvido_em=CASE WHEN pago_em IS NOT NULL THEN CURRENT_TIMESTAMP END WHERE id=?",j.id);
    passaCapitao(p.id,j.lado);
    store.audit("valendo.sala.removeu",p.id,String(userId),JSON.stringify({alvo:String(alvoId)}));
    return partida(p.id);
  });
}
/** Editar a sala antes de começar: nome, senha, ID no jogo, opções, rodadas e quantidade (sem tirar ninguém). */
function editarSala(userId,partidaId,dados={}){
  return store.tx(()=>{
    const p=salaAberta(partidaId);doDono(p,userId);
    const cfg=configSala({nome:dados.nome,senha:dados.senha,modoJogo:p.modo_jogo||"clash",porTime:p.por_time,
      jogadores:dados.jogadores??p.times*p.por_time,rodadas:dados.rodadas??p.rodadas,opcoes:dados.opcoes??p.opcoes},{criando:false,atual:p});
    const maior=sum("SELECT COALESCE(MAX(lado),0) v FROM pv_jogadores WHERE partida_id=? AND saiu_em IS NULL",p.id);
    if(cfg.times<maior)fail(`O time ${String(maior).padStart(2,"0")} tem gente. Para diminuir, peça para trocarem de vaga antes.`,409);
    store.run("UPDATE pv_partidas SET nome=?,senha=?,sala_jogo=?,times=?,rodadas=?,opcoes=? WHERE id=?",
      cfg.nome,cfg.senha,clean(dados.salaJogo,32)||null,cfg.times,cfg.rodadas,cfg.opcoes,p.id);
    store.audit("valendo.sala.editada",p.id,String(userId),"");
    return partida(p.id);
  });
}
function cancelarSala(userId,partidaId){
  return store.tx(()=>{const p=salaAberta(partidaId);doDono(p,userId);cancelar(p.id,String(userId),"O dono cancelou a sala. Todos receberam de volta.");return partida(p.id);});
}
/* espectadores: entram de graça, só para assistir (veem a senha quando a partida começa) */
const espectadores=pid=>store.all("SELECT * FROM pv_espectadores WHERE partida_id=? ORDER BY entrou_em,rowid",Number(pid));
function assistir(userId,partidaId){
  return store.tx(()=>{
    const p=salaAberta(partidaId);
    if(naSala(p.id,userId))fail("Você já está jogando nessa sala.");
    if(espectadores(p.id).some(e=>e.discord_id===String(userId)))return partida(p.id);
    if(espectadores(p.id).length>=MAX_ESPECTADORES)fail("As vagas de espectador acabaram.",409);
    store.run("INSERT INTO pv_espectadores(partida_id,discord_id) VALUES(?,?)",p.id,String(userId));
    return partida(p.id);
  });
}
function pararDeAssistir(userId,partidaId){store.run("DELETE FROM pv_espectadores WHERE partida_id=? AND discord_id=?",Number(partidaId),String(userId));return partida(partidaId);}

/** Partida achada na fila não tem desistência (dono, 30 Dez 2026): só o prazo de pagar, a staff ou o estorno do Pix cancelam.
 *  Sair da sala personalizada antes de começar: a parte volta. O dono saindo passa a liderança para quem entrou primeiro (sozinho, cancela). */
function sair(userId,partidaId,{estorno=false}={}){
  return store.tx(()=>{
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    const eu=naSala(p.id,userId);
    if(!eu)fail("Você não está nessa partida.",403);
    if(p.status==="pagando"){
      if(!estorno)fail("Partida encontrada não pode ser cancelada. Se alguém não pagar no prazo, ela cai sozinha e o dinheiro volta.",409);
      cancelar(p.id,String(userId),"O pagamento de um jogador foi estornado. Os outros receberam de volta.");return partida(p.id);}
    if(p.status!=="aberta")fail("A partida já começou: não dá mais para sair. Se algo deu errado, informe o resultado ou chame a staff.",409);
    const outros=jogadores(p.id).filter(j=>j.discord_id!==String(userId));
    if(p.criador_id===String(userId)&&!outros.length){cancelar(p.id,String(userId),"O dono saiu e a sala ficou vazia.");return partida(p.id);}
    store.run("UPDATE pv_jogadores SET saiu_em=CURRENT_TIMESTAMP,devolvido_em=CASE WHEN pago_em IS NOT NULL THEN CURRENT_TIMESTAMP END WHERE id=?",eu.id);
    passaCapitao(p.id,eu.lado);
    if(p.criador_id===String(userId))store.run("UPDATE pv_partidas SET criador_id=? WHERE id=?",outros.sort((a,b)=>a.id-b.id)[0].discord_id,p.id);
    store.audit("valendo.saiu",p.id,String(userId),"");
    return partida(p.id);
  });
}

function cancelar(partidaId,actor,motivo){
  const p=partida(partidaId);
  if(!p)fail("Partida não encontrada.",404);
  if(p.status==="finalizada"||p.status==="cancelada")fail("Essa partida já foi encerrada.",409);
  devolveTodos(p.id);
  store.run("UPDATE pv_partidas SET status='cancelada',motivo=?,finalizada_em=CURRENT_TIMESTAMP WHERE id=?",clean(motivo,160)||null,p.id);
  // Squads da fila voltam a montar (o capitão procura de novo quando quiser).
  store.run("UPDATE pv_fila SET status='montando',partida_id=NULL,procurando_em=NULL WHERE partida_id=? AND status='achou'",p.id);
  store.audit("valendo.cancelada",p.id,actor?String(actor):null,clean(motivo,160));
}

/** Todos pagaram: a senha passa a aparecer. Na fila, a senha vem da API de salas (ou da staff). */
function liberar(pid){
  store.run("UPDATE pv_partidas SET status='liberada',liberada_em=CURRENT_TIMESTAMP,prazo_pagar=NULL WHERE id=?",Number(pid));
  store.audit("valendo.liberada",Number(pid),null,"");
  const p=partida(pid);
  if(p&&!p.senha)setImmediate(()=>{try{require("./partida-sala-api").pedirSala(p,jogadores(p.id));}catch(error){console.error("[valendo] api de salas",String(error&&error.message||error).slice(0,160));}});
}

/* ---------------- fila (x1, duo, trio) ---------------- */
function montarSquad(userId,{gameId,porTime,valor}={}){
  checaJogo(gameId);
  const n=Number(porTime),v=cents(valor);
  if(![1,2,3,4].includes(n))fail("Escolha X1, Duo, Trio ou Squad.");
  if(!VALORES_FILA.includes(v))fail("Escolha um dos valores da fila.");
  return store.tx(()=>{
    livre(userId);
    const id=Number(store.run("INSERT INTO pv_fila(game_id,por_time,valor_cents,codigo,capitao_id) VALUES(?,?,?,?,?)",String(gameId),n,v,codigo("SQ"),String(userId)).lastInsertRowid);
    store.run("INSERT INTO pv_fila_membros(fila_id,discord_id) VALUES(?,?)",id,String(userId));
    store.audit("valendo.fila.squad",id,String(userId),JSON.stringify({por_time:n,valor_cents:v}));
    if(n===1)procurar(userId,id);
    return fila(id);
  });
}
const fila=id=>store.row("SELECT * FROM pv_fila WHERE id=?",Number(id))||null;
const membros=fid=>store.all("SELECT * FROM pv_fila_membros WHERE fila_id=? ORDER BY entrou_em,rowid",Number(fid));

function entrarSquad(userId,cod){
  const c=clean(cod,12).toUpperCase();
  return store.tx(()=>{
    const f=store.row("SELECT * FROM pv_fila WHERE codigo=?",c);
    if(!f||f.status==="saiu"||f.status==="achou")fail("Código de squad não encontrado.",404);
    if(f.status!=="montando")fail("Esse squad já está procurando partida.",409);
    livre(userId);
    if(membros(f.id).length>=f.por_time)fail("Esse squad já está completo.",409);
    store.run("INSERT INTO pv_fila_membros(fila_id,discord_id) VALUES(?,?)",f.id,String(userId));
    store.audit("valendo.fila.entrou",f.id,String(userId),"");
    return fila(f.id);
  });
}

function sairSquad(userId){
  return store.tx(()=>{
    const f=filaDe(userId);
    if(!f)fail("Você não está num squad.",404);
    if(f.capitao_id===String(userId)){
      store.run("UPDATE pv_fila SET status='saiu' WHERE id=?",f.id);
      store.audit("valendo.fila.desfez",f.id,String(userId),"");
      store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND status='pending'",f.id);
    }else{
      store.run("DELETE FROM pv_fila_membros WHERE fila_id=? AND discord_id=?",f.id,String(userId));
      if(f.status==="procurando")store.run("UPDATE pv_fila SET status='montando',procurando_em=NULL WHERE id=?",f.id);
      store.audit("valendo.fila.saiu",f.id,String(userId),"");
    }
    return true;
  });
}

function procurar(userId,filaId){
  return store.tx(()=>{
    const f=fila(filaId);
    if(!f||f.capitao_id!==String(userId))fail("Só o capitão do squad procura partida.",403);
    if(f.status==="procurando")return casar(f.id);
    if(f.status!=="montando")fail("Esse squad não está montando.",409);
    const ms=membros(f.id);
    if(ms.length<f.por_time)fail(`Falta${f.por_time-ms.length>1?"m":""} ${f.por_time-ms.length} no squad. Mande o código ${f.codigo} para o seu time.`,409);
    store.run("UPDATE pv_fila SET status='procurando',procurando_em=CURRENT_TIMESTAMP WHERE id=?",f.id);
    store.audit("valendo.fila.procurando",f.id,String(userId),"");
    return casar(f.id);
  });
}
/**
 * Trocar o modo ou o valor com o squad já montado (dono, 20 Dez 2026): o capitão passa de Duo para Trio ou
 * Squad sem desfazer o time. Para um modo menor, só se todo mundo couber. Procurando: cancela a busca antes.
 */
function mudarSquad(userId,{porTime,valor}={}){
  return store.tx(()=>{
    const f=filaDe(userId);
    if(!f)fail("Você não está num squad.",404);
    if(f.capitao_id!==String(userId))fail("Só o capitão muda o modo e o valor.",403);
    if(f.status!=="montando")fail("Cancele a busca para mudar o modo ou o valor.",409);
    const n=porTime==null||porTime===""?f.por_time:Number(porTime);
    const v=valor==null||valor===""?f.valor_cents:cents(valor);
    if(![1,2,3,4].includes(n))fail("Escolha X1, Duo, Trio ou Squad.");
    if(!VALORES_FILA.includes(v))fail("Escolha um dos valores da fila.");
    const ms=membros(f.id).length;
    if(n<ms)fail(`O squad já tem ${ms} jogadores. Para ${NOME_FILA[n]}, alguém precisa sair antes.`,409);
    store.run("UPDATE pv_fila SET por_time=?,valor_cents=? WHERE id=?",n,v,f.id);
    if(n<=ms)store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND status='pending'",f.id);
    store.audit("valendo.fila.mudou",f.id,String(userId),JSON.stringify({por_time:n,valor_cents:v}));
    return fila(f.id);
  });
}

/* ---------------- convite de amigo para o squad (popup de 15 s em qualquer página) ---------------- */
const CONVITE_MS=15*1000;
function expiraConvites(now=Date.now()){store.run("UPDATE pv_convites SET status='expired' WHERE status='pending' AND expires_at<=?",now);}
/** Chama um amigo para o squad. Sem squad ainda, monta um com o modo e o valor escolhidos. */
function convidar(userId,paraId,{gameId,porTime,valor}={},now=Date.now()){
  const social=require("./social");
  const para=String(paraId||"");
  if(!/^\d{16,22}$/.test(para)||para===String(userId))fail("Jogador inválido.");
  if(!social.areFriends(null,userId,para))fail("Só dá para chamar quem é seu amigo. Adicione primeiro.",403);
  if(social.isBlocked(userId,para))fail("Não foi possível chamar este jogador.",403);
  return store.tx(()=>{
    expiraConvites(now);
    let f=filaDe(userId);
    if(!f){
      const n=Number(porTime);
      if(n===1)fail("No X1 você joga sozinho. Escolha Duo, Trio ou Squad para chamar alguém.");
      f=montarSquad(userId,{gameId,porTime:n,valor});
    }
    if(f.capitao_id!==String(userId))fail("Só o capitão chama gente para o squad.",403);
    if(f.status!=="montando")fail("Cancele a busca para chamar mais alguém.",409);
    const ms=membros(f.id);
    if(ms.some(m=>m.discord_id===para))fail("Esse jogador já está no seu squad.");
    const pend=store.all("SELECT to_id FROM pv_convites WHERE fila_id=? AND status='pending'",f.id);
    if(pend.some(c=>c.to_id===para))fail("Você já chamou esse jogador. Espere ele responder.");
    if(ms.length+pend.length>=f.por_time)fail("Não tem vaga livre no squad. Mude para um modo maior para chamar mais gente.",409);
    const id=Number(store.run("INSERT INTO pv_convites(fila_id,from_id,to_id,expires_at) VALUES(?,?,?,?)",f.id,String(userId),para,now+CONVITE_MS).lastInsertRowid);
    store.audit("valendo.convite",f.id,String(userId),JSON.stringify({para}));
    try{require("./realtime").publish([para],{type:"convite"});}catch{}
    return {id,fila:fila(f.id),para:pessoa(para,f.game_id)};
  });
}
/** Convites de squad esperando resposta (o popup de convites do site mostra junto com os de sala). */
function convitesPara(userId,now=Date.now()){
  expiraConvites(now);
  const social=require("./social");
  const nomeJogo=g=>{try{return require("./games").findGame(g)?.name||"El Rush";}catch{return "El Rush";}};
  const reais=c=>money(c);
  const squads=store.all(`SELECT c.id,c.from_id,c.expires_at,f.id fila_id,f.game_id,f.por_time,f.valor_cents FROM pv_convites c JOIN pv_fila f ON f.id=c.fila_id
      WHERE c.to_id=? AND c.status='pending' AND f.status='montando' ORDER BY c.id`,String(userId))
    .filter(c=>!social.isBlocked(userId,c.from_id)).map(c=>{
      const n=membros(c.fila_id).length,from=pessoa(c.from_id,c.game_id);
      return {kind:"valendo",id:c.id,expires_in:Math.max(0,c.expires_at-now),from,game:nomeJogo(c.game_id),
        modo:NOME_FILA[c.por_time],por_time:c.por_time,valor:c.valor_cents,premio:c.valor_cents*2,filled:n,
        titulo:from.name+" te chamou para o squad",sub:`${nomeJogo(c.game_id)} · ${NOME_FILA[c.por_time]} · ${reais(c.valor_cents)} por jogador, pago quando acharem partida`,
        facts:[["Você paga",reais(c.valor_cents)],["Se ganharem",reais(c.valor_cents*2),"is-ok"],["Modo",NOME_FILA[c.por_time]],["Squad",n+" de "+c.por_time]],
        url:"/jogo/"+c.game_id+"/valendo"};
    });
  const salas=store.all(`SELECT c.id cid,c.from_id,c.expires_at,p.id pid,p.game_id,p.nome,p.modo_jogo,p.por_time,p.valor_cents,p.times
      FROM pv_convites c JOIN pv_partidas p ON p.id=c.partida_id WHERE c.to_id=? AND c.status='pending' AND p.status='aberta' ORDER BY c.id`,String(userId))
    .filter(c=>!social.isBlocked(userId,c.from_id)).map(c=>{
      const from=pessoa(c.from_id,c.game_id),n=jogadores(c.pid).length;
      const modo=(MODOS_JOGO[c.modo_jogo]||"Sala")+" "+(EQUIPES[c.por_time]||"");
      return {kind:"valendo",id:c.cid,expires_in:Math.max(0,c.expires_at-now),from,
        titulo:from.name+" te chamou para a sala "+(c.nome||""),sub:`${nomeJogo(c.game_id)} · ${modo} · ${reais(c.valor_cents)} por jogador, pago ao escolher a vaga`,
        facts:[["Você paga",reais(c.valor_cents)],["Se ganharem",reais(c.valor_cents*c.times),"is-ok"],["Modo",modo],["Jogadores",n+" de "+c.por_time*c.times]],
        url:"/valendo/"+c.pid,filled:n};
    });
  return [...squads,...salas];
}
function pendentesDoSquad(filaId,now=Date.now()){
  expiraConvites(now);
  return store.all("SELECT to_id FROM pv_convites WHERE fila_id=? AND status='pending'",Number(filaId)).map(c=>c.to_id);
}
function responderConvite(userId,conviteId,acao,now=Date.now()){
  return store.tx(()=>{
    expiraConvites(now);
    const c=store.row("SELECT * FROM pv_convites WHERE id=? AND to_id=?",Number(conviteId),String(userId));
    if(!c)fail("Convite não encontrado.",404);
    if(acao==="block"){
      store.run("UPDATE pv_convites SET status='blocked' WHERE id=?",c.id);
      require("./social").block(userId,c.from_id);
      return {status:"blocked"};
    }
    if(c.status!=="pending")fail(c.status==="expired"?"O tempo do convite acabou.":"Este convite não está mais disponível.");
    if(acao!=="accept"){store.run("UPDATE pv_convites SET status='declined' WHERE id=?",c.id);return {status:"declined"};}
    if(c.partida_id){
      const p=partida(c.partida_id);
      if(!p||p.status!=="aberta"){store.run("UPDATE pv_convites SET status='cancelled' WHERE id=?",c.id);fail("Essa sala já começou ou foi encerrada.");}
      store.run("UPDATE pv_convites SET status='accepted' WHERE id=?",c.id);
      return {status:"accepted",url:"/valendo/"+p.id};
    }
    const f=fila(c.fila_id);
    if(!f||f.status!=="montando"){store.run("UPDATE pv_convites SET status='cancelled' WHERE id=?",c.id);fail("Esse squad não está mais montando.");}
    const meu=filaDe(userId);
    if(meu&&meu.id!==f.id&&membros(meu.id).length===1&&meu.capitao_id===String(userId)&&meu.status==="montando"){
      // Estava sozinho no próprio squad: desfaz e entra no do amigo.
      store.run("UPDATE pv_fila SET status='saiu' WHERE id=?",meu.id);
    }
    store.run("UPDATE pv_convites SET status='accepted' WHERE id=?",c.id);
    entrarSquad(userId,f.codigo);
    return {status:"accepted",url:"/jogo/"+f.game_id+"/valendo"};
  });
}
function partidaPorCodigo(cod){
  const c=clean(cod,12).toUpperCase();
  const p=c?store.row("SELECT * FROM pv_partidas WHERE codigo=?",c):null;
  if(!p||p.origem!=="sala")fail("Sala não encontrada. Confira o código.",404);
  if(p.status!=="aberta")fail("Essa sala não está mais aberta.",409);
  return p;
}

function pararBusca(userId){
  const f=filaDe(userId);
  if(!f||f.capitao_id!==String(userId))fail("Só o capitão do squad para a busca.",403);
  if(f.status==="procurando")store.run("UPDATE pv_fila SET status='montando',procurando_em=NULL WHERE id=?",f.id);
  return fila(f.id);
}

/** Procura outro squad igual (jogo, X1/duo/trio e valor) e, achando, cria a partida com 5 minutos para pagar. */
function casar(filaId){
  const f=fila(filaId);
  if(!f||f.status!=="procurando")return f;
  const meus=new Set(membros(f.id).map(m=>m.discord_id));
  const outros=store.all(`SELECT * FROM pv_fila WHERE game_id=? AND por_time=? AND valor_cents=? AND status='procurando' AND id<>? ORDER BY procurando_em,id`,
    f.game_id,f.por_time,f.valor_cents,f.id);
  const o=outros.find(x=>!membros(x.id).some(m=>meus.has(m.discord_id)));
  if(!o)return f;
  const pid=Number(store.run(`INSERT INTO pv_partidas(game_id,origem,criador_id,por_time,valor_cents,codigo,status,prazo_pagar)
    VALUES(?,?,?,?,?,?,'pagando',datetime('now',?))`,f.game_id,"fila",null,f.por_time,f.valor_cents,codigo("PV"),`+${PRAZO_PAGAR_MIN} minutes`).lastInsertRowid);
  // Quem estava esperando há mais tempo fica no lado 1.
  [[o,1],[f,2]].forEach(([sq,lado])=>{
    for(const m of membros(sq.id))
      store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,capitao) VALUES(?,?,?,?)",pid,m.discord_id,lado,m.discord_id===sq.capitao_id?1:0);
    store.run("UPDATE pv_fila SET status='achou',partida_id=? WHERE id=?",pid,sq.id);
  });
  store.audit("valendo.fila.achou",pid,null,JSON.stringify({squads:[o.id,f.id]}));
  return fila(f.id);
}

/** Fila: pagar a parte depois de achar a partida. */
function pagar(userId,partidaId,{depositoId=null}={}){
  return store.tx(()=>{
    expirar();
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    if(p.status!=="pagando")fail(p.status==="cancelada"?"O tempo para pagar acabou e a partida foi cancelada.":"Essa partida não está esperando pagamento.",409);
    const eu=store.row("SELECT * FROM pv_jogadores WHERE partida_id=? AND discord_id=? AND saiu_em IS NULL",p.id,String(userId));
    if(!eu)fail("Você não está nessa partida.",403);
    if(eu.pago_em)return partida(p.id);
    const pay=cobra(userId,p.valor_cents,{depositoId});
    store.run("UPDATE pv_jogadores SET pago_cents=?,pago_em=CURRENT_TIMESTAMP,deposito_id=? WHERE id=?",pay.pago_cents,pay.deposito_id,eu.id);
    store.audit("valendo.pagou",p.id,String(userId),"");
    if(!store.row("SELECT 1 FROM pv_jogadores WHERE partida_id=? AND saiu_em IS NULL AND pago_em IS NULL",p.id))liberar(p.id);
    return partida(p.id);
  });
}

/** Pix da parte caiu na carteira: entra/paga sozinho. Se não der (sala cheia, tempo acabou), fica no saldo. */
function pagarDoDeposito(dep){
  const p=partida(dep.valendo_id);
  if(!p)return null;
  if(p.status==="aberta")return entrar(dep.discord_id,p.id,Number(dep.valendo_lado)||1,{depositoId:dep.id});
  if(p.status==="pagando")return pagar(dep.discord_id,p.id,{depositoId:dep.id});
  fail("A partida não está mais esperando esse pagamento: o valor ficou na sua carteira.",409);
}

/** Partidas da fila sem pagamento no prazo e salas que não completaram: cancela e devolve. Roda nas leituras. */
let ultimaVarredura=0;
function expirar(force=false){
  const now=Date.now();
  if(!force&&now-ultimaVarredura<5000)return;
  ultimaVarredura=now;
  const vencidas=store.all("SELECT id FROM pv_partidas WHERE status='pagando' AND prazo_pagar<=datetime('now')");
  for(const v of vencidas)store.tx(()=>{const p=partida(v.id);if(p&&p.status==="pagando")cancelar(p.id,null,"Nem todos pagaram a tempo. Quem pagou recebeu de volta.");});
  const velhas=store.all("SELECT id FROM pv_partidas WHERE status='aberta' AND criado_em<=datetime('now',?)",`-${SALA_ABERTA_HORAS} hours`);
  for(const v of velhas)store.tx(()=>{const p=partida(v.id);if(p&&p.status==="aberta")cancelar(p.id,null,`A sala ficou ${SALA_ABERTA_HORAS} horas sem completar. Quem pagou recebeu de volta.`);});
}

/* ---------------- resultado ---------------- */
function reportar(userId,partidaId,vencedor,prova=""){
  return store.tx(()=>{
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    if(!["liberada","resultado"].includes(p.status))fail(p.status==="disputa"?"Os capitães discordaram: a staff vai decidir.":"Essa partida não está esperando resultado.",409);
    const eu=naSala(p.id,userId);
    if(!eu||!eu.capitao)fail("Só o capitão de cada time informa o resultado.",403);
    const ocupados=[...new Set(jogadores(p.id).map(j=>j.lado))];
    const v=Number(vencedor);if(!ocupados.includes(v))fail("Diga qual time ganhou.");
    const link=clean(prova,300);
    if(link&&!/^https:\/\/\S+$/i.test(link))fail("O link do print precisa começar com https://");
    if(store.row("SELECT 1 FROM pv_resultados WHERE partida_id=? AND lado=?",p.id,eu.lado))
      store.run("UPDATE pv_resultados SET vencedor=?,prova=?,discord_id=?,criado_em=CURRENT_TIMESTAMP WHERE partida_id=? AND lado=?",v,link||null,String(userId),p.id,eu.lado);
    else store.run("INSERT INTO pv_resultados(partida_id,lado,discord_id,vencedor,prova) VALUES(?,?,?,?,?)",p.id,eu.lado,String(userId),v,link||null);
    store.audit("valendo.resultado",p.id,String(userId),JSON.stringify({lado:eu.lado,vencedor:v}));
    // Todos os capitães precisam concordar; qualquer diferença vai para a staff.
    const rs=store.all("SELECT * FROM pv_resultados WHERE partida_id=?",p.id);
    if(new Set(rs.map(r=>r.vencedor)).size>1){store.run("UPDATE pv_partidas SET status='disputa' WHERE id=?",p.id);store.audit("valendo.disputa",p.id,null,"");return partida(p.id);}
    if(ocupados.every(l=>rs.some(r=>r.lado===l)))pagarVencedor(p.id,v,"capitaes");
    else store.run("UPDATE pv_partidas SET status='resultado' WHERE id=?",p.id);
    return partida(p.id);
  });
}

/** O time vencedor leva tudo (sem taxa), dividido igual; o centavo que sobrar vai para o capitão. */
function pagarVencedor(pid,lado,actor){
  const p=partida(pid);
  const pote=sum("SELECT COALESCE(SUM(pago_cents),0) v FROM pv_jogadores WHERE partida_id=? AND pago_em IS NOT NULL AND devolvido_em IS NULL",p.id);
  const ganhadores=store.all("SELECT * FROM pv_jogadores WHERE partida_id=? AND lado=? AND saiu_em IS NULL ORDER BY capitao DESC,id",p.id,Number(lado));
  if(!ganhadores.length||pote<=0)fail("Não há o que pagar nessa partida.",409);
  const parte=Math.floor(pote/ganhadores.length),resto=pote-parte*ganhadores.length;
  ganhadores.forEach((g,i)=>{const v=parte+(i===0?resto:0);if(v>0)store.run("INSERT INTO pv_premios(partida_id,discord_id,amount_cents) VALUES(?,?,?)",p.id,g.discord_id,v);});
  store.run("UPDATE pv_partidas SET status='finalizada',vencedor=?,decidido_por=?,finalizada_em=CURRENT_TIMESTAMP WHERE id=?",Number(lado),String(actor),p.id);
  store.audit("valendo.paga",p.id,actor?String(actor):null,JSON.stringify({lado:Number(lado),pote,ganhadores:ganhadores.length}));
}

/* ---------------- staff ---------------- */
function decidir(adminId,partidaId,acao,motivo=""){
  return store.tx(()=>{
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    if(acao==="cancelar"){cancelar(p.id,"staff:"+adminId,clean(motivo,160)||"Cancelada pela staff. Todos receberam de volta.");return partida(p.id);}
    const m=/^lado(\d{1,2})$/.exec(String(acao||""));
    const lado=m?Number(m[1]):0;
    if(!lado||!jogadores(p.id).some(j=>j.lado===lado))fail("Ação inválida.");
    if(!["liberada","resultado","disputa"].includes(p.status))fail("Essa partida não está esperando resultado.",409);
    pagarVencedor(p.id,lado,"staff:"+adminId);
    return partida(p.id);
  });
}
/** Senha da sala da partida da fila (staff, enquanto a API de salas não está ligada; ou a própria API). */
function definirSenha(actor,partidaId,senha,salaJogo=""){
  const p=partida(partidaId);
  if(!p)fail("Partida não encontrada.",404);
  if(!["liberada","resultado","disputa"].includes(p.status))fail("A senha só entra depois que todos pagaram.",409);
  const pass=clean(senha,24);if(pass.length<3)fail("Senha curta demais.");
  store.run("UPDATE pv_partidas SET senha=?,sala_jogo=? WHERE id=?",pass,clean(salaJogo,32)||null,p.id);
  store.audit("valendo.senha",p.id,String(actor),"");
  return partida(p.id);
}
/** Lista da staff: em disputa, com um só resultado, sem senha ou sem resultado há muito tempo. */
function paraStaff(){
  expirar();
  return store.all(`SELECT * FROM pv_partidas WHERE status IN ('liberada','resultado','disputa') ORDER BY CASE status WHEN 'disputa' THEN 0 WHEN 'resultado' THEN 1 ELSE 2 END,id DESC LIMIT 100`).map(p=>ver(p,null,{staff:true}));
}
const pendentesStaff=()=>{try{return sum("SELECT COUNT(*) v FROM pv_partidas WHERE status='disputa' OR (status='liberada' AND senha IS NULL)");}catch{return 0;}};

/* ---------------- telas ---------------- */
function pessoa(id,gameId){try{return require("./social").person(id,gameId);}catch{return {id,name:"Jogador"};}}
/** Partida pronta para a tela. A senha só vai para quem joga ou assiste (ou staff) depois que o dono aperta JOGAR
 *  (na fila: depois que todos pagaram). O dono vê a senha que ele mesmo digitou. */
function ver(p,viewerId,{staff=false}={}){
  if(!p)return null;
  const js=jogadores(p.id);
  const me=viewerId?String(viewerId):"";
  const eu=me?js.find(j=>j.discord_id===me)||null:null;
  const esp=espectadores(p.id);
  const souEsp=Boolean(me&&esp.some(e=>e.discord_id===me));
  const rs=store.all("SELECT * FROM pv_resultados WHERE partida_id=?",p.id);
  const liberada=["liberada","resultado","disputa","finalizada"].includes(p.status);
  const times=p.times||2;
  const lado=l=>({lado:l,jogadores:js.filter(j=>j.lado===l).map(j=>({...pessoa(j.discord_id,p.game_id),id:j.discord_id,capitao:Boolean(j.capitao),
      dono:p.origem==="sala"&&j.discord_id===p.criador_id,pago:Boolean(j.pago_em)&&!j.devolvido_em})),
    vagas:p.por_time-js.filter(j=>j.lado===l).length,resultado:(rs.find(r=>r.lado===l)||null)});
  const cheio=p.valor_cents*p.por_time*times;
  const pote=p.origem==="sala"?p.valor_cents*js.length:cheio;
  const dono=Boolean(me)&&p.origem==="sala"&&p.criador_id===me;
  const veSenha=staff||((eu||souEsp)&&liberada)||(dono&&p.status!=="cancelada");
  const ops=String(p.opcoes||"").split(",").filter(o=>OPCOES[o]);
  return {id:p.id,codigo:p.codigo,origem:p.origem,game:p.game_id,status:p.status,porTime:p.por_time,formato:NOME_FORMATO[p.por_time],
    nome:p.nome||(p.origem==="fila"?"Partida "+NOME_FILA[p.por_time]:"Sala"),modoJogo:p.modo_jogo||null,
    modoNome:p.modo_jogo?MODOS_JOGO[p.modo_jogo]+" · "+(EQUIPES[p.por_time]||NOME_FORMATO[p.por_time]):"Fila · "+NOME_FORMATO[p.por_time],
    times,rodadas:p.rodadas||null,opcoes:ops,opcoesNomes:ops.map(o=>OPCOES[o]),
    valor:p.valor_cents,pote,poteCheio:cheio,premioPorJogador:Math.floor(pote/p.por_time),criador:p.criador_id,
    prazo:p.prazo_pagar?Date.parse(p.prazo_pagar.replace(" ","T")+"Z"):null,vencedor:p.vencedor,motivo:p.motivo,
    lados:Array.from({length:times},(_,i)=>lado(i+1)),jogadoresN:js.length,vagasTotal:p.por_time*times,
    espectadores:esp.map(e=>({...pessoa(e.discord_id,p.game_id),id:e.discord_id})),maxEspectadores:MAX_ESPECTADORES,souEspectador:souEsp,
    podeIniciar:podeIniciar(p,js),dono,
    senha:veSenha?p.senha:null,salaJogo:veSenha?p.sala_jogo:null,temSenha:Boolean(p.senha),semSenha:liberada&&!p.senha,
    eu:eu?{lado:eu.lado,capitao:Boolean(eu.capitao),pago:Boolean(eu.pago_em)&&!eu.devolvido_em,criador:dono,
      reportei:rs.find(r=>r.lado===eu.lado)||null}:null,
    resultados:rs,criadoEm:p.criado_em};
}
function verFila(f,viewerId){
  if(!f)return null;
  const ms=membros(f.id);
  return {id:f.id,codigo:f.codigo,status:f.status,porTime:f.por_time,nome:NOME_FILA[f.por_time],valor:f.valor_cents,game:f.game_id,
    capitao:f.capitao_id===String(viewerId),membros:ms.map(m=>({...pessoa(m.discord_id,f.game_id),id:m.discord_id,capitao:m.discord_id===f.capitao_id})),
    faltam:Math.max(0,f.por_time-ms.length),procurandoDesde:f.procurando_em?Date.parse(f.procurando_em.replace(" ","T")+"Z"):null,
    naFila:sum("SELECT COUNT(*) v FROM pv_fila WHERE game_id=? AND por_time=? AND valor_cents=? AND status='procurando'",f.game_id,f.por_time,f.valor_cents)};
}
/** Salas abertas esperando jogadores, para a página do jogo. */
function abertas(gameId,limit=30){
  expirar();
  return store.all("SELECT * FROM pv_partidas WHERE game_id=? AND origem='sala' AND status='aberta' ORDER BY id DESC LIMIT ?",String(gameId),limit).map(p=>ver(p,null));
}
/** Chamar um amigo para a sala: o popup de 15 s leva para a sala (ele escolhe a vaga e paga lá). */
function convidarSala(userId,partidaId,paraId,now=Date.now()){
  const social=require("./social");
  const para=String(paraId||"");
  if(!/^\d{16,22}$/.test(para)||para===String(userId))fail("Jogador inválido.");
  if(!social.areFriends(null,userId,para))fail("Só dá para chamar quem é seu amigo. Adicione primeiro.",403);
  if(social.isBlocked(userId,para))fail("Não foi possível chamar este jogador.",403);
  return store.tx(()=>{
    expiraConvites(now);
    const p=salaAberta(partidaId);
    if(!naSala(p.id,userId))fail("Entre na sala para chamar amigos.",403);
    if(naSala(p.id,para))fail("Esse jogador já está na sala.");
    if(store.row("SELECT 1 FROM pv_convites WHERE partida_id=? AND to_id=? AND status='pending'",p.id,para))fail("Você já chamou esse jogador. Espere ele responder.");
    const id=Number(store.run("INSERT INTO pv_convites(partida_id,from_id,to_id,expires_at) VALUES(?,?,?,?)",p.id,String(userId),para,now+CONVITE_MS).lastInsertRowid);
    store.audit("valendo.sala.convite",p.id,String(userId),JSON.stringify({para}));
    try{require("./realtime").publish([para],{type:"convite"});}catch{}
    return {id,para:pessoa(para,p.game_id)};
  });
}
function minhas(userId,limit=10){
  return store.all(`SELECT p.* FROM pv_partidas p JOIN pv_jogadores j ON j.partida_id=p.id WHERE j.discord_id=? AND p.status IN ('finalizada','cancelada')
    ORDER BY p.id DESC LIMIT ?`,String(userId),limit).map(p=>ver(p,userId));
}

module.exports={configSala,trocar,iniciar,podeIniciar,passarLideranca,remover,editarSala,cancelarSala,assistir,pararDeAssistir,convidarSala,MODOS_JOGO,EQUIPES,QTD_BR,OPCOES,OPCOES_DO,MAX_ESPECTADORES,mudarSquad,convidar,convitesPara,pendentesDoSquad,responderConvite,partidaPorCodigo,CONVITE_MS,JOGOS,MIN_CENTS,MAX_CENTS,VALORES_FILA,PRAZO_PAGAR_MIN,NOME_FORMATO,NOME_FILA,ValendoError,cents,
  walletTotals,partida,ativaDe,filaDe,criarSala,entrar,sair,cancelar,montarSquad,entrarSquad,sairSquad,procurar,pararBusca,
  pagar,pagarDoDeposito,expirar,reportar,decidir,definirSenha,paraStaff,pendentesStaff,ver,verFila,abertas,minhas,fila};
