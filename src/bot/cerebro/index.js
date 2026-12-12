"use strict";
/*
 * Cerebro do suporte HIDRA (dono, 2026-12-12): responde dentro dos tickets sobre a BLACK HOLE e os apps.
 * Roda 100% local (sem IA externa, sem custo, sem chave): entende -> raciocina -> responde.
 *
 *  Entender:   normaliza (acento, girias, letras repetidas), corrige erro de digitacao contra o vocabulario,
 *              acha o produto citado (entidade) e as intencoes sociais (oi, obrigado, tchau, quero humano...).
 *  Raciocinar: pontua cada topico (palavras-chave, exemplos com peso por raridade, produto, motivo do ticket,
 *              assunto anterior da conversa). Pergunta curta tipo "e no notebook?" herda o produto anterior.
 *  Responder:  resposta direta, sem repetir a mesma frase no ticket; pergunta repetida vira versao curta;
 *              sem certeza -> diz isso, sugere ate 2 assuntos e deixa para a equipe. Fora do projeto -> recusa curta.
 */
const {ENTIDADES,TOPICOS,VIES_TIPO,SITE}=require("./conhecimento");

// -- Entender ----------------------------------------------------------------------------------------
const GIRIAS={vc:"voce",vcs:"voces",tb:"tambem",tbm:"tambem",pq:"porque",q:"que",oq:"o que",n:"nao",nao:"nao",\u00f1:"nao",
  pra:"para",pro:"para o",ta:"esta",to:"estou",t\u00f4:"estou",msm:"mesmo",mto:"muito",mt:"muito",blz:"beleza",vlw:"valeu",
  obg:"obrigado",obgd:"obrigado",brigado:"obrigado",brigadao:"obrigado",tmj:"tamo junto",dps:"depois",hj:"hoje",
  qnd:"quando",qdo:"quando",cmg:"comigo",td:"tudo",tds:"todos",dnv:"de novo",ngm:"ninguem",nd:"nada",
  pc:"pc",ac:"ac",camp:"campeonato",otimizer:"otimizador",optmizer:"optimizer",anticheater:"anticheat",
  antcheat:"anticheat",antcheater:"anticheat",xit:"cheat",hack:"cheat",cpf:"cpf",ss:"sim",sss:"sim",s:"sim",
  dnd:"de nada",eae:"eai",iae:"eai",salve:"salve",slv:"salve",fmz:"firmeza",flw:"falou",bjs:"tchau",
  "anti-cheat":"anticheat","2":"duas","1":"um"};
const PARADAS=new Set(("a o e de da do das dos um uma uns umas que em no na nos nas para por com como eu me meu minha "+
  "voce voces se isso esse essa este esta ele ela tem ter ja so mais muito pode posso consigo quero queria gostaria "+
  "saber sobre ai la aqui entao mas ou tambem qual quais onde quando porque oi ola favor ajuda ajudar alguem bom boa "+
  // Cumprimento e vocativo nao sao assunto (dono, 2026-12-12): "salve" virava "saldo" no corretor e respondia da carteira.
  "salve slv opa eai iai hey hello mano mana manin bro parca mn man fmz firmeza lenda mestre patrao guerreiro monstro craque").split(" "));

function semAcento(s){return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"");}
function normalizar(txt){
  let s=semAcento(String(txt||"").toLowerCase())
    .replace(/<a?:\w+:\d+>/g," ").replace(/<[@#][!&]?\d+>/g," ").replace(/https?:\/\/\S+/g," ")
    .replace(/\bant(i|e)?[\s-]?(cheat|chit|xit)(er|ers)?\b/g,"anticheat").replace(/(.)\1{2,}/g,"$1$1"); // "oiii" -> "oii"
  s=s.replace(/[^a-z0-9?! ]+/g," ");
  return s.split(/\s+/).filter(Boolean).map(w=>GIRIAS[w.replace(/(.)\1+$/,"$1")]??GIRIAS[w]??w).join(" ").trim();
}
/** Raiz simples do portugues: junta inscrever/inscrevo/inscricao, baixar/baixo, campeonato/campeonatos. */
function raiz(w){
  if(w.length<=3)return w;
  for(const suf of ["amentos","imentos","amento","imento","acoes","icoes","mente","acao","icao","ando","endo","indo",
    "aram","eram","iram","ados","idos","ada","ido","ado","ida","ar","er","ir","ou","ei","oes","ais","eis","as","es","os","s","a","o","e"]){
    if(w.endsWith(suf)&&w.length-suf.length>=3)return w.slice(0,-suf.length);
  }
  return w;
}
function tokens(norm){return norm.replace(/[?!]/g," ").split(" ").filter(w=>w&&!PARADAS.has(w));}

function distancia(a,b,max){ // Damerau-Levenshtein com corte
  if(Math.abs(a.length-b.length)>max)return max+1;
  const d=Array.from({length:a.length+1},(_,i)=>[i,...Array(b.length).fill(0)]);
  for(let j=1;j<=b.length;j++)d[0][j]=j;
  for(let i=1;i<=a.length;i++){let lin=Infinity;for(let j=1;j<=b.length;j++){
    const c=a[i-1]===b[j-1]?0:1;
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+c);
    if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);
    lin=Math.min(lin,d[i][j]);}
    if(lin>max)return max+1;}
  return d[a.length][b.length];
}

