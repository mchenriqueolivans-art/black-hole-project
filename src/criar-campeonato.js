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

// ---- formatos (dono, 18 Dez 2026) ----------------------------------------------------------------------
/*
 * O passo 2 abre com o modo: Squad vs Squad (confronto direto, 2x2 a 5x5) ou Battle Royale (todos na mesma
 * partida). Depois vem o estilo. Cada estilo aponta para um tipo que já existe no jogo (tournament-types) e diz
 * em que modo aparece (mods) e em que estilo de jogo existe (generos): "por quedas" só existe em battle royale.
 * As funções do battle royale (Partida Única, Série por Pontos, Liga) aparecem também no Squad vs Squad.
 * "rounds" = quedas/rodadas padrão (só vale com quedas:true); "solo" trava em 1x1; "exemplo" vai no painel.
 */
const FORMATOS=Object.freeze([
  {id:"vence",nome:"Partida Única",categoria:"quedas",chave:"quedas",rounds:1,mods:["br","svs"],generos:["br"],
    resumo:"Uma partida decide o título.",
    como:["Todos os inscritos jogam a mesma partida.","O 1º colocado é o campeão.","Ideal para eventos rápidos."],
    exemplo:"16 squads na mesma sala: quem terminar em 1º leva."},
  {id:"pontos",nome:"Série por Pontos",categoria:"quedas",chave:"quedas",rounds:3,quedas:true,mods:["br","svs"],generos:["br"],
    resumo:"Várias quedas somando colocação e abates.",
    como:["Cada queda vale pontos por colocação e abates.","Os pontos de todas as quedas se somam.","Maior pontuação no fim é campeã."],
    exemplo:"3 quedas: a soma dos pontos define o pódio."},
  {id:"eliminacao",nome:"Eliminação por Queda",categoria:"br-eliminatoria",chave:"quedas",rounds:3,quedas:true,mods:["br"],generos:["br"],
    resumo:"A cada queda, os últimos colocados saem.",
    como:["Todos começam na mesma sala.","Depois de cada queda, os piores são eliminados.","Os melhores disputam a final."],
    exemplo:"16 squads → 8 → 4 na final."},
  {id:"matchpoint",nome:"Match Point",categoria:"quedas",chave:"quedas",rounds:20,matchpoint:true,mods:["br"],generos:["br"],
    resumo:"Vence quem chegar primeiro aos pontos.",
    como:["Não tem número fixo de quedas.","As quedas vão somando pontos.","Quem chegar primeiro à meta é o campeão."],
    exemplo:"Meta de 80 pontos: o primeiro squad a chegar leva o título."},
  {id:"chave",nome:"Eliminação Direta",categoria:"eliminatoria",chave:"mata-mata",rounds:1,mods:["svs"],generos:["br","fps"],
    resumo:"Chave de confrontos: quem perde, sai.",
    como:["Os times se enfrentam um contra um na chave.","Quem perde está fora, quem vence avança.","O último invicto é o campeão."],
    exemplo:"8 times: quartas, semifinal e final."},
  {id:"liga",nome:"Liga · Pontos Corridos",categoria:"liga",chave:null,rounds:4,quedas:true,mods:["br"],generos:["br"],
    // Só battle royale por enquanto (rodada 19 Dez 2026): em jogo de tiro e Squad vs Squad virava uma chave comum.
    resumo:"Rodadas ao longo dos dias, com tabela.",
    como:["Uma rodada por dia, por vários dias.","Cada resultado soma pontos na tabela.","Quem liderar no fim é o campeão."],
    exemplo:"4 rodadas: o líder da tabela vence."},
  {id:"relampago",nome:"Copa Relâmpago",categoria:"relampago",chave:"mata-mata",rounds:1,mods:["svs"],generos:["br","fps"],
    resumo:"Inscrição, chave e final no mesmo dia.",
    como:["Inscrições rápidas.","Todos os confrontos acontecem no mesmo dia.","Ótimo para movimentar a comunidade."],
    exemplo:"Abre às 19h, final antes da meia-noite."},
  {id:"duelo",nome:"Duelo 1x1",categoria:"duelo",chave:"mata-mata",rounds:1,solo:true,mods:["svs"],generos:["fps"],
    resumo:"Jogador contra jogador. Só a mira decide.",
    como:["Cada confronto é um contra um.","Quem perde sai da chave.","O último jogador é o campeão."],
    exemplo:"16 jogadores → 8 → 4 → 2 → campeão."}
]);
const MODULOS=Object.freeze(["svs","br"]);
/*
 * Pontuação das quedas (dono, 18 Dez 2026): passo próprio depois do Formato. "ff" é o padrão (tabela da LBFF/FFWS:
 * 12-9-8-7-6-5-4-3-2-1, 11º em diante 0, +1 por abate). Grava em tournaments.scoring_rules/kills_multiplier, que o
 * motor de pontos (src/scoring.js) já usa. Só vale para estilos por quedas; mata-mata não tem pontuação.
 */
