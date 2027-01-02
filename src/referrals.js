"use strict";
/*
 * Programa de afiliados (dono, 2026-11-28). Não confundir com src/affiliates.js, que é o
 * formulário de afiliado do P3ninha na loja.
 *
 * Como funciona:
 * - Cada conta tem um código de convite (link /c/CODIGO). Quem cria a conta NOVA por esse
 *   link fica ligada a quem convidou (user_accounts.referred_by).
 * - Dois níveis, os dois em degraus (Início, 1º, 2º e 3º). Não é o rank do jogador (src/rank.js), que é de graça:
 *   · JOGADOR: sobe pelo gasto em inscrições pagas (PLAYER_STEPS).
 *   · AFILIADO: sobe pelos convidados ATIVOS, quem já jogou ao menos 1 campeonato
 *     homologado (AFFILIATE_STEPS). Conta criada só para inflar o número não vale.
 * - Quando um CONVIDADO sobe de nível como jogador:
 *   · quem convidou ganha um valor fixo, maior conforme o nível de afiliado dele
 *     (AFFILIATE_REWARD, ~10% a 30% do lucro líquido que o convidado gerou naquele trecho);
 *   · o próprio convidado ganha um prêmio menor (PLAYER_REWARD).
 * - O dinheiro vai para o saldo da conta. O saque é por Pix: a pessoa pede, a organização
 *   paga em até 3 dias úteis e marca como pago no painel (/admin/afiliados).
 *
 * Conta usada para os valores (campeonato padrão do dono): inscrição R$ 5, 12 times,
 * lucro líquido de 20% → ~R$ 1 de lucro por inscrição. TODOS os números ficam aqui, em
 * centavos e inteiros em reais, para ajustar num lugar só.
 */
const crypto=require("node:crypto");
const store=require("./store");

const LEVELS=[
  {key:"bronze",name:"Início"},
  {key:"ferro",name:"1º degrau"},
  {key:"ouro",name:"2º degrau"},
  {key:"diamante",name:"3º degrau"},
];
// Degrau do bônus de convite pelo gasto em inscrições pagas, em centavos (dono, 2026-12-04): R$ 100, R$ 300 e
// R$ 5.000. Até 30 Dez 2026 era também o elo do jogador (Bronze, Ferro, Ouro e Diamante).
const PLAYER_STEPS=[0,10000,30000,500000];
// Convidados ativos para o AFILIADO chegar em cada nível (a aba não mostra mais; fica para relatório).
const AFFILIATE_STEPS=[0,5,15,40];
// O que o AFILIADO ganha por convidado (dono, 2026-12-04), igual para todo afiliado:
// [0] convidado GASTOU R$ 20 no site (auditoria 21 Dez 2026; antes era só depositar) · [1], [2] e [3] degraus de inscrições.
const AFFILIATE_REWARD=[400,1000,2000,10000];
const DEPOSIT_TRIGGER_CENTS=2000; // o nome ficou; hoje é o gasto no site (siteSpent), não o depósito
// O que o JOGADOR convidado ganha em cada degrau.
const PLAYER_REWARD=[100,100,200];
const MIN_WITHDRAWAL_CENTS=500;    // saque mínimo: R$ 5 (dono, 29 Dez 2026; antes R$ 10)
const PAYOUT_DAYS="3 dias úteis";
const CODE_ALPHABET="ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem 0/O, 1/I/L
const ID=/^\d{16,22}$/;
const CODE=/^[A-HJ-NP-Z2-9]{6}$/;

const levelFor=(value,steps)=>{let level=0;steps.forEach((min,i)=>{if(value>=min)level=i;});return level;};
const money=cents=>(Number(cents)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});

/** Código de convite da conta; cria na primeira vez. */
function inviteCode(discordId){
  if(!ID.test(String(discordId)))throw new Error("Conta inválida.");
  const current=store.row("SELECT invite_code c FROM user_accounts WHERE discord_id=?",discordId);
  if(!current)throw new Error("Conta não encontrada.");
  if(current.c)return current.c;
  for(let attempt=0;attempt<20;attempt++){
    const bytes=crypto.randomBytes(6);
    const code=[...bytes].map(b=>CODE_ALPHABET[b%CODE_ALPHABET.length]).join("");
    try{
      const done=store.run("UPDATE user_accounts SET invite_code=? WHERE discord_id=? AND invite_code IS NULL",code,discordId);
      if(done.changes)return code;
      return store.row("SELECT invite_code c FROM user_accounts WHERE discord_id=?",discordId).c;
    }catch(error){if(!/UNIQUE/i.test(String(error?.message)))throw error;}
  }
  throw new Error("Não foi possível gerar o código de convite. Tente de novo.");
}
const validCode=code=>CODE.test(String(code||"").toUpperCase());
function ownerOfCode(code){
  const value=String(code||"").toUpperCase();
  if(!CODE.test(value))return null;
  return store.row("SELECT discord_id FROM user_accounts WHERE invite_code=?",value)?.discord_id||null;
}