// -- Indice montado uma vez a partir do conhecimento -------------------------------------------------
function montarIndice(){
  const vocab=new Set(),df=new Map(),topicos=[];
  for(const t of TOPICOS){
    const chave=new Set(t.chave.map(w=>raiz(normalizar(w)))),apoio=new Set(t.apoio.map(w=>raiz(normalizar(w))));
    const ex=new Set();for(const e of t.exemplos)for(const w of tokens(normalizar(e)))ex.add(raiz(w));
    for(const w of [...chave,...apoio,...ex])vocab.add(w);
    for(const w of new Set([...chave,...ex]))df.set(w,(df.get(w)||0)+1);
    topicos.push({...t,_chave:chave,_apoio:apoio,_ex:ex});
  }
  const ents=[];for(const [ent,lista] of Object.entries(ENTIDADES))for(const f of lista)ents.push([ent,normalizar(f)]);
  ents.sort((a,b)=>b[1].length-a[1].length); // frase mais longa primeiro ("hidra core" antes de "core")
  for(const [,f] of ents)for(const w of f.split(" "))vocab.add(raiz(w));
  const palavras=[...vocab];
  return {topicos,df,N:TOPICOS.length,ents,palavras};
}
const IDX=montarIndice();
// So o nome do app ("otimizador", "hidra core") = "me explica esse app".
const SO_NOME={optimizer:"opt.oque",anticheat:"ac.oque",core:"core.oque",site:"bh.oque",afiliados:"afil.oque"};
const PALAVRAS_ENT={};
for(const [ent,f] of IDX.ents)for(const w of f.split(" "))(PALAVRAS_ENT[ent]??=new Set()).add(raiz(w));
for(const ent in PALAVRAS_ENT)for(const w of ["hidr","app","aplicativ","sobre","explic","fal","inform","info"])PALAVRAS_ENT[ent].add(w);

/** Corrige palavra desconhecida para a mais parecida do vocabulario ("otimisador" -> "otimizador"). */
const corrCache=new Map();
function corrigir(r){
  if(r.length<4||IDX.palavras.includes(r))return r;
  if(corrCache.has(r))return corrCache.get(r);
  const max=r.length>=7?2:1;let melhor=r,md=max+1;
  for(const w of IDX.palavras){if(w.length<4||w[0]!==r[0])continue;const d=distancia(r,w,max);if(d<md){md=d;melhor=w;}}
  if(corrCache.size>5000)corrCache.clear();
  corrCache.set(r,melhor);return melhor;
}

const SOCIAL={
  saudacao:/^(oi+|ola|opa|eai|e ai|salve|fala|hey|hello|bom dia|boa tarde|boa noite|boa madrugada|iai)\b/,
  agradecimento:/\b(obrigad[oa]\w*|valeu|agradec\w*|tamo junto|grato|grata|ajudou muito|vlw|thanks|thank you|brigad\w*|gratidao)\b/,
  despedida:/\b(tchau\w*|xau|ate mais|ate logo|ate amanha|ate depois|falou|flw|fui|abraco\w*|vou nessa|bye|boa noite pra (voce|vc|voces)|fica com deus)\b/,
  // Conversa (dono, 2026-12-12: "aumente o banco de respostas de interacoes"): papo que nao e assunto do suporte.
  tudoBem:/\b(tudo (bem|bom|certo|tranquilo|joia|em cima|ok|beleza)|como (vai|voce (esta|vai)|esta voce|anda)|de boa\?|suave\?|blz\?|beleza\?)/,
  presenca:/\b(esta ai|estao ai|tem alguem|alguem (ai|on|online|ajuda)|esta (on|online|vivo|funcionando)|voce (esta )?funciona|responde (ai|por favor)|ninguem (vai )?responde)\b/,
  risada:/^(k{2,}\w*|(ha){2,}\w*|(he){2,}\w*|(rs)+|kaka\w*|lol|lmao|asu\w*)$/,
  desculpa:/\b(desculp\w*|foi mal|perdao|sorry|me perdoa)\b/,
  espera:/\b(pera( ai)?|espera( ai)?|aguarda|um momento|so um (minuto|segundo)|ja volto|vou ver|vou testar|deixa eu ver|vou tentar|vou conferir)\b/,
  criador:/\b(quem (te )?(criou|fez|programou|desenvolveu)|quem e (o )?seu (criador|dono|pai)|voce e (uma )?(ia|inteligencia artificial|chatgpt|robo|de verdade)|voce e inteligente)\b/,
  frustracao:/\b(aff+|afe|que saco|pqp|nao aguento mais|cansei|estressad\w*|irritad\w*|raiva|chateado|triste)\b/,
  entendi:/^(entendi|ah (esta|ok|sim|entendi)|saquei|ok|okay|blz|beleza|suave|show|fechou|tranquilo|de boa|perfeito|certo|hum+|aham|uhum|joia)$/,
  resolvido:/\b(resolv\w*|funcionou|deu certo|consegui|era isso|ajudou)\b/,
  naoResolvido:/\b(nao (resolv\w*|funcion\w*|deu certo|consegui|ajudou)|continua|ainda (nao|da|esta)|mesmo erro|nada mudou)\b/,
  humano:/\b(atendente|humano|pessoa de verdade|staff|moderador|adm|alguem da equipe|falar com (alguem|a equipe|um))\b/,
  ofensa:/\b(lixo|merda|porra|caralho|bosta|idiota|burro|inutil|fdp|vsf|krl)\b/,
  reclamacao:/\b(lixo|uma bosta|uma merda|nunca mais|desisto|desistir|vou sair|nao (jogo|volto|participo) mais|pessim\w*|horrivel|vergonha|palhacada|marmelada|roubad\w*|esculhamba\w*|decepcion\w*)\b/,
  elogio:/\b(top|brabo|perfeito|otimo|excelente|show|massa|incrivel|muito bom)\b/,
  sim:/^(sim|isso|ok|okay|beleza|claro|pode ser|quero|exato|certo)\b/,
  nao:/^(nao|nada|nenhum|so isso|era so isso)\b/,
};
// Fora do projeto: assunto comum que nao e nosso (para recusar com educacao em vez de chutar).
const FORA=/\b(receita|futebol|politica|clima|tempo amanha|piada|namorad\w*|tarefa|escola|bitcoin|cripto|filme|serie|musica|chatgpt)\b/;

