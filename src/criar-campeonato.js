"use strict";
/*
 * Criar campeonato pelo jogador (dono, 17 Dez 2026). Tela /criar: duas abas (Campeonato e Anti-cheat), resumo ao vivo
 * e um botão final de R$ 1,00. Regras:
 *  - Custa R$ 1,00: o produto campeonato-1-real (carteira ou Pix). Cada pagamento pago vale UM campeonato: o crédito
 *    é o pedido pago que ainda não está em campeonato_jogador.order_id (UNIQUE, então não gasta duas vezes).
 *  - O campeonato nasce RASCUNHO, com o jogador como dono. Para abrir as inscrições ele usa "Publicar" (valem as
 *    mesmas regras do painel: campeonato com inscrição paga só abre com o Mercado Pago ligado).
 *  - Anti-cheat é o HIDRA Security (painel Hidra Controle, já vendido semanal e vitalício). Com ele, o campeonato já
 *    nasce ligado a uma sala do painel. Sem assinatura ativa o servidor recusa "com anti-cheat".
 *  - Resultado manual ou por API: com API o jogador recebe uma chave (aparece UMA vez; só o hash fica no banco) da
 *    API de resultados que já existe (src/resultados-api.js: GET /api/v1/campeonatos/:id/times e POST /api/v1/resultados),
 *    presa a ESTE campeonato. O resultado publica sozinho, com as mesmas regras do painel (colocações únicas, queda da vez).
 *    Modo "puxar" (o jogador cola a API dele e a gente lê o histórico) fica para a etapa 2: hoje só guardamos o endereço.
 */
const store=require("./store");
const {config}=require("./config");
const games=require("./games");
const types=require("./tournament-types");
const {parseLocalDate}=require("./security");

const SLUG="campeonato-1-real";
const MAX_DIAS=14;
const MAX_VAGAS=128;



class CriarError extends Error{constructor(message,status=400){super(message);this.status=status;}}
const fail=(msg,status)=>{throw new CriarError(msg,status);};

// ---- tamanhos de time -----------------------------------------------------------------------------
/** Como o jogador escolhe quem joga: o banco guarda modo (solo|duo|squad) + jogadores por equipe. */
const MODOS=Object.freeze([
  {id:"solo",nome:"Solo",mode:"solo",size:1,vagas:16,unidade:"jogadores",texto:"Cada um joga por si."},
  {id:"duo",nome:"Duo",mode:"duo",size:2,vagas:16,unidade:"duplas",texto:"Dupla contra dupla."},
  {id:"trio",nome:"Trio",mode:"squad",size:3,vagas:16,unidade:"trios",texto:"Três jogadores por time."},
  {id:"squad4",nome:"Squad de 4",mode:"squad",size:4,vagas:16,unidade:"times",texto:"Quatro jogadores por time (4x4)."},
  {id:"squad5",nome:"Squad de 5",mode:"squad",size:5,vagas:16,unidade:"times",texto:"Cinco jogadores por time (5x5)."}
]);
const modoPorId=id=>MODOS.find(m=>m.id===id)||null;

// ---- formatos explicados para quem nunca montou um campeonato ----------------------------------------------
/*
 * Cada formato aponta para um tipo que já existe no jogo (tournament-types) e traz um texto simples, em 3 linhas.
 * "rounds" é o número de quedas padrão (só vale em Por quedas); "solo" trava o modo em Solo (duelo 1x1).
 */