/**
 * Liga uma conta RECÉM-CRIADA a quem convidou. Só vale uma vez, nunca para a própria
 * conta e nunca para quem já tinha conta antes (quem chama garante que é conta nova).
 */
function attachReferral(newDiscordId,code){
  const inviter=ownerOfCode(code);
  if(!inviter||inviter===String(newDiscordId))return false;
  const done=store.run("UPDATE user_accounts SET referred_by=?,referred_at=CURRENT_TIMESTAMP WHERE discord_id=? AND referred_by IS NULL",inviter,newDiscordId);
  if(done.changes)store.audit("referral.attached",null,newDiscordId,JSON.stringify({inviter}));
  return done.changes>0;
}

const tournamentsPlayed=discordId=>Number(store.row(`SELECT COUNT(DISTINCT p.archive_id) n FROM tournament_archive_players p
  JOIN tournament_archive a ON a.id=p.archive_id WHERE p.discord_id=?`,discordId)?.n||0);
const activeInvitees=discordId=>Number(store.row(`SELECT COUNT(*) n FROM user_accounts u WHERE u.referred_by=? AND EXISTS(
  SELECT 1 FROM tournament_archive_players p JOIN tournament_archive a ON a.id=p.archive_id WHERE p.discord_id=u.discord_id)`,discordId)?.n||0);
/*
 * Gasto em inscrições: a parte de cada titular que pagou numa sala que virou inscrição (não cancelada).
 * Auditoria de dinheiro (dono, 21 Dez 2026): só conta campeonato OFICIAL que já foi FINALIZADO. Antes contava na hora
 * do pagamento, e uma conta falsa pagava R$ 5.000 no campeonato do próprio convidador (criar campeonato de El Rush é de
 * graça), o convidador ganhava R$ 134 sacáveis, a conta cancelava nos 30 minutos e recebia tudo de volta. Fora:
 * campeonato de jogador (o dinheiro vai para o organizador, não para o site), modo teste e campeonato cancelado.
 */
const entrySpent=discordId=>Number(store.row(`SELECT COALESCE(SUM(m.pay_cents),0) v FROM squad_members m
  JOIN squad_rooms r ON r.id=m.room_id JOIN registrations reg ON reg.id=r.registration_id JOIN tournaments t ON t.id=r.tournament_id
  WHERE m.discord_id=? AND m.paid_at IS NOT NULL
    AND reg.status NOT IN ('cancelled','refused') AND t.status!='cancelled' AND COALESCE(t.test_mode,0)=0
    -- vale-inscrição não é dinheiro: não sobe nível nem libera bônus (dono, 2 Jan 2027)
    AND NOT EXISTS(SELECT 1 FROM squad_payments sp WHERE sp.room_id=m.room_id AND sp.discord_id=m.discord_id AND sp.status='approved' AND sp.vale_id IS NOT NULL)
    AND NOT EXISTS(SELECT 1 FROM campeonato_jogador cj WHERE cj.tournament_id=t.id)
    AND EXISTS(SELECT 1 FROM official_tournaments o WHERE o.tournament_id=t.id)`,String(discordId))?.v||0);
/*
 * Gasto que fica com o site (dono, 21 Dez 2026): libera o bônus de R$ 4 de quem convidou. Conta loja (pedido pago e não
 * devolvido; taxa de campeonato devolvida na carteira não conta), Passe Elite, Plano Pro e inscrição de campeonato
 * oficial finalizado. Doação, Partida Valendo e campeonato de jogador não contam: ali o dinheiro só passa de um jogador
 * para outro (antes, conta falsa depositava R$ 20, doava para o convidador e o bônus virava lucro dele).
 */
