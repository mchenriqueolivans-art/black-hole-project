"use strict";
// Cerebro do suporte (dono, 2026-12-12): entende, raciocina e responde so sobre a BLACK HOLE, dentro dos tickets.
const test=require("node:test");
const assert=require("node:assert/strict");
const {responder,responderLote}=require("../src/bot/cerebro");
const {aoMensagem,_test:{naCategoria}}=require("../src/bot/atendimento");

const topico=(msg,ctx={})=>responder(msg,ctx,{nome:"Ana"})?.topico??null;

test("entende perguntas reais, com gíria e erro de digitação",()=>{
  const casos={
    "como funciona o otimisador?":"opt.oque","o que é o hidra ac":"ac.oque","oq é o hidra core":"core.oque",
    "aumenta fps?":"opt.fps","onde eu baixo o otimizadr":"opt.baixar","como baixo o antcheater":"ac.instalar",
    "otimizador da ban no valorant?":"opt.jogo","funciona no windows 7?":"opt.requisitos",
    "posso usar o otimizador antes do campeonato?":"opt.campeonato","o hidra espiona meu pc?":"ac.privacidade",
    "fui banido injustamente":"ac.ban","o antcheat pega dma?":"ac.detecta","quando sai o hidra core":"core.baixar",
    "como inscrevo meu time no camp":"camp.inscrever","posso ter 2 guildas":"guilda.trocar","como faço pra cria uma guilda":"guilda.criar",
    "o camp é de graça?":"camp.custo","qual o link do site":"site.link","paguei o pix e nao liberou":"loja.pagamento",
    "sou streamer quero parceria":"parceria","qual seu nome?":"bot.quem","quem é vc":"bot.quem","vc é um bot?":"bot.quem",
    "como mudo meu nome":"conta.editar","como faço parte da equipe?":"bh.staff","tenho que ser maior de idade?":"regras.idade","qual seu site":"site.link","aparece windows protegeu o computador":"smartscreen","como fecho o ticket":"ticket.fechar",
  };
  for(const [m,esperado] of Object.entries(casos))assert.equal(topico(m),esperado,m);
});

test("reclamacao chama a equipe em vez de responder assunto errado",()=>{
  for(const m of ["essa org é um lixo","nunca mais jogo esses campeonatos"]){
    const r=responder(m,{},{nome:"Ana"});
    assert.equal(r.topico,null,m);assert.ok(r.chamarEquipe,m);
  }
});

test("lembra o assunto: pergunta curta herda o produto anterior",()=>{
  const ctx={};
  assert.equal(topico("como funciona o otimizador?",ctx),"opt.oque");
  assert.equal(topico("e no notebook roda?",ctx),"opt.requisitos");
  assert.equal(topico("quanto custa?",ctx),"loja.preco");
});

test("o motivo do ticket ajuda a entender frase curta",()=>{
  assert.equal(topico("quero meu dinheiro de volta",{tipo:"reembolso"}),"opt.reembolso");
});

test("não repete: mesma pergunta vira resposta curta e as variações giram",()=>{
  const ctx={};
  const a=responder("aumenta fps?",ctx).texto,b=responder("aumenta fps?",ctx).texto;
  assert.notEqual(a,b);
  assert.ok(b.length<a.length);
  const ola=new Set(["oi","olá","eai"].map(m=>responder(m,{}).texto));
  assert.ok(ola.size>=1);
  const ctx2={};const obg=[responder("valeu",ctx2).texto,responder("obrigado",ctx2).texto,responder("vlw",ctx2).texto];
  assert.equal(new Set(obg).size,3,"agradecimentos sem repetir");
});

test("social: cumprimenta pelo nome, agradece, despede, chama humano quando pedem",()=>{
  assert.match(responder("oi",{},{nome:"Ana"}).texto,/Ana/);
  assert.equal(responder("valeu",{}).topico,null);
  const h=responder("quero falar com um atendente",{});
  assert.equal(h.chamarEquipe,true);
  assert.equal(responder("nao resolveu",{ultimo:"bug.erro"}).chamarEquipe,true);
});