function entender(texto){
  let norm=normalizar(texto);
  // Uma palavra so, quase "salve" (salvge, slave, salvee): e cumprimento com erro de digitacao.
  if(/^[a-z]{4,7}$/.test(norm)&&norm!=="salve"&&distancia(norm,"salve",1)<=1)norm="salve";
  const social={};for(const [k,re] of Object.entries(SOCIAL))social[k]=re.test(norm);
  if(social.naoResolvido)social.resolvido=false;
  let resto=" "+norm+" ";const ents=[];
  for(const [ent,f] of IDX.ents)if(resto.includes(" "+f+" ")){if(!ents.includes(ent))ents.push(ent);resto=resto.replace(" "+f+" "," ");}
  const rz=tokens(norm).map(w=>corrigir(raiz(w)));
  if(/\b(o que|que) (e|eh|sao|seria|significa)\b/.test(norm))rz.push(raiz("oque")); // "o que e X" = pedido de explicacao
  if(/\b(seu|teu) nome\b|\bquem (e|eh|seria|es) (voce|tu)\b|\b(voce|tu) (e|eh|es) (um |uma )?(bot|robo|humano|ia|pessoa)\b|\bse chama\b|\bse apresenta\b/.test(norm))
    rz.push(raiz("identidade")); // "qual seu nome", "quem e voce" = quem e o bot
  // corrigida tambem conta para entidade ("otimisador")
  for(const [ent,f] of IDX.ents)if(!f.includes(" ")&&rz.includes(raiz(f))&&!ents.includes(ent))ents.push(ent);
  const pergunta=/\?/.test(texto)||/^(como|onde|quando|qual|quais|quanto|porque|por que|pq|o que|oq|da pra|posso|pode|tem|e se|existe|preciso)\b/.test(norm);
  return {norm,rz,ents,social,pergunta,fora:FORA.test(norm),curta:rz.length<=3};
}

// -- Raciocinar --------------------------------------------------------------------------------------
function idf(w){const n=IDX.df.get(w)||0;return n?Math.log(1+IDX.N/n):0;}
function pontuar(e,ctx){
  const out=[];const entCtx=e.ents.length?null:ctx.ent; // pergunta sem produto herda o anterior
  const vies=new Set(VIES_TIPO[ctx.tipo]||[]);
  for(const t of IDX.topicos){
    let s=0,chaves=0;
    for(const w of new Set(e.rz)){
      if(t._chave.has(w)){s+=3*Math.max(.6,idf(w));chaves++;}
      else if(t._apoio.has(w))s+=1;
      else if(t._ex.has(w))s+=.8*idf(w);
    }
    if(t.ent){
      if(e.ents.includes(t.ent))s+=3;
      else if(entCtx===t.ent)s+=1.6;
      else if(["optimizer","anticheat","core"].includes(t.ent))s-=2; // assunto de um app sem o app na conversa
      else if(e.ents.length&&["optimizer","anticheat","core"].includes(t.ent)&&e.ents.some(x=>["optimizer","anticheat","core"].includes(x)))s-=4;
    }
    if(t.rel&&(t.rel.some(x=>e.ents.includes(x))||t.rel.includes(entCtx)))s+=1.6;
    if(vies.has(t.id))s+=1.2;
    if(ctx.ultimo===t.id&&!chaves)s-=1; // nao insistir no mesmo assunto sem palavra nova
    out.push({t,s,chaves});
  }
  out.sort((a,b)=>b.s-a.s);
  return out;
}