function siteSpent(discordId){
  const id=String(discordId),v=sql=>Number(store.row(sql,id)?.v||0);
  return v(`SELECT COALESCE(SUM(o.price_cents),0) v FROM orders o WHERE o.discord_id=? AND o.status='paid'
      AND NOT EXISTS(SELECT 1 FROM campeonato_jogador cj JOIN camp_dinheiro cd ON cd.tournament_id=cj.tournament_id
        AND cd.kind='taxa' AND cd.reverted_at IS NULL WHERE cj.order_id=o.id)`)
    +v("SELECT COALESCE(SUM(amount_cents),0) v FROM passe_elite WHERE discord_id=? AND reverted_at IS NULL")
    +v("SELECT COALESCE(SUM(amount_cents),0) v FROM guild_plan_payments WHERE discord_id=? AND status='approved'")
    +entrySpent(id);
}
const playerLevel=discordId=>levelFor(entrySpent(discordId),PLAYER_STEPS);
const approvedDeposits=discordId=>Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM wallet_deposits WHERE discord_id=? AND status='approved'",String(discordId))?.v||0);
const affiliateLevel=discordId=>levelFor(activeInvitees(discordId),AFFILIATE_STEPS);

/**
 * Confere o nível de JOGADOR de uma conta convidada e grava as recompensas dos níveis que
 * ela já alcançou e ainda não tinham sido pagos (para ela e para quem convidou). Pode rodar
 * quantas vezes quiser: cada (tipo, jogador, nível) só é gravado uma vez.
 */
function syncPlayer(discordId){
  const id=String(discordId||"");
  if(!ID.test(id))return 0;
  const account=store.row("SELECT referred_by FROM user_accounts WHERE discord_id=?",id);
  if(!account?.referred_by)return 0;
  const reached=playerLevel(id);
  const gastou=siteSpent(id)>=DEPOSIT_TRIGGER_CENTS;
  const bonusNovo=()=>store.row("SELECT 1 x FROM referral_rewards WHERE kind='deposit' AND source_discord_id=? AND regra_gasto=1",id);
  if(reached<1&&!gastou&&!bonusNovo())return 0;
  let created=0;
  store.tx(()=>{
    const inviter=account.referred_by;
    if(gastou)created+=store.run(`INSERT OR IGNORE INTO referral_rewards(discord_id,kind,source_discord_id,level,affiliate_level,amount_cents,regra_gasto)
      VALUES(?,?,?,?,?,?,1)`,inviter,"deposit",id,0,null,AFFILIATE_REWARD[0]).changes;
    else{
      // O gasto foi devolvido (compra reembolsada, estorno): o bônus da regra nova sai. Os antigos (regra_gasto=0) ficam.
      const gone=store.run("DELETE FROM referral_rewards WHERE kind='deposit' AND source_discord_id=? AND regra_gasto=1",id);
      if(gone.changes)store.audit("referral.spend-reward.reverted",null,id,"gasto devolvido");
    }
    for(let level=1;level<=reached;level++){
      const a=store.run(`INSERT OR IGNORE INTO referral_rewards(discord_id,kind,source_discord_id,level,affiliate_level,amount_cents)
        VALUES(?,?,?,?,?,?)`,inviter,"affiliate",id,level,null,AFFILIATE_REWARD[level]);
      const p=store.run(`INSERT OR IGNORE INTO referral_rewards(discord_id,kind,source_discord_id,level,affiliate_level,amount_cents)
        VALUES(?,?,?,?,?,?)`,id,"player",id,level,null,PLAYER_REWARD[level-1]);
      created+=a.changes+p.changes;
    }
  });
  return created;
}
/** Depois de finalizar: confere todo mundo que jogou ou pagou inscrição naquele campeonato (o nível sai agora). */
function syncTournament(tournamentId){
  const ids=store.all(`SELECT DISTINCT p.discord_id d FROM tournament_archive_players p JOIN tournament_archive a ON a.id=p.archive_id
    WHERE a.tournament_id=? AND p.discord_id IS NOT NULL
    UNION SELECT DISTINCT m.discord_id FROM squad_members m JOIN squad_rooms r ON r.id=m.room_id
    WHERE r.tournament_id=? AND m.paid_at IS NOT NULL`,tournamentId,tournamentId).map(r=>r.d);
  return ids.reduce((sum,id)=>sum+syncPlayer(id),0);
}
function syncInvitees(discordId){
  store.all("SELECT discord_id d FROM user_accounts WHERE referred_by=?",discordId).forEach(r=>syncPlayer(r.d));
}