test("cirúrgico: fora do projeto recusa, sem sentido pede para explicar, só '?' fica quieto",()=>{
  assert.match(responder("qual o melhor time de futebol",{}).texto,/BLACK HOLE|apps HIDRA/);
  assert.match(responder("asdkjh qwe",{}).texto,/Não (entendi|peguei)/);
  assert.equal(responder("?",{}),null);
  const sc=responder("vcs aceitam boleto parcelado no cartão da loja física",{});
  assert.ok(sc.chamarEquipe||sc.topico,"sem certeza vai para a equipe ou responde algo do projeto");
});

test("nunca inventa: respostas só citam o site oficial",()=>{
  const {TOPICOS}=require("../src/bot/cerebro/conhecimento");
  for(const t of TOPICOS)for(const r of [...t.resp,t.curta]){
    for(const url of r.match(/https?:\/\/\S+/g)||[])assert.match(url,/^https:\/\/blackholecup\.com\.br/,t.id);
    // limites de saque/deposito (cart.*) sao regra, nao preco
    if(!t.id.startsWith("cart."))assert.doesNotMatch(r,/R\$\s?\d/,"sem preço fixo: "+t.id);
    assert.doesNotMatch(r,/hermes/i,"nas respostas o nome é só HIDRA: "+t.id);
  }
});

// ---- ligação com o Discord
const CFG={supportGuildId:"1577436376826253576",ticketCategory:"1577447545414881501",ticketPanelChannel:"1577447738487083138",ticketStaffRole:"1581181497107419226"};
let seq=0;
function fakeMsg({texto,staff=false,thread=true,guild=CFG.supportGuildId,categoria=CFG.ticketCategory,canal}={}){
  const sent=[];
  const channel=thread?{id:canal||"t"+(++seq),isThread:()=>true,parent:{parentId:categoria},sendTyping:async()=>{}}
    :{id:canal||"c"+(++seq),isThread:()=>false,parentId:categoria,sendTyping:async()=>{}};
  return {sent,guild:{},guildId:guild,author:{id:"u"+seq,bot:false,username:"ana"},channel,content:texto,
    member:{displayName:"Ana",roles:{cache:{has:r=>staff&&r===CFG.ticketStaffRole}},permissions:{has:()=>false}},
    mentions:{users:{has:()=>false}},client:{user:{id:"bot"}},reply:async o=>{sent.push(o);}};
}
const store={row:()=>({value:JSON.stringify({uid:"1",tipo:"duvidas",open:true})})};

test("só fala dentro da categoria de atendimento",()=>{
  assert.equal(naCategoria({isThread:()=>true,parent:{parentId:CFG.ticketCategory}},CFG),true);
  assert.equal(naCategoria({isThread:()=>true,parent:{parentId:"999"}},CFG),false);
  assert.equal(naCategoria({id:CFG.ticketPanelChannel,isThread:()=>false,parentId:CFG.ticketCategory},CFG),false);
  assert.equal(naCategoria({id:"x",isThread:()=>false,parentId:"999"},CFG),false);
});

test("responde o membro no ticket e ignora outro servidor / outra categoria",async()=>{
  const m=fakeMsg({texto:"como baixo o anticheat"});
  assert.equal(await aoMensagem(m,CFG,store,{espera:1}),true);
  assert.match(m.sent[0].content,/blackholecup\.com\.br\/hidra/);
  assert.deepEqual(m.sent[0].allowedMentions.parse,[]);
  const fora=fakeMsg({texto:"como baixo o anticheat",guild:"123"});
  assert.equal(await aoMensagem(fora,CFG,store,{espera:1}),false);
  const outra=fakeMsg({texto:"como baixo o anticheat",categoria:"999"});
  assert.equal(await aoMensagem(outra,CFG,store,{espera:1}),false);
});

test("quando a equipe fala, o bot fica quieto naquele ticket",async()=>{
  const canal="staff-"+(++seq);
  await aoMensagem(fakeMsg({texto:"oi, já vou ver",staff:true,canal}),CFG,store,{espera:1});
  const m=fakeMsg({texto:"como baixo o anticheat",canal});
  assert.equal(await aoMensagem(m,CFG,store,{espera:1}),false);
  assert.equal(m.sent.length,0);
});