// -- Responder ---------------------------------------------------------------------------------------
function escolher(lista,ctx,chave){
  ctx.usadas??={};const usadas=ctx.usadas[chave]??=[];
  let livres=lista.map((_,i)=>i).filter(i=>!usadas.includes(i));
  if(!livres.length){usadas.length=0;livres=lista.map((_,i)=>i).filter(i=>i!==ctx.ultimaVar?.[chave]);if(!livres.length)livres=[0];}
  const i=livres[(ctx.giro=(ctx.giro||0)+1)%livres.length];
  usadas.push(i);(ctx.ultimaVar??={})[chave]=i;return lista[i];
}
function periodo(agora){
  const h=Number(new Intl.DateTimeFormat("pt-BR",{hour:"numeric",hour12:false,timeZone:"America/Bahia"}).format(agora))%24;
  return h<5?"Boa madrugada":h<12?"Bom dia":h<18?"Boa tarde":"Boa noite";
}
const FALAS={
  ola:[n=>`Ol\u00e1, ${n}!`,n=>`Oi, ${n}!`,n=>`Fala, ${n}!`,(n,p)=>`${p}, ${n}!`],
  olaSo:[n=>`Oi, ${n}! Me conta o que est\u00e1 acontecendo que eu j\u00e1 te ajudo.`,
    (n,p)=>`${p}, ${n}! Pode mandar a sua d\u00favida.`,n=>`Fala, ${n}! No que posso ajudar?`,
    n=>`Salve, ${n}! Manda a\u00ed o que voc\u00ea precisa.`,n=>`Opa, ${n}! T\u00f4 por aqui. Qual \u00e9 a d\u00favida?`,
    (n,p)=>`${p}! Pode falar, ${n}: \u00e9 sobre campeonato, guilda, site ou algum app HIDRA?`],
  tudoBem:[n=>`Tudo certo por aqui, ${n}! E com voc\u00ea? Me conta no que posso ajudar.`,n=>`Tudo tranquilo, ${n}! Qual \u00e9 a boa? Manda a d\u00favida.`,
    n=>`Por aqui tudo em ordem, ${n}! Espero que a\u00ed tamb\u00e9m. No que posso ajudar?`],
  presenca:["T\u00f4 aqui sim! Pode mandar a sua d\u00favida.","Estou online! Me conta o que precisa.","Presente! Manda a\u00ed que eu respondo na hora. Se for algo que s\u00f3 a equipe resolve, eu aviso ela."],
  risada:["\ud83d\ude04 Precisando de algo, \u00e9 s\u00f3 mandar.","Haha! Se tiver alguma d\u00favida, t\u00f4 por aqui.","\ud83d\ude02 Manda a\u00ed se precisar de algo."],
  desculpa:["Relaxa, sem problema nenhum! Pode mandar.","Tranquilo, t\u00e1 tudo certo! No que posso ajudar?","Sem stress! Manda a d\u00favida quando quiser."],
  espera:["Fica \u00e0 vontade, eu espero aqui.","Beleza, sem pressa! Quando voltar \u00e9 s\u00f3 mandar.","Tranquilo! Testa a\u00ed e me conta o resultado."],
  criador:["Sou o **HIDRA SECURITY**, um sistema autom\u00e1tico feito pelo **Studio BLACK HOLE**, do **DABURA (DEFEAT)**. Respondo com o que sei sobre a BLACK HOLE e os apps HIDRA, e chamo a equipe quando preciso.",
    "Quem me fez foi o **Studio BLACK HOLE**, do **DABURA (DEFEAT)**, dono do projeto. Sou um assistente autom\u00e1tico deste Discord: respondo o b\u00e1sico na hora e passo para a equipe o que precisa de gente."],
  frustracao:["Calma, vamos resolver isso juntos. Me conta exatamente o que aconteceu?","Entendo, \u00e9 chato mesmo. Me diz o que est\u00e1 dando errado que eu ajudo ou chamo a equipe.",
    "Respira que a gente resolve! O que aconteceu?"],
  entendi:["Boa! Qualquer outra d\u00favida, \u00e9 s\u00f3 mandar.","Fechou! T\u00f4 por aqui se precisar.","Show! Se j\u00e1 resolveu, pode clicar em **Fechar ticket**.",""],
  obrigado:["Por nada! Precisando, \u00e9 s\u00f3 chamar.","Tamo junto! Se surgir mais alguma coisa, manda aqui.","Disponha! Se j\u00e1 resolveu, pode clicar em **Fechar ticket**.",
    "Imagina! Bom jogo a\u00ed.","Eu que agrade\u00e7o! Qualquer coisa, abre outro ticket.","Valeu voc\u00ea! Precisando, t\u00f4 aqui."],
  tchau:["At\u00e9 mais! Se precisar, abra um ticket de novo.","Falou! Quando quiser fechar, \u00e9 o bot\u00e3o **Fechar ticket**.","Tchau! Bons jogos e at\u00e9 a pr\u00f3xima.",
    "Valeu pela conversa! Pode fechar o ticket quando quiser.","Fica bem! Se precisar, a gente t\u00e1 aqui."],
  resolvido:["Boa! Se n\u00e3o tiver mais nada, pode clicar em **Fechar ticket**.","Que bom que deu certo! Pode fechar o ticket quando quiser."],
  naoResolvido:["Entendi, n\u00e3o resolveu. J\u00e1 deixei para a equipe: ela continua com voc\u00ea aqui. Se puder, mande um print do que aparece agora.",
    "Certo, ent\u00e3o precisa de algu\u00e9m da equipe. Eles respondem neste t\u00f3pico; um print ajuda a ir direto ao ponto."],
  humano:["A equipe j\u00e1 foi avisada e responde aqui neste t\u00f3pico. Enquanto isso, pode adiantar o m\u00e1ximo de detalhes.",
    "Pode deixar: algu\u00e9m da equipe vai assumir aqui. J\u00e1 adianta o que aconteceu (print, conta, hor\u00e1rio) para agilizar."],
  ofensa:["Entendo a frustra\u00e7\u00e3o. Me diz exatamente o que aconteceu que eu ajudo ou chamo a equipe.","Vamos resolver isso. O que deu errado?"],
  reclamacao:["Poxa, sinto muito por isso. Me conta o que aconteceu (qual campeonato e o que deu errado) que eu j\u00e1 chamei a equipe para olhar com voc\u00ea.",
    "Entendo, e quero resolver. Me diga o campeonato e o que aconteceu; a equipe foi avisada e responde aqui."],
  elogio:["Valeu! Passo o recado para a equipe.","Opa, obrigado! Qualquer coisa, estou por aqui.","Que bom que curtiu! A equipe da BLACK HOLE agradece.","Tmj! Elogio sempre chega na equipe."],
  fora:["S\u00f3 consigo ajudar com a BLACK HOLE e os apps HIDRA (Optimizer, Anti-Cheat e CORE). Tem alguma d\u00favida sobre eles?",
    "Esse assunto foge do meu alcance: aqui eu cuido de campeonatos, guildas, site e apps HIDRA."],
  naoEntendi:["N\u00e3o entendi bem. Pode explicar com outras palavras? Ex.: qual app e o que aconteceu.","N\u00e3o peguei. Me conta de novo, com um pouco mais de detalhe?"],
  semCerteza:["N\u00e3o tenho certeza da resposta para isso, ent\u00e3o vou deixar para a equipe responder aqui.",
    "Prefiro n\u00e3o chutar: a equipe vai responder isso direitinho neste t\u00f3pico."],
  repetida:["Como falei acima: ","Refor\u00e7ando: ","Resumindo: "],
  mais:["Mais alguma d\u00favida?","Posso ajudar em mais alguma coisa?",""],
  nada:["Tranquilo! Se lembrar de algo, manda aqui. Para encerrar, use **Fechar ticket**."],
};

