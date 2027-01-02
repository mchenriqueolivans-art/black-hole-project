"use strict";
/*
 * Sem Taxa (dono, 2 Jan 2027): o Passe Elite dá 10 por mês. Ligado numa partida da fila, quem ganha recebe o prêmio sem a
 * taxa do site; só é gasto quando a pessoa GANHA. Perdeu ou a partida foi cancelada: continua com ela.
 *
 * Não duplica: cada um é UMA linha, e a linha só recebe uma partida (usado_ref único e travado por gatilho, migração 90).
 * O desconto sai da taxa daquela partida, nunca do caixa: pv_partidas.sem_taxa_cents guarda quanto o site deixou de ganhar.
 * Só na fila, com a parte normal: na sala a pessoa escolhe o adversário.
 */
const store=require("./store");

const POR_MES=10;
const TETO_PARTE=1000;          // vale em partidas de até R$ 10,00 por jogador

/** Os do mês comprado. Vencem junto com ele. */
function dar(discordId,passeId,expiraEm){
  for(let n=1;n<=POR_MES;n++)store.run("INSERT INTO sem_taxa(discord_id,passe_id,n,expira_em) VALUES(?,?,?,?)",String(discordId),Number(passeId),n,Number(expiraEm));
}
const LIVRE="usado_ref IS NULL AND cancelado_em IS NULL AND expira_em>?";
/** O mês renovado antes da hora só começa a valer quando o atual acaba. */
const COMECOU="EXISTS(SELECT 1 FROM passe_elite p WHERE p.id=sem_taxa.passe_id AND p.reverted_at IS NULL AND p.inicio_em<=?)";
/** Quantos a conta pode usar agora. */
const livres=(discordId,now=Date.now())=>Number(store.row(`SELECT COUNT(*) v FROM sem_taxa WHERE discord_id=? AND ${LIVRE} AND ${COMECOU}`,String(discordId),now,now).v);
/** Cobre uma partida com esta parte por jogador? */
const cobre=parte=>Number(parte)>0&&Number(parte)<=TETO_PARTE;
/**
 * Gasta um para o jogador que ganhou (ref = linha dele em pv_jogadores). quando = hora em que a partida foi criada: o que
 * valia quando ela começou continua valendo. Devolve true se gastou. Sempre dentro da transação do prêmio.
 */
function gastar(discordId,ref,valorCents,quando,now=Date.now()){
  const v=store.row(`SELECT id FROM sem_taxa WHERE discord_id=? AND ${LIVRE} AND ${COMECOU} ORDER BY expira_em,n LIMIT 1`,String(discordId),Number(quando),now);
  if(!v)return false;
  const ok=store.run("UPDATE sem_taxa SET usado_ref=?,usado_em=?,valor_cents=? WHERE id=? AND usado_ref IS NULL",Number(ref),now,Number(valorCents),v.id);
  if(Number(ok.changes)!==1)return false;
  store.audit("semtaxa.usado",Number(v.id),String(discordId),JSON.stringify({jogador:Number(ref),valor_cents:Number(valorCents)}));
  return true;
}

module.exports={POR_MES,TETO_PARTE,dar,livres,cobre,gastar};