test("quem abriu o ticket \u00e9 cliente mesmo sendo ADM; outro ADM no ticket cala o bot",async()=>{
  const canal="dono-"+(++seq);
  const st={row:()=>({value:JSON.stringify({uid:"dono1",tipo:"suporte",open:true})})};
  const m=fakeMsg({texto:"otimizador",staff:true,canal});m.author.id="dono1";
  assert.equal(await aoMensagem(m,CFG,st,{espera:1}),true);
  assert.match(m.sent[0].content,/HIDRA Optimizer|otimizador/);
  const adm=fakeMsg({texto:"deixa comigo",staff:true,canal});adm.author.id="outro";
  await aoMensagem(adm,CFG,st,{espera:1});
  const m2=fakeMsg({texto:"hidra core",staff:true,canal});m2.author.id="dono1";
  assert.equal(await aoMensagem(m2,CFG,st,{espera:1}),false);
});

test("s\u00f3 o nome do app = explica o app",()=>{
  assert.equal(topico("otimizador"),"opt.oque");
  assert.equal(topico("ant cheater"),"ac.oque");
  assert.equal(topico("hidra core"),"core.oque");
});

test("mensagens seguidas viram 1 resposta; equipe é marcada só 1 vez",async()=>{
  const canal="junta-"+(++seq);
  const a=fakeMsg({texto:"oi",canal}),b=fakeMsg({texto:"quero falar com um atendente",canal});
  const [ra,rb]=await Promise.all([aoMensagem(a,CFG,store,{espera:30}),aoMensagem(b,CFG,store,{espera:30})]);
  assert.equal(ra,false);assert.equal(rb,true);
  assert.equal(a.sent.length+b.sent.length,1);
  assert.deepEqual(b.sent[0].allowedMentions.roles,[CFG.ticketStaffRole]);
  const c=fakeMsg({texto:"cadê o atendente? quero falar com humano",canal});
  await aoMensagem(c,CFG,store,{espera:1});
  assert.deepEqual(c.sent[0].allowedMentions.roles,[],"não marca a equipe de novo");
});

test("v\u00e1rias perguntas seguidas: responde cada uma, sem repetir o fecho",()=>{
  const {responderLote}=require("../src/bot/cerebro");
  const r=responderLote("oque e a black hole\notimizador\nant cheater\nhidra core",{},{nome:"Ana"});
  assert.equal(r.topico,"bh.oque,opt.oque,ac.oque,core.oque");
  assert.ok((r.texto.match(/Mais alguma d\u00favida\?|Posso ajudar em mais alguma coisa\?/g)||[]).length<=1);
  assert.match(responderLote("ola\nboa noite",{},{nome:"Ana"}).texto,/Ana/);
});

test("cupom e l\u00edderes",()=>{
  for(const m of ["tem cupom de desconto?","me da um desconto ai","tem cupom?"]){
    const r=responder(m,{});assert.equal(r.topico,"loja.cupom",m);assert.match(r.texto,/MENDINGODOSUPORTE2027/);
  }
  const l=responder("quem sao os lideres",{});
  assert.equal(l.topico,"bh.lideres");assert.match(l.texto,/DABURA/);assert.match(l.texto,/L4/);
});

test("d\u00favidas do site: guilda, campeonato, saque, dep\u00f3sito, perfil",()=>{
  const casos={"como criar guilda":"guilda.criar","como me inscrever no campeonato":"camp.inscrever","campeonato":"camp.onde",
    "como sacar meu dinheiro":"cart.sacar","como depositar":"cart.depositar","onde vejo meu saldo":"cart.saldo",
    "meu saque nao caiu":"cart.atraso","como cancelo a inscri\u00e7\u00e3o":"camp.cancelar","como funciona a pontua\u00e7\u00e3o":"camp.pontos",
    "como convido meu amigo pra guilda":"guilda.convite","como passo a lideran\u00e7a":"guilda.lider","como apago minha guilda":"guilda.excluir",
    "como ganho xp":"conta.missoes","como coloco moldura":"conta.aparencia","como mudo meu nick":"conta.editar"};
  for(const [m,esperado] of Object.entries(casos))assert.equal(topico(m),esperado,m);
  assert.match(responder("como depositar",{}).texto,/Carteira[\s\S]*Depositar[\s\S]*R\$ 5 a R\$ 1\.000/,"dep\u00f3sito aberto: caminho e limites");
  assert.doesNotMatch(responder("o que \u00e9 o hermes",{}).texto,/hermes/i);
});