/**
 * Responde uma mensagem. ctx = estado do ticket (guardado pelo chamador por t\u00f3pico): {ent,ultimo,tipo,respondidos,...}.
 * Retorna {texto, topico, confianca, chamarEquipe} ou null quando o melhor \u00e9 ficar quieto.
 */
// -- Dados ao vivo do site (dono, 2026-12-12): denuncia, campeonatos em andamento, ficha de guilda/jogador ------
const DENUNCIA=/\b(denunci\w*|reportar|report|delatar|dedurar)\b/;
const DENUNCIA_CHEAT=/\b(cheat\w*|trapac\w*|roubando|roubou|bugando|abusando)\b/;
const ALGUEM=/\b(jogador\w*|guilda|time|equipe|cara|player|ele|eles|ela|esse|essa|cla|clan)\b/;
const CAMPS=/\b(campeonato|torneio)s?\b/;
const CAMPS_AGORA=/\b(andamento|abert\w*|rolando|agora|hoje|ativo\w*|atua\w*|acontecendo|quais|lista\w*|proximo\w*|vai ter|tem algum|disponive\w*|ao vivo|semana)\b/;
const CAMPS_COMO=/\b(inscrev\w*|inscricao|criar|cria|custa\w*|gratis|graca|valor|premi\w*|regra\w*|pontu\w*|ponto\w*|cancel\w*|reembols\w*|como|resultado\w*|ganhou|ganhei)\b/;
const FICHA=/\b(guilda\w*|time|equipe|tag|cla|clan|jogador\w*|player|perfil|nick\w*|lider|membros?)\b/;
function consultarDados(texto,e,dados){
  if(!dados)return null;
  const tentar=f=>{try{return f()||[];}catch(err){console.warn("[cerebro] dados:",err.message);return [];}};
  const {textoGuilda,textoJogador,textoCampeonatos,textoCampeonato}=require("./dados");
  const fichas=opt=>[...tentar(()=>dados.guildas(texto,opt)).map(textoGuilda),...tentar(()=>dados.jogadores(texto)).map(textoJogador)];
  if(DENUNCIA.test(e.norm)||(DENUNCIA_CHEAT.test(e.norm)&&ALGUEM.test(e.norm))){
    const f=fichas({maiusculas:true});
    const pedido="Para a equipe analisar, mande aqui: **prints ou vídeo**, o **campeonato/partida** e o **horário**. A denúncia fica só entre você e a equipe.";
    const achou=f.length?`\n\nEncontrei no site:\n${f.join("\n\n")}`:"\n\nSe souber, mande o **nick** ou o **nome da guilda** como aparece no site que eu localizo.";
    return {texto:`Recebi a denúncia. ${pedido}${achou}`,topico:"denuncia",chamar:true};
  }
  if(CAMPS.test(e.norm)&&CAMPS_AGORA.test(e.norm)&&!CAMPS_COMO.test(e.norm)){
    const lista=tentar(()=>dados.campeonatos());
    return {texto:textoCampeonatos(lista),topico:"dados.campeonatos"};
  }
  // Ficha: forte = citou de proposito (palavra "guilda/jogador", @, [TAG], "quem e o X", titulo de campeonato);
  // fraca = mensagem que e so um nome ("dabura") ou nome de guilda solto: so vale se nao for outro assunto.
  const explicito=FICHA.test(e.norm)||/<@!?\d{16,22}>|(?:^|\s)@[A-Za-z0-9_.]{3,20}|\[[^\]\s]{2,8}\]/.test(texto);
  const camps=tentar(()=>dados.campeonatosPorNome?.(texto)).map(textoCampeonato);
  const gs=tentar(()=>dados.guildas(texto,explicito?{}:{minNome:4})).map(textoGuilda);
  const js=tentar(()=>dados.jogadores(texto));
  const fortes=[...camps,...(explicito?gs:[]),...js.filter(j=>!j.fraco).map(textoJogador)];
  const fracas=[...(explicito?[]:gs),...js.filter(j=>j.fraco).map(textoJogador)];
  // Lideres da BLACK HOLE: diz quem sao antes da ficha.
  const lider=/\b(dabura|defeat|derrota)\b/.test(e.norm)?"O dono e criador do projeto é **DABURA (DEFEAT)**, fundador da **BLACK HOLE** e do **Studio BLACK HOLE**, que fez o site, os apps HIDRA e eu. **L4** é o vice-líder.":
    /\bl4\b/.test(e.norm)?"**L4** é o vice-líder da BLACK HOLE, junto do dono **DABURA (DEFEAT)**.":"";
  // Lider citado: so a frase fixa, sem ficha de quem tem nome parecido (evita alguem se passar pelo lider).
  if(lider)return {fichas:camps.join("\n\n"),fracas:"",lider};
  if(fortes.length||fracas.length)return {fichas:fortes.join("\n\n"),fracas:fracas.join("\n\n"),lider};
  return null;
}

