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
 *  Combinado    (dono, 31 Dez 2026) Na fila em Duo, Trio ou Squad: com o time completo, o capitão escolhe quanto cada um
 *               paga (a soma fecha no valor do time) e quanto cada um recebe se ganhar (a soma fecha em 100%). Cada jogador
 *               vê a parte dele e aceita no Pronto; mudou o time, o modo, o valor ou a divisão, o aceite e o combinado caem.
 *  Time da sala (dono, 31 Dez 2026) Duo ou Squad com cada um pagando a sua: o time completou, abre a votação de capitão.
 *               O capitão propõe quanto cada um paga e recebe, expulsa do time dele e informa o resultado. A proposta só vale
 *               quando todos do time aceitam; quem paga a mais separa o valor ao aceitar e quem paga a menos recebe a diferença
 *               no JOGAR. Entrou ou saiu alguém: votação e proposta começam de novo e cada um volta a pagar a sua parte.
 *  Revanche     (dono, 31 Dez 2026) Acabou a partida: se todos apertam Revanche, começa outra igual, com os mesmos times e
 *               cada um pagando o que pagou. Ninguém é cobrado antes de todos aceitarem.
 *  Aparelho     (dono, 27 Dez 2026) Contas do mesmo navegador ou do mesmo PC não jogam valendo uma contra a outra.
 *
 * Dinheiro: pv_jogadores.pago_cents sai do saldo enquanto devolvido_em IS NULL; pv_premios entra no saldo de quem
 * ganhou (com a carência de saque, como a doação: o dinheiro veio de Pix de outros jogadores).
 */
const crypto=require("node:crypto");
const store=require("./store");

// Jogos com Partida Valendo: ligados no /admin/jogos (src/jogo-recursos.js); antes era só "el-rush" escrito aqui.
const JOGOS=require("./jogo-recursos").conjunto("valendo");
const MIN_CENTS=100;          // R$ 1 por jogador
const MAX_CENTS=50000;        // R$ 500 por jogador
const VALORES_FILA=Object.freeze([200,500,1000,2000,5000]);
const PRAZO_PAGAR_MIN=5;      // fila: minutos para todos pagarem depois de achar a partida
const SALA_ABERTA_MIN=15;     // sala criada em que ninguém apertou JOGAR nesse tempo fecha sozinha e devolve (dono, 1 Jan 2027)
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
    out:sum("SELECT COALESCE(SUM(pago_cents),0) v FROM pv_jogadores WHERE discord_id=? AND pago_em IS NOT NULL AND devolvido_em IS NULL AND vale_id IS NULL",id)-recuperou,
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
      AND j.vale_id IS NULL AND j.lado!=p.vencedor AND j.pago_em>=COALESCE(?,j.pago_em)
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
  // No combinado da fila vale o mesmo para qualquer um que pagou mais do que a parte normal ou ficou com menos do prêmio.
  const patrocinou=store.all(`SELECT j.partida_id,j.pago_cents,p.valor_cents,j.deve_cents FROM pv_jogadores j JOIN pv_partidas p ON p.id=j.partida_id
    WHERE j.discord_id=? AND ((j.capitao=1 AND p.paga='capitao') OR j.deve_cents IS NOT NULL) AND j.pago_em IS NOT NULL AND j.devolvido_em IS NULL AND p.status='finalizada'
      AND j.vale_id IS NULL AND j.lado=p.vencedor AND j.pago_em>=COALESCE(?,j.pago_em)
      AND NOT EXISTS(SELECT 1 FROM pv_estornos e WHERE e.partida_id=j.partida_id AND e.de_id=j.discord_id)
    ORDER BY j.id DESC`,de,dep.approved_at||null);
  for(const x of patrocinou){
    if(basta())break;
    const falta=Math.max(0,-Number(referrals.balance(de).available));
    const premios=store.all("SELECT discord_id,amount_cents FROM pv_premios WHERE partida_id=? AND revertido_em IS NULL AND discord_id!=? ORDER BY id",x.partida_id,de);
    const pote=premios.reduce((s,p)=>s+Number(p.amount_cents),0);
    // O prêmio dele cobre a parte dele; no combinado ele pode ter recebido menos do que isso (ou nada).
    const dele=x.deve_cents==null?Number(x.valor_cents):Math.min(Number(x.valor_cents),sum("SELECT COALESCE(SUM(amount_cents),0) v FROM pv_premios WHERE partida_id=? AND discord_id=? AND revertido_em IS NULL",x.partida_id,de));
    const devolver=Math.min(Number(x.pago_cents)-dele,pote,falta);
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
/** Expulso não entra nem assiste até o dono ou o capitão chamar de volta. */
function barraExpulso(pid,userId){
  if(store.row("SELECT 1 FROM pv_jogadores WHERE partida_id=? AND discord_id=? AND expulso=1",Number(pid),String(userId)))fail("Você foi expulso dessa sala. Para voltar, peça para o dono ou o capitão te chamar.",403);
}
/** Última mensagem do site agora: quem entra num time só lê o chat dele a partir daqui. */
const chatAgora=()=>sum("SELECT COALESCE(MAX(id),0) v FROM chat_messages");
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
  mudouTime(p,j.lado);
  return quem;
}