/*
 * Carência do depósito (segurança, 2026-12-06): o dinheiro depositado pode ser GASTO no site na hora,
 * mas só pode ser SACADO depois de WALLET_HOLD_DAYS dias (padrão 7) da confirmação. Assim um Pix
 * devolvido depois (MED/estorno) não vira saque já pago. Ganhos de afiliado e prêmios não têm carência.
 * Atenção: o MED do Pix pode chegar em até 80 dias, então 7 dias só encurtam a janela. Antes de abrir
 * depósito para jogadores comuns (WALLET_PIX_IDS), subir WALLET_HOLD_DAYS (máximo 90).
 * O estorno de um depósito já gasto na loja revoga os pedidos pagos com ele (wallet.revokeSpentDeposit).
 */
function holdDays(){
  const raw=String(process.env.WALLET_HOLD_DAYS??"").trim();
  const n=Number(raw);
  return raw!==""&&Number.isInteger(n)&&n>=0&&n<=90?n:7;
}
/** Saldo da conta (um só): ganhos de afiliado + depósitos confirmados da carteira − saques. */
function balance(discordId){
  const earned=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM referral_rewards WHERE discord_id=?",discordId).v);
  const deposits=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM wallet_deposits WHERE discord_id=? AND status='approved'",discordId).v);
  const requested=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM referral_withdrawals WHERE discord_id=? AND status='requested'",discordId).v);
  const paid=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM referral_withdrawals WHERE discord_id=? AND status='paid'",discordId).v);
  // Gastos: pedidos da loja pagos com a carteira + Passe Elite da temporada (dono, 2026-12-11).
  const spent=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM wallet_spends WHERE discord_id=? AND reverted_at IS NULL",discordId).v)
    +Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM passe_elite WHERE discord_id=? AND reverted_at IS NULL",discordId).v)
    // Inscri\u00e7\u00f5es de campeonato pagas pela carteira (dono, 12 Dez 2026); devolvidas n\u00e3o contam.
    +Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM squad_payments WHERE discord_id=? AND status='approved' AND vale_id IS NULL",discordId).v)
    // Plano Pro da guilda (dono, 15 Dez 2026).
    +Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM guild_plan_payments WHERE discord_id=? AND status='approved'",discordId).v);
  // Depósitos ainda na carência: contam para gastar, não para sacar.
  const held=Number(store.row(`SELECT COALESCE(SUM(amount_cents),0) v FROM wallet_deposits WHERE discord_id=? AND status='approved'
    AND COALESCE(approved_at,created_at)>datetime('now',?)`,discordId,`-${holdDays()} days`).v);
  // Auditoria 2026-12-12: comissão de venda e bônus de convite por depósito também ficam na carência.
  // O dinheiro que os gerou (cartão, Pix) pode ser contestado depois; sem isso viravam saque na hora.
  const holdArg=`-${holdDays()} days`;
  const heldHH=Number(store.row(`SELECT COALESCE(SUM(amount_cents),0) v FROM affiliate_commissions WHERE discord_id=? AND status='liberada'
    AND created_at>datetime('now',?)`,discordId,holdArg).v);
  const heldInvite=Number(store.row(`SELECT COALESCE(SUM(amount_cents),0) v FROM referral_rewards WHERE discord_id=? AND kind='deposit'
    AND created_at>datetime('now',?)`,discordId,holdArg).v);
  // Comissões HH (Hermes + Hidra): liberadas entram no saldo; a liberar só aparecem à parte.
  // settle() antes: comissão vencida entra e reembolsada sai, em qualquer lugar que leia o saldo (saque, cofre, carteira).
  const hhMod=require("./afiliados-hh");hhMod.settle();
  const hh=hhMod.totals(discordId);
  // Pr\u00eamios de campeonato pagos pela carteira (dono, 2026-12-12): dinheiro da organiza\u00e7\u00e3o, sem car\u00eancia.
  // Junto, os prêmios do Diário (dono, 30 Dez 2026).
  const prizes=require("./premios").totalFor(discordId)+require("./diario").premiosDe(discordId);
  // Doa\u00e7\u00f5es (dono, 13 Dez 2026): enviadas saem do saldo; recebidas entram e ficam na car\u00eancia para sacar.
  const donatedOut=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM wallet_donations WHERE from_id=? AND status='approved'",discordId).v);
  const donatedIn=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM wallet_donations WHERE to_id=? AND status='approved'",discordId).v);
  const heldDon=Number(store.row("SELECT COALESCE(SUM(amount_cents),0) v FROM wallet_donations WHERE to_id=? AND status='approved' AND created_at>datetime('now',?)",discordId,holdArg).v);
  // Alugar membro (dono, 15 Dez 2026): pedido esperando resposta fica reservado; aceito sai de quem alugou e entra
  // 90% no jogador e 10% no l\u00edder, com a mesma car\u00eancia das doa\u00e7\u00f5es para sacar.
  const rent=require("./guild-loans").walletTotals(discordId,holdArg);
  // Campeonato do jogador (dono, 18 Dez 2026): prêmio e sobra recebidos entram (na carência, como doação: o caixa
  // vem de Pix de outros jogadores); o Pix que o organizador pôs no prêmio sai; a taxa devolvida entra sem carência.
  const camp=campTotals(discordId,holdArg);
  // Partida Valendo (dono, 20 Dez 2026): a parte paga sai; o prêmio de quem ganhou entra na carência (veio de Pix de outros).
  const pv=require("./partida-valendo").walletTotals(discordId,holdArg);
  const available=earned+hh.released+prizes+camp.in+pv.in+deposits+donatedIn+rent.in-requested-paid-spent-donatedOut-rent.out-rent.reserved-camp.out-pv.out;
  const heldAll=held+heldHH+heldInvite+heldDon+rent.held+camp.held+pv.held;
  return {earned,commissions:hh.released,prizes:prizes+camp.prizes+pv.in,campOut:camp.out,valendoOut:pv.out,pending:hh.pending,deposits,donations:donatedIn,rentIn:rent.in,rentReserved:rent.reserved,requested,paid,spent:spent+donatedOut+rent.out+pv.out,held:heldAll,available,withdrawable:Math.max(0,available-heldAll),
    // Saque sem espera (dono, 27 Dez 2026): com src/saque-na-hora.js ligado, todo o saldo pode ser pedido (requestable);
    // as regras de lá decidem se o Pix sai sozinho ou espera a confirmação do dono.
    heldRefund:heldHH+heldInvite,requestable:Math.max(0,available)};
}

