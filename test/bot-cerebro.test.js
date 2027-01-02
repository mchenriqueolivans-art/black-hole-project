"use strict";
// Cerebro do suporte (dono, 2026-12-12): entende, raciocina e responde so sobre a BLACK HOLE, dentro dos tickets.
const test=require("node:test");
const assert=require("node:assert/strict");
// Os valores que o bot fala são conferidos com os do site; por isso um banco de teste, nunca o de verdade.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-cerebro-"));
process.env.DB_PATH=path.join(temp,"t.sqlite");
test.after(()=>{require("../src/store").db.close();fs.rmSync(temp,{recursive:true,force:true});});
const {responder,responderLote}=require("../src/bot/cerebro");
const {aoMensagem,_test:{naCategoria}}=require("../src/bot/atendimento");

const topico=(msg,ctx={})=>responder(msg,ctx,{nome:"Ana"})?.topico??null;

test("entende perguntas reais, com gíria e erro de digitação",()=>{
  const casos={
    "o que é o otimisador?":"opt.oque","o que é o hidra ac":"ac.oque","oq é o hidra core":"core.oque",
    "aumenta fps?":"opt.fps","onde eu baixo o otimizadr":"opt.baixar","como baixo o antcheater":"ac.instalar",
    "otimizador da ban no valorant?":"opt.jogo","funciona no windows 7?":"opt.requisitos",
    "posso usar o otimizador antes do campeonato?":"opt.campeonato","o hidra espiona meu pc?":"ac.privacidade",
    "fui banido injustamente":"ac.ban","o antcheat pega dma?":"ac.detecta","quando sai o hidra core":"core.baixar",
    "como inscrevo meu time no camp":"camp.inscrever","posso ter 2 guildas":"guilda.trocar","como faço pra cria uma guilda":"guilda.criar",
    "o camp é de graça?":"camp.custo","qual o link do site":"site.link","paguei o pix e nao liberou":"loja.pagamento",
    "sou streamer quero parceria":"parceria","qual seu nome?":"bot.quem","quem é vc":"bot.quem","vc é um bot?":"bot.quem",
    "como mudo meu nome":"conta.editar","como faço parte da equipe?":"bh.staff","tenho que ser maior de idade?":"regras.idade","aparece windows protegeu o computador":"smartscreen","como fecho o ticket":"ticket.fechar",
  };
  for(const [m,esperado] of Object.entries(casos))assert.equal(topico(m),esperado,m);
});

// Perguntas básicas do dono (12 Dez 2026): o bot precisa responder o assunto, não devolver "é uma destas?" nem só o "tudo bem".
test("pergunta direta e comum recebe a resposta, não outra pergunta",async t=>{
  for(const [m,esperado] of Object.entries({"como funciona o otimisador?":"opt.oque","como funciona o otimizador?":"opt.oque",
    "qual seu site":"site.link","qual é o seu site?":"site.link","como baixo o hidra ac":"ac.instalar","onde instalo o hidra ac no pc":"ac.instalar",
    "como funciona o otimizador no valorant":"opt.oque","como funciona o otimizador no notebook":"opt.requisitos"}))await t.test(m,()=>assert.equal(topico(m),esperado));
  await t.test("oi tudo bem? como baixo o hidra ac",()=>{
    const r=responder("oi tudo bem? como baixo o hidra ac",{},{nome:"Ana"});
    assert.equal(r.topico,"ac.instalar");assert.match(r.texto,/Tudo certo por aqui/);
  });
});

test("reclamacao chama a equipe em vez de responder assunto errado",()=>{
  for(const m of ["essa org é um lixo","nunca mais jogo esses campeonatos"]){
    const r=responder(m,{},{nome:"Ana"});
    assert.equal(r.topico,null,m);assert.ok(r.chamarEquipe,m);
  }
});

test("lembra o assunto: pergunta curta herda o produto anterior",()=>{
  const ctx={};
  assert.equal(topico("o que é o otimizador?",ctx),"opt.oque");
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
  const ne=responder("asdkjh qwe",{});
  assert.equal(ne.motivo,"nao_entendi");assert.equal(ne.topico,null);
  assert.match(ne.texto,/Não peguei essa|Me perdi aqui|Quero te ajudar direito/);
  assert.equal(responder("?",{}),null);
  const sc=responder("vcs aceitam boleto parcelado no cartão da loja física",{});
  assert.ok(sc.chamarEquipe||sc.topico,"sem certeza vai para a equipe ou responde algo do projeto");
});

