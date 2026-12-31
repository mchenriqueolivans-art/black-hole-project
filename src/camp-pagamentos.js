"use strict";
/*
 * Pagamentos do campeonato criado pelo jogador (dono, 18 Dez 2026): aba "Pagamentos" do painel Hidra Controle.
 *
 * O CAIXA do prêmio = inscrições pagas (squad_payments aprovados deste campeonato) + o que o organizador põe do
 * bolso. Do bolso é SÓ por Pix (wallet.startDeposit com campId): o Pix cai no saldo do organizador e, na mesma hora,
 * passa para o caixa (fundoDoDeposito). Assim o organizador pode pagar com a inscrição, com o bolso, ou com os dois.
 *
 * Depois do pódio, o organizador clica em "Liberar pagamento" em cada colocação (1º, 2º, 3º, 4º e MVP em reais):
 * o valor sai do caixa e cai no SALDO de cada jogador do time (divisão da sala; sem sala, igual). Prêmio escrito
 * ("Skin", "Headset") não passa por aqui: é entregue por fora. Quando todos os prêmios em reais saíram, o que sobrou
 * no caixa é do organizador ("Receber a sobra"): é a taxa dele.
 *
 * Segurança:
 *  - Tudo numa transação; um prêmio por colocação e jogador (índice único); nunca paga mais do que tem no caixa.
 *  - Prêmio pago trava o resultado (painel-campeonato.editavel): não dá para mudar quem ganhou depois de pagar.
 *  - O dinheiro recebido fica na carência para SACAR (como doação), porque o caixa vem de Pix de outras pessoas,
 *    que ainda pode ser estornado. O saque continua manual, aprovado pelo dono no Cofre.
 *  - Pix do bolso estornado: sai do caixa se nada foi pago; se já foi, vira dívida do organizador (saldo negativo).
 */
const store=require("./store");