/**
 * Recebido de outro jogador ainda na carência (doação, aluguel, campeonato e Partida Valendo): não sai para outra conta,
 * senão o estorno do depósito de origem não seguiria a corrente. Um lugar só para todas as travas usarem.
 */
function heldIncoming(discordId){
  const id=String(discordId),hold=`-${holdDays()} days`;
  const q=t=>Number(store.row(`SELECT COALESCE(SUM(amount_cents),0) v FROM ${t} WHERE to_id=? AND status='approved' AND created_at>datetime('now',?)`,id,hold).v);
  return q("wallet_donations")+q("guild_rent_payments")+campTotals(id,hold).held+Math.max(0,require("./partida-valendo").walletTotals(id,hold).held);
}
/** Dinheiro do campeonato do jogador (tabela camp_dinheiro; antes da migração 71 tudo é 0). */
function campTotals(discordId,holdArg){
  const id=String(discordId);
  if(!store.row("SELECT 1 x FROM sqlite_master WHERE type='table' AND name='camp_dinheiro'"))return {in:0,out:0,held:0,prizes:0};
  const v=(sql,...a)=>Number(store.row(sql,...a).v);
  const inn=v("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE to_id=? AND reverted_at IS NULL",id);
  const out=v("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE from_id=? AND reverted_at IS NULL",id);
  const held=v("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE to_id=? AND reverted_at IS NULL AND kind IN ('premio','sobra') AND created_at>datetime('now',?)",id,holdArg);
  const prizes=v("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE to_id=? AND reverted_at IS NULL AND kind='premio'",id);
  return {in:inn,out,held,prizes};
}