/** Entrar numa vaga livre (um time) e pagar a parte. */
function entrar(userId,partidaId,lado,{depositoId=null}={}){
  return store.tx(()=>{
    const p=salaAberta(partidaId);checaJogo(p.game_id);
    const l=Number(lado);if(!(Number.isInteger(l)&&l>=1&&l<=p.times))fail("Escolha uma vaga livre.");
    livre(userId);
    barraExpulso(p.id,userId);
    const noLado=jogadores(p.id).filter(j=>j.lado===l);
    if(noLado.length>=p.por_time)fail("Esse time já está completo. Escolha outra vaga.",409);
    if(!podeEntrarDeGraca(p,l,userId))fail("Quem pagou esse time foi o capitão: só entra amigo dele. Abra um time vazio ou peça para ser amigo dele.",403);
    checaAparelho(p,userId,l);
    const custo=custoVaga(p,l,noLado);
    const pay=custo?cobra(userId,custo,{depositoId}):{pago_cents:0,deposito_id:null};
    store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,capitao,pago_cents,pago_em,deposito_id,chat_desde) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP,?,?)",
      p.id,String(userId),l,noLado.length?0:1,pay.pago_cents,pay.deposito_id,chatAgora());
    store.run("DELETE FROM pv_espectadores WHERE partida_id=? AND discord_id=?",p.id,String(userId));
    mudouTime(p,l);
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
    store.run("UPDATE pv_jogadores SET lado=?,capitao=0,chat_desde=? WHERE id=?",l,chatAgora(),eu.id);
    passaCapitao(p.id,eu.lado);passaCapitao(p.id,l);
    mudouTime(p,eu.lado);mudouTime(p,l);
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
    const p=salaAberta(partidaId);doDono(p,userId);checaJogo(p.game_id);
    if(!podeIniciar(p))fail(p.modo_jogo==="br"?"Faltam jogadores: o Battle Royale precisa de pelo menos 2 times com gente.":"Faltam jogadores: os dois times precisam estar completos.",409);
    // Confere de novo na hora de começar: a segunda conta pode ter entrado no aparelho depois de escolher a vaga.
    const par=mesmoAparelho([...timesDe(jogadores(p.id)).values()]);
    if(par)fail(`${pessoa(par[0],p.game_id).name} e ${pessoa(par[1],p.game_id).name} estão em times diferentes e usam o mesmo aparelho. Assim não dá para jogar valendo: remova um deles ou ponha os dois no mesmo time.`,409);
    acertaTimes(p);
    for(const t of store.all("SELECT * FROM pv_times WHERE partida_id=?",p.id)){
      if(t.prop_ate)fail(`O Time ${t.lado===1?"Azul":"Vermelho"} ainda está acertando quem paga. Espere todos aceitarem.`,409);
      if(t.caiu_ate>Date.now())fail(`O combinado do Time ${t.lado===1?"Azul":"Vermelho"} caiu porque o time mudou. Espere ${Math.ceil((t.caiu_ate-Date.now())/1000)} segundos para todos verem.`,409);
      if(t.vota_ate)fechaVotacao(p.id,t.lado);                // apertou JOGAR antes do tempo: valem os votos que já entraram
    }
    // Quem paga (combinado do time): agora cada um fica com a parte aceita e a diferença de quem paga menos volta.
    store.run("UPDATE pv_jogadores SET pago_cents=deve_cents WHERE partida_id=? AND saiu_em IS NULL AND deve_cents IS NOT NULL",p.id);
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
/* ---------------- o time da sala: votação de capitão e quem paga (dono, 31 Dez 2026) ---------------- */
const VOTA_MS=30*1000,PROPOSTA_MS=60*1000;
const comTime=p=>p.origem==="sala"&&p.paga!=="capitao"&&p.por_time>1;   // com o capitão pagando tudo, quem manda é quem pagou
const doTime=(pid,lado)=>jogadores(pid).filter(j=>j.lado===Number(lado));
const estadoTime=(pid,lado)=>store.row("SELECT * FROM pv_times WHERE partida_id=? AND lado=?",Number(pid),Number(lado))||null;
function limpaProposta(pid,lado){
  store.run("UPDATE pv_jogadores SET prop_cents=NULL,prop_pct=NULL,prop_ok=NULL WHERE partida_id=? AND lado=?",pid,lado);
  store.run("UPDATE pv_times SET prop_ate=NULL WHERE partida_id=? AND lado=?",pid,lado);
}
/** Volta ao normal: cada um paga a sua parte e o prêmio é igual. O que alguém separou a mais volta na hora. */
function desfazDaSala(p,lado){
  limpaProposta(p.id,lado);
  store.run("UPDATE pv_jogadores SET pago_cents=MIN(pago_cents,?),deve_cents=NULL,recebe_pct=NULL WHERE partida_id=? AND lado=? AND saiu_em IS NULL AND deve_cents IS NOT NULL",p.valor_cents,p.id,lado);
}
/** Entrou ou saiu alguém do time: o que foi votado e combinado cai. Completou, a votação começa. Caiu um combinado que já
 *  estava aceito: quem ia pagar menos volta a pagar a parte inteira, então o JOGAR espera 30 segundos (caiu_ate). */
function mudouTime(p,lado){
  if(!comTime(p))return;
  const caiu=doTime(p.id,lado).some(j=>j.deve_cents!=null)?Date.now()+VOTA_MS:(estadoTime(p.id,lado)||{}).caiu_ate||null;
  desfazDaSala(p,lado);
  store.run("DELETE FROM pv_votos WHERE partida_id=? AND lado=?",p.id,lado);
  store.run("DELETE FROM pv_times WHERE partida_id=? AND lado=?",p.id,lado);
  const cheio=doTime(p.id,lado).length>=p.por_time;
  if(cheio||caiu)store.run("INSERT INTO pv_times(partida_id,lado,vota_ate,caiu_ate) VALUES(?,?,?,?)",p.id,lado,cheio?Date.now()+VOTA_MS:null,caiu);
}
/** Mais votado vira capitão. Empate: fica o atual, se estiver entre eles; senão, quem entrou primeiro. Sem voto, nada muda. */
function fechaVotacao(pid,lado){
  const js=doTime(pid,lado),votos=store.all("SELECT alvo,COUNT(*) n FROM pv_votos WHERE partida_id=? AND lado=? GROUP BY alvo ORDER BY n DESC",pid,lado);
  const topo=votos.filter(v=>v.n===votos[0].n).map(v=>v.alvo),novo=js.find(j=>topo.includes(j.discord_id));   // js começa pelo capitão
  if(novo&&!novo.capitao){
    store.run("UPDATE pv_jogadores SET capitao=0 WHERE partida_id=? AND lado=? AND saiu_em IS NULL",pid,lado);
    store.run("UPDATE pv_jogadores SET capitao=1 WHERE id=?",novo.id);
  }
  store.run("UPDATE pv_times SET vota_ate=NULL,votado=1 WHERE partida_id=? AND lado=?",pid,lado);
  store.audit("valendo.sala.capitao",pid,novo?novo.discord_id:null,JSON.stringify({lado,votos:votos.map(v=>[v.alvo,v.n])}));
}
/** Fecha votação e proposta que passaram do tempo. Roda nas leituras, como expirar(). */
function acertaTimes(p,now=Date.now()){
  if(!p||p.status!=="aberta"||!comTime(p))return;
  const vencidos=store.all("SELECT * FROM pv_times WHERE partida_id=? AND (vota_ate<=? OR prop_ate<=?)",p.id,now,now);
  if(vencidos.length)store.tx(()=>vencidos.forEach(t=>{if(t.vota_ate&&t.vota_ate<=now)fechaVotacao(p.id,t.lado);if(t.prop_ate&&t.prop_ate<=now)limpaProposta(p.id,t.lado);}));
}
/** O jogador no time completo dele, com a votação e a proposta em dia. */
function meuTime(userId,partidaId){
  const p=salaAberta(partidaId);
  acertaTimes(p);
  const eu=naSala(p.id,userId);
  if(!eu)fail("Você não está nessa sala.",403);
  if(!comTime(p))fail(p.por_time<2?"No Solo cada um joga por si.":"Nesta sala o capitão já pagou o time inteiro.",409);
  const js=doTime(p.id,eu.lado);
  if(js.length<p.por_time)fail("Espere o time completar.",409);
  return {p,eu,js,t:estadoTime(p.id,eu.lado)||{}};
}
function votar(userId,partidaId,alvoId){
  return store.tx(()=>{
    const {p,eu,js,t}=meuTime(userId,partidaId);
    if(!t.vota_ate)fail("A votação de capitão já acabou.",409);
    if(!js.some(j=>j.discord_id===String(alvoId)))fail("Vote em alguém do seu time.");
    store.run("INSERT INTO pv_votos(partida_id,lado,eleitor,alvo) VALUES(?,?,?,?) ON CONFLICT(partida_id,eleitor) DO UPDATE SET lado=excluded.lado,alvo=excluded.alvo",p.id,eu.lado,String(userId),String(alvoId));
    if(sum("SELECT COUNT(*) v FROM pv_votos WHERE partida_id=? AND lado=?",p.id,eu.lado)>=js.length)fechaVotacao(p.id,eu.lado);
    return partida(p.id);
  });
}
/** Quanto falta separar da carteira para aceitar a proposta. Quem paga menos não separa nada: recebe a diferença no JOGAR. */
const extraDe=(p,j)=>Math.max(0,Math.max(p.valor_cents,Number(j.prop_cents))-Number(j.pago_cents));
/** A proposta é voltar ao normal: cada um paga a sua parte e o prêmio é igual. */
const propNormal=(p,js)=>js.every(j=>Number(j.prop_cents)===p.valor_cents&&j.prop_pct==null);
const termoProposta=j=>`${j.prop_cents}:${j.prop_pct==null?"=":j.prop_pct}`;
/** Capitão propõe quanto cada um paga e recebe. Ninguém é cobrado aqui: vale quando todos do time aceitam.
 *  Voltar ao normal também é proposta quando já tem combinado aceito: quem ia pagar menos passaria a pagar a parte inteira. */