const FORMATOS_BR=Object.freeze([
  {id:"vence",nome:"Quem vencer, venceu",categoria:"quedas",chave:"quedas",rounds:1,
    resumo:"Uma partida só. Quem ganhar é o campeão.",
    como:["Todo mundo joga a mesma partida.","O primeiro lugar da partida leva o campeonato.","É o jeito mais simples de começar."]},
  {id:"pontos",nome:"Por pontuação",categoria:"quedas",chave:"quedas",rounds:3,quedas:true,
    resumo:"Várias partidas somando pontos. Quem somar mais, vence.",
    como:["Cada partida (queda) dá pontos pela colocação e pelos abates.","Os pontos de todas as quedas se somam.","Quem terminar com mais pontos é o campeão."]},
  {id:"eliminacao",nome:"Os piores saem a cada queda",categoria:"br-eliminatoria",chave:"quedas",rounds:3,quedas:true,
    resumo:"A cada queda os últimos colocados são eliminados.",
    como:["Todos começam na mesma sala.","Depois de cada queda, os piores saem.","Os melhores seguem até a final."]},
  {id:"chave",nome:"Mata-mata de squads",categoria:"eliminatoria",chave:"mata-mata",rounds:1,
    resumo:"Chave de confrontos: quem perde, sai.",
    como:["Os times se enfrentam em duplas de confronto.","Quem perde está fora, quem ganha avança.","O último time de pé é o campeão."]},
  {id:"liga",nome:"Liga, pontos corridos",categoria:"liga",chave:null,rounds:4,quedas:true,
    resumo:"Vários jogos ao longo dos dias. Vitória vale ponto.",
    como:["Cada dia tem um jogo, por vários dias.","Cada resultado soma pontos na tabela.","Quem estiver no topo no fim é o campeão."]}
]);
const FORMATOS_FPS=Object.freeze([
  {id:"chave",nome:"Mata-mata em chave",categoria:"eliminatoria",chave:"mata-mata",rounds:1,
    resumo:"Times se enfrentam em chave: quem perde, sai.",
    como:["Cada confronto é um time contra outro (4x4 ou 5x5).","Quem perde está fora, quem ganha avança.","O último time de pé é o campeão."]},
  {id:"duelo",nome:"Duelo 1x1",categoria:"duelo",chave:"mata-mata",rounds:1,solo:true,
    resumo:"Jogador contra jogador. Só a mira decide.",
    como:["Cada confronto é um contra um.","Quem perde sai da chave.","O último jogador é o campeão."]},
  {id:"relampago",nome:"Relâmpago, tudo no mesmo dia",categoria:"relampago",chave:null,rounds:1,
    resumo:"Abre, joga e fecha no mesmo dia.",
    como:["Inscrição rápida.","Todos os confrontos acontecem no mesmo dia.","Ótimo para testar com a galera."]},
  {id:"liga",nome:"Liga, todos contra todos",categoria:"liga",chave:null,rounds:4,quedas:true,
    resumo:"Um confronto por dia, vitória vale ponto.",
    como:["Cada time enfrenta os outros ao longo dos dias.","Vitória soma pontos na tabela.","Quem somar mais leva."]}
]);
const formatosDe=gameId=>types.genreOf(gameId)==="fps"?FORMATOS_FPS:FORMATOS_BR;
const formatoPorId=(gameId,id)=>formatosDe(gameId).find(f=>f.id===id)||null;

// ---- crédito de R$ 1,00 -----------------------------------------------------------------------------
/** Pedido pago do jogador que ainda não virou campeonato (o mais antigo), ou null. */
function creditoLivre(discordId){
  const r=store.row(`SELECT o.id FROM orders o JOIN products p ON p.id=o.product_id
      WHERE o.discord_id=? AND p.slug=? AND o.status='paid'
        AND o.id NOT IN (SELECT order_id FROM campeonato_jogador)
      ORDER BY o.id LIMIT 1`,String(discordId),SLUG);
  return r?Number(r.id):null;
}
function produto(){return require("./licensing").product(SLUG);}

// ---- validação ----------------------------------------------------------------------------------------
const limpa=(v,max)=>String(v==null?"":v).replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max);
const premio=v=>limpa(v,90)||"A definir";
const DATA=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/;

/** Dias do cronograma: o 1º é o início do campeonato; os outros vêm em ordem e depois dele. */
function lerDias(form,agora=Date.now()){
  const raw=form.getAll("dia").map(x=>String(x).trim()).filter(Boolean);
  if(!raw.length)fail("Escolha a data e a hora de início.");
  if(raw.length>MAX_DIAS)fail("No máximo "+MAX_DIAS+" dias no cronograma.");
  const out=[];
  for(const s of raw){
    if(!DATA.test(s))fail("Data ou hora inválida no cronograma.");
    let iso;
    try{iso=parseLocalDate(s);}catch(error){fail(String(error.message||"Data ou hora inválida no cronograma."));}
    const ms=Date.parse(iso);
    if(!Number.isFinite(ms))fail("Data ou hora inválida no cronograma.");
    if(out.length&&ms<=out[out.length-1].ms)fail("Os dias do cronograma precisam estar em ordem, um depois do outro.");
    out.push({s,ms,iso});
  }
  if(out[0].ms<agora+10*60000)fail("O início precisa ser daqui a pelo menos 10 minutos.");
  return out;
}