/** Tudo o que a aba Afiliados mostra. Antes, confere os níveis dos convidados. */
function dashboard(discordId){
  syncInvitees(discordId);syncPlayer(discordId);
  const code=inviteCode(discordId);
  const invited=store.all(`SELECT u.discord_id,u.display_name,u.username,u.avatar_hash,u.referred_at
    FROM user_accounts u WHERE u.referred_by=? ORDER BY u.referred_at DESC,u.discord_id`,discordId)
    // "deposited" (nome antigo): já gastou R$ 20 no site, ou ganhou o bônus pela regra antiga do depósito.
    .map(u=>({...u,level:playerLevel(u.discord_id),deposited:siteSpent(u.discord_id)>=DEPOSIT_TRIGGER_CENTS
      ||Boolean(store.row("SELECT 1 x FROM referral_rewards WHERE kind='deposit' AND source_discord_id=?",u.discord_id))}));
  const rewards=store.all(`SELECT r.*,u.display_name source_name,u.avatar_hash source_avatar FROM referral_rewards r
    LEFT JOIN user_accounts u ON u.discord_id=r.source_discord_id WHERE r.discord_id=? ORDER BY r.id DESC LIMIT 60`,discordId);
  const withdrawals=store.all("SELECT * FROM referral_withdrawals WHERE discord_id=? ORDER BY id DESC LIMIT 30",discordId);
  // Quantos convidados já passaram por cada degrau da escada (sem mostrar o elo de cada um).
  const reached=[invited.filter(u=>u.deposited).length,...[1,2,3].map(l=>invited.filter(u=>u.level>=l).length)];
  // Quanto cada convidado já rendeu para quem convidou (aba Convite mostra a lista, dono 2026-12-06).
  const earnedRows=store.all("SELECT source_discord_id s,COALESCE(SUM(amount_cents),0) v FROM referral_rewards WHERE discord_id=? AND kind!='player' GROUP BY source_discord_id",discordId);
  const earnedBy=Object.fromEntries(earnedRows.map(r=>[String(r.s),Number(r.v)]));
  invited.forEach(u=>{u.earned=earnedBy[String(u.discord_id)]||0;});
  return {code,invited,rewards,withdrawals,balance:balance(discordId),reached};
}

/* Saque só por CPF (dono, 2026-12-03). Um CPF por conta: o primeiro saque liga o CPF à conta e
   os próximos só vão para ele; um CPF já ligado a outra conta é recusado. */
function cpfDigits(value){return String(value??"").replace(/\D/g,"");}
function validCpf(value){
  const d=cpfDigits(value);
  if(!/^\d{11}$/.test(d)||/^(\d)\1{10}$/.test(d))return false;
  const dv=n=>{let sum=0;for(let i=0;i<n;i++)sum+=Number(d[i])*(n+1-i);const r=(sum*10)%11;return r===10?0:r;};
  return dv(9)===Number(d[9])&&dv(10)===Number(d[10]);
}
const fmtCpf=d=>`${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}`;
const maskCpf=d=>d?`${d.slice(0,3)}.***.***-${d.slice(9)}`:"";
function boundCpf(discordId){const r=store.row("SELECT cpf FROM account_pix_cpf WHERE discord_id=?",String(discordId));return r?r.cpf:"";}
/*
 * Taxa de saque (dono, 29 Dez 2026): sem taxa (0%; já foi 5% e 2%). SAQUE_TAXA_PCT troca sem deploy (0 a 20).
 * O saldo perde o valor pedido; o Pix vai com o valor pedido menos a taxa (payoutCents). Saques antigos têm taxa 0.
 */