/** Valores em centavos citados num texto: "R$ 2, 5 ou 10" = 200, 500, 1000. */
const valores=txt=>[...txt.matchAll(/R\$\s?(\d[\d.]*(?:,\d{2})?(?:(?:, | ou )\d[\d.]*(?:,\d{2})?)*)/g)]
  .flatMap(m=>m[1].split(/, | ou /)).map(v=>Math.round(Number(v.replace(/\./g,"").replace(",","."))*100));
test("nunca inventa: respostas só citam o site oficial e valor só o que o site cobra",()=>{
  // Preço de produto continua proibido. Estes são regras do site: o valor falado tem de ser o do código.
  const pv=require("../src/partida-valendo"),aluguel=require("../src/guild-loans");
  const regras={
    "valendo.valor":pv.VALORES_FILA,"valendo.salacriar":[pv.MIN_CENTS,pv.MAX_CENTS],
    "missoes.elite":[require("../src/missions").ELITE_PRECO],"guilda.alugar":[aluguel.MIN_RENT_CENTS,aluguel.MAX_RENT_CENTS],
    "camp.criar":[require("../src/licensing").product(require("../src/criar-campeonato").SLUG).price_cents],
  };
  assert.deepEqual(valores("**R$ 2, 5 ou 50**, R$ 24,90 e R$ 1.000."),[200,500,5000,2490,100000]);
  const {TOPICOS}=require("../src/bot/cerebro/conhecimento");
  for(const t of TOPICOS)for(const r of [...t.resp,t.curta]){
    for(const url of r.match(/https?:\/\/\S+/g)||[])assert.match(url,/^https:\/\/blackholecup\.com\.br/,t.id);
    // limites de saque/deposito (cart.*) sao regra, nao preco
    if(regras[t.id])for(const v of valores(r))assert.ok(regras[t.id].includes(v),`${t.id} fala ${v} centavos, que não é regra do site`);
    // afil.convite tem o próprio teste, logo abaixo
    else if(!t.id.startsWith("cart.")&&t.id!=="afil.convite")assert.doesNotMatch(r,/R\$\s?\d/,"sem preço fixo: "+t.id);
    assert.doesNotMatch(r,/hermes/i,"nas respostas o nome é só HIDRA: "+t.id);
  }
});

test("bônus de convite: o bot só promete o que o site paga (src/convite.js)",()=>{
  const {TOPICOS}=require("../src/bot/cerebro/conhecimento"),{ELOS}=require("../src/convite");
  const pagos=ELOS.flatMap(e=>[e.voce,e.ele]),t=TOPICOS.find(x=>x.id==="afil.convite");
  for(const r of [...t.resp,t.curta])for(const v of valores(r))assert.ok(pagos.includes(v),`o bot fala em R$ ${v/100}: ${r}`);
  // cada elo com o nome de hoje (src/rank.js) e o valor certo: o nome já mudou uma vez
  for(const e of ELOS)assert.ok(t.resp[0].includes(`**${e.name}** R$ ${e.voce/100}`),e.name);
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
  assert.match(m.sent[0].content,/https:\/\/blackholecup\.com\.br\/launcher/,"o Anti-Cheat vem pelo launcher");
  assert.deepEqual(m.sent[0].allowedMentions.parse,[]);
  const fora=fakeMsg({texto:"como baixo o anticheat",guild:"123"});
  assert.equal(await aoMensagem(fora,CFG,store,{espera:1}),false);
  // Fora da categoria o bot nem lê, a não ser que o tópico seja um ticket registrado (o painel pode mudar de canal).
  const semTicket={row:()=>undefined};
  for(const thread of [true,false]){
    const outra=fakeMsg({texto:"como baixo o anticheat",categoria:"999",thread});
    assert.equal(await aoMensagem(outra,CFG,semTicket,{espera:1}),false);assert.equal(outra.sent.length,0);
  }
  const mudou=fakeMsg({texto:"como baixo o anticheat",categoria:"999"});
  assert.equal(await aoMensagem(mudou,CFG,store,{espera:1}),true,"ticket registrado vale em qualquer canal");
  const canalSolto=fakeMsg({texto:"como baixo o anticheat",categoria:"999",thread:false});
  assert.equal(await aoMensagem(canalSolto,CFG,store,{espera:1}),false,"canal comum fora da categoria, nunca");
});