test("cumprimento sozinho, mesmo depois do primeiro oi, nunca cai na busca (salve nao vira saldo)",()=>{
  const ctx={};
  assert.equal(responder("OI",ctx,{nome:"L4x"}).topico,null);
  for(const m of ["SALVE","salve mano","eai","opa bro"]){
    const r=responder(m,ctx,{nome:"L4x"});
    assert.equal(r.topico,null,m);
    assert.doesNotMatch(r.texto,/carteira|saldo/i,m);
  }
  assert.equal(responder("saldo",{}).topico,"cart.saldo");
  assert.equal(responder("carteira",{}).topico,"cart.saldo");
  assert.equal(responder("salve, quanto tenho de saldo?",{}).topico,"cart.saldo");
});

test("cumprimento com erro e varias mensagens seguidas: responde o cumprimento, nao fica calado",()=>{
  const ctx={};
  responder("SALVE",ctx,{nome:"L4x"});responder("OI",ctx,{nome:"L4x"});
  const r=responderLote("SALVGE\nSALVE\nLENDA",ctx,{nome:"L4x"});
  assert.ok(r&&r.texto,"ficou calado");
  assert.equal(r.topico,null);
  assert.equal(responder("salvge",{},{nome:"Ana"}).topico,null);
  assert.equal(responder("sala do campeonato",{}).topico===null,false); // "sala" nao vira cumprimento
});

test("conversa: papo comum tem resposta propria e nao vira outro assunto",()=>{
  const casos={"tudo bem?":/tudo/i,"ta ai?":/aqui|online|presente/i,"kkkkk":/dúvida|precisar/i,"foi mal":/problema|tranquilo|stress/i,
    "pera ai vou testar":/espero|pressa|testa/i,"quem te criou?":/Studio BLACK HOLE/,"vc é uma ia?":/Studio BLACK HOLE/,
    "aff que saco":/resolver|chato|aconteceu/i,"valeu mano":/./,"tchau":/./};
  for(const [m,re] of Object.entries(casos)){const r=responder(m,{},{nome:"Ana"});assert.equal(r.topico,null,m);assert.match(r.texto,re,m);}
  assert.equal(responder("que saco, como faço pra sacar?",{}).topico,"cart.sacar");
  assert.equal(responder("como crio uma guilda",{}).topico,"guilda.criar");
  const r=responder("oi tudo bem? como baixo o hidra ac",{},{nome:"Ana"});
  assert.equal(r.topico,"ac.instalar");assert.match(r.texto,/Tudo certo por aqui/);
  const ctx={};const vistas=new Set();for(let i=0;i<3;i++)vistas.add(responder("tudo bem?",ctx,{nome:"Ana"}).texto);
  assert.ok(vistas.size>=2,"varia a resposta");
});

test("dono do projeto: dabura, defeat, derrota, dono, criador",()=>{
  for(const m of ["quem é o dabura","quem é defeat","quem e o derrota","dabura","quem é o dono do projeto","quem é o dono da black hole","quem criou a black hole"]){
    const r=responder(m,{},{nome:"Ana"});assert.equal(r.topico,"bh.dono",m);assert.match(r.texto,/dono e criador do projeto.*DABURA \(DEFEAT\)/,m);
  }
  assert.match(responder("quem é o l4",{}).texto,/vice-l\u00edder/);
  assert.match(responder("quem te criou?",{}).texto,/Studio BLACK HOLE.*DABURA/);
  assert.notEqual(responder("perdi de derrota no campeonato",{}).topico,"bh.dono");
});