function withdrawalFeePct(){const raw=String(process.env.SAQUE_TAXA_PCT??"").trim();const n=Number(raw);return raw!==""&&Number.isFinite(n)&&n>=0&&n<=20?n:0;}
const withdrawalFee=cents=>Math.round(Number(cents)*withdrawalFeePct()/100);
const payoutCents=w=>Number(w.amount_cents)-Number(w.fee_cents||0);
/** Pedido de saque via Pix (CPF): um pedido aberto por vez, mínimo de R$ 5, até o saldo. */
function requestWithdrawal(discordId,{amount,pixKey,senha}){
  const reais=String(amount??"").trim().replace(",",".");
  if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(reais))throw new Error("Valor inválido. Use reais, por exemplo 25 ou 25,50.");
  const cents=Math.round(Number(reais)*100);
  if(cents<MIN_WITHDRAWAL_CENTS)throw new Error(`O saque mínimo é ${money(MIN_WITHDRAWAL_CENTS)}.`);
  require("./situacoes").exigeSaqueLivre(discordId);
  require("./senha-saque").exigir(discordId,senha);           // fora da transação: o erro de senha precisa ficar contado
  const wid=store.tx(()=>{
    require("./situacoes").exigeSaqueLivre(discordId);       // partida negada: pausado até a staff concluir (29 Dez 2026)
    const bound=boundCpf(discordId);
    const typed=cpfDigits(pixKey);
    const cpf=bound&&!typed?bound:typed;
    if(!validCpf(cpf))throw new Error("Informe um CPF válido. Por enquanto o saque é só para chave Pix CPF.");
    if(bound&&cpf!==bound)throw new Error(`Sua conta já está ligada ao CPF ${maskCpf(bound)}. O saque só vai para esse CPF.`);
    if(!bound){
      if(store.row("SELECT 1 FROM account_pix_cpf WHERE cpf=?",cpf))throw new Error("Esse CPF já está ligado a outra conta.");
    }
    if(store.row("SELECT 1 FROM referral_withdrawals WHERE discord_id=? AND status='requested'",discordId))
      throw new Error("Você já tem um saque em andamento. Espere ele ser pago para pedir outro.");
    const b=balance(discordId);
    if(cents>b.available)throw new Error("O valor é maior que o seu saldo disponível.");
    // Saque sem espera (dono, 27 Dez 2026): com ele ligado, todo o saldo pode ser pedido na hora.
    const naHora=(()=>{try{return require("./saque-na-hora").ligado();}catch{return false;}})();
    if(!naHora&&cents>b.withdrawable)throw new Error(`Dinheiro depositado só pode ser sacado ${holdDays()} dias depois do depósito. Até lá você pode usar esse valor no site. Agora dá para sacar até ${money(b.withdrawable)}.`);
    if(!bound){
      store.run("INSERT INTO account_pix_cpf(discord_id,cpf) VALUES(?,?)",String(discordId),cpf);
      store.audit("account.cpf.bound",null,discordId,maskCpf(cpf));
    }
    const fee=withdrawalFee(cents);
    const id=Number(store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,fee_cents,pix_key) VALUES(?,?,?,?)",discordId,cents,fee,fmtCpf(cpf)).lastInsertRowid);
    store.audit("referral.withdrawal.requested",null,discordId,JSON.stringify({id,amount_cents:cents,fee_cents:fee}));
    return id;
  });
  // Saque na hora: logo depois de gravar, o site decide se manda o Pix sozinho ou segura para o dono confirmar.
  setImmediate(()=>{try{require("./saque-na-hora").aoPedir(wid).catch(e=>console.error("[saque na hora]",String(e&&e.message||e).slice(0,160)));}catch{/* desligado */}});
  return wid;
}
/**
 * O próprio jogador cancela o saque enquanto a organização não começou a pagar (o valor volta ao
 * saldo). Depois que o Cofre trava o saque ("Vou pagar agora"), o Pix pode já ter saído: não cancela mais.
 */
function cancelWithdrawal(discordId,id){
  const done=store.run("UPDATE referral_withdrawals SET status='cancelled',decided_at=CURRENT_TIMESTAMP,decided_by=? WHERE id=? AND discord_id=? AND status='requested' AND paying_at IS NULL",String(discordId),Number(id),String(discordId));
  if(!done.changes){
    const w=store.row("SELECT status,paying_at FROM referral_withdrawals WHERE id=? AND discord_id=?",Number(id),String(discordId));
    if(w&&w.status==="requested"&&w.paying_at)throw new Error("A organização já está pagando esse saque. Ele não pode mais ser cancelado.");
    throw new Error("Esse saque não pode mais ser cancelado: ele já foi pago, recusado ou cancelado.");
  }
  store.audit("referral.withdrawal.cancelled",null,discordId,JSON.stringify({id:Number(id)}));
}
/** O Pix desse saque já foi mandado (ou está sendo) pelo Mercado Pago ou pelo Asaas? Aí não tem mais volta. */
function pixSaindo(id){
  const ativo=(mod,estados)=>{try{const m=require(mod),st=m.payoutState(Number(id));return Boolean(st&&(estados||m.ESTADOS_ATIVOS).includes(st.state));}catch{return false;}};
  return ativo("./mp-saque")||ativo("./asaas",["enviando","enviado","incerto","pago"]);
}
/**
 * Cancelar o saque pela carteira (dono, 27 Dez 2026: "quero opção para cancelar o saque"). Ainda não travado: cancela
 * na hora e o valor volta. Travado pelo Cofre ("Vou pagar agora"): o Pix pode já ter saído do app do banco, então vira um
 * PEDIDO de cancelamento e o Cofre responde (não paguei: volta para o saldo / já paguei). Pix automático saindo: não dá.
 */