class CampPagError extends Error{constructor(message){super(message);this.expose=true;}}
const fail=msg=>{throw new CampPagError(msg);};
const money=cents=>(Number(cents)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const validId=id=>/^\d{16,22}$/.test(String(id||""));
const PLACES=[["1","1º lugar","prize_first"],["2","2º lugar","prize_second"],["3","3º lugar","prize_third"],["4","4º lugar","premio4"],["mvp","MVP","prize_mvp"]];
const PLACE_KEYS=PLACES.map(p=>p[0]);
const MIN_PIX=100,MAX_PIX=100000; // R$ 1 a R$ 1.000 por Pix (o máximo do depósito da carteira)

const PC=()=>require("./painel-campeonato");
const sum=(sql,...a)=>Number(store.row(sql,...a).v)||0;
const textoVazio=t=>{const x=String(t||"").trim();return !x||x==="-"||/^a definir$/i.test(x);};

/*
 * Prêmio em dois campos (dono, 18 Dez 2026): "Dinheiro (R$)" só número, é o único que o caixa paga;
 * "Item" é texto livre (skin, diamantes...), entregue por fora. Nada de adivinhar valor no meio do texto:
 * "1000 diamantes" é item, não R$ 1.000. Só "100", "100,00", "R$ 100" ou "100 reais" sozinhos contam como dinheiro.
 */
const MAX_PREMIO=10000000;
// "R$ 10.50" também é dez e cinquenta (rodada 19 Dez 2026); "1.000" continua mil.
const SO_DINHEIRO=/^\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:[,.](\d{1,2}))?\s*(?:reais)?\s*$/i;
function centsDe(txt){
  const m=SO_DINHEIRO.exec(String(txt||""));
  if(!m)return null;
  const c=Number(m[1].replace(/\./g,""))*100+Number((m[2]||"0").padEnd(2,"0"));
  return c>0?c:null;
}
/** Texto que aparece na página pública: "R$ 100,00 + Skin", "R$ 100,00", "Skin" ou "". */
const textoPremio=(cents,item)=>[cents?money(cents):"",String(item||"").trim()].filter(Boolean).join(" + ");
/** Lê um prêmio do formulário: campo de dinheiro `${k}_rs` e campo de item `${k}`. */
function lerPremio(form,k,label){
  let item=String(form.get(k)||"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,90);
  let rs=String(form.get(k+"_rs")||"").trim();
  if(textoVazio(item))item="";
  // Escreveu só o valor no campo do item: é dinheiro.
  if(!rs&&centsDe(item)){rs=item;item="";}
  let cents=null;
  if(rs){
    cents=centsDe(rs);
    if(cents===null&&/^\s*0+(?:,0+)?\s*$/.test(rs))cents=0;
    if(cents===null)fail(`Valor em dinheiro do ${label} inválido. Use só números, por exemplo 100 ou 100,50.`);
    if(cents>MAX_PREMIO)fail(`O prêmio em dinheiro do ${label} passa de ${money(MAX_PREMIO)}.`);
    if(!cents)cents=null;
  }
  return {cents,item,text:textoPremio(cents,item)};
}
/** Dinheiro e item de cada colocação. Campeonato antigo (sem premios_json): lê o texto, só se for só um valor. */
function premiosDe(t,cj){
  let js={};try{js=JSON.parse(cj&&cj.premios_json||"{}")||{};}catch{js={};}
  const out={};
  for(const [place,,col] of PLACES){
    const text=String((col==="premio4"?cj&&cj.premio4:t[col])||"").trim();
    const j=js[place];
    if(j&&typeof j==="object"){out[place]={cents:Number(j.c)>0?Math.round(Number(j.c)):null,item:String(j.i||""),text:textoVazio(text)?"":text};continue;}
    // Antigo: "R$ 100" vira dinheiro; "R$ 100 + Skin" também separa; qualquer outro texto é item.
    const m=/^\s*(R\$\s*[\d.,]+)\s*\+\s*(.+)$/i.exec(text);
    const cents=m?centsDe(m[1]):centsDe(text);
    out[place]={cents,item:textoVazio(text)?"":(m&&cents?m[2].trim():cents?"":text),text:textoVazio(text)?"":text};
  }
  return out;
}

function campRow(tid){return store.row("SELECT * FROM campeonato_jogador WHERE tournament_id=?",Number(tid))||null;}

/** Ganhador de cada colocação: {place: {registrationId,team}} ou {place: {why}}. MVP: quem mais matou. */
function vencedores(t){
  const out={};
  const reg=id=>store.row("SELECT id,team_name FROM registrations WHERE id=?",Number(id));
  if((t.format||"quedas")==="mata-mata"){
    let b=null;try{b=require("./brackets").build(t.id);}catch{b=null;}
    const fin=b&&b.rounds.length?b.rounds[b.rounds.length-1].matches[0]:null;
    const vice=b&&b.champion&&fin?(fin.a&&fin.a.reg!==b.champion.reg?fin.a:fin.b):null;
    [b&&b.champion?b.champion.reg:null,vice?vice.reg:null].forEach((id,i)=>{
      const r=id?reg(id):null;out[String(i+1)]=r?{registrationId:r.id,team:r.team_name}:{why:"A chave ainda não tem este resultado."};
    });
    out["3"]={why:"Mata-mata não tem disputa de 3º lugar."};
    out["4"]={why:"Mata-mata não tem disputa de 4º lugar."};
  }else{
    const rows=store.standings(t.id).filter(s=>Number(s.rounds_played)>0);
    ["1","2","3","4"].forEach((k,i)=>{const r=rows[i]?reg(rows[i].registration_id):null;out[k]=r?{registrationId:r.id,team:r.team_name}:{why:"Nenhum time nesta colocação."};});
  }
  let top=null;try{top=require("./cup-center").build(t.id).summary.topKiller;}catch{top=null;}
  // SOLO com resultado lançado no painel (só abates do time, que é o próprio jogador): o MVP é quem mais matou,
  // se ninguém empatar (rodada de testes, 19 Dez 2026: antes o MVP em dinheiro nunca era pago e virava sobra).
  if(!top&&Number(t.players_per_team)===1&&(t.format||"quedas")!=="mata-mata"){
    const rows=store.standings(t.id).filter(s=>Number(s.rounds_played)>0).sort((a,b)=>Number(b.kills)-Number(a.kills));
    if(rows[0]&&Number(rows[0].kills)>0){
      if(rows[1]&&Number(rows[1].kills)===Number(rows[0].kills)){out.mvp={why:"Empate em abates: o MVP não tem como ser decidido."};return out;}
      const r=store.row("SELECT id,team_name,captain_discord_id discord_id FROM registrations WHERE id=?",Number(rows[0].registration_id));
      if(r&&validId(r.discord_id))top={discordId:r.discord_id,name:r.team_name,team:r.team_name,registrationId:r.id};
    }
  }
  if(!top)out.mvp={why:"Sem abates registrados."};
  else if(!validId(top.discordId))out.mvp={why:`${top.name}: sem conta do Discord ligada.`};
  else out.mvp={discordId:String(top.discordId),name:top.name,team:top.team,registrationId:top.registrationId||null};
  return out;
}

/*
 * Como o organizador paga os vencedores (dono, 18 Dez 2026). Escolhida na barra de vidro antes da aba Pagamentos;
 * troca enquanto nenhum prêmio foi pago. Dinheiro posto no caixa (Pix ou saldo) sempre conta para os prêmios;
 * a forma diz se as inscrições contam e que botões aparecem. Inscrição que não paga prêmio fica na sobra (do organizador).
 */
const FORMAS={
  pix:{nome:"Pix",desc:"Você paga tudo por Pix; as inscrições ficam com você.",insc:false,pix:true,saldo:false},
  carteira:{nome:"Saldo da carteira + Pix",desc:"Usa seu saldo e completa por Pix; as inscrições ficam com você.",insc:false,pix:true,saldo:true},
  inscricoes:{nome:"Valor das inscrições",desc:"Os prêmios saem só do que os times pagaram.",insc:true,pix:false,saldo:false},
  inscricoes_pix:{nome:"Inscrições + Pix",desc:"Usa as inscrições e completa o resto por Pix.",insc:true,pix:true,saldo:false}
};
const formaDe=cj=>FORMAS[cj&&cj.pagar_com]?String(cj.pagar_com):null;

/** Tudo o que a aba Pagamentos mostra. Não grava nada. */
function caixa(t){
  const cj=campRow(t.id)||{};
  // Só o que entrou de verdade: pagamento de sala que virou time (sala aberta devolve ao fechar as inscrições).
  const inscricoes=sum(`SELECT COALESCE(SUM(p.amount_cents),0) v FROM squad_payments p LEFT JOIN squad_rooms r ON r.id=p.room_id
    WHERE p.tournament_id=? AND p.status='approved' AND (r.id IS NULL OR r.status='confirmed')`,t.id);
  const fundos=sum("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE tournament_id=? AND kind='fundo' AND reverted_at IS NULL",t.id);
  const pagos=sum("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE tournament_id=? AND kind IN ('premio','sobra') AND reverted_at IS NULL",t.id);
  const total=inscricoes+fundos;
  const fim=PC().encerrado(t);
  const ganhou=fim?vencedores(t):{};
  const valores=premiosDe(t,cj);
  const premios=PLACES.map(([place,label])=>{
    const {cents,item:extra,text}=valores[place];
    const pago=sum("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE tournament_id=? AND kind='premio' AND place=? AND reverted_at IS NULL",t.id,place);
    const item={place,label,text,cents,extra,pago,status:"pendente",quem:null,why:""};
    if(!cents&&!extra){item.status="sem";return item;}
    // Quem ganhou aparece também no prêmio só de item: o organizador precisa saber para quem entregar.
    const w=ganhou[place];
    if(w&&!w.why)item.quem=w.team?(place==="mvp"?`${w.name} (${w.team})`:w.team):w.name;
    if(!cents){item.status="fora";if(!item.quem)item.why=fim?(w&&w.why)||"":"Item: você entrega por fora.";return item;}
    if(pago){item.status="pago";}
    if(!item.quem&&fim&&!pago){item.status="sem-time";item.why=w?w.why:"";}
    return item;
  });
  const emReais=premios.filter(p=>p.cents&&p.status!=="sem-time");
  const totalPremios=emReais.reduce((a,p)=>a+p.cents,0);
  const aPagar=emReais.filter(p=>p.status!=="pago").reduce((a,p)=>a+p.cents,0);
  const saldo=total-pagos;
  const sobraPaga=sum("SELECT COALESCE(SUM(amount_cents),0) v FROM camp_dinheiro WHERE tournament_id=? AND kind='sobra' AND reverted_at IS NULL",t.id);
  const pct=Number(cj.organizador_pct)||0;
  const forma=formaDe(cj),F=FORMAS[forma]||FORMAS.inscricoes_pix;
  // O que pode pagar prêmio: o que entrou no caixa (Pix/saldo) + as inscrições, se a forma usa. Menos o que já saiu.
  const pagosPremio=pagos-sobraPaga;
  const pagaPremio=Math.max(0,(F.insc?inscricoes:0)+fundos-pagosPremio);
  const premioCaixa=Math.min(saldo,pagaPremio);
  return {forma,formaNome:forma?F.nome:"",usaInscricoes:F.insc,podePix:F.pix,podeSaldo:F.saldo,paraPremios:premioCaixa,
    inscricoes,fundos,total,pagos,saldo,premios,totalPremios,aPagar,falta:Math.max(0,aPagar-premioCaixa),
    sobra:fim&&aPagar===0&&!sobraPaga?Math.max(0,saldo):0,sobraPaga,fim,pct,taxaCents:Math.floor(inscricoes*pct/100),
    pix:{min:MIN_PIX,max:MAX_PIX},algumPago:pagos>0,cancelado:t.status==="cancelled"};
}

const algumPago=tid=>Boolean(store.row("SELECT 1 x FROM camp_dinheiro WHERE tournament_id=? AND kind IN ('premio','sobra') AND reverted_at IS NULL LIMIT 1",Number(tid)));

/** Começa o Pix do bolso do organizador para o caixa do prêmio. Devolve {url} ou {simulated:true}. */
async function iniciarPix(userId,id,valor){
  const t=PC().dono(userId,id);
  if(t.status==="cancelled")fail("Campeonato cancelado.");
  if(t.status==="draft")fail("Publique o campeonato antes de colocar dinheiro no prêmio.");
  if(store.row("SELECT 1 x FROM camp_dinheiro WHERE tournament_id=? AND kind='sobra' AND reverted_at IS NULL",t.id))fail("Os pagamentos deste campeonato já foram fechados.");
  const F=FORMAS[formaDe(campRow(t.id))];
  if(!F)fail("Escolha antes como vai pagar os vencedores, na aba Pagamentos do painel.");
  if(!F.pix)fail("A forma escolhida usa só as inscrições. Para colocar Pix, troque a forma na aba Pagamentos.");
  const wallet=require("./wallet");
  let cents;
  try{cents=wallet.cents(valor);}catch{fail("Valor inválido. Use reais, por exemplo 50 ou 50,00.");}
  if(cents<MIN_PIX)fail(`O Pix mínimo é ${money(MIN_PIX)}.`);
  if(cents>MAX_PIX)fail(`O Pix máximo é ${money(MAX_PIX)} por vez. Faça mais de um, se precisar.`);
  wallet.requireMove(String(userId));
  return wallet.startDeposit(String(userId),cents,{campId:t.id,minCents:MIN_PIX});
}

/** Chamado pela carteira quando o Pix do organizador é aprovado: o valor passa do saldo dele para o caixa. */
function fundoDoDeposito(dep){
  return store.tx(()=>{
    const t=store.tournament(Number(dep.camp_id)),cj=campRow(dep.camp_id);
    if(!t||!cj||String(cj.owner_id)!==String(dep.discord_id))fail("Campeonato do Pix não confere: o valor ficou na carteira.");
    if(t.status==="cancelled")fail("Campeonato cancelado: o valor ficou na carteira.");
    if(store.row("SELECT 1 x FROM camp_dinheiro WHERE tournament_id=? AND kind='sobra' AND reverted_at IS NULL",t.id))fail("Pagamentos já fechados: o valor ficou na carteira.");
    if(store.row("SELECT 1 x FROM camp_dinheiro WHERE deposit_id=?",Number(dep.id)))return null;
    const amount=Number(dep.amount_cents);
    store.run("INSERT INTO camp_dinheiro(tournament_id,kind,from_id,amount_cents,deposit_id,actor) VALUES(?,?,?,?,?,?)",t.id,"fundo",String(dep.discord_id),amount,Number(dep.id),"pix");
    store.audit("camp.fundo",t.id,String(dep.discord_id),JSON.stringify({deposito:dep.id,amount_cents:amount}));
    return amount;
  });
}

/** Pix do bolso estornado: sai do caixa enquanto nenhum prêmio foi pago (senão fica como dívida do organizador). */
function estornoFundo(dep){
  const f=store.row("SELECT * FROM camp_dinheiro WHERE deposit_id=? AND kind='fundo' AND reverted_at IS NULL",Number(dep.id));
  if(!f)return false;
  if(algumPago(f.tournament_id)){store.audit("camp.fundo.estorno-divida",f.tournament_id,String(dep.discord_id),JSON.stringify({deposito:dep.id,amount_cents:f.amount_cents}));return false;}
  store.run("UPDATE camp_dinheiro SET reverted_at=CURRENT_TIMESTAMP WHERE id=?",f.id);
  store.audit("camp.fundo.estornado",f.tournament_id,String(dep.discord_id),JSON.stringify({deposito:dep.id,amount_cents:f.amount_cents}));
  return true;
}

/** Libera o prêmio de UMA colocação: sai do caixa e cai no saldo dos jogadores. */
function liberar(userId,id,place,ack){
  const t=PC().dono(userId,id);
  if(!PLACE_KEYS.includes(String(place)))fail("Colocação inválida.");
  if(ack!=="yes")fail("Marque a confirmação: o pagamento cai no saldo dos jogadores e não volta.");
  return store.tx(()=>pagarNoCaixa(t,place,String(userId),{exigeForma:true}));
}
/** Paga uma colocação com o dinheiro do caixa (organizador no painel, ou o relógio quando ele some). */
function pagarNoCaixa(t,place,actor,{exigeForma=false}={}){
    const c=caixa(store.tournament(t.id));
    if(c.cancelado)fail("Campeonato cancelado.");
    if(!c.fim)fail("O pagamento libera quando o pódio sair.");
    const p=c.premios.find(x=>x.place===String(place));
    if(p.status==="sem")fail(`${p.label}: sem prêmio.`);
    if(p.status==="fora")fail(`${p.label}: prêmio escrito, entregue por fora.`);
    if(p.status==="pago")fail(`${p.label}: já foi pago.`);
    if(p.status==="sem-time")fail(`${p.label}: ${p.why}`);
    if(exigeForma&&!c.forma)fail("Escolha antes como vai pagar os vencedores.");
    if(p.cents>c.paraPremios)fail(`Falta ${money(p.cents-c.paraPremios)} no caixa para pagar o ${p.label}.${c.podePix?" Coloque o valor por Pix aqui em cima.":c.usaInscricoes?" As inscrições não cobrem: troque a forma de pagar para incluir Pix.":""}`);
    const w=vencedores(t)[p.place];
    let lista;
    if(p.place==="mvp")lista=[{discordId:w.discordId,amount:p.cents}];
    else{
      const reg=store.row("SELECT * FROM registrations WHERE id=?",w.registrationId);
      const sh=require("./premios").teamShares(reg);
      if(!sh.list.length)fail(`${reg.team_name}: nenhum jogador com conta ligada para receber.`);
      lista=require("./premios").splitCents(p.cents,sh.list).map(x=>({discordId:x.discordId,amount:x.amount}));
    }
    for(const x of lista)
      store.run("INSERT INTO camp_dinheiro(tournament_id,kind,to_id,amount_cents,place,registration_id,actor) VALUES(?,?,?,?,?,?,?)",
        t.id,"premio",String(x.discordId),x.amount,p.place,w.registrationId||null,String(actor));
    store.audit("camp.premio.liberado",t.id,String(actor),JSON.stringify({place:p.place,amount_cents:p.cents,jogadores:lista.length}));
    return {label:p.label,amount:p.cents,count:lista.length,quem:p.quem};
}

/**
 * Organizador sumiu depois do pódio (dono, 19 Dez 2026): "se o Organizador sumir e ele tiver pago o valor, ae sim pode
 * enviar pra carteira de cada jogador. Como eu so autorizo o pagamento dias depois e interessante."
 * 3 dias depois do pódio, cada prêmio em dinheiro que o caixa cobre cai sozinho no saldo dos vencedores.
 * O saque continua só com a liberação do dono. A sobra do organizador não sai sozinha.
 */
const PAGA_SOZINHO_MS=3*24*3600*1000;
function fimEm(t){
  const r=store.row("SELECT MIN(created_at) at FROM audit_logs WHERE event='official.final.published' AND entity_id=?",Number(t.id));
  let raw=r&&r.at?String(r.at):"";
  if(!raw&&t.format==="mata-mata"){const b=store.row("SELECT MAX(decided_at) at FROM bracket_matches WHERE tournament_id=?",t.id);raw=b&&b.at?String(b.at):"";}
  const at=Date.parse(raw.replace(" ","T")+(/Z$|[+-]\d\d:?\d\d$/.test(raw)?"":"Z"));
  return Number.isFinite(at)?at:NaN;
}
function pagarAtrasados(agora=Date.now()){
  const feitos=[];
  const lista=store.all(`SELECT t.* FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id WHERE t.status='closed'`);
  for(const t of lista){
    try{
      const c=caixa(t);
      if(!c.fim||c.aPagar<=0)continue;
      const em=fimEm(t);
      if(!(Number.isFinite(em)&&agora-em>=PAGA_SOZINHO_MS))continue;
      for(const p of c.premios.filter(x=>x.status==="pendente"&&x.cents>0&&x.quem)){
        try{store.tx(()=>pagarNoCaixa(t,p.place,"auto"));feitos.push({id:t.id,place:p.place,amount:p.cents});}
        catch(error){/* o caixa não cobre este prêmio: fica para o organizador */}
      }
    }catch(error){console.error("[auto] prêmio atrasado",t.id,String(error&&error.message||error).slice(0,160));}
  }
  return feitos;
}

/** Escolhe (ou troca) a forma de pagar os vencedores. Só antes do primeiro pagamento. */
function escolherForma(userId,id,forma){
  const t=PC().dono(userId,id);
  if(t.status==="cancelled")fail("Campeonato cancelado.");
  const f=String(forma||"");
  if(!FORMAS[f])fail("Escolha uma das formas de pagar.");
  return store.tx(()=>{
    if(algumPago(t.id))fail("Já houve pagamento: a forma de pagar não muda mais.");
    store.run("UPDATE campeonato_jogador SET pagar_com=? WHERE tournament_id=?",f,t.id);
    store.audit("camp.forma",t.id,String(userId),f);
    return FORMAS[f].nome;
  });
}

/**
 * Saldo da carteira + Pix: passa parte do saldo do organizador para o caixa do prêmio. O prêmio vai para outras contas,
 * então vale a mesma trava do saque, da doação e do aluguel (30 Dez 2026): senha, 24 h, saldo pausado e recebido na espera.
 */
function usarSaldo(userId,id,valor,senha){
  const t=PC().dono(userId,id);
  if(t.status==="cancelled")fail("Campeonato cancelado.");
  if(t.status==="draft")fail("Publique o campeonato antes de colocar dinheiro no prêmio.");
  const wallet=require("./wallet"),referrals=require("./referrals");
  let cents;
  try{cents=wallet.cents(valor);}catch{fail("Valor inválido. Use reais, por exemplo 50 ou 50,00.");}
  if(cents<100)fail(`O mínimo é ${money(100)}.`);
  const F0=FORMAS[formaDe(campRow(t.id))];
  if(!F0||!F0.saldo)fail("Para usar o saldo, escolha a forma \"Saldo da carteira + Pix\".");
  wallet.requireMove(String(userId));
  require("./senha-saque").exigir(userId,senha);            // fora da transação: o erro de senha precisa ficar contado
  return store.tx(()=>{
    require("./situacoes").exigeSaqueLivre(userId);
    const cj=campRow(t.id);
    if(!FORMAS[formaDe(cj)]||!FORMAS[formaDe(cj)].saldo)fail("Para usar o saldo, escolha a forma \"Saldo da carteira + Pix\".");
    if(store.row("SELECT 1 x FROM camp_dinheiro WHERE tournament_id=? AND kind='sobra' AND reverted_at IS NULL",t.id))fail("Os pagamentos deste campeonato já foram fechados.");
    const tem=Math.max(0,Number(referrals.balance(String(userId)).available)||0);
    if(cents>tem)fail(`Seu saldo é ${money(tem)}: não dá para colocar ${money(cents)}.`);
    const livre=Math.max(0,tem-referrals.heldIncoming(userId));
    if(cents>livre)fail(`Parte do seu saldo veio de outros jogadores e ainda está na espera de ${referrals.holdDays()} dias. Agora dá para colocar até ${money(livre)}.`);
    store.run("INSERT INTO camp_dinheiro(tournament_id,kind,from_id,amount_cents,actor) VALUES(?,?,?,?,?)",t.id,"fundo",String(userId),cents,"saldo");
    store.audit("camp.fundo.saldo",t.id,String(userId),String(cents));
    return cents;
  });
}

/** Depois de todos os prêmios em reais, o que sobrou no caixa vai para o saldo do organizador. */
function receberSobra(userId,id,ack){
  const t=PC().dono(userId,id);
  if(ack!=="yes")fail("Marque a confirmação para receber a sobra.");
  return store.tx(()=>{
    const c=caixa(store.tournament(t.id));
    if(!c.fim)fail("A sobra libera depois do pódio.");
    if(c.sobraPaga)fail("A sobra já foi recebida.");
    if(c.aPagar>0)fail("Libere antes todos os prêmios em reais.");
    if(c.saldo<=0)fail("Não sobrou nada no caixa.");
    store.run("INSERT INTO camp_dinheiro(tournament_id,kind,to_id,amount_cents,actor) VALUES(?,?,?,?,?)",t.id,"sobra",String(userId),c.saldo,String(userId));
    store.audit("camp.sobra",t.id,String(userId),String(c.saldo));
    return {amount:c.saldo};
  });
}

/**
 * Apagar o campeonato (painel-campeonato.apagar chama dentro da transação dele): o Pix do bolso volta para o saldo
 * do organizador e a taxa de criação (R$ 1,00) também. As inscrições voltam pelo cancelamento do campeonato.
 */
function devolverAoApagar(t,userId){
  if(algumPago(t.id))fail("Já houve pagamento de prêmio: o campeonato não pode ser apagado.");
  const fundos=store.run("UPDATE camp_dinheiro SET reverted_at=CURRENT_TIMESTAMP WHERE tournament_id=? AND kind='fundo' AND reverted_at IS NULL",t.id).changes;
  const cj=campRow(t.id);
  let taxa=0;
  if(cj&&!store.row("SELECT 1 x FROM camp_dinheiro WHERE tournament_id=? AND kind='taxa'",t.id)){
    const o=store.row("SELECT id,price_cents FROM orders WHERE id=? AND status='paid'",cj.order_id);
    taxa=o?Math.max(0,Number(o.price_cents)||0):0;
    // Paga com a carteira: desfaz o próprio gasto e o pedido fica estornado. Assim um estorno do depósito depois
    // não devolve a mesma taxa de novo (rodada 19 Dez 2026: a taxa voltava duas vezes).
    const gasto=o&&store.row("SELECT id FROM wallet_spends WHERE order_id=? AND reverted_at IS NULL",o.id);
    if(gasto){
      store.run("UPDATE wallet_spends SET reverted_at=CURRENT_TIMESTAMP WHERE id=?",gasto.id);
      store.run("UPDATE orders SET status='refunded' WHERE id=? AND status='paid'",o.id);
      store.run("INSERT INTO camp_dinheiro(tournament_id,kind,to_id,amount_cents,actor,reverted_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)",t.id,"taxa",String(userId),taxa,String(userId));
    }else if(taxa>0)store.run("INSERT INTO camp_dinheiro(tournament_id,kind,to_id,amount_cents,actor) VALUES(?,?,?,?,?)",t.id,"taxa",String(userId),taxa,String(userId));
  }
  return {fundos,taxa};
}

module.exports={pagarAtrasados,PAGA_SOZINHO_MS,fimEm,CampPagError,FORMAS,escolherForma,usarSaldo,lerPremio,premiosDe,textoPremio,centsDe,caixa,vencedores,algumPago,iniciarPix,fundoDoDeposito,estornoFundo,liberar,receberSobra,devolverAoApagar,PLACES,money};