const FALA_DONO="O dono e criador do projeto é **DABURA (DEFEAT)**, fundador da **BLACK HOLE** e do **Studio BLACK HOLE**, que fez o site, os apps HIDRA e eu. **L4** é o vice-líder.";
const DONO_RE=/^(o |a )?(dabura|defeat|derrota)\??$|\bquem (e|eh|seria|foi)? ?(o |a )?(dabura|defeat|derrota)\b|\b(dabura|defeat|derrota) (e|eh) quem\b|\bquem (e|eh|sao|seria) (o |a |os )?(dono|donos|criador|criadores|fundador|fundadores|chefe|ceo|presidente)\b|\b(dono|criador|fundador) (do|da|de) (projeto|black ?hole|bh|org|organizacao|site|hidra|discord|servidor)\b|\bquem (criou|fundou|fez|comanda|manda (na|no)) (a |o )?(black ?hole|bh|projeto|org|organizacao|site|hidra|discord|servidor)\b/;
function responder(texto,ctx={},{nome="",agora=new Date(),dados=null}={}){
  const e=entender(texto);
  if(!e.norm)return null;
  // Dono do projeto (dono, 2026-12-12): "quem e o dabura/defeat/derrota", "quem e o dono", "quem criou a black hole".
  if(DONO_RE.test(e.norm)&&!/\b(guilda|time|clan|cla)\b/.test(e.norm)){
    const pede=/\b(como|quero|preciso|ajuda|falar)\b/.test(e.norm)&&!/\bquem\b/.test(e.norm);
    if(!pede){ctx.ultimo="bh.dono";return {texto:FALA_DONO,topico:"bh.dono",confianca:"alta",chamarEquipe:false};}
  }
  if(/^(o )?l4x?\??$|\bquem (e|eh|seria) (o )?l4x?\b/.test(e.norm)){ctx.ultimo="bh.dono";return {texto:"**L4** é o vice-líder da BLACK HOLE, junto do dono **DABURA (DEFEAT)**.",topico:"bh.dono",confianca:"alta",chamarEquipe:false};}
  const vivo=consultarDados(texto,e,dados);
  if(vivo&&vivo.topico){
    ctx.respondidos??=[];ctx.ultimo=vivo.topico;
    return {texto:vivo.texto,topico:vivo.topico,confianca:"alta",chamarEquipe:Boolean(vivo.chamar)};
  }
  const fichas=vivo?.fichas||"";
  const conhecidas=e.rz.filter(w=>IDX.palavras.includes(w)).length;
  const nossos=e.ents.some(x=>["optimizer","anticheat","core"].includes(x));
  const algumSocial=Object.values(e.social).some(Boolean);
  if(!e.rz.length&&!algumSocial)return null; // "?", emoji, "kkk"
  const n=nome||"tudo bem";const p=periodo(agora);
  const r=pontuar(e,ctx);
  if(e.ents.length===1&&SO_NOME[e.ents[0]]&&e.rz.length&&e.rz.every(w=>PALAVRAS_ENT[e.ents[0]].has(w))){
    const i=r.findIndex(x=>x.t.id===SO_NOME[e.ents[0]]);
    if(i>0)r.unshift(...r.splice(i,1));
    r[0]={...r[0],s:Math.max(r[0].s,6),chaves:Math.max(r[0].chaves,1)};
  }
  const top=r[0],seg=r[1];
  let conf=top.s>=5.5&&top.chaves>=1?"alta":top.s>=3.6&&(top.chaves>=1||e.ents.length||ctx.ent)?"media":"baixa";
  // Uma palavra-chave so, no meio de varias palavras que o bot nao conhece: responde, mas sem "certeza" (vai pro caderno).
  if(conf==="alta"&&top.chaves===1&&e.rz.filter(w=>!IDX.palavras.includes(w)).length>=2)conf="media";
  const partes=[];let topico=null,chamar=false;
  const socialSo=conf==="baixa"&&!e.pergunta;
  // Citou campeonato/guilda/jogador que existe no site e a pergunta nao e um "como faco": responde com a ficha.
  const comoFaco=/\b(como|onde|posso|consigo|da para|preciso)\b/.test(e.norm);
  const usar=[fichas&&(conf!=="alta"||!comoFaco)?fichas:"",vivo?.fracas&&conf!=="alta"?vivo.fracas:""].filter(Boolean).join("\n\n");
  if(usar||(vivo?.lider&&!comoFaco)){
    const oi=e.social.saudacao&&!ctx.cumprimentou?escolher(FALAS.ola,ctx,"ola2")(n,p)+" ":"";
    ctx.ultimo="dados.ficha";
    const corpo=[vivo?.lider||"",usar?`${vivo?.lider?"":"Encontrei no site:\n"}${usar}`:""].filter(Boolean).join("\n\n");
    return fim({texto:`${oi}${corpo}`,topico:"dados.ficha",confianca:"alta"});
  }

  if(e.social.ofensa&&conf==="baixa"&&!e.social.reclamacao)return fim({texto:escolher(FALAS.ofensa,ctx,"ofensa")});
  if(e.social.reclamacao&&conf!=="alta"||e.social.reclamacao&&!e.pergunta){return fim({texto:escolher(FALAS.reclamacao,ctx,"recl"),chamar:true,motivo:"reclamacao"});}
  if(e.social.naoResolvido){chamar=true;return fim({texto:escolher(FALAS.naoResolvido,ctx,"nres"),chamar:true,motivo:"nao_resolvido"});}
  if(e.social.humano&&conf!=="alta"){chamar=true;return fim({texto:escolher(FALAS.humano,ctx,"hum"),chamar:true});}
  // Pergunta sobre o proprio bot e desabafo ("que saco" nao e sacar dinheiro) valem mesmo com outra palavra-chave.
  if(e.social.criador&&!fichas)return fim({texto:escolher(FALAS.criador,ctx,"criador")});
  if(e.social.frustracao&&!e.social.ofensa&&!/\b(sacar|saque|saldo|pix)\b/.test(e.norm)&&e.rz.length<=3)
    return fim({texto:escolher(FALAS.frustracao,ctx,"frustracao")});
  // Conversa: sem assunto forte do suporte, responde o papo (nao chuta resposta de outro tema).
  if(conf!=="alta"&&!fichas){
    const so=k=>escolher(FALAS[k],ctx,k);
    const oi=e.social.saudacao&&!ctx.cumprimentou?escolher(FALAS.ola,ctx,"ola2")(n,p)+" ":"";
    if(e.social.presenca)return fim({texto:oi+so("presenca")});
    if(e.social.tudoBem)return fim({texto:so("tudoBem")(n,p)});
    if(e.social.desculpa)return fim({texto:so("desculpa")});
    if(e.social.espera)return fim({texto:so("espera")});
    if(e.social.risada)return fim({texto:so("risada")});
    if(e.social.entendi&&!ctx.perguntouMais){const t=so("entendi");return t?fim({texto:t}):null;}
  }
  if(socialSo){
    if(e.social.agradecimento||e.social.resolvido&&ctx.ultimo)return fim({texto:escolher(e.social.resolvido?FALAS.resolvido:FALAS.obrigado,ctx,"obg")});
    if(e.social.despedida)return fim({texto:escolher(FALAS.tchau,ctx,"tchau")});
    if(e.social.elogio)return fim({texto:escolher(FALAS.elogio,ctx,"elogio")});
    if(e.social.saudacao)return fim({texto:escolher(FALAS.olaSo,ctx,"ola")(n,p)});
    if(e.social.nao&&ctx.perguntouMais)return fim({texto:escolher(FALAS.nada,ctx,"nada")});
    if(e.social.sim&&ctx.perguntouMais)return fim({texto:"Manda a d\u00favida que eu respondo."});
    if(e.fora)return fim({texto:escolher(FALAS.fora,ctx,"fora")});
    if(e.rz.length<=1)return null; // "?", "hm", emoji: fica quieto
  }
  if(e.fora&&!(nossos&&conf==="alta"))return fim({texto:escolher(FALAS.fora,ctx,"fora")});
  if(!conhecidas&&!e.ents.length&&!algumSocial)return fim({texto:escolher(FALAS.naoEntendi,ctx,"ne"),motivo:"nao_entendi"});

  if(e.social.saudacao&&!ctx.cumprimentou)partes.push(escolher(FALAS.ola,ctx,"ola2")(n,p));
  if(e.social.tudoBem)partes.push("Tudo certo por aqui!");
  if(conf==="baixa"){
    partes.push(escolher(FALAS.semCerteza,ctx,"sc"));chamar=true;
    const sug=r.filter(x=>x.s>=2&&x.chaves>=1).slice(0,2).map(x=>`\u2022 ${x.t.titulo}`);
    if(sug.length)partes.push(`Se for sobre um destes, me diga:\n${sug.join("\n")}`);
    return fim({texto:partes.join(" "),chamar,motivo:"sem_certeza"});
  }
  topico=top.t;
  ctx.respondidos??=[];
  if(ctx.respondidos.includes(topico.id))partes.push(escolher(FALAS.repetida,ctx,"rep")+topico.curta);
  else partes.push(escolher(topico.resp,ctx,"t:"+topico.id));
  // empate tecnico entre dois assuntos: responde o melhor e oferece o outro
  if(conf==="media"&&seg&&seg.s>=top.s*.85&&seg.t.id!==topico.id&&seg.chaves>=1)partes.push(`\n_Se a d\u00favida era sobre **${seg.t.titulo}**, me avise._`);
  if(topico.humano)chamar=true;
  if(fichas)partes.push(`\n\n${fichas}`);
  const mais=escolher(FALAS.mais,ctx,"mais");if(mais&&!topico.humano)partes.push(`\n${mais}`);
  ctx.perguntouMais=Boolean(mais&&!topico.humano);
  if(!ctx.respondidos.includes(topico.id))ctx.respondidos.push(topico.id);
  ctx.ultimo=topico.id;if(topico.ent)ctx.ent=topico.ent;
  return fim({texto:partes.join(" ").replace(/ \n/g,"\n"),topico:topico.id,confianca:conf,chamar});

  function fim(o){
    if(e.ents.length)ctx.ent=e.ents[0];
    if(e.social.saudacao)ctx.cumprimentou=true;
    if(!("topico" in o))ctx.perguntouMais=false;
    return {texto:o.texto,topico:o.topico||null,confianca:o.confianca||"social",chamarEquipe:Boolean(o.chamar),motivo:o.motivo||""};
  }
}