function pedirCancelamento(discordId,id){
  return store.tx(()=>{
    const w=store.row("SELECT * FROM referral_withdrawals WHERE id=? AND discord_id=?",Number(id),String(discordId));
    if(!w||w.status!=="requested"||!w.paying_at){cancelWithdrawal(discordId,id);return {cancelled:true};}
    if(pixSaindo(w.id))throw new Error("O Pix desse saque já está saindo. Não dá mais para cancelar.");
    if(!w.cancelar_em){
      store.run("UPDATE referral_withdrawals SET cancelar_em=CURRENT_TIMESTAMP WHERE id=? AND status='requested'",w.id);
      store.audit("referral.withdrawal.cancel_requested",null,discordId,JSON.stringify({id:Number(w.id)}));
      setImmediate(()=>{try{
        const u=store.row("SELECT display_name,username FROM user_accounts WHERE discord_id=?",String(discordId));
        const p=require("./discord").notifyPayment({kind:"saque-cancelar",id:Number(w.id),nome:String(u&&(u.display_name||u.username)||"jogador"),valor:Number(w.amount_cents)});
        if(p&&p.catch)p.catch(()=>{});
      }catch{/* bot fora do ar */}});
    }
    return {cancelled:false,pedido:true};
  });
}
/** Cofre: "Vou pagar agora" trava o saque (o jogador não cancela mais). Só um saque aberto e ainda livre. */
function startPayout(id,actor){
  const done=store.run("UPDATE referral_withdrawals SET paying_at=CURRENT_TIMESTAMP,paying_by=? WHERE id=? AND status='requested' AND paying_at IS NULL",String(actor),Number(id));
  if(!done.changes)throw new Error("Esse saque não pode ser travado: ele já está em pagamento ou já foi resolvido.");
  store.audit("referral.withdrawal.paying",null,actor,JSON.stringify({id:Number(id)}));
}
/**
 * Estorno de depósito: recusa os saques abertos da pessoa que ainda não estão travados para pagamento
 * (o valor volta ao saldo, que já ficou menor sem o depósito). Devolve os ids recusados.
 */
function rejectOpenWithdrawals(discordId,actor,reason){
  const open=store.all("SELECT id FROM referral_withdrawals WHERE discord_id=? AND status='requested' AND paying_at IS NULL",String(discordId)).map(r=>Number(r.id));
  for(const wid of open){
    store.run("UPDATE referral_withdrawals SET status='rejected',decided_at=CURRENT_TIMESTAMP,decided_by=? WHERE id=? AND status='requested' AND paying_at IS NULL",String(actor),wid);
    store.audit("referral.withdrawal.rejected",null,actor,JSON.stringify({id:wid,quem:String(discordId),motivo:String(reason||"").slice(0,120)}));
  }
  return open;
}
/** Painel: saques pedidos (abertos primeiro). */
function withdrawalQueue(){
  return store.all(`SELECT w.*,u.display_name,u.username FROM referral_withdrawals w LEFT JOIN user_accounts u ON u.discord_id=w.discord_id
    ORDER BY (w.status='requested') DESC,w.id DESC LIMIT 200`);
}
/** Painel: marca um saque como pago ou recusado (recusado devolve o valor ao saldo). */
function decideWithdrawal(id,status,actor){
  if(!["paid","rejected","cancelled"].includes(status))throw new Error("Ação inválida.");
  const done=store.run("UPDATE referral_withdrawals SET status=?,decided_at=CURRENT_TIMESTAMP,decided_by=? WHERE id=? AND status='requested'",status,String(actor),Number(id));
  if(!done.changes)throw new Error("Esse saque já foi resolvido ou não existe.");
  store.audit("referral.withdrawal."+status,null,actor,JSON.stringify({id:Number(id)}));
}

module.exports={siteSpent,heldIncoming,withdrawalFeePct,withdrawalFee,payoutCents,LEVELS,PLAYER_STEPS,AFFILIATE_STEPS,AFFILIATE_REWARD,PLAYER_REWARD,DEPOSIT_TRIGGER_CENTS,MIN_WITHDRAWAL_CENTS,PAYOUT_DAYS,entrySpent,approvedDeposits,
  money,levelFor,inviteCode,validCode,ownerOfCode,attachReferral,tournamentsPlayed,activeInvitees,playerLevel,affiliateLevel,
  syncPlayer,syncTournament,syncInvitees,balance,holdDays,dashboard,requestWithdrawal,cancelWithdrawal,pedirCancelamento,pixSaindo,startPayout,rejectOpenWithdrawals,validCpf,maskCpf,boundCpf,withdrawalQueue,decideWithdrawal};