// Dono, 30 Dez 2026: no ticket o bot só para quando a equipe clica em "Resolver situação" (um "olá" da equipe não cala mais).
const storeTicket=(uid,extra={})=>{const d={uid,tipo:"suporte",open:true,botao:true,...extra};return {d,row:()=>({value:JSON.stringify(d)})};};
const rapido={espera:1,pausa:()=>0};
test("ticket: a equipe falar não cala o bot; \"Resolver situação\" cala para todos e \"Ligar o bot\" traz de volta",async()=>{
  const canal="staff-"+(++seq),st=storeTicket("1");
  const diz=async(texto,staff=false)=>{const m=fakeMsg({texto,staff,canal});return [await aoMensagem(m,CFG,st,rapido),m.sent.length];};
  assert.deepEqual(await diz("deixa comigo, já vou ver",true),[false,0],"conversa da equipe com o jogador: o bot não se mete");
  assert.deepEqual(await diz("como baixo o anticheat"),[true,1]);
  st.d.resolvendo="999";
  assert.deepEqual(await diz("como baixo o anticheat"),[false,0],"a equipe assumiu: quieto com o jogador");
  assert.deepEqual(await diz("como baixo o anticheat",true),[false,0],"e com a equipe");
  st.d.resolvendo="";
  assert.deepEqual(await diz("onde baixo o otimizador"),[true,1]);
});

test("clicaram em Resolver situação enquanto o bot digitava: a resposta não sai",async()=>{
  const st=storeTicket("1"),m=fakeMsg({texto:"como baixo o anticheat",canal:"digita-"+(++seq)});
  assert.equal(await aoMensagem(m,CFG,st,{espera:1,pausa:()=>{st.d.resolvendo="999";return 1;}}),false);
  assert.equal(m.sent.length,0);
});

test("canal comum da categoria (sem ticket): mensagem da equipe cala o bot por 20 min",async()=>{
  const canal="comum-"+(++seq),semTicket={row:()=>undefined};let agora=1e12;
  const diz=async(texto,staff=false)=>{const m=fakeMsg({texto,staff,canal,thread:false});return [await aoMensagem(m,CFG,semTicket,{...rapido,agora:()=>agora}),m.sent.length];};
  assert.deepEqual(await diz("oi, já vou ver",true),[false,0]);
  assert.deepEqual(await diz("como baixo o anticheat"),[false,0]);
  agora+=19*60_000;assert.deepEqual(await diz("como baixo o anticheat"),[false,0]);
  agora+=2*60_000;assert.deepEqual(await diz("como baixo o anticheat"),[true,1]);
});

test("quem abriu o ticket \u00e9 cliente mesmo sendo ADM; com outro ADM no ticket, só \"Resolver situação\" cala o bot",async()=>{
  const canal="dono-"+(++seq);
  const st=storeTicket("dono1");
  const m=fakeMsg({texto:"otimizador",staff:true,canal});m.author.id="dono1";
  assert.equal(await aoMensagem(m,CFG,st,{espera:1}),true);
  assert.match(m.sent[0].content,/HIDRA Optimizer|otimizador/);
  const adm=fakeMsg({texto:"deixa comigo",staff:true,canal});adm.author.id="outro";
  assert.equal(await aoMensagem(adm,CFG,st,{espera:1}),false);assert.equal(adm.sent.length,0);
  const m2=fakeMsg({texto:"hidra core",staff:true,canal});m2.author.id="dono1";
  assert.equal(await aoMensagem(m2,CFG,st,{espera:1}),true,"o cliente continua sendo atendido");
  st.d.resolvendo="outro";
  const m3=fakeMsg({texto:"hidra core",staff:true,canal});m3.author.id="dono1";
  assert.equal(await aoMensagem(m3,CFG,st,{espera:1}),false);assert.equal(m3.sent.length,0);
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
  const r=responder("oi tudo bem? como baixo o anticheat",{},{nome:"Ana"});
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