const TABELA_FF=Object.freeze({1:12,2:9,3:8,4:7,5:6,6:5,7:4,8:3,9:2,10:1});
const PONTUACOES=Object.freeze([
  {id:"ff",nome:"Padrão Black Hole",resumo:"Pontos por colocação + 1 ponto por abate.",tabela:TABELA_FF,abate:1},
  {id:"colocacao",nome:"Só colocação",resumo:"Só a posição conta. Abate não vale ponto.",tabela:TABELA_FF,abate:0},
  {id:"kill",nome:"Kill Race",resumo:"Só abates contam: 1 ponto por abate.",tabela:{1:0},abate:1},
  {id:"personalizada",nome:"Personalizada",resumo:"Você define os pontos de cada posição e do abate.",tabela:null,abate:null}
]);
const pontuacaoPorId=id=>PONTUACOES.find(p=>p.id===id)||null;
function lerPontuacao(form){
  const p=pontuacaoPorId(String(form.get("pontuacao")||"ff"));
  if(!p)fail("Escolha a pontuação.");
  if(p.id!=="personalizada")return {id:p.id,tabela:p.tabela,abate:p.abate};
  const scoring=require("./scoring");
  let tabela;
  try{tabela=scoring.parsePlacement(String(form.get("tabela")||""));}catch(e){fail("Pontuação personalizada: "+e.message);}
  const abate=Number(form.get("pontos_abate")||"0");
  if(!Number.isInteger(abate)||abate<0||abate>100)fail("Pontos por abate: de 0 a 100.");
  return {id:p.id,tabela,abate};
}
const formatosDe=gameId=>FORMATOS.filter(f=>f.generos.includes(types.genreOf(gameId)));
const FORMATOS_BR=Object.freeze(FORMATOS.filter(f=>f.generos.includes("br")));
const FORMATOS_FPS=Object.freeze(FORMATOS.filter(f=>f.generos.includes("fps")));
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
// Jogos que criam campeonato sem a taxa de R$ 1,00 (dono, 19 Dez 2026: "tire essa taxa no El Rush").
// Sem pedido pago, campeonato_jogador.order_id recebe -id do campeonato: único, nunca bate com um pedido
// de verdade (que é positivo), então não aparece em estorno nem devolve taxa ao apagar.
// Agora ligado por jogo no /admin/jogos (src/jogo-recursos.js, função criarGratis).
const GRATIS=require("./jogo-recursos").conjunto("criarGratis");
const gratis=gameId=>GRATIS.has(String(gameId||""));

// ---- validação ----------------------------------------------------------------------------------------
const limpa=(v,max)=>String(v==null?"":v).replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max);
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
  // Teto de 1 ano (rodada 19 Dez 2026: o ano 9999 criava um campeonato que nunca começava e travava criar outro).
  if(out[out.length-1].ms>agora+365*86400000)fail("O cronograma vai no máximo até 1 ano a partir de hoje.");
  return out;
}

/**
 * Quedas de cada dia (dono, 18 Dez 2026). `escolhe`: o organizador diz quantas quedas tem cada dia e a soma
 * precisa bater com o total. Sem escolha (Match Point, ou formulário antigo), divide igual: os primeiros dias
 * ficam com a sobra.
 */