function combinarSala(userId,partidaId,{paga=null,recebe=null}={}){
  return store.tx(()=>{
    const {p,eu,js,t}=meuTime(userId,partidaId);
    if(t.vota_ate)fail("Espere a votação de capitão acabar.",409);
    if(!eu.capitao)fail("Só o capitão escolhe quanto cada um paga.",403);
    const total=p.valor_cents*p.por_time,{vp,vr}=paga?confereCombinado(js,total,paga,recebe):{vp:js.map(()=>p.valor_cents),vr:js.map(()=>null)};
    if(!recebe&&vp.every(v=>v===p.valor_cents)&&js.every(j=>j.deve_cents==null)){limpaProposta(p.id,eu.lado);return partida(p.id);}
    limpaProposta(p.id,eu.lado);
    js.forEach((j,i)=>store.run("UPDATE pv_jogadores SET prop_cents=?,prop_pct=? WHERE id=?",vp[i],vr[i],j.id));
    store.run("INSERT INTO pv_times(partida_id,lado,prop_ate) VALUES(?,?,?) ON CONFLICT(partida_id,lado) DO UPDATE SET prop_ate=excluded.prop_ate",p.id,eu.lado,Date.now()+PROPOSTA_MS);
    store.audit("valendo.sala.proposta",p.id,String(userId),JSON.stringify(js.map((j,i)=>({id:j.discord_id,paga:vp[i],recebe:vr[i]}))));
    return responderProposta(userId,p.id,true,termoProposta(naSala(p.id,userId)));   // quem propôs já aceitou a parte dele
  });
}
/** Aceitar ou recusar a parte que o capitão propôs. O termo é o que estava na tela: mudou, o aceite não vale. */
function responderProposta(userId,partidaId,sim,termo=""){
  return store.tx(()=>{
    const {p,eu,t}=meuTime(userId,partidaId);
    if(!t.prop_ate||eu.prop_cents==null)fail("Não tem proposta esperando a sua resposta.",409);
    if(!sim){limpaProposta(p.id,eu.lado);store.audit("valendo.sala.recusou",p.id,String(userId),"");return partida(p.id);}
    if(String(termo)!==termoProposta(eu))fail("O capitão mudou a divisão. Confira a sua parte e aceite de novo.",409);
    const falta=extraDe(p,eu);
    if(saldo(userId)<falta)fail(`Saldo insuficiente: faltam ${money(falta)} para a sua parte. Deposite na carteira e aceite de novo.`,402);
    store.run("UPDATE pv_jogadores SET prop_ok=? WHERE id=?",Date.now(),eu.id);
    const js=doTime(p.id,eu.lado);
    if(js.some(j=>!j.prop_ok))return partida(p.id);
    const sem=js.find(j=>saldo(j.discord_id)<extraDe(p,j));
    if(sem)fail(`${pessoa(sem.discord_id,p.game_id).name} ficou sem saldo para a parte dele.`,409);
    if(propNormal(p,js))desfazDaSala(p,eu.lado);
    else{
      for(const j of js)store.run("UPDATE pv_jogadores SET pago_cents=?,deve_cents=?,recebe_pct=? WHERE id=?",Math.max(p.valor_cents,j.prop_cents),j.prop_cents,j.prop_pct,j.id);
      limpaProposta(p.id,eu.lado);
    }
    store.run("UPDATE pv_times SET caiu_ate=NULL WHERE partida_id=? AND lado=?",p.id,eu.lado);   // todos viram e aceitaram
    store.audit("valendo.sala.combinado",p.id,String(userId),JSON.stringify(js.map(j=>({id:j.discord_id,paga:j.prop_cents,recebe:j.prop_pct}))));
    return partida(p.id);
  });
}

