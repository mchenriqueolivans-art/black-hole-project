"use strict";
/*
 * Vale-inscrição (dono, 2 Jan 2027): sai das Box e paga a parte da pessoa num campeonato da BLACK HOLE ou na fila da
 * Partida Valendo. Não vira saldo, não dá para sacar nem passar para outra conta e tem validade.
 *
 * Não duplica: cada vale é UMA linha, e essa linha só aponta para um pagamento por vez (usado_onde + usado_ref).
 * Quem garante é o banco (migração 89), não só este arquivo:
 *   - o pagamento só aceita vale_id se o vale já aponta para ele e é da mesma conta;
 *   - dois pagamentos ativos não podem ter o mesmo vale_id (índice único);
 *   - pagamento devolvido (partida cancelada, time recusado...) solta o vale sozinho, por gatilho;
 *   - dono e valor do vale não mudam nunca.
 * O pagamento com vale grava o valor normal (o prêmio é o mesmo), mas não sai do saldo de quem usou.
 *
 * Onde NÃO vale: sala criada por jogador e campeonato de jogador. Ali a pessoa escolhe contra quem joga ou recebe a
 * sobra, e dois amigos transformariam o vale em dinheiro.
 */
const store=require("./store");

const DIA=864e5;
const VALIDADE_DIAS=30;
const VALORES=Object.freeze([200,500,2000]);
/** Parte das vendas do Passe Elite que banca os vales, em % (dono: 60 volta em prêmio, 40 fica com a empresa). */
const FUNDO_PCT=60;

function fail(message,status=400){const e=new Error(message);e.expose=true;e.status=status;throw e;}
// Box estornada: o vale dela não vale mais, nem quando volta de uma partida cancelada (o gatilho da volta estica a validade).
const LIVRE="usado_ref IS NULL AND expira_em>? AND NOT EXISTS(SELECT 1 FROM boxes b WHERE b.id=vales.box_id AND b.estornada_em IS NOT NULL)";

/** Vales que a conta pode usar agora, do que vence primeiro para o último. */
const livres=(discordId,now=Date.now())=>store.all(`SELECT id,valor_cents,expira_em FROM vales WHERE discord_id=? AND ${LIVRE} ORDER BY expira_em,id`,String(discordId),now);
/** O melhor vale para pagar esta parte: o menor que cobre tudo (não tem troco); empate, o que vence antes. */
function paraPagar(discordId,parte,now=Date.now()){
  const v=Number(parte);
  if(!Number.isSafeInteger(v)||v<=0)return null;
  return store.row(`SELECT * FROM vales WHERE discord_id=? AND ${LIVRE} AND valor_cents>=? ORDER BY valor_cents,expira_em,id LIMIT 1`,String(discordId),now,v)||null;
}

const TABELA=Object.freeze({valendo:"pv_jogadores",campeonato:"squad_payments"});
/**
 * Prende o vale ao pagamento já gravado (ref = id da linha em pv_jogadores ou squad_payments). Sempre dentro da
 * transação do pagamento: se o vale não está mais livre, lança erro e o pagamento inteiro é desfeito.
 */
function prender(vale,discordId,onde,ref,now=Date.now()){
  const tabela=TABELA[onde];
  if(!tabela)fail("Uso de vale inválido.");
  const ok=store.run(`UPDATE vales SET usado_onde=?,usado_ref=?,usado_em=? WHERE id=? AND discord_id=? AND ${LIVRE}`,onde,Number(ref),now,Number(vale.id),String(discordId),now);
  if(Number(ok.changes)!==1)fail("Esse vale já foi usado ou venceu. Atualize a página.",409);
  store.run(`UPDATE ${tabela} SET vale_id=? WHERE id=?`,Number(vale.id),Number(ref));
  store.audit("vale.usado",Number(vale.id),String(discordId),JSON.stringify({onde,ref:Number(ref),valor_cents:Number(vale.valor_cents)}));
}

/**
 * Dinheiro que banca os vales: 60% do Passe Elite vendido, menos os vales usados e os que ainda podem ser usados.
 * Vale vencido sem uso volta para o fundo. Sem dinheiro no fundo, a Box não solta vale.
 */
function fundo(now=Date.now()){
  const vendido=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM passe_elite WHERE reverted_at IS NULL").v);
  const preso=Number(store.row("SELECT COALESCE(SUM(valor_cents),0) v FROM vales WHERE usado_ref IS NOT NULL OR ("+LIVRE+")",now).v);
  const entra=Math.floor(vendido*FUNDO_PCT/100);
  return {vendido,entra,preso,livre:Math.max(0,entra-preso)};
}
/** Cria o vale de uma Box. Uma Box só cria um vale (box_id é único no banco). */
function criar(discordId,valorCents,boxId,now=Date.now()){
  const v=Number(valorCents);
  if(!VALORES.includes(v))fail("Valor de vale inválido.");
  const id=Number(store.run("INSERT INTO vales(discord_id,valor_cents,box_id,criado_em,expira_em) VALUES(?,?,?,?,?)",String(discordId),v,Number(boxId),now,now+VALIDADE_DIAS*DIA).lastInsertRowid);
  store.audit("vale.criado",id,String(discordId),JSON.stringify({valor_cents:v,box:Number(boxId)}));
  return id;
}

module.exports={VALIDADE_DIAS,VALORES,FUNDO_PCT,livres,paraPagar,prender,fundo,criar};
