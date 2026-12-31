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
 *  Quem paga    (dono, 27 Dez 2026, no jeito da sala do time) Na sala em Duo ou Squad: cada um paga a sua, ou o capitão
 *               de cada time paga por todos. Com o capitão pagando, o prêmio do time é dividido igual, com uma parte
 *               extra para ele (Patrocínio) ou vai todo para ele. No time pago só entra amigo do capitão, de graça.
 *  Resultado    Os dois capitães informam quem ganhou. Iguais: o vencedor recebe; diferentes: a staff decide.
 *               Taxa (dono, 29 Dez 2026): 7% do pote fica com a BLACK HOLE; o resto é do time vencedor. A % fica gravada
 *               na partida quando ela é criada: mudar a taxa não mexe em partida que já existe (as antigas têm 0).
 *               Partida cancelada devolve tudo, sem taxa.
 *  Aparelho     (dono, 27 Dez 2026) Contas do mesmo navegador ou do mesmo PC não jogam valendo uma contra a outra.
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
/** Taxa das partidas NOVAS, em %. VALENDO_TAXA_PCT troca sem publicar (0 a 20). */
function taxaPct(){const raw=String(process.env.VALENDO_TAXA_PCT??"").trim(),n=Number(raw);return raw!==""&&Number.isFinite(n)&&n>=0&&n<=20?n:7;}
/** Parte da BLACK HOLE no pote, em centavos (arredonda a favor dos jogadores). */
const taxaDe=(pote,pct)=>Math.floor(Math.round(Number(pote)*Number(pct||0)*100)/10000);
const premioDe=(pote,pct)=>Number(pote)-taxaDe(pote,pct);
const saldo=id=>Number(require("./referrals").balance(String(id)).available)||0;

/* ---------------- mesmo aparelho ---------------- */
/** Dois jogadores de times diferentes no mesmo navegador ou PC? times = [[ids do time 1],[ids do time 2],...]. */
const mesmoAparelho=times=>{try{return require("./contas-ligadas").aparelhoEmComum(times);}catch(error){console.error("[valendo] aparelho",String(error&&error.message||error).slice(0,120));return null;}};
const timesDe=js=>{const m=new Map();for(const j of js){if(!m.has(j.lado))m.set(j.lado,[]);m.get(j.lado).push(j.discord_id);}return m;};
/** Vai jogar no time `lado`: ninguém dos OUTROS times pode usar o mesmo aparelho que ele. */
function checaAparelho(p,userId,lado,js=jogadores(p.id)){
  const contra=js.filter(j=>j.lado!==lado&&j.discord_id!==String(userId)).map(j=>j.discord_id);
  if(!contra.length||!mesmoAparelho([[String(userId)],contra]))return;
  store.audit("valendo.bloqueio.aparelho",p.id,String(userId),JSON.stringify({lado}));
  fail("No outro time tem uma conta que usa o mesmo aparelho que a sua. Contra ela não dá para jogar valendo: entrem no mesmo time ou escolha outra sala.",409);
}

/* ---------------- carteira ---------------- */
/** Somas para referrals.balance(): out = partes pagas e não devolvidas; in = prêmios; held = prêmios na carência. */
function walletTotals(discordId,holdArg){
  const id=String(discordId);
  // Estorno de prêmio (22 Dez 2026): o que voltou de quem ganhou sai do "in" dele e devolve a parte de quem pagou.
  const devolveu=sum("SELECT COALESCE(SUM(amount_cents),0) v FROM pv_estornos WHERE discord_id=?",id);
  const recuperou=sum("SELECT COALESCE(SUM(amount_cents),0) v FROM pv_estornos WHERE de_id=?",id);
  return {
    out:sum("SELECT COALESCE(SUM(pago_cents),0) v FROM pv_jogadores WHERE discord_id=? AND pago_em IS NOT NULL AND devolvido_em IS NULL",id)-recuperou,
    in:sum("SELECT COALESCE(SUM(amount_cents),0) v FROM pv_premios WHERE discord_id=? AND revertido_em IS NULL",id)-devolveu,
    // Na espera: prêmio recente, menos o que já voltou daquela mesma partida.
    held:sum(`SELECT COALESCE(SUM(MAX(0,p.amount_cents-COALESCE((SELECT SUM(e.amount_cents) FROM pv_estornos e WHERE e.partida_id=p.partida_id AND e.discord_id=p.discord_id),0))),0) v
      FROM pv_premios p WHERE p.discord_id=? AND p.revertido_em IS NULL AND p.criado_em>datetime('now',?)`,id,holdArg)
  };
}
/*
 * Depósito estornado (MED) de quem PERDEU uma partida já paga (dono, 22 Dez 2026: "tirar o prêmio de quem ganhou uma
 * partida paga com um depósito que o banco estornou"). A parte paga com esse dinheiro volta de quem ganhou, na mesma
 * proporção do prêmio; se o saldo de quem ganhou fica negativo, o saque aberto dele é recusado. Sem isso o site pagava
 * o vencedor e ainda devolvia o Pix ao banco. Para quando basta() diz que o saldo de quem pagou voltou a cobrir.
 */