/**
 * Varias mensagens seguidas (cada linha uma pergunta): responde cada assunto, no maximo 4, com um "oi" so no comeco
 * e o "mais alguma duvida?" so no fim. Linha sem assunto (oi, ola) nao gera resposta propria se outra linha tiver.
 */
function responderLote(texto,ctx={},opt={}){
  const linhas=String(texto||"").split(/\n+/).map(x=>x.trim()).filter(Boolean);
  if(linhas.length<2)return responder(texto,ctx,opt);
  const comAssunto=linhas.filter(l=>{const e=entender(l);return !(e.rz.length===0||(Object.values(e.social).some(Boolean)&&!e.ents.length&&pontuar(e,ctx)[0].chaves===0));});
  if(!comAssunto.length){ // so cumprimentos/palavras soltas ("SALVGE / SALVE / LENDA"): responde pelo cumprimento
    const oi=linhas.find(l=>SOCIAL.saudacao.test(entender(l).norm));
    // outra linha pede algo (atendente, reclamacao, obrigado...): responde o conjunto, nao so o "oi"
    const pede=linhas.some(l=>l!==oi&&Object.entries(entender(l).social).some(([k,v])=>v&&!["saudacao","sim","nao"].includes(k)));
    return responder(oi&&!pede?oi:linhas.join(" "),ctx,opt);
  }
  const saudou=linhas.some(l=>SOCIAL.saudacao.test(normalizar(l)))&&!ctx.cumprimentou;
  const rs=[];
  for(const l of comAssunto){const r=responder(l,ctx,opt);if(r&&!rs.some(x=>x.topico&&x.topico===r.topico))rs.push(r);if(rs.length>=4)break;}
  // So cumprimento + palavras soltas sem assunto ("SALVGE / SALVE / LENDA"): responde o cumprimento em vez de ficar calado.
  if(!rs.length){const oi=linhas.find(l=>SOCIAL.saudacao.test(entender(l).norm));return oi?responder(oi,ctx,opt):null;}
  const FIM=/\n?(Mais alguma d\u00favida\?|Posso ajudar em mais alguma coisa\?)\s*$/;
  const partes=rs.map((r,i)=>i<rs.length-1?r.texto.replace(FIM,"").trim():r.texto);
  if(saudou){const n=opt.nome||"";partes[0]=(n?`Ol\u00e1, ${n}! `:"Ol\u00e1! ")+partes[0];ctx.cumprimentou=true;}
  return {texto:partes.join("\n\n"),topico:rs.map(r=>r.topico).filter(Boolean).join(",")||null,
    confianca:rs[0].confianca,chamarEquipe:rs.some(r=>r.chamarEquipe),motivo:(rs.find(r=>r.motivo)||{}).motivo||""};
}

module.exports={responder,responderLote,entender,_test:{normalizar,raiz,corrigir,distancia,pontuar,IDX,SITE}};