/* ---------------- revanche (dono, 31 Dez 2026) ---------------- */
const REVANCHE_MS=10*60*1000;
const msDe=t=>t?Date.parse(String(t).replace(" ","T")+"Z"):0;
/** A partida que nasceu da revanche desta, se já começou. */
const revancheDe=pid=>store.row("SELECT * FROM pv_partidas WHERE revanche_de=? ORDER BY id DESC LIMIT 1",Number(pid))||null;
const querem=pid=>store.all("SELECT discord_id FROM pv_revanche WHERE partida_id=?",Number(pid)).map(r=>r.discord_id);
/** Por que este jogador não pode jogar de novo agora (ou vazio). */
function travaRevanche(j){
  try{livre(j.discord_id);}catch(e){if(e&&(e.expose||e.status))return "já está em outra partida ou não pode jogar agora";throw e;}
  return saldo(j.discord_id)<Number(j.pago_cents)?"está sem saldo":"";
}
/** Aperta (ou tira) Revanche. Todos apertaram: cobra cada um e começa outra partida igual. {p, nova, sem:{nome,motivo}} */
function pedirRevanche(userId,partidaId,sim=true,now=Date.now()){
  return store.tx(()=>{
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    const eu=naSala(p.id,userId);
    if(!eu)fail("Só quem jogou pede revanche.",403);
    const ja=revancheDe(p.id);
    if(ja)return {p,nova:ja};
    if(p.status!=="finalizada")fail("A revanche abre quando a partida acaba.",409);
    if(!sim){store.run("DELETE FROM pv_revanche WHERE partida_id=? AND discord_id=?",p.id,String(userId));return {p};}
    if(now-msDe(p.finalizada_em)>REVANCHE_MS)fail("O tempo da revanche acabou. Crie outra partida.",409);
    livre(userId);
    if(saldo(userId)<Number(eu.pago_cents))fail(`Saldo insuficiente: a revanche custa ${money(eu.pago_cents)}. Deposite na carteira.`,402);
    const primeiro=!querem(p.id).length;
    store.run("INSERT OR IGNORE INTO pv_revanche(partida_id,discord_id,quer_em) VALUES(?,?,?)",p.id,String(userId),now);
    const js=jogadores(p.id),q=new Set(querem(p.id));
    if(primeiro)chamaRevanche(p,js,String(userId),now);
    if(js.some(j=>!q.has(j.discord_id)))return {p};
    for(const j of js){const motivo=travaRevanche(j);if(motivo){store.run("DELETE FROM pv_revanche WHERE partida_id=? AND discord_id=?",p.id,j.discord_id);return {p,sem:{nome:pessoa(j.discord_id,p.game_id).name,motivo}};}}
    if(mesmoAparelho([...timesDe(js).values()]))fail("Dois jogadores de times diferentes usam o mesmo aparelho. Assim não dá para jogar valendo.",409);
    const id=Number(store.run(`INSERT INTO pv_partidas(game_id,origem,criador_id,por_time,valor_cents,codigo,senha,sala_jogo,nome,modo_jogo,times,rodadas,opcoes,paga,premio_modo,patrocinio_pct,taxa_pct,revanche_de)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,p.game_id,p.origem,p.criador_id,p.por_time,p.valor_cents,codigo("PV"),p.origem==="sala"?p.senha:null,null,p.nome,p.modo_jogo,p.times,p.rodadas,p.opcoes,
      p.paga,p.premio_modo,p.patrocinio_pct,taxaPct(),p.id).lastInsertRowid);
    for(const j of js)store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,capitao,pago_cents,pago_em,deve_cents,recebe_pct) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP,?,?)",
      id,j.discord_id,j.lado,j.capitao,j.pago_cents,j.deve_cents,j.recebe_pct);
    store.audit("valendo.revanche",id,String(userId),JSON.stringify({de:p.id}));
    liberar(id);
    return {p,nova:partida(id)};
  });
}
/** Quem já saiu da tela da partida vê o popup de convite em qualquer página. Aceitar só leva de volta: não cobra. */
function chamaRevanche(p,js,de,now){
  const aqui=require("./chat-partida").vendo(p.id,now),para=js.map(j=>j.discord_id).filter(id=>id!==de&&!aqui.has(id));
  for(const id of para)store.run("INSERT INTO pv_convites(partida_id,from_id,to_id,expires_at) VALUES(?,?,?,?)",p.id,de,id,now+CONVITE_MS);
  if(para.length)try{require("./realtime").publish(para,{type:"convite"});}catch{}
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
    const p=salaAberta(partidaId),meu=naSala(p.id,userId),j=naSala(p.id,alvoId),dono=p.criador_id===String(userId);
    // O dono tira qualquer um; o capitão, só gente do time dele (dono, 31 Dez 2026).
    if(!dono&&!(meu&&meu.capitao&&j&&j.lado===meu.lado))fail("Só o dono da sala ou o capitão do time expulsa.",403);
    if(!j||String(alvoId)===String(userId))fail("Escolha um jogador da sala.");
    if(j.discord_id===p.criador_id)fail("O dono da sala não pode ser expulso.",409);
    if(p.paga==="capitao"&&j.capitao&&naSala(p.id,userId)?.lado===j.lado)fail("Foi ele quem pagou o seu time. Saia da sala se não quiser jogar com ele.",409);
    for(const x of tirar(p,j))if(x.id===j.id)store.run("UPDATE pv_jogadores SET expulso=1 WHERE id=?",x.id);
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
    barraExpulso(p.id,userId);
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
function montarSquad(userId,{gameId,porTime,valor,vale=false}={}){
  checaJogo(gameId);
  const n=Number(porTime),v=cents(valor);
  if(![1,2,3,4].includes(n))fail("Escolha X1, Duo, Trio ou Squad.");
  if(!VALORES_FILA.includes(v))fail("Escolha um dos valores da fila.");
  return store.tx(()=>{
    livre(userId);
    const id=Number(store.run("INSERT INTO pv_fila(game_id,por_time,valor_cents,codigo,capitao_id) VALUES(?,?,?,?,?)",String(gameId),n,v,codigo("SQ"),String(userId)).lastInsertRowid);
    store.run("INSERT INTO pv_fila_membros(fila_id,discord_id) VALUES(?,?)",id,String(userId));
    store.audit("valendo.fila.squad",id,String(userId),JSON.stringify({por_time:n,valor_cents:v}));
    if(vale)usarVale(userId,true);                              // X1 já sai procurando: a escolha do vale vem junto com o Jogar
    if(n===1)procurar(userId,id);
    return fila(id);
  });
}
const fila=id=>store.row("SELECT * FROM pv_fila WHERE id=?",Number(id))||null;
const membros=fid=>store.all("SELECT * FROM pv_fila_membros WHERE fila_id=? ORDER BY entrou_em,rowid",Number(fid));

/** Só pegou o código da própria equipe (ninguém entrou ainda): esse squad some quando a pessoa entra em outro. */
function largaSozinho(userId,menos=0){
  const meu=filaDe(userId);
  if(!meu||meu.id===Number(menos)||meu.status!=="montando"||meu.capitao_id!==String(userId)||membros(meu.id).length!==1)return;
  store.run("UPDATE pv_fila SET status='saiu' WHERE id=?",meu.id);
  store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND status='pending'",meu.id);
}
/** Código da minha equipe (dono, 31 Dez 2026): quem ainda não tem squad ganha um na hora. X1 não tem equipe: vira Duo. */
function meuCodigo(userId,{gameId,porTime,valor}={}){
  return filaDe(userId)||montarSquad(userId,{gameId,porTime:Math.max(2,Number(porTime)||2),valor});
}

/* ---------------- combinado: quanto cada um paga e recebe (dono, 31 Dez 2026) ---------------- */
/** Quanto este jogador do squad paga quando a partida for achada. */
const devidoDe=(f,m)=>f.combinado&&m.paga_cents!=null?Number(m.paga_cents):Number(f.valor_cents);
/** O que a tela mostrou ao apertar Pronto: mudou, o aceite não vale. */
const termoDe=(f,m)=>f.combinado?`${devidoDe(f,m)}:${m.recebe_pct==null?"=":m.recebe_pct}`:"";
function desfazCombinado(fid){
  const f=fila(fid);if(!f||!f.combinado)return false;
  store.run("UPDATE pv_fila SET combinado=0 WHERE id=?",f.id);
  store.run("UPDATE pv_fila_membros SET paga_cents=NULL,recebe_pct=NULL,pronto_em=NULL WHERE fila_id=?",f.id);
  return true;
}
/** A divisão do capitão fecha? Devolve, na ordem de ms, quanto cada um paga (vp) e a % de cada um (vr; null = prêmio igual). */
function confereCombinado(ms,total,paga,recebe){
  const le=(mapa,m,max,oque)=>{const v=Number(mapa[m.discord_id]);if(!Object.hasOwn(mapa,m.discord_id)||!Number.isSafeInteger(v)||v<0||v>max)fail(oque);return v;};
  const vp=ms.map(m=>le(paga,m,total,"Confira quanto cada um paga."));
  const somaP=vp.reduce((a,b)=>a+b,0);
  if(somaP!==total)fail(`A soma do que o time paga precisa dar ${money(total)}. Está em ${money(somaP)}.`);
  let vr=ms.map(()=>null);
  if(recebe){
    vr=ms.map(m=>le(recebe,m,100,"Confira quanto cada um recebe."));
    const somaR=vr.reduce((a,b)=>a+b,0);
    if(somaR!==100)fail(`A soma do que o time recebe precisa dar 100%. Está em ${somaR}%.`);
  }
  return {vp,vr};
}
/** paga = {id: centavos}; recebe = {id: % inteira} ou null (prêmio igual). Só o capitão, com o time completo e parado. */
function combinar(userId,{paga=null,recebe=null}={}){
  return store.tx(()=>{
    const f=filaDe(userId);
    if(!f)fail("Você não está num squad.",404);
    if(f.capitao_id!==String(userId))fail("Só o capitão combina quem paga.",403);
    if(f.status!=="montando")fail("Cancele a busca para mudar quem paga.",409);
    if(f.por_time<2)fail("No X1 você joga sozinho. Escolha Duo, Trio ou Squad.");
    const ms=membros(f.id),total=f.valor_cents*f.por_time;
    if(ms.length<f.por_time)fail("Complete o squad antes de combinar quem paga.",409);
    if(!paga){desfazCombinado(f.id);store.audit("valendo.fila.combinado",f.id,String(userId),"desfeito");return fila(f.id);}
    const {vp,vr}=confereCombinado(ms,total,paga,recebe);
    if(!recebe&&vp.every(v=>v===f.valor_cents)){desfazCombinado(f.id);return fila(f.id);}   // é a divisão normal
    store.run("UPDATE pv_fila SET combinado=1 WHERE id=?",f.id);
    ms.forEach((m,i)=>store.run("UPDATE pv_fila_membros SET paga_cents=?,recebe_pct=?,pronto_em=NULL WHERE fila_id=? AND discord_id=?",vp[i],vr[i],f.id,m.discord_id));
    store.audit("valendo.fila.combinado",f.id,String(userId),JSON.stringify(ms.map((m,i)=>({id:m.discord_id,paga:vp[i],recebe:vr[i]}))));
    return fila(f.id);
  });
}

function entrarSquad(userId,cod){
  const c=clean(cod,12).toUpperCase();
  return store.tx(()=>{
    const f=store.row("SELECT * FROM pv_fila WHERE codigo=?",c);
    if(f)checaJogo(f.game_id);
    if(!f||f.status==="saiu"||f.status==="achou")fail("Código de squad não encontrado.",404);
    if(f.status!=="montando")fail("Esse squad já está procurando partida.",409);
    if(membros(f.id).some(m=>m.discord_id===String(userId)))fail("Esse é o código da sua própria equipe. Mande para um amigo.",409);
    if(membros(f.id).length>=f.por_time)fail("Esse squad já está completo.",409);
    largaSozinho(userId,f.id);
    livre(userId);
    store.run("INSERT INTO pv_fila_membros(fila_id,discord_id) VALUES(?,?)",f.id,String(userId));
    desfazCombinado(f.id);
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
      desfazCombinado(f.id);
      store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND from_id=? AND status='pending'",f.id,String(userId));
      store.audit("valendo.fila.lider",f.id,String(userId),outro.discord_id);
    }else if(f.capitao_id===String(userId)){
      store.run("UPDATE pv_fila SET status='saiu' WHERE id=?",f.id);
      store.audit("valendo.fila.desfez",f.id,String(userId),"");
      store.run("UPDATE pv_convites SET status='cancelled' WHERE fila_id=? AND status='pending'",f.id);
    }else{
      store.run("DELETE FROM pv_fila_membros WHERE fila_id=? AND discord_id=?",f.id,String(userId));
      if(f.status==="procurando")store.run("UPDATE pv_fila SET status='montando',procurando_em=NULL WHERE id=?",f.id);
      desfazCombinado(f.id);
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
    desfazCombinado(f.id);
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
    const eu=membros(f.id).find(m=>m.discord_id===String(userId));
    if(sim&&termoDe(f,eu)!==String(termos.combinado||""))fail("O capitão mudou quanto cada um paga ou recebe. Confira e aperte Pronto de novo.",409);
    store.run("UPDATE pv_fila_membros SET pronto_em=CASE WHEN ? THEN CURRENT_TIMESTAMP END WHERE fila_id=? AND discord_id=?",sim?1:0,f.id,String(userId));
    return fila(f.id);
  });
}
function procurar(userId,filaId){
  return store.tx(()=>{
    const f=fila(filaId);
    if(!f||f.capitao_id!==String(userId))fail("Só o capitão do squad procura partida.",403);
    checaJogo(f.game_id);   // a Partida Valendo do jogo pode ter sido desligada no /admin/jogos depois do squad montado
    if(f.status==="procurando")return casar(f.id);
    if(f.status!=="montando")fail("Esse squad não está montando.",409);
    const ms=membros(f.id);
    if(ms.length<f.por_time)fail(`Falta${f.por_time-ms.length>1?"m":""} ${f.por_time-ms.length} no squad. Mande o código ${f.codigo} para o seu time.`,409);
    const preso=ms.find(m=>!liberado(m.discord_id));
    if(preso)fail(`${pessoa(preso.discord_id,f.game_id).name} não pode jogar valendo agora.`,403);
    if(f.combinado&&(ms.some(m=>m.paga_cents==null)||ms.reduce((t,m)=>t+Number(m.paga_cents),0)!==f.valor_cents*f.por_time)){
      desfazCombinado(f.id);return fila(f.id);}                // conta que não fecha nunca vira partida: volta a cada um paga a sua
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
    if(n!==f.por_time||v!==f.valor_cents){store.run("UPDATE pv_fila_membros SET pronto_em=NULL,usar_vale=0 WHERE fila_id=?",f.id);desfazCombinado(f.id);} // aceitaram outro valor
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
  const revanches=store.all(`SELECT c.id cid,c.from_id,c.expires_at,p.id pid,p.game_id,p.por_time,p.times,j.pago_cents FROM pv_convites c JOIN pv_partidas p ON p.id=c.partida_id
      JOIN pv_jogadores j ON j.partida_id=p.id AND j.discord_id=c.to_id AND j.saiu_em IS NULL WHERE c.to_id=? AND c.status='pending' AND p.status='finalizada' ORDER BY c.id`,String(userId))
    .filter(c=>!social.isBlocked(userId,c.from_id)).map(c=>{
      const from=pessoa(c.from_id,c.game_id),n=querem(c.pid).length;
      return {kind:"valendo",id:c.cid,expires_in:Math.max(0,c.expires_at-now),from,titulo:from.name+" quer revanche",sub:`${nomeJogo(c.game_id)} · mesmos times, mesmo valor`,
        facts:[["Você paga",c.pago_cents?reais(c.pago_cents):"Nada"],["Querem",n+" de "+c.por_time*c.times]],url:"/valendo/"+c.pid,filled:n};
    });
  return [...squads,...salas,...revanches];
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
      if(!p||!["aberta","finalizada"].includes(p.status)){store.run("UPDATE pv_convites SET status='cancelled' WHERE id=?",c.id);fail("Essa sala já começou ou foi encerrada.");}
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
  if(!f||f.status!=="procurando"||!JOGOS.has(String(f.game_id)))return f;   // jogo desligado não acha partida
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
      store.run("INSERT INTO pv_jogadores(partida_id,discord_id,lado,capitao,deve_cents,recebe_pct) VALUES(?,?,?,?,?,?)",pid,m.discord_id,lado,m.discord_id===sq.capitao_id?1:0,
        sq.combinado?devidoDe(sq,m):null,sq.combinado?m.recebe_pct:null);
    store.run("UPDATE pv_fila SET status='achou',partida_id=? WHERE id=?",pid,sq.id);
  });
  store.audit("valendo.fila.achou",pid,null,JSON.stringify({squads:[o.id,f.id]}));
  // Quem deu Pronto e tem saldo paga na hora (dono, 31 Dez 2026). Sem saldo, continua com o prazo para pagar ou fazer Pix.
  for(const sq of [o,f])for(const m of membros(sq.id)){const v=devidoDe(sq,m);
    // Pediu para usar o vale: só paga com ele (sumiu nesse meio-tempo? não cobra a carteira sem a pessoa mandar).
    const comVale=Boolean(m.usar_vale)&&!sq.combinado;
    if(!v||(m.pronto_em&&(comVale?valePara(m.discord_id,v):saldo(m.discord_id)>=v)))pagar(m.discord_id,pid,{vale:comVale});}   // não paga nada: já entra pago
  // Site fechado: avisa cada jogador no privado do Discord (depois de gravar; se a gravação falhar, não acha a partida e não envia).
  setImmediate(()=>{try{void require("./aviso-fila").avisar(pid);}catch(error){console.error("[fila] aviso no privado:",error.message);}});
  return fila(f.id);
}

/** Quanto este jogador paga nesta partida: o combinado do squad dele ou o valor normal. */
const parteDe=(p,j)=>j&&j.deve_cents!=null?Number(j.deve_cents):Number(p.valor_cents);
/** Vale-inscrição que cobre a parte desta conta (src/vales.js), ou null. Só na fila: na sala a pessoa escolhe o adversário. */
const valePara=(userId,parte)=>require("./vales").paraPagar(userId,parte);
/** Liga ou desliga "usar o meu vale" no squad da fila. */
function usarVale(userId,sim=true){
  return store.tx(()=>{
    const f=filaDe(userId);
    if(!f)fail("Você não está num squad da fila.",404);
    if(sim&&f.combinado)fail("Com o valor combinado entre o time, o vale não entra. Volte para cada um pagar a sua parte.",409);
    if(sim&&!valePara(userId,f.valor_cents))fail(`Você não tem um vale que cubra ${money(f.valor_cents)}.`,409);
    store.run("UPDATE pv_fila_membros SET usar_vale=? WHERE fila_id=? AND discord_id=?",sim?1:0,f.id,String(userId));
    return fila(f.id);
  });
}
/** Fila: pagar a parte depois de achar a partida. vale:true usa o vale-inscrição no lugar da carteira. */
function pagar(userId,partidaId,{depositoId=null,vale=false}={}){
  return store.tx(()=>{
    expirar();
    const p=partida(partidaId);
    if(!p)fail("Partida não encontrada.",404);
    if(p.status!=="pagando")fail(p.status==="cancelada"?"O tempo para pagar acabou e a partida foi cancelada.":"Essa partida não está esperando pagamento.",409);
    const eu=store.row("SELECT * FROM pv_jogadores WHERE partida_id=? AND discord_id=? AND saiu_em IS NULL",p.id,String(userId));
    if(!eu)fail("Você não está nessa partida.",403);
    if(eu.pago_em)return partida(p.id);
    const parte=parteDe(p,eu);
    // O vale só paga a parte normal: no combinado, um jogador pagaria a parte do outro com ele.
    const usa=vale&&parte?(p.origem==="fila"&&eu.deve_cents==null&&valePara(userId,parte))||fail("Você não tem um vale que pague esta partida.",409):null;
    const pay=parte?usa?{pago_cents:parte,deposito_id:null}:cobra(userId,parte,{depositoId}):{pago_cents:0,deposito_id:null};
    store.run("UPDATE pv_jogadores SET pago_cents=?,pago_em=CURRENT_TIMESTAMP,deposito_id=? WHERE id=?",pay.pago_cents,pay.deposito_id,eu.id);
    if(usa)require("./vales").prender(usa,userId,"valendo",eu.id);
    store.audit("valendo.pagou",p.id,String(userId),usa?"vale:"+usa.id:"");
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

/** Partidas da fila sem pagamento no prazo e salas sem JOGAR em 15 minutos: cancela e devolve. Roda nas leituras. */
let ultimaVarredura=0;
function expirar(force=false){
  const now=Date.now();
  if(!force&&now-ultimaVarredura<5000)return;
  ultimaVarredura=now;
  const vencidas=store.all("SELECT id FROM pv_partidas WHERE status='pagando' AND prazo_pagar<=datetime('now')");
  for(const v of vencidas)store.tx(()=>{const p=partida(v.id);if(p&&p.status==="pagando")cancelar(p.id,null,"Nem todos pagaram a tempo. Quem pagou recebeu de volta.");});
  const velhas=store.all("SELECT id FROM pv_partidas WHERE status='aberta' AND criado_em<=datetime('now',?)",`-${SALA_ABERTA_MIN} minutes`);
  for(const v of velhas)store.tx(()=>{const p=partida(v.id);if(p&&p.status==="aberta")cancelar(p.id,null,`A sala fechou: ninguém apertou JOGAR em ${SALA_ABERTA_MIN} minutos. Todos receberam de volta.`);});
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
/** Partes do prêmio dos jogadores de um time, na ordem recebida: o combinado do squad (a sobra dos centavos vai para quem
 *  recebe mais) ou a divisão da partida. */
function partesDoTime(p,pote,js){
  if(!js.length||js.some(j=>j.recebe_pct==null)||js.reduce((t,j)=>t+Number(j.recebe_pct),0)!==100)return dividirPremio(p,pote,js.length);
  const out=js.map(j=>Math.floor(pote*Number(j.recebe_pct)/100));
  out[js.reduce((m,j,i)=>Number(j.recebe_pct)>Number(js[m].recebe_pct)?i:m,0)]+=pote-out.reduce((a,b)=>a+b,0);
  return out;
}
/** O time vencedor leva o pote menos a taxa gravada na partida. */
function pagarVencedor(pid,lado,actor){
  const p=partida(pid);
  const pote=sum("SELECT COALESCE(SUM(pago_cents),0) v FROM pv_jogadores WHERE partida_id=? AND pago_em IS NOT NULL AND devolvido_em IS NULL",p.id);
  const ganhadores=store.all("SELECT * FROM pv_jogadores WHERE partida_id=? AND lado=? AND saiu_em IS NULL ORDER BY capitao DESC,id",p.id,Number(lado));
  if(!ganhadores.length||pote<=0)fail("Não há o que pagar nessa partida.",409);
  const taxa=taxaDe(pote,p.taxa_pct),partes=partesDoTime(p,pote-taxa,ganhadores);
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
  acertaTimes(p);
  const js=jogadores(p.id);
  const me=viewerId?String(viewerId):"";
  const eu=me?js.find(j=>j.discord_id===me)||null:null;
  const esp=espectadores(p.id);
  const souEsp=Boolean(me&&esp.some(e=>e.discord_id===me));
  const rs=store.all("SELECT * FROM pv_resultados WHERE partida_id=?",p.id);
  const liberada=["liberada","resultado","disputa","finalizada"].includes(p.status);
  const times=p.times||2;
  const premioCheio=premioDe(p.valor_cents*p.por_time*times,p.taxa_pct),estados=p.status==="aberta"?new Map(store.all("SELECT * FROM pv_times WHERE partida_id=?",p.id).map(t=>[t.lado,t])):new Map();
  const lado=l=>({lado:l,combinado:js.some(j=>j.lado===l&&j.deve_cents!=null),votando:Boolean(estados.get(l)?.vota_ate),propondo:Boolean(estados.get(l)?.prop_ate),caiu:Number(estados.get(l)?.caiu_ate)>Date.now(),
    jogadores:js.filter(j=>j.lado===l).map((j,i,t)=>({...pessoa(j.discord_id,p.game_id),id:j.discord_id,capitao:Boolean(j.capitao),
      paga:parteDe(p,j),recebe:p.origem==="fila"||j.deve_cents!=null?partesDoTime(p,premioCheio,t)[i]:null,recebePct:j.recebe_pct,
      dono:p.origem==="sala"&&j.discord_id===p.criador_id,pago:Boolean(j.pago_em)&&!j.devolvido_em})),
    vagas:p.por_time-js.filter(j=>j.lado===l).length,custo:custoVaga(p,l,js),
    livreParaMim:!me||podeEntrarDeGraca(p,l,me,js),resultado:(rs.find(r=>r.lado===l)||null)});
  const patrocinado=p.paga==="capitao";
  // Prêmio na tela: já sem a taxa da partida.
  const cheio=premioCheio;
  const pote=p.origem==="sala"?premioDe(p.valor_cents*js.length,p.taxa_pct):cheio;
  const dono=Boolean(me)&&p.origem==="sala"&&p.criador_id===me;
  const veSenha=staff||((eu||souEsp)&&liberada)||(dono&&p.status!=="cancelada");
  const ops=String(p.opcoes||"").split(",").filter(o=>OPCOES[o]);
  return {id:p.id,codigo:p.codigo,origem:p.origem,game:p.game_id,status:p.status,liberadaEm:p.liberada_em?Date.parse(String(p.liberada_em).replace(" ","T")+"Z"):null,porTime:p.por_time,formato:NOME_FORMATO[p.por_time],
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
    podeIniciar:podeIniciar(p,js),dono,time:eu?verTime(p,eu,js.filter(j=>j.lado===eu.lado),estados.get(eu.lado),premioCheio):null,revanche:verRevanche(p,eu,js),revancheDe:p.revanche_de||null,
    senha:veSenha?p.senha:null,salaJogo:veSenha?p.sala_jogo:null,temSenha:Boolean(p.senha),semSenha:liberada&&!p.senha,
    eu:eu?{lado:eu.lado,parte:parteDe(p,eu),capitao:Boolean(eu.capitao),pago:Boolean(eu.pago_em)&&!eu.devolvido_em,criador:dono,
      reportei:rs.find(r=>r.lado===eu.lado)||null}:null,
    fechaEm:p.status==="aberta"?msDe(p.criado_em)+SALA_ABERTA_MIN*60000:null,resultados:rs,criadoEm:p.criado_em,negada:Boolean(require("./situacoes").aberta(p.id))};
}
/** O meu time na sala: votação aberta, proposta esperando resposta e se eu posso combinar quem paga. */
function verTime(p,eu,ms,t,premio){
  if(p.status!=="aberta"||!comTime(p))return null;
  const cheio=ms.length>=p.por_time,now=Date.now();
  const votos=t&&t.vota_ate?store.all("SELECT eleitor,alvo FROM pv_votos WHERE partida_id=? AND lado=?",p.id,eu.lado):[];
  const partes=t&&t.prop_ate?partesDoTime(p,premio,ms.map(j=>({recebe_pct:j.prop_pct}))):[];
  return {cheio,podeCombinar:cheio&&Boolean(eu.capitao)&&!(t&&t.vota_ate),total:p.valor_cents*p.por_time,premio,
    votacao:t&&t.vota_ate?{falta:Math.max(0,t.vota_ate-now),meu:(votos.find(v=>v.eleitor===eu.discord_id)||{}).alvo||"",votaram:votos.length,votos:Object.fromEntries(ms.map(j=>[j.discord_id,votos.filter(v=>v.alvo===j.discord_id).length]))}:null,
    proposta:t&&t.prop_ate?{falta:Math.max(0,t.prop_ate-now),termo:termoProposta(eu),extra:extraDe(p,eu),normal:propNormal(p,ms),aceitei:Boolean(eu.prop_ok),
      partes:ms.map((j,i)=>({id:j.discord_id,paga:Number(j.prop_cents),recebe:partes[i],aceitou:Boolean(j.prop_ok)}))}:null};
}
function verRevanche(p,eu,js){
  if(p.status!=="finalizada")return null;
  const fim=msDe(p.finalizada_em)+REVANCHE_MS,nova=revancheDe(p.id),q=querem(p.id);
  if(nova||fim<=Date.now())return null;
  return {ate:fim,querem:q,total:js.length,eu:Boolean(eu&&q.includes(eu.discord_id)),custo:eu?Number(eu.pago_cents):0};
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
/** Vale de quem está olhando: {valor, usando} se tem um que cobre a parte, ou null. */
function valeDaFila(f,eu){
  if(!eu||f.combinado)return null;
  const v=valePara(eu.discord_id,f.valor_cents);
  return v?{valor:Number(v.valor_cents),usando:Boolean(eu.usar_vale)}:null;
}
function verFila(f,viewerId){
  if(!f)return null;
  const ms=membros(f.id),barrados=f.status==="procurando"?barradosPorAparelho(f,ms.map(m=>m.discord_id)):0;
  const total=f.valor_cents*f.por_time,premio=premioDe(total*2,taxaPct());
  const ordem=[...ms].sort((a,b)=>(b.discord_id===f.capitao_id?1:0)-(a.discord_id===f.capitao_id?1:0));   // como no pagamento: capitão primeiro
  const conta=ms.length===f.por_time?partesDoTime({},premio,ordem):ms.map(()=>Math.floor(premio/f.por_time)),partes=ms.map(m=>conta[ordem.indexOf(m)]);
  return {id:f.id,codigo:f.codigo,status:f.status,porTime:f.por_time,nome:NOME_FILA[f.por_time],valor:f.valor_cents,game:f.game_id,
    combinado:Boolean(f.combinado),recebeIgual:!f.combinado||ms.some(m=>m.recebe_pct==null),total,premio,termo:termoDe(f,ms.find(m=>m.discord_id===String(viewerId))||{}),
    capitao:f.capitao_id===String(viewerId),membros:ms.map((m,i)=>({...pessoa(m.discord_id,f.game_id),id:m.discord_id,paga:devidoDe(f,m),recebe:partes[i],recebePct:m.recebe_pct,capitao:m.discord_id===f.capitao_id,pronto:m.discord_id===f.capitao_id?f.status==="procurando":Boolean(m.pronto_em)})),barrados,
    vale:valeDaFila(f,ms.find(m=>m.discord_id===String(viewerId))),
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
    if(meu.capitao||p.criador_id===String(userId))store.run("UPDATE pv_jogadores SET expulso=0 WHERE partida_id=? AND discord_id=?",p.id,para);   // chamou de volta: pode entrar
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

module.exports={usarVale,valePara,votar,combinarSala,responderProposta,pedirRevanche,revancheDe,VOTA_MS,PROPOSTA_MS,REVANCHE_MS,SALA_ABERTA_MIN,ATIVAS,naSala,espectadores,combinar,meuCodigo,parteDe,partesDoTime,taxaPct,taxaDe,premioDe,estornarPremios,custoVaga,dividirPremio,QUEM_PAGA,PREMIO_MODOS,PATROCINIO_PCT,configSala,trocar,iniciar,podeIniciar,passarLideranca,remover,editarSala,cancelarSala,assistir,pararDeAssistir,convidarSala,MODOS_JOGO,EQUIPES,QTD_BR,OPCOES,OPCOES_DO,MAX_ESPECTADORES,mudarSquad,convidar,convitesPara,pendentesDoSquad,chamados,MAX_CHAMADOS,responderConvite,partidaPorCodigo,CONVITE_MS,JOGOS,MIN_CENTS,MAX_CENTS,VALORES_FILA,PRAZO_PAGAR_MIN,NOME_FORMATO,NOME_FILA,ValendoError,cents,
  walletTotals,partida,ativaDe,filaDe,criarSala,entrar,sair,cancelar,montarSquad,entrarSquad,sairSquad,expulsarDoSquad,foiTirado,cancelarConvite,marcarPronto,procurar,pararBusca,
  pagar,pagarDoDeposito,expirar,reportar,decidir,definirSenha,paraStaff,pendentesStaff,ver,verFila,abertas,minhas,fila};