function estornarPremios(dep,basta=()=>false){
  const referrals=require("./referrals");
  const de=String(dep.discord_id),out=[];
  const pagas=store.all(`SELECT j.partida_id,j.pago_cents,p.taxa_pct FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id
    WHERE j.discord_id=? AND j.pago_em IS NOT NULL AND j.devolvido_em IS NULL AND p.status='finalizada' AND p.vencedor IS NOT NULL
      AND j.lado!=p.vencedor AND j.pago_em>=COALESCE(?,j.pago_em)
      AND NOT EXISTS(SELECT 1 FROM pv_estornos e WHERE e.partida_id=j.partida_id AND e.de_id=j.discord_id)
    ORDER BY j.id DESC`,de,dep.approved_at||null);
  for(const x of pagas){
    if(basta())break;
    const premios=store.all("SELECT discord_id,amount_cents FROM pv_premios WHERE partida_id=? AND revertido_em IS NULL AND discord_id!=? ORDER BY id",x.partida_id,de);
    const pote=premios.reduce((s,p)=>s+Number(p.amount_cents),0);
    if(!pote)continue;
    // Quem ganhou só devolve o que recebeu: a taxa que saiu dessa parte volta do site (sai do lucro da partida).
    const devolver=Math.min(premioDe(x.pago_cents,x.taxa_pct),pote);
    if(devolver<=0)continue;                                // jogou de graça: quem pagou foi o capitão
    out.push(...cobrarDosGanhadores(x.partida_id,dep,de,premios,pote,devolver));
    const taxa=taxaDe(x.pago_cents,x.taxa_pct);
    if(taxa>0){
      store.run("UPDATE pv_partidas SET taxa_cents=MAX(0,taxa_cents-?) WHERE id=?",taxa,x.partida_id);
      // A taxa que o site devolve também entra na conta dele: sem isso faltavam 5% e a busca tirava de outra partida.
      store.run("INSERT INTO pv_estornos(partida_id,deposito_id,de_id,discord_id,amount_cents) VALUES(?,?,?,'site',?)",x.partida_id,Number(dep.id),de,taxa);
    }
  }
  // Capitão que pagou o time e GANHOU com um depósito que o banco devolveu (27 Dez 2026): a parte que ele pagou pelos
  // outros volta do prêmio deles, só até cobrir o que falta. (Cada um pagando a sua, o prêmio dele já cobre a parte dele.)
  const patrocinou=store.all(`SELECT j.partida_id,j.pago_cents,p.valor_cents FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id
    WHERE j.discord_id=? AND j.capitao=1 AND p.paga='capitao' AND j.pago_em IS NOT NULL AND j.devolvido_em IS NULL AND p.status='finalizada'
      AND j.lado=p.vencedor AND j.pago_em>=COALESCE(?,j.pago_em)
      AND NOT EXISTS(SELECT 1 FROM pv_estornos e WHERE e.partida_id=j.partida_id AND e.de_id=j.discord_id)
    ORDER BY j.id DESC`,de,dep.approved_at||null);
  for(const x of patrocinou){
    if(basta())break;
    const falta=Math.max(0,-Number(referrals.balance(de).available));
    const premios=store.all("SELECT discord_id,amount_cents FROM pv_premios WHERE partida_id=? AND revertido_em IS NULL AND discord_id!=? ORDER BY id",x.partida_id,de);
    const pote=premios.reduce((s,p)=>s+Number(p.amount_cents),0);
    const devolver=Math.min(Number(x.pago_cents)-Number(x.valor_cents),pote,falta);
    if(devolver<=0)continue;
    out.push(...cobrarDosGanhadores(x.partida_id,dep,de,premios,pote,devolver));
  }
  return out;
}
/** Tira devolver (centavos) dos prêmios, na proporção de cada um. Saque aberto de quem fica sem saldo é recusado. */
function cobrarDosGanhadores(pid,dep,de,premios,pote,devolver){
  const referrals=require("./referrals"),out=[];
  let resto=devolver;
  const partes=premios.map(p=>{const v=Math.floor(devolver*Number(p.amount_cents)/pote);resto-=v;return {quem:p.discord_id,v};});
  partes[0].v+=resto;                                       // o centavo da divisão fica com o primeiro
  for(const p of partes){
    if(p.v<=0)continue;
    store.run("INSERT INTO pv_estornos(partida_id,deposito_id,de_id,discord_id,amount_cents) VALUES(?,?,?,?,?)",pid,Number(dep.id),de,p.quem,p.v);
    if(referrals.balance(p.quem).available<0)referrals.rejectOpenWithdrawals(p.quem,"sistema:estorno","prêmio da partida valendo #"+pid+" estornado");
    out.push({partida:Number(pid),quem:String(p.quem),valor:p.v});
  }
  store.audit("valendo.premio.estornado",pid,de,JSON.stringify({deposito:Number(dep.id),devolvido:devolver,ganhadores:partes}));
  return out;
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
  const sit=require("./situacoes");
  sit.exigePodeJogar(userId);                             // suspenso ou banido não joga (29 Dez 2026)
  if(ativaDe(userId))fail("Você já está numa Partida Valendo. Termine ou saia dela antes.",409);
  if(sit.emSituacao(userId))fail("A sua última partida ainda está com a staff. Espere ela concluir para jogar de novo.",409);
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
const QUEM_PAGA={cada:"Cada um paga a sua",capitao:"Capitão paga tudo"};
const PREMIO_MODOS={igual:"Igual",patrocinio:"Patrocínio",capitao:"Capitão"};
const PATROCINIO_PCT=Object.freeze([10,20,30,40,50]);   // parte extra do capitão no Patrocínio
const lista=v=>Array.isArray(v)?v:String(v??"").split(",");
function configSala({nome,senha,modoJogo="clash",porTime,jogadores:qtd,rodadas=1,opcoes=[],paga="cada",premioModo="igual",patrocinio=0}={},{criando=true,atual=null}={}){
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
  // Quem paga e como o prêmio é dividido: só em time (Solo joga sozinho). Cada um pagando a sua, o prêmio é sempre igual:
  // assim ninguém paga a própria parte e descobre depois que o prêmio vai para outro.
  const quem=n>1&&String(paga)==="capitao"?"capitao":"cada";
  let pm=quem==="capitao"?String(premioModo||"igual"):"igual",pct=0;
  if(!PREMIO_MODOS[pm])fail("Escolha como o prêmio é dividido.");
  if(pm==="patrocinio"){pct=Number(patrocinio)||20;if(!PATROCINIO_PCT.includes(pct))fail("Escolha a parte extra do capitão: de 10% a 50%.");}
  return {nome:nm||(atual&&atual.nome)||null,senha:pass||null,modo,porTime:n,times,rodadas:rod,opcoes:ops.join(","),paga:quem,premioModo:pm,patrocinio:pct};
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
    const pay=cobra(userId,cfg.paga==="capitao"?v*cfg.porTime:v,{depositoId});
    const cod=codigo("PV");
    const id=Number(store.run(`INSERT INTO pv_partidas(game_id,origem,criador_id,por_time,valor_cents,codigo,senha,sala_jogo,nome,modo_jogo,times,rodadas,opcoes,paga,premio_modo,patrocinio_pct,taxa_pct)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,String(gameId),"sala",String(userId),cfg.porTime,v,cod,cfg.senha,sala||null,
      cfg.nome||("Sala "+cod.slice(3)),cfg.modo,cfg.times,cfg.rodadas,cfg.opcoes,cfg.paga,cfg.premioModo,cfg.patrocinio,taxaPct()).lastInsertRowid);
    store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,capitao,pago_cents,pago_em,deposito_id) VALUES(?,?,1,1,?,CURRENT_TIMESTAMP,?)",id,String(userId),pay.pago_cents,pay.deposito_id);
    store.audit("valendo.sala.criada",id,String(userId),JSON.stringify({modo:cfg.modo,por_time:cfg.porTime,times:cfg.times,valor_cents:v,paga:cfg.paga,premio:cfg.premioModo,patrocinio:cfg.patrocinio}));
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

/** Quanto custa a vaga: a parte da pessoa ou, com o capitão pagando, o time inteiro (quem abre) ou nada (os outros). */
function custoVaga(p,lado,js=jogadores(p.id)){
  if(p.paga!=="capitao")return p.valor_cents;
  return js.some(j=>j.lado===Number(lado))?0:p.valor_cents*p.por_time;
}
/** No time que o capitão pagou só entra amigo dele (senão um estranho jogaria de graça e levaria parte do prêmio). */
function podeEntrarDeGraca(p,lado,userId,js=jogadores(p.id)){
  const cap=js.find(j=>j.lado===Number(lado)&&j.capitao);
  if(p.paga!=="capitao"||!cap)return true;
  const social=require("./social");
  return social.areFriends(null,cap.discord_id,String(userId))&&!social.isBlocked(cap.discord_id,String(userId));
}
/**
 * Tira alguém da sala antes de começar e devolve o que pagou. Com o capitão pagando tudo, se quem sai é o capitão o time
 * inteiro sai junto (as vagas deles eram pagas por ele). Devolve quem saiu.
 */
function tirar(p,j){
  const quem=p.paga==="capitao"&&j.capitao?jogadores(p.id).filter(x=>x.lado===j.lado):[j];
  for(const x of quem)store.run("UPDATE pv_jogadores SET saiu_em=CURRENT_TIMESTAMP,devolvido_em=CASE WHEN pago_em IS NOT NULL THEN CURRENT_TIMESTAMP END WHERE id=?",x.id);
  if(p.paga!=="capitao")passaCapitao(p.id,j.lado);
  return quem;
}

/** Entrar numa vaga livre (um time) e pagar a parte. */
function entrar(userId,partidaId,lado,{depositoId=null}={}){
  return store.tx(()=>{
    const p=salaAberta(partidaId);
    const l=Number(lado);if(!(Number.isInteger(l)&&l>=1&&l<=p.times))fail("Escolha uma vaga livre.");
    livre(userId);
    const noLado=jogadores(p.id).filter(j=>j.lado===l);
    if(noLado.length>=p.por_time)fail("Esse time já está completo. Escolha outra vaga.",409);
    if(!podeEntrarDeGraca(p,l,userId))fail("Quem pagou esse time foi o capitão: só entra amigo dele. Abra um time vazio ou peça para ser amigo dele.",403);
    checaAparelho(p,userId,l);
    const custo=custoVaga(p,l,noLado);
    const pay=custo?cobra(userId,custo,{depositoId}):{pago_cents:0,deposito_id:null};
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
    if(p.paga==="capitao")fail("Nesta sala o capitão paga o time inteiro: para mudar de time, saia e entre em outra vaga.",409);
    const l=Number(lado);if(!(Number.isInteger(l)&&l>=1&&l<=p.times))fail("Escolha uma vaga livre.");
    if(l===eu.lado)return partida(p.id);
    if(jogadores(p.id).filter(j=>j.lado===l).length>=p.por_time)fail("Esse time já está completo.",409);
    checaAparelho(p,userId,l);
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
    // Confere de novo na hora de começar: a segunda conta pode ter entrado no aparelho depois de escolher a vaga.
    const par=mesmoAparelho([...timesDe(jogadores(p.id)).values()]);
    if(par)fail(`${pessoa(par[0],p.game_id).name} e ${pessoa(par[1],p.game_id).name} estão em times diferentes e usam o mesmo aparelho. Assim não dá para jogar valendo: remova um deles ou ponha os dois no mesmo time.`,409);
    // Capitão pagou o time inteiro e sobrou vaga (Battle Royale): o que ele pagou pelas vagas vazias volta agora.
    if(p.paga==="capitao"){
      const js=jogadores(p.id);
      for(const cap of js.filter(j=>j.capitao)){
        const devido=p.valor_cents*js.filter(j=>j.lado===cap.lado).length;
        if(cap.pago_cents>devido){
          store.run("UPDATE pv_jogadores SET pago_cents=? WHERE id=?",devido,cap.id);
          store.audit("valendo.sala.vaga_vazia_devolvida",p.id,cap.discord_id,JSON.stringify({pagou:cap.pago_cents,ficou:devido}));
        }
      }
    }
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
    if(p.paga==="capitao"&&j.capitao&&naSala(p.id,userId)?.lado===j.lado)fail("Foi ele quem pagou o seu time. Saia da sala se não quiser jogar com ele.",409);
    tirar(p,j);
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
    // Capitão que pagou o time sai: o time dele sai junto. A liderança da sala passa para quem ficou.
    const saem=p.paga==="capitao"&&eu.capitao?j=>j.lado===eu.lado:j=>j.id===eu.id;
    const todos=jogadores(p.id),outros=todos.filter(j=>!saem(j)),donoSai=todos.some(j=>saem(j)&&j.discord_id===p.criador_id);
    if(donoSai&&!outros.length){cancelar(p.id,String(userId),"O dono saiu e a sala ficou vazia.");return partida(p.id);}
    tirar(p,eu);
    if(donoSai)store.run("UPDATE pv_partidas SET criador_id=? WHERE id=?",outros.sort((a,b)=>a.id-b.id)[0].discord_id,p.id);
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
  store.run("UPDATE pv_fila_membros SET pronto_em=NULL WHERE fila_id IN (SELECT id FROM pv_fila WHERE partida_id=? AND status='achou')",p.id);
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
    // Completou: os outros convites deste squad caem (o popup some para quem ainda não respondeu).
    if(membros(f.id).length>=f.por_time)store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND status='pending' AND to_id<>?",f.id,String(userId));
    store.audit("valendo.fila.entrou",f.id,String(userId),"");
    return fila(f.id);
  });
}

function sairSquad(userId){
  return store.tx(()=>{
    const f=filaDe(userId);
    if(!f)fail("Você não está num squad.",404);
    const outro=f.capitao_id===String(userId)?membros(f.id).find(m=>m.discord_id!==String(userId)):null;
    if(outro){
      // Capitão saiu (dono, 29 Dez 2026: "Sair do squad"): a liderança passa para quem entrou primeiro e o squad continua.
      store.run("DELETE FROM pv_fila_membros WHERE fila_id=? AND discord_id=?",f.id,String(userId));
      store.run("UPDATE pv_fila SET capitao_id=?,status='montando',procurando_em=NULL WHERE id=?",outro.discord_id,f.id);
      store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND from_id=? AND status='pending'",f.id,String(userId));
      store.audit("valendo.fila.lider",f.id,String(userId),outro.discord_id);
    }else if(f.capitao_id===String(userId)){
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

/** Capitão tira alguém do squad (dono, 30 Dez 2026). Troca o código para quem saiu não voltar sem convite. */
/** Quem acabou de ser expulso, para a tela dele dizer o que houve. Fica só na memória, por 2 minutos. */
const tirados=new Map();
function foiTirado(userId){
  const t=tirados.get(String(userId));if(!t)return null;
  if(Date.now()-t.em>120000){tirados.delete(String(userId));return null;}
  return t.por;
}
function expulsarDoSquad(userId,alvoId){
  return store.tx(()=>{
    const f=filaDe(userId),alvo=String(alvoId||"");
    if(!f)fail("Você não está num squad.",404);
    if(f.capitao_id!==String(userId))fail("Só o capitão tira alguém do squad.",403);
    if(f.status==="achou")fail("A partida já foi encontrada. Agora não dá para tirar ninguém.",409);
    if(alvo===String(userId)||!membros(f.id).some(m=>m.discord_id===alvo))fail("Esse jogador não está no seu squad.",404);
    store.run("DELETE FROM pv_fila_membros WHERE fila_id=? AND discord_id=?",f.id,alvo);
    store.run("UPDATE pv_fila SET codigo=?,status='montando',procurando_em=NULL WHERE id=?",codigo("SQ"),f.id);
    store.audit("valendo.fila.expulsou",f.id,String(userId),JSON.stringify({alvo}));
    for(const [k,t] of tirados)if(Date.now()-t.em>120000)tirados.delete(k);
    tirados.set(alvo,{por:pessoa(userId,f.game_id).name,em:Date.now()});
    return {fila:fila(f.id),alvo:pessoa(alvo,f.game_id)};
  });
}

/** Pronto de verdade (dono, 31 Dez 2026): cada um aperta o seu. É o aceite para a parte sair da carteira quando a partida
 *  for achada, então sair do squad, trocar o modo ou o valor, ou a partida cair, zera. */
/** Suspenso, banido ou com partida na staff: não procura nem é cobrado, mesmo que já estivesse no squad. */
function liberado(id){const sit=require("./situacoes");try{sit.exigePodeJogar(id);}catch(e){if(e&&(e.expose||e.status))return false;throw e;}return !sit.emSituacao(id);}
/** `termos` = o que a tela mostrava ao apertar: se o capitão trocou nesse meio-tempo, não vale como aceite do valor novo. */
function marcarPronto(userId,filaId,sim=true,termos=null){
  return store.tx(()=>{
    const f=filaDe(userId);
    if(!f||f.id!==Number(filaId))fail("Você não está mais nesse squad.",404);
    if(f.status!=="montando")fail("Esse squad já está procurando partida.",409);
    if(f.capitao_id===String(userId))fail("O capitão confirma apertando Jogar.");
    if(sim&&!liberado(userId))fail("Você não pode jogar valendo agora.",403);
    if(sim&&(!termos||Number(termos.valor)!==f.valor_cents||Number(termos.porTime)!==f.por_time))fail("O capitão mudou o valor ou o modo. Confira e aperte Pronto de novo.",409);
    store.run("UPDATE pv_fila_membros SET pronto_em=CASE WHEN ? THEN CURRENT_TIMESTAMP END WHERE fila_id=? AND discord_id=?",sim?1:0,f.id,String(userId));
    return fila(f.id);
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
    const preso=ms.find(m=>!liberado(m.discord_id));
    if(preso)fail(`${pessoa(preso.discord_id,f.game_id).name} não pode jogar valendo agora.`,403);
    const falta=ms.filter(m=>m.discord_id!==f.capitao_id&&!m.pronto_em);
    if(falta.length)fail(`Falta ${falta.map(m=>pessoa(m.discord_id,f.game_id).name).join(", ")} apertar Pronto.`,409);
    store.run("UPDATE pv_fila_membros SET pronto_em=CURRENT_TIMESTAMP WHERE fila_id=? AND discord_id=?",f.id,String(userId)); // Jogar é o pronto do capitão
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
    if(n!==f.por_time||v!==f.valor_cents)store.run("UPDATE pv_fila_membros SET pronto_em=NULL WHERE fila_id=?",f.id); // aceitaram outro valor
    if(n<=ms)store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND status='pending'",f.id);
    store.audit("valendo.fila.mudou",f.id,String(userId),JSON.stringify({por_time:n,valor_cents:v}));
    return fila(f.id);
  });
}

/* ---------------- convite de amigo para o squad (popup de 15 s em qualquer página) ---------------- */
const CONVITE_MS=15*1000;
// Chamar vários de uma vez (dono, 27 Dez 2026): pode ter mais convites do que vagas; entra quem aceitar primeiro.
const MAX_CHAMADOS=12;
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
    if(ms.length>=f.por_time)fail("O squad já está completo. Mude para um modo maior para chamar mais gente.",409);
    if(pend.length>=MAX_CHAMADOS)fail("Você já chamou muita gente de uma vez. Espere alguém responder.",429);
    const id=Number(store.run("INSERT INTO pv_convites(fila_id,from_id,to_id,expires_at) VALUES(?,?,?,?)",f.id,String(userId),para,now+CONVITE_MS).lastInsertRowid);
    store.audit("valendo.convite",f.id,String(userId),JSON.stringify({para}));
    try{require("./realtime").publish([para],{type:"convite"});}catch{}
    return {id,fila:fila(f.id),para:pessoa(para,f.game_id)};
  });
}
/** Capitão desiste de um convite que ainda não foi respondido: o popup some na tela de quem foi chamado. */
function cancelarConvite(userId,paraId){
  const para=String(paraId||"");
  return store.tx(()=>{
    expiraConvites();
    const f=filaDe(userId);
    if(!f)fail("Você não está num squad.",404);
    if(f.capitao_id!==String(userId))fail("Só o capitão cancela o convite.",403);
    const n=Number(store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND to_id=? AND status='pending'",f.id,para).changes);
    if(!n)fail("Esse convite já foi respondido ou o tempo acabou.",409);
    store.audit("valendo.convite.cancelou",f.id,String(userId),JSON.stringify({para}));
    try{require("./realtime").publish([para],{type:"convite"});}catch{}
    return {fila:fila(f.id),para:pessoa(para,f.game_id)};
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
        modo:NOME_FILA[c.por_time],por_time:c.por_time,valor:c.valor_cents,premio:premioDe(c.valor_cents*2,taxaPct()),filled:n,
        titulo:from.name+" te chamou para o squad",sub:`${nomeJogo(c.game_id)} · ${NOME_FILA[c.por_time]} · ${reais(c.valor_cents)} por jogador, pago quando acharem partida`,
        facts:[["Você paga",reais(c.valor_cents)],["Se ganharem",reais(premioDe(c.valor_cents*2,taxaPct())),"is-ok"],["Modo",NOME_FILA[c.por_time]],["Squad",n+" de "+c.por_time]],
        url:"/jogo/"+c.game_id+"/valendo"};
    });
  const salas=store.all(`SELECT c.id cid,c.from_id,c.expires_at,p.id pid,p.game_id,p.nome,p.modo_jogo,p.por_time,p.valor_cents,p.times,p.paga,p.premio_modo,p.patrocinio_pct,p.taxa_pct
      FROM pv_convites c JOIN pv_partidas p ON p.id=c.partida_id WHERE c.to_id=? AND c.status='pending' AND p.status='aberta' ORDER BY c.id`,String(userId))
    .filter(c=>!social.isBlocked(userId,c.from_id)).map(c=>{
      const from=pessoa(c.from_id,c.game_id),n=jogadores(c.pid).length;
      const modo=(MODOS_JOGO[c.modo_jogo]||"Sala")+" "+(EQUIPES[c.por_time]||"");
      const pago=c.paga==="capitao";   // o capitão que chamou já pagou a vaga
      const cheio=premioDe(c.valor_cents*c.por_time*c.times,c.taxa_pct);
      const ganha=pago?dividirPremio(c,cheio,c.por_time)[1]:Math.floor(cheio/c.por_time);
      return {kind:"valendo",id:c.cid,expires_in:Math.max(0,c.expires_at-now),from,
        titulo:from.name+" te chamou para a sala "+(c.nome||""),sub:`${nomeJogo(c.game_id)} · ${modo} · ${pago?"o capitão já pagou a sua vaga":reais(c.valor_cents)+" por jogador, pago ao escolher a vaga"}`,
        facts:[["Você paga",pago?"Nada":reais(c.valor_cents)],["Se ganharem",ganha?reais(ganha):"Fica com o capitão",ganha?"is-ok":""],["Modo",modo],["Jogadores",n+" de "+c.por_time*c.times]],
        url:"/valendo/"+c.pid,filled:n};
    });
  return [...squads,...salas];
}
function pendentesDoSquad(filaId,now=Date.now()){
  expiraConvites(now);
  return store.all("SELECT to_id FROM pv_convites WHERE fila_id=? AND status='pending'",Number(filaId)).map(c=>c.to_id);
}
/** Como está o convite de cada amigo (squad ou sala), para a lista de chamar: esperando (com o tempo que falta) ou a
 *  última resposta do último minuto. Bloqueio aparece como "não respondeu": quem chamou não fica sabendo. */
function chamados({filaId=null,partidaId=null}={},now=Date.now()){
  expiraConvites(now);
  const out=new Map();
  if(!filaId&&!partidaId)return out;
  for(const c of store.all(`SELECT to_id,status,expires_at FROM pv_convites WHERE ${filaId?"fila_id":"partida_id"}=? AND expires_at>? ORDER BY id`,Number(filaId||partidaId),now-60000)){
    if(c.status==="pending")out.set(c.to_id,{falta:Math.max(0,c.expires_at-now)});
    else if(c.status==="declined")out.set(c.to_id,{resposta:"Recusou"});
    else if(c.status==="expired"||c.status==="blocked")out.set(c.to_id,{resposta:"Não respondeu"});
    else out.delete(c.to_id);
  }
  return out;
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
    if(c.status!=="pending")fail(c.status==="expired"?"O tempo do convite acabou.":c.status==="cancelled"&&c.fila_id?"Esse squad já completou ou não está mais montando.":"Este convite não está mais disponível.");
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
  // Nunca casa com um squad que tem conta do mesmo aparelho (seria a pessoa jogando contra ela mesma).
  const o=outros.find(x=>{const deles=membros(x.id).map(m=>m.discord_id);return !deles.some(d=>meus.has(d))&&deles.every(liberado)&&!mesmoAparelho([[...meus],deles]);});
  if(!o)return f;
  const pid=Number(store.run(`INSERT INTO pv_partidas(game_id,origem,criador_id,por_time,valor_cents,codigo,status,prazo_pagar,taxa_pct)
    VALUES(?,?,?,?,?,?,'pagando',datetime('now',?),?)`,f.game_id,"fila",null,f.por_time,f.valor_cents,codigo("PV"),`+${PRAZO_PAGAR_MIN} minutes`,taxaPct()).lastInsertRowid);
  // Quem estava esperando há mais tempo fica no lado 1.
  [[o,1],[f,2]].forEach(([sq,lado])=>{
    for(const m of membros(sq.id))
      store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,capitao) VALUES(?,?,?,?)",pid,m.discord_id,lado,m.discord_id===sq.capitao_id?1:0);
    store.run("UPDATE pv_fila SET status='achou',partida_id=? WHERE id=?",pid,sq.id);
  });
  store.audit("valendo.fila.achou",pid,null,JSON.stringify({squads:[o.id,f.id]}));
  // Quem deu Pronto e tem saldo paga na hora (dono, 31 Dez 2026). Sem saldo, continua com o prazo para pagar ou fazer Pix.
  for(const m of [...membros(o.id),...membros(f.id)])if(m.pronto_em&&saldo(m.discord_id)>=f.valor_cents)pagar(m.discord_id,pid);
  // Site fechado: avisa cada jogador no privado do Discord (depois de gravar; se a gravação falhar, não acha a partida e não envia).
  setImmediate(()=>{try{void require("./aviso-fila").avisar(pid);}catch(error){console.error("[fila] aviso no privado:",error.message);}});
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
    if(!["liberada","resultado"].includes(p.status))fail(p.status==="disputa"?"Essa partida está com a staff, que vai decidir.":"Essa partida não está esperando resultado.",409);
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

/**
 * Partes do prêmio do time, a primeira é a do capitão (o centavo que sobrar também vai para ele). Igual para todos ou,
 * se o capitão pagou o time: tudo para ele, ou uma parte extra (Patrocínio) e o resto igual, como na sala do time.
 */
function dividirPremio(p,pote,n){
  if(n<1)return [];
  if(p.paga==="capitao"&&p.premio_modo==="capitao")return [pote,...Array(n-1).fill(0)];
  const extra=p.paga==="capitao"&&p.premio_modo==="patrocinio"?Math.floor(pote*Number(p.patrocinio_pct)/100):0;
  const parte=Math.floor((pote-extra)/n);
  return [pote-parte*(n-1),...Array(n-1).fill(parte)];
}
/** O time vencedor leva o pote menos a taxa gravada na partida. */
function pagarVencedor(pid,lado,actor){
  const p=partida(pid);
  const pote=sum("SELECT COALESCE(SUM(pago_cents),0) v FROM pv_jogadores WHERE partida_id=? AND pago_em IS NOT NULL AND devolvido_em IS NULL",p.id);
  const ganhadores=store.all("SELECT * FROM pv_jogadores WHERE partida_id=? AND lado=? AND saiu_em IS NULL ORDER BY capitao DESC,id",p.id,Number(lado));
  if(!ganhadores.length||pote<=0)fail("Não há o que pagar nessa partida.",409);
  const taxa=taxaDe(pote,p.taxa_pct),partes=dividirPremio(p,pote-taxa,ganhadores.length);
  ganhadores.forEach((g,i)=>{const v=partes[i];if(v>0)store.run("INSERT INTO pv_premios(partida_id,discord_id,amount_cents) VALUES(?,?,?)",p.id,g.discord_id,v);});
  store.run("UPDATE pv_partidas SET status='finalizada',vencedor=?,decidido_por=?,taxa_cents=?,finalizada_em=CURRENT_TIMESTAMP WHERE id=?",Number(lado),String(actor),taxa,p.id);
  store.audit("valendo.paga",p.id,actor?String(actor):null,JSON.stringify({lado:Number(lado),pote,taxa,ganhadores:ganhadores.length}));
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
  return store.all(`SELECT * FROM pv_partidas WHERE status IN ('liberada','resultado','disputa') AND id NOT IN (SELECT partida_id FROM pv_situacoes WHERE status='aberta') ORDER BY CASE status WHEN 'disputa' THEN 0 WHEN 'resultado' THEN 1 ELSE 2 END,id DESC LIMIT 100`).map(p=>ver(p,null,{staff:true}));
}
const pendentesStaff=()=>{try{return sum("SELECT COUNT(*) v FROM pv_partidas WHERE (status='disputa' OR (status='liberada' AND senha IS NULL)) AND id NOT IN (SELECT partida_id FROM pv_situacoes WHERE status='aberta')");}catch{return 0;}};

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
    vagas:p.por_time-js.filter(j=>j.lado===l).length,custo:custoVaga(p,l,js),
    livreParaMim:!me||podeEntrarDeGraca(p,l,me,js),resultado:(rs.find(r=>r.lado===l)||null)});
  const patrocinado=p.paga==="capitao";
  // Prêmio na tela: já sem a taxa da partida.
  const cheio=premioDe(p.valor_cents*p.por_time*times,p.taxa_pct);
  const pote=p.origem==="sala"?premioDe(p.valor_cents*js.length,p.taxa_pct):cheio;
  const dono=Boolean(me)&&p.origem==="sala"&&p.criador_id===me;
  const veSenha=staff||((eu||souEsp)&&liberada)||(dono&&p.status!=="cancelada");
  const ops=String(p.opcoes||"").split(",").filter(o=>OPCOES[o]);
  return {id:p.id,codigo:p.codigo,origem:p.origem,game:p.game_id,status:p.status,porTime:p.por_time,formato:NOME_FORMATO[p.por_time],
    nome:p.nome||(p.origem==="fila"?"Partida "+NOME_FILA[p.por_time]:"Sala"),modoJogo:p.modo_jogo||null,
    modoNome:p.modo_jogo?MODOS_JOGO[p.modo_jogo]+" · "+(EQUIPES[p.por_time]||NOME_FORMATO[p.por_time]):"Fila · "+NOME_FORMATO[p.por_time],
    times,rodadas:p.rodadas||null,opcoes:ops,opcoesNomes:ops.map(o=>OPCOES[o]),
    valor:p.valor_cents,pote,poteCheio:cheio,taxaPct:Number(p.taxa_pct)||0,premioPorJogador:Math.floor(pote/p.por_time),
    paga:p.paga||"cada",pagaNome:QUEM_PAGA[p.paga]||QUEM_PAGA.cada,premioModo:p.premio_modo||"igual",patrocinio:Number(p.patrocinio_pct)||0,
    custoAbrirTime:patrocinado?p.valor_cents*p.por_time:p.valor_cents,
    // Partes do time (a 1ª é a do capitão): do time que ganhou, com quem jogou; antes, com o time cheio.
    partes:dividirPremio(p,pote,(p.vencedor&&js.filter(j=>j.lado===p.vencedor).length)||p.por_time),criador:p.criador_id,
    prazo:p.prazo_pagar?Date.parse(p.prazo_pagar.replace(" ","T")+"Z"):null,vencedor:p.vencedor,motivo:p.motivo,
    lados:Array.from({length:times},(_,i)=>lado(i+1)),jogadoresN:js.length,vagasTotal:p.por_time*times,
    espectadores:esp.map(e=>({...pessoa(e.discord_id,p.game_id),id:e.discord_id})),maxEspectadores:MAX_ESPECTADORES,souEspectador:souEsp,
    podeIniciar:podeIniciar(p,js),dono,
    senha:veSenha?p.senha:null,salaJogo:veSenha?p.sala_jogo:null,temSenha:Boolean(p.senha),semSenha:liberada&&!p.senha,
    eu:eu?{lado:eu.lado,capitao:Boolean(eu.capitao),pago:Boolean(eu.pago_em)&&!eu.devolvido_em,criador:dono,
      reportei:rs.find(r=>r.lado===eu.lado)||null}:null,
    resultados:rs,criadoEm:p.criado_em,negada:Boolean(require("./situacoes").aberta(p.id))};
}
/** Gente procurando em OUTRO modo ou valor do mesmo jogo (dono, 30 Dez 2026: "meus amigos não conseguem me ver na fila").
 *  Mesmo modo primeiro, depois o valor mais perto. Só diz qual fila; nunca quem. */
function outrasFilas(f){
  return store.all(`SELECT por_time,valor_cents,COUNT(*) n FROM pv_fila WHERE game_id=? AND status='procurando' AND NOT (por_time=? AND valor_cents=?)
    GROUP BY por_time,valor_cents ORDER BY por_time<>?,ABS(por_time-?),ABS(valor_cents-?),valor_cents`,f.game_id,f.por_time,f.valor_cents,f.por_time,f.por_time,f.valor_cents)
    .map(o=>({nome:NOME_FILA[o.por_time],valor:o.valor_cents,n:o.n}));
}
/** Squads na MESMA fila que nunca vão casar com este por causa da trava de mesmo aparelho. */
function barradosPorAparelho(f,ids){
  return store.all("SELECT id FROM pv_fila WHERE game_id=? AND por_time=? AND valor_cents=? AND status='procurando' AND id<>?",f.game_id,f.por_time,f.valor_cents,f.id)
    .filter(x=>mesmoAparelho([ids,membros(x.id).map(m=>m.discord_id)])).length;
}
function verFila(f,viewerId){
  if(!f)return null;
  const ms=membros(f.id),barrados=f.status==="procurando"?barradosPorAparelho(f,ms.map(m=>m.discord_id)):0;
  return {id:f.id,codigo:f.codigo,status:f.status,porTime:f.por_time,nome:NOME_FILA[f.por_time],valor:f.valor_cents,game:f.game_id,
    capitao:f.capitao_id===String(viewerId),membros:ms.map(m=>({...pessoa(m.discord_id,f.game_id),id:m.discord_id,capitao:m.discord_id===f.capitao_id,pronto:m.discord_id===f.capitao_id?f.status==="procurando":Boolean(m.pronto_em)})),barrados,
    faltam:Math.max(0,f.por_time-ms.length),procurandoDesde:f.procurando_em?Date.parse(f.procurando_em.replace(" ","T")+"Z"):null,
    naFila:sum("SELECT COUNT(*) v FROM pv_fila WHERE game_id=? AND por_time=? AND valor_cents=? AND status='procurando'",f.game_id,f.por_time,f.valor_cents)-barrados,
    outras:f.status==="procurando"?outrasFilas(f):[]};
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
    const meu=naSala(p.id,userId);
    if(!meu)fail("Entre na sala para chamar amigos.",403);
    if(p.paga==="capitao"&&!meu.capitao)fail("Nesta sala quem chama gente para o time é o capitão, que pagou as vagas.",403);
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

module.exports={taxaPct,taxaDe,premioDe,estornarPremios,custoVaga,dividirPremio,QUEM_PAGA,PREMIO_MODOS,PATROCINIO_PCT,configSala,trocar,iniciar,podeIniciar,passarLideranca,remover,editarSala,cancelarSala,assistir,pararDeAssistir,convidarSala,MODOS_JOGO,EQUIPES,QTD_BR,OPCOES,OPCOES_DO,MAX_ESPECTADORES,mudarSquad,convidar,convitesPara,pendentesDoSquad,chamados,MAX_CHAMADOS,responderConvite,partidaPorCodigo,CONVITE_MS,JOGOS,MIN_CENTS,MAX_CENTS,VALORES_FILA,PRAZO_PAGAR_MIN,NOME_FORMATO,NOME_FILA,ValendoError,cents,
  walletTotals,partida,ativaDe,filaDe,criarSala,entrar,sair,cancelar,montarSquad,entrarSquad,sairSquad,expulsarDoSquad,foiTirado,cancelarConvite,marcarPronto,procurar,pararBusca,
  pagar,pagarDoDeposito,expirar,reportar,decidir,definirSenha,paraStaff,pendentesStaff,ver,verFila,abertas,minhas,fila};