function quedasPorDia(form,dias,rounds,escolhe){
  const n=dias.length;
  const raw=form.getAll("dia_quedas").map(x=>String(x).trim());
  if(escolhe&&n>rounds)fail("Tem mais dias do que quedas: tire um dia ou aumente as quedas.");
  if(escolhe&&n>1&&raw.length===n&&raw.every(Boolean)){
    const q=raw.map(Number);
    if(q.some(x=>!Number.isInteger(x)||x<1||x>20))fail("Quedas por dia: de 1 a 20 em cada dia.");
    const soma=q.reduce((a,b)=>a+b,0);
    if(soma!==rounds)fail("As quedas dos dias somam "+soma+", mas o campeonato tem "+rounds+". Ajuste no cronograma.");
    return q;
  }
  return dias.map((_,i)=>Math.floor(rounds/n)+(i<rounds%n?1:0));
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
  // Modo do passo 2 (Squad vs Squad ou Battle Royale). Sem o campo (formulário antigo), vale o do estilo.
  const modulo=String(form.get("modulo")||"");
  if(modulo){
    if(!MODULOS.includes(modulo))fail("Escolha Squad vs Squad ou Battle Royale.");
    if(!formato.mods.includes(modulo))fail(formato.nome+" não existe em "+(modulo==="svs"?"Squad vs Squad":"Battle Royale")+".");
    if(modulo==="svs"&&!formato.solo&&modo.size<2)fail("Squad vs Squad é de 2x2 a 5x5.");
  }
  const capacity=Number(form.get("capacity"));
  if(!Number.isInteger(capacity)||capacity<2||capacity>MAX_VAGAS)fail("Vagas: escolha de 2 a "+MAX_VAGAS+".");
  let rounds=formato.rounds,matchPoint=0;
  if(formato.matchpoint){
    matchPoint=Number(form.get("match_pontos")||"80");
    if(!Number.isInteger(matchPoint)||matchPoint<10||matchPoint>1000)fail("Match Point: a meta vai de 10 a 1000 pontos.");
  }
  if(formato.quedas){
    rounds=Number(form.get("rounds")||formato.rounds);
    if(!Number.isInteger(rounds)||rounds<1||rounds>20)fail("Quedas: escolha de 1 a 20.");
  }
  const banner=limpa(form.get("banner"),1000);
  if(banner&&!/^https:\/\//i.test(banner))fail("O banner precisa ser um link HTTPS.");
  const chave=formato.chave||(types.genreOf(gameId)==="fps"||modulo==="svs"?"mata-mata":"quedas");
  const bad=types.checkFor(gameId,formato.categoria,chave);
  if(bad)fail(bad);
  const pontuacao=chave==="quedas"?lerPontuacao(form):null;
  // Premiação (dono, 18 Dez 2026): o 1º lugar é obrigatório; 2º, 3º e MVP ficam "A definir" se vazios.
  // Prêmio em dois campos: dinheiro (R$, só número) e item (texto). Ver camp-pagamentos.lerPremio.
  const CP=require("./camp-pagamentos");
  const ler=(k,label)=>{try{return CP.lerPremio(form,k,label);}catch(e){if(e instanceof CP.CampPagError)fail(e.message);throw e;}};
  const pr={"1":ler("first","1º lugar"),"2":ler("second","2º lugar"),"3":ler("third","3º lugar"),mvp:ler("mvp","MVP")};
  if(!pr["1"].text)fail("Você esqueceu de preencher a premiação do 1º lugar.");
  const dias=lerDias(form,agora);
  const quedasDia=chave==="quedas"?quedasPorDia(form,dias,rounds,!formato.matchpoint):null;
  const anticheat=String(form.get("anticheat")||"sem")==="com";
  const pctRaw=String(form.get("organizador_pct")||"0").trim();
  if(!/^\d{1,3}$/.test(pctRaw)||Number(pctRaw)>100)fail("A porcentagem do organizador vai de 0 a 100.");
  const resultado=String(form.get("resultado")||"manual")==="api"?"api":"manual";
  // A API publica quedas; mata-mata não tem queda (rodada 19 Dez 2026: recebia chave e manual que nunca serviam).
  if(resultado==="api"&&chave==="mata-mata")fail("Mata-mata não recebe resultado pela API: o vencedor de cada jogo é marcado na chave do painel. Escolha resultado manual.");
  const apiUrl=limpa(form.get("api_url"),300);
  if(apiUrl&&!/^https:\/\//i.test(apiUrl))fail("O endereço da API precisa ser HTTPS.");
  premioPagavel({chave,resultado,tamanho:modo.size},pr);
  return {
    tournament:{guildId:config.guildId,gameId,title,startsAt:dias[0].iso,mode:modo.mode,teamSize:modo.size,capacity,
      feeCents:reais(form.get("fee")),rounds,vehicle:"Livre",
      first:pr["1"].text,second:pr["2"].text||"A definir",third:pr["3"].text||"A definir",mvp:pr.mvp.text||"A definir",
      banner:banner||null,format:chave,category:formato.categoria,exclusiveTier:""},
    regras:{pontuacao,matchPoint},
    extra:{premios:Object.fromEntries(Object.entries(pr).map(([k,v])=>[k,{c:v.cents||0,i:v.item}])),organizadorPct:Number(pctRaw),formato:formato.id,dias:dias.map(d=>d.s),quedasDia,autoInicio:1,anticheat,resultado,apiUrl:resultado==="api"?apiUrl:""}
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
    umAtivoSo(userId);
    const semTaxa=gratis(v.tournament.gameId);
    const order=semTaxa?null:creditoLivre(userId);
    if(!semTaxa&&!order)fail("Falta pagar a taxa de R$ 1,00 para criar o campeonato.",402);
    t=store.createTournament({...v.tournament,ownerId:String(userId)});
    if(v.regras.pontuacao)store.run("UPDATE tournaments SET kills_multiplier=?,scoring_rules=? WHERE id=?",v.regras.pontuacao.abate,JSON.stringify(v.regras.pontuacao.tabela),t.id);
    if(v.regras.matchPoint)store.run("UPDATE tournaments SET stage_rules=? WHERE id=?",JSON.stringify({matchPoint:v.regras.matchPoint}),t.id);
    // Cada queda nasce com o horário do dia dela: é o que o modo automático usa para abrir a queda da vez.
    if(v.extra.quedasDia){
      let n=0;
      v.extra.quedasDia.forEach((q,i)=>{for(let k=0;k<q&&n<Number(t.rounds);k++){n++;
        store.run("INSERT INTO round_settings(tournament_id,round_no,label,map_name,status,scheduled_at) VALUES(?,?,?,?,'scheduled',?)",t.id,n,"Queda "+n,"Livre",v.extra.dias[i]);}});
    }
    if(v.extra.anticheat)sala=require("./hidra-painel").criarSala(userId,v.tournament.title,agora);
    let keyId=null;
    if(v.extra.resultado==="api"){
      // API de resultados que já existe (src/resultados-api.js), com a chave presa a ESTE campeonato.
      const k=rapi().createKey(v.tournament.gameId,v.tournament.title,"jogador:"+userId,t.id);
      token=k.token;keyId=k.id;
    }
    store.run(`INSERT INTO campeonato_jogador(tournament_id,owner_id,order_id,formato,dias_json,auto_inicio,anticheat,sala_id,resultado,api_key_id,organizador_pct,api_url,criado_em,premios_json)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,t.id,String(userId),semTaxa?-Number(t.id):order,v.extra.formato,JSON.stringify(v.extra.dias),v.extra.autoInicio,
      v.extra.anticheat?1:0,sala?sala.id:null,v.extra.resultado,keyId,v.extra.organizadorPct,v.extra.apiUrl||null,agora,JSON.stringify(v.extra.premios));
    store.audit("campeonato.jogador.criado",t.id,String(userId),JSON.stringify({order:semTaxa?"gratis":order,formato:v.extra.formato,anticheat:v.extra.anticheat,resultado:v.extra.resultado}));
  });
  return {tournament:t,token,sala};
}

// ---- meus campeonatos ---------------------------------------------------------------------------------------
function meus(userId){
  return store.all(`SELECT t.*,c.formato,c.dias_json,c.auto_inicio,c.anticheat,c.sala_id,c.resultado,c.api_url,c.premio4,c.organizador_pct,
      c.api_key_id
    FROM campeonato_jogador c JOIN tournaments t ON t.id=c.tournament_id
    WHERE c.owner_id=? ORDER BY t.id DESC LIMIT 50`,String(userId));
}
function meu(userId,id){
  return meus(userId).find(x=>Number(x.id)===Number(id))||null;
}
/**
 * Prêmio em dinheiro que o site nunca teria como pagar vira sobra do organizador (rodada de testes, 19 Dez 2026).
 * Mata-mata não tem 3º/4º lugar nem abates; MVP em dinheiro precisa de abates por jogador (API ou SOLO).
 */
function premioPagavel({chave,resultado,tamanho},pr){
  const c=k=>Number(pr[k]&&pr[k].cents||0)>0;
  if(chave==="mata-mata"&&(c("3")||c("4")))fail("Mata-mata não tem disputa de 3º lugar: deixe o dinheiro do 3º em branco (pode pôr um item).");
  if(chave==="mata-mata"&&c("mvp"))fail("Mata-mata não conta abates: o MVP não pode ter prêmio em dinheiro (pode pôr um item).");
  if(c("mvp")&&resultado!=="api"&&Number(tamanho)>1)fail("MVP em dinheiro precisa dos abates de cada jogador: use o resultado pela API ou deixe o dinheiro do MVP em branco.");
}
/** Um campeonato rodando por vez, conferido no servidor (rodada 19 Dez 2026: antes só o botão do launcher travava). */
function umAtivoSo(userId){
  if(require("./painel-campeonato").temAtivo(userId))
    fail("Você já tem um campeonato em andamento. Quando ele terminar, você cria outro.",409);
}
/** Abre as inscrições (só o dono). As regras de campeonato pago continuam as do store. */
function publicar(userId,id){
  const t=meu(userId,id);
  if(!t)fail("Campeonato não encontrado.",404);
  if(t.status!=="draft")fail("Este campeonato já foi publicado.");
  umAtivoSo(userId);
  // Publicou depois do horário do Dia 1 (ou em cima): sem isso o primeiro time confirmado já daria a largada.
  // Empurra o Dia 1 para daqui a 10 min e os outros dias pelo mesmo tanto (dono escolhe o resto do jeito que estava).
  const agora=Date.now(),inicio=Date.parse(t.starts_at),minimo=agora+10*60000;
  let adiouMin=0;
  if(Number.isFinite(inicio)&&inicio<minimo){
    const delta=Math.ceil((minimo-inicio)/60000)*60000;adiouMin=delta/60000;
    const brt=ms=>new Date(ms-3*3600000).toISOString().slice(0,16);
    store.tx(()=>{
      store.run("UPDATE tournaments SET starts_at=? WHERE id=?",new Date(inicio+delta).toISOString(),Number(id));
      for(const r of store.all("SELECT round_no,scheduled_at FROM round_settings WHERE tournament_id=?",Number(id))){
        const ms=Date.parse(String(r.scheduled_at||"")+":00-03:00");
        if(Number.isFinite(ms))store.run("UPDATE round_settings SET scheduled_at=? WHERE tournament_id=? AND round_no=?",brt(ms+delta),Number(id),r.round_no);
      }
    });
  }
  const out=store.updateStatus(Number(id),"open",String(userId));
  return adiouMin?Object.assign({},out,{adiouMin}):out;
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

// ---- painel do organizador: queda da vez e lançamento rápido (modo manual) ---------------------------------
/** Situação das quedas para a página do campeonato: dias, queda da vez e times que jogam. */
function quedas(t){
  const F=require("./formatos");
  const full=store.tournament(Number(t.id));
  const lista=store.roundsForTournament(full.id);
  const off=store.officialState(full.id);
  const done=new Set(off.rounds.map(r=>r.round_no));
  let next=1;while(done.has(next)&&next<=full.rounds)next++;
  const vez=next<=full.rounds?lista[next-1]:null;
  return {status:full.status,total:Number(full.rounds),feitas:done.size,feitasNos:[...done],lista,vez,
    times:vez&&full.status==="closed"&&full.format!=="mata-mata"?F.aliveTeams(full,next):[],
    encerrado:Boolean(off.published)};
}
/** Lançamento rápido do organizador: colocação e abates de cada time da queda da vez, de uma vez só. */
function lancarQueda(userId,id,form){
  const t=meu(userId,id);
  if(!t)fail("Campeonato não encontrado.",404);
  if(t.status!=="closed")fail("A queda só pode ser lançada depois que o campeonato começa.");
  const s=quedas(t);
  if(!s.vez||s.encerrado)fail("Todas as quedas já foram lançadas.");
  if(Number(form.get("round"))!==s.vez.round_no)fail("A queda da vez mudou. Abra a página de novo.");
  // "finished" sem estar homologada = queda reaberta para correção no painel (dono, 18 Dez 2026): lança de novo.
  if(s.vez.status!=="live"&&s.vez.status!=="finished")fail("A Queda "+s.vez.round_no+" ainda não começou: ela abre sozinha no horário do dia dela, ou comece agora no painel.");
  const rows=s.times.map(x=>({registrationId:x.id,placement:String(form.get("pos_"+x.id)||"").trim(),kills:String(form.get("kills_"+x.id)||"").trim()||"0"}));
  const falta=rows.find(r=>!r.placement);
  if(falta)fail("Falta a colocação de "+((s.times.find(x=>x.id===falta.registrationId)||{}).team_name||"um time")+".");
  try{store.saveRound(Number(id),s.vez.round_no,rows,"jogador:"+userId);}
  catch(error){fail(String(error&&error.message||"Não foi possível lançar a queda.").slice(0,200));}
  // Na hora: abre a próxima queda (ou encerra) sem esperar a volta do relógio.
  try{require("./campeonato-auto").passo(Number(id));}catch{/* o relógio faz na próxima volta */}
  return s.vez.round_no;
}

module.exports={premioPagavel,SLUG,MODOS,modoPorId,formatosDe,formatoPorId,FORMATOS,MODULOS,PONTUACOES,TABELA_FF,FORMATOS_BR,FORMATOS_FPS,MAX_DIAS,MAX_VAGAS,CriarError,
  creditoLivre,produto,gratis,validar,criar,meus,meu,publicar,girarToken,envios,quedas,lancarQueda,quedasPorDia};