function reais(v){
  const s=String(v==null||v===""?"0":v).replace(",",".");
  if(!/^\d+(?:\.\d{1,2})?$/.test(s))fail("Valor da inscrição inválido. Use reais com até 2 casas decimais.");
  const c=Math.round(Number(s)*100);
  if(!Number.isSafeInteger(c)||c<0||c>1000000)fail("Valor da inscrição inválido (máximo R$ 10.000).");
  return c;
}

/** Lê e valida o formulário (sem tocar no banco). Devolve o que o servidor precisa para criar. */
function validar(form,agora=Date.now()){
  const title=limpa(form.get("title"),80);
  if(title.length<3)fail("Escreva o nome do campeonato (pelo menos 3 letras).");
  const gameId=games.requireGame(String(form.get("game")||""));
  const formato=formatoPorId(gameId,String(form.get("formato")||""));
  if(!formato)fail("Escolha como o campeonato funciona (formato).");
  const modo=modoPorId(String(form.get("modo")||""));
  if(!modo)fail("Escolha se é Solo, Duo, Trio ou Squad.");
  if(formato.solo&&modo.id!=="solo")fail(formato.nome+" é só Solo (1x1).");
  const capacity=Number(form.get("capacity"));
  if(!Number.isInteger(capacity)||capacity<2||capacity>MAX_VAGAS)fail("Vagas: escolha de 2 a "+MAX_VAGAS+".");
  let rounds=formato.rounds;
  if(formato.quedas){
    rounds=Number(form.get("rounds")||formato.rounds);
    if(!Number.isInteger(rounds)||rounds<1||rounds>20)fail("Quedas: escolha de 1 a 20.");
  }
  const banner=limpa(form.get("banner"),1000);
  if(banner&&!/^https:\/\//i.test(banner))fail("O banner precisa ser um link HTTPS.");
  const chave=formato.chave||(types.genreOf(gameId)==="fps"?"mata-mata":"quedas");
  const bad=types.checkFor(gameId,formato.categoria,chave);
  if(bad)fail(bad);
  const dias=lerDias(form,agora);
  const anticheat=String(form.get("anticheat")||"sem")==="com";
  const pctRaw=String(form.get("organizador_pct")||"0").trim();
  if(!/^\d{1,3}$/.test(pctRaw)||Number(pctRaw)>100)fail("A porcentagem do organizador vai de 0 a 100.");
  const resultado=String(form.get("resultado")||"manual")==="api"?"api":"manual";
  const apiUrl=limpa(form.get("api_url"),300);
  if(apiUrl&&!/^https:\/\//i.test(apiUrl))fail("O endereço da API precisa ser HTTPS.");
  return {
    tournament:{guildId:config.guildId,gameId,title,startsAt:dias[0].iso,mode:modo.mode,teamSize:modo.size,capacity,
      feeCents:reais(form.get("fee")),rounds,vehicle:"Livre",
      first:premio(form.get("first")),second:premio(form.get("second")),third:premio(form.get("third")),mvp:premio(form.get("mvp")),
      banner:banner||null,format:chave,category:formato.categoria,exclusiveTier:""},
    extra:{organizadorPct:Number(pctRaw),formato:formato.id,dias:dias.map(d=>d.s),autoInicio:form.get("auto_inicio")==="0"?0:1,anticheat,resultado,apiUrl:resultado==="api"?apiUrl:""}
  };
}

// ---- criar ------------------------------------------------------------------------------------------------
const rapi=()=>require("./resultados-api");

/**
 * Cria o campeonato (rascunho) gastando UM crédito de R$ 1,00. `acesso` é o resultado de hidra-painel.acesso():
 * "com anti-cheat" exige assinatura ativa. Devolve {tournament,token,sala}; o token (texto) só existe aqui.
 */
function criar(userId,form,{acesso=null,agora=Date.now()}={}){
  const v=validar(form,agora);
  if(v.extra.anticheat&&!(acesso&&acesso.ok))fail("Para usar o anti-cheat, assine o HIDRA Security na aba Anti-cheat. Nenhum campeonato foi criado.",402);
  let token=null,sala=null,t=null;
  store.tx(()=>{
    const order=creditoLivre(userId);
    if(!order)fail("Falta pagar a taxa de R$ 1,00 para criar o campeonato.",402);
    t=store.createTournament({...v.tournament,ownerId:String(userId)});
    if(v.extra.anticheat)sala=require("./hidra-painel").criarSala(userId,v.tournament.title,agora);
    let keyId=null;
    if(v.extra.resultado==="api"){
      // API de resultados que já existe (src/resultados-api.js), com a chave presa a ESTE campeonato.
      const k=rapi().createKey(v.tournament.gameId,v.tournament.title,"jogador:"+userId,t.id);
      token=k.token;keyId=k.id;
    }
    store.run(`INSERT INTO campeonato_jogador(tournament_id,owner_id,order_id,formato,dias_json,auto_inicio,anticheat,sala_id,resultado,api_key_id,organizador_pct,api_url,criado_em)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,t.id,String(userId),order,v.extra.formato,JSON.stringify(v.extra.dias),v.extra.autoInicio,
      v.extra.anticheat?1:0,sala?sala.id:null,v.extra.resultado,keyId,v.extra.organizadorPct,v.extra.apiUrl||null,agora);
    store.audit("campeonato.jogador.criado",t.id,String(userId),JSON.stringify({order,formato:v.extra.formato,anticheat:v.extra.anticheat,resultado:v.extra.resultado}));
  });
  return {tournament:t,token,sala};
}

// ---- meus campeonatos ---------------------------------------------------------------------------------------
function meus(userId){
  return store.all(`SELECT t.*,c.formato,c.dias_json,c.auto_inicio,c.anticheat,c.sala_id,c.resultado,c.api_url,
      c.api_key_id
    FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id
    WHERE c.owner_id=? ORDER BY t.id DESC LIMIT 50`,String(userId));
}
function meu(userId,id){
  return meus(userId).find(x=>Number(x.id)===Number(id))||null;
}
/** Abre as inscrições (só o dono). As regras de campeonato pago continuam as do store. */
function publicar(userId,id){
  const t=meu(userId,id);
  if(!t)fail("Campeonato não encontrado.",404);
  if(t.status!=="draft")fail("Este campeonato já foi publicado.");
  return store.updateStatus(Number(id),"open",String(userId));
}
/** Gera outra chave (a anterior deixa de valer). Só o dono, só em campeonato no modo API. */
function girarToken(userId,id){
  const t=meu(userId,id);
  if(!t)fail("Campeonato não encontrado.",404);
  if(t.resultado!=="api")fail("Este campeonato não usa API.");
  let token=null;
  store.tx(()=>{
    if(t.api_key_id)try{rapi().revokeKey(t.api_key_id,"jogador:"+userId);}catch{/* já revogada */}
    const k=rapi().createKey(t.game_id,t.title,"jogador:"+userId,t.id);
    store.run("UPDATE campeonato_jogador SET api_key_id=? WHERE tournament_id=?",k.id,Number(id));
    token=k.token;
  });
  store.audit("campeonato.jogador.chave",Number(id),String(userId),"girada");
  return token;
}

/** Envios que a API de resultados já recebeu deste campeonato (aceitos e recusados), do mais novo para o mais antigo. */
function envios(tournamentId,limit=20){
  return store.all("SELECT id,envio,round_no,status,http_status,created_at FROM api_submissions WHERE tournament_id=? ORDER BY id DESC LIMIT ?",
    Number(tournamentId),Math.max(1,Math.min(100,Number(limit)||20)));
}

module.exports={SLUG,MODOS,modoPorId,formatosDe,formatoPorId,FORMATOS_BR,FORMATOS_FPS,MAX_DIAS,MAX_VAGAS,CriarError,
  creditoLivre,produto,validar,criar,meus,meu,publicar,girarToken,envios};