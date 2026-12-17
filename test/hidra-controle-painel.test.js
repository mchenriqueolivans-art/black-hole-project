"use strict";
// Hidra Controle (dono, 16 Dez 2026): campeonato próprio do responsável (sem os do site), código por jogador
// gerado na hora (uso único) que libera o download e conecta o app, telas e banimento só do campeonato.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-hctl-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
const P=require("../src/hidra-painel");
const view=require("../web/components/hidra-painel");

const DONO="960000000000000001",OUTRO="960000000000000002",STAFF="960000000000000003";
const J1="960000000000000011",J2="960000000000000012";
for(const [id,n] of [[DONO,"Dono"],[OUTRO,"Outro"],[STAFF,"Staff"],[J1,"Jogador <b>Um</b>"],[J2,"Jogador <b>Dois</b>"]])
  community.syncDiscordProfile({id,username:"u"+id.slice(-3),global_name:n});
P._teste.cargo(async id=>id===STAFF);
const sql=t=>new Date(t).toISOString().slice(0,19).replace("T"," ");
const pagar=(id,slug,quando)=>{
  const p=store.row("SELECT id,price_cents FROM products WHERE slug=?",slug);
  store.run("INSERT INTO orders(product_id,discord_id,status,price_cents,paid_at) VALUES(?,?,'paid',?,?)",p.id,id,p.price_cents,quando);
};
// O app conecta com o mesmo código: confere que virou o código de pareamento da conta do jogador.
const pareia=(code,id)=>Boolean(store.row("SELECT 1 x FROM hidra_pair_codes WHERE code_hash=? AND discord_id=? AND used_at IS NULL",
  require("node:crypto").createHash("sha256").update("code:"+code.replace("-","")).digest("hex"),id));

test("planos: semanal R$ 34,10 e vitalício; acesso por assinatura, vitalício ou cargo",async()=>{
  assert.equal(store.row("SELECT price_cents FROM products WHERE slug=?",P.SLUG).price_cents,3410);
  assert.ok(store.row("SELECT 1 x FROM products WHERE slug=?",P.SLUG_VIDA));
  assert.equal((await P.acesso(DONO)).ok,false);
  pagar(DONO,P.SLUG,sql(Date.now()-5*86400000));
  const a=await P.acesso(DONO);
  assert.ok(a.ok&&a.ate>Date.now()+86400000&&a.ate<Date.now()+3*86400000,"7 dias a partir do pagamento");
  pagar(OUTRO,P.SLUG_VIDA,sql(Date.now()));
  assert.ok((await P.acesso(OUTRO)).ate>Date.parse("2900-01-01"));
  assert.equal((await P.acesso(STAFF)).staff,true);
});

test("criar campeonato e gerar código; o código é de uso único e liga o jogador ao campeonato",async()=>{
  assert.throws(()=>P.criarSala(DONO,"ab"),/nome/);
  const sala=P.criarSala(DONO,"Copa do Dono");
  assert.equal(P.salaAtiva(DONO).id,sala.id);
  const {code}=P.gerarCodigo(DONO,sala);
  assert.match(code,/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(P.codigoNaTela(DONO,sala).code,code);
  const r=await P.resgatarCodigo(J1,code);
  assert.equal(r.sala.id,sala.id);
  assert.match(r.parear,/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.notEqual(r.parear,code);
  assert.ok(pareia(r.parear,J1),"um código novo, só do jogador, conecta o app");
  assert.equal(pareia(code,J1),false,"o código que o organizador viu NÃO conecta o app");
  assert.equal(P.codigoNaTela(DONO,sala).usado,true);
  // Repetir (download caiu): o mesmo jogador segue liberado com outro código de conectar; outro jogador não.
  const r2=await P.resgatarCodigo(J1,code);
  assert.ok(pareia(r2.parear,J1)&&!pareia(r.parear,J1),"o código de conectar anterior deixa de valer");
  assert.equal(P.jogadores(sala).length,1);
  await assert.rejects(P.resgatarCodigo(J2,code),/já foi usado/);
  assert.equal(await P.resgatarCodigo(J2,"ZZZZ-ZZZZ"),null,"código que não é do painel: segue para os outros tipos");
  const lista=P.jogadores(sala);
  assert.deepEqual(lista.map(p=>p.discord_id),[J1]);
  assert.equal(lista[0].pc,null);
});

test("código vencido, campeonato encerrado e o próprio dono não entram",async()=>{
  const sala=P.salaAtiva(DONO);
  const old=P.gerarCodigo(DONO,sala,Date.now()-31*60000).code;
  await assert.rejects(P.resgatarCodigo(J2,old),/venceu/);
  const mine=P.gerarCodigo(DONO,sala).code;
  await assert.rejects(P.resgatarCodigo(DONO,mine),/para os jogadores/);
  const s2=P.criarSala(DONO,"Copa Dois");
  await assert.rejects(P.resgatarCodigo(J2,mine),/encerrado/);
  assert.equal(P.salaAtiva(DONO).id,s2.id,"um campeonato aberto por vez");
});

test("assinatura vencida: os códigos do campeonato param de valer",async()=>{
  const X="960000000000000004";
  community.syncDiscordProfile({id:X,username:"x",global_name:"X"});
  pagar(X,P.SLUG,"2020-01-01 10:00:00");
  const sala=P.criarSala(X,"Copa Vencida");
  const {code}=P.gerarCodigo(X,sala);
  await assert.rejects(P.resgatarCodigo(J2,code),/não está ativo/);
});

test("banir do campeonato: com motivo, barra novos códigos deste campeonato, e dá para tirar",async()=>{
  const sala=P.salaAtiva(DONO);
  const c1=P.gerarCodigo(DONO,sala).code;
  await P.resgatarCodigo(J2,c1);
  assert.throws(()=>P.banir(DONO,sala,J2,"x"),/motivo/);
  P.banir(DONO,sala,J2,"programa proibido");
  await assert.rejects(P.resgatarCodigo(J2,c1),/banido deste campeonato/,"repetir o código depois do ban não passa");
  assert.equal(P.jogadores(sala).find(p=>p.discord_id===J2).banido,true);
  const c2=P.gerarCodigo(DONO,sala).code;
  await assert.rejects(P.resgatarCodigo(J2,c2),/banido deste campeonato/);
  assert.equal(hidra.activeBan({discordId:J2}),null,"não vira banimento geral do Hidra");
  assert.throws(()=>P.banir(DONO,sala,"960000000000000099","motivo"),/não está neste campeonato/);
  P.desbanir(DONO,sala,J2);
  assert.ok(await P.resgatarCodigo(J2,c2));
});

test("telas: só de jogadores do campeonato aberto e só depois que entraram",()=>{
  const sala=P.salaAtiva(DONO);
  const now=Date.now();
  const dev=Number(store.run("INSERT INTO hidra_devices(discord_id,token_hash,device_name,created_at,last_seen) VALUES(?,?,?,?,?)",J2,"t".repeat(64),"PC",now-86400000,now).lastInsertRowid);
  const antes=Number(store.run("INSERT INTO hidra_prints(device_id,discord_id,file,bytes,reason,created_at) VALUES(?,?,?,?,?,?)",dev,J2,"a.jpg",10,"teste",now-86400000).lastInsertRowid);
  const depois=Number(store.run("INSERT INTO hidra_prints(device_id,discord_id,file,bytes,reason,created_at) VALUES(?,?,?,?,?,?)",dev,J2,"b.jpg",10,"teste",now+1000).lastInsertRowid);
  assert.equal(P.telaPermitida(DONO,antes),false,"print de antes de entrar não aparece");
  assert.equal(P.telaPermitida(DONO,depois),true);
  assert.equal(P.telaPermitida(OUTRO,depois),false,"outro responsável não vê");
  assert.deepEqual(P.telas(sala).map(t=>t.id),[depois]);
});

test("alertas: só os vistos depois que o jogador entrou",()=>{
  const sala=P.salaAtiva(DONO);
  const now=Date.now();
  const dev=store.row("SELECT id FROM hidra_devices WHERE discord_id=?",J2);
  assert.ok(dev);
  const ins=(t,k)=>store.run("INSERT INTO hidra_findings(device_id,discord_id,code,severity,dedupe_key,first_seen,last_seen,status) VALUES(?,?,?,?,?,?,?,'open')",dev.id,J2,"PROCESS_MATCH","high",k,t,t);
  ins(now-86400000,"velho");ins(now+2000,"novo");
  const r=P.resumo(sala,now+3000);
  assert.equal(r.alertas,1);
});

test("tela do painel: nome não vira HTML; sem campeonato mostra o passo a passo; sem acesso mostra a venda",async()=>{
  const sala=P.salaAtiva(DONO);
  const acc=await P.acesso(DONO);
  const html=view.painelPage({csrf:"a".repeat(64),userId:DONO},{acc,sala,tab:"jogadores",codigo:P.codigoNaTela(DONO,sala),contagem:P.contagemCodigos(sala),jogadores:P.jogadores(sala)});
  assert.ok(html.includes("Jogador &lt;b&gt;Dois&lt;/b&gt;")&&!html.includes("<b>Dois</b>"));
  assert.ok(html.includes("Copa Dois")&&html.includes("CÓDIGO DO JOGADOR"));
  const vazio=view.painelPage({csrf:"a".repeat(64),userId:STAFF},{acc:await P.acesso(STAFF),sala:null,tab:"ao-vivo"});
  assert.ok(vazio.includes("Criar campeonato")&&vazio.includes("Crie o seu campeonato"));
  const venda=view.semAcessoPage({csrf:"a".repeat(64)});
  assert.ok(venda.includes("/loja/checkout?plano="+P.SLUG)&&venda.includes("/loja/checkout?plano="+P.SLUG_VIDA));
});

test("termos: página com os pontos que protegem (prints, coleta, LGPD, organizador, banimento) e versão",()=>{
  const t=require("../web/components/security-termos");
  const html=t.termsPage();
  for(const k of ["prints da sua tela","LGPD","art. 18","não são da BLACK HOLE","como está","Menores de idade","engenharia reversa","Banimento do HIDRA",t.VERSAO])
    assert.ok(html.includes(k),k);
});

test("telas: depois de 24 h da entrada ou com o jogador banido do campeonato, o organizador não vê mais",()=>{
  const sala=P.salaAtiva(DONO);
  const m=store.row("SELECT entrou_em FROM hidra_controle_membros WHERE sala_id=? AND discord_id=?",sala.id,J2);
  const dev=store.row("SELECT id FROM hidra_devices WHERE discord_id=?",J2).id;
  const tarde=Number(store.run("INSERT INTO hidra_prints(device_id,discord_id,file,bytes,reason,created_at) VALUES(?,?,?,?,?,?)",dev,J2,"c.jpg",10,"teste",Number(m.entrou_em)+25*3600000).lastInsertRowid);
  assert.equal(P.telaPermitida(DONO,tarde),false);
  const ok=store.row("SELECT id FROM hidra_prints WHERE file='b.jpg'").id;
  assert.equal(P.telaPermitida(DONO,ok),true);
  P.banir(DONO,sala,J2,"teste de ban");
  assert.equal(P.telaPermitida(DONO,ok),false);
  P.desbanir(DONO,sala,J2);
});

test("launcher pergunta o acesso: 200 com o painel, sem acesso vai para a venda, sem login para o /entrar",async()=>{
  const {handleMember}=require("../src/routes/hidra");
  const call=async(session,method="HEAD")=>{
    const res={status:0,headers:{},writeHead(c,h){this.status=c;Object.assign(this.headers,h||{});},setHeader(k,v){this.headers[k]=v;},end(){},getHeader(k){return this.headers[k];}};
    const req={method,headers:{},url:"/hidra/controle/acesso",socket:{}};
    await handleMember(req,res,new URL("http://x/hidra/controle/acesso"),session);
    return res;
  };
  assert.equal((await call({userId:DONO,csrf:"a".repeat(64)})).status,200);
  const r=await call({userId:J1,csrf:"a".repeat(64)});
  assert.equal(r.status,302);assert.match(String(r.headers.Location||r.headers.location),/\/security/);
  const n=await call(null);
  assert.equal(n.status,302);assert.match(String(n.headers.Location||n.headers.location),/\/entrar/);
});

test("dias grátis do HIDRA Security (painel da organização): libera, soma, tira e aparece na lista",async()=>{
  const C="960000000000000021";
  community.syncDiscordProfile({id:C,username:"cortesia",global_name:"Conta <i>Cortesia</i>"});
  assert.equal((await P.acesso(C)).ok,false);
  const now=Date.now();
  const ate=P.darDias(C,7,STAFF,now);
  assert.ok(Math.abs(ate-(now+7*86400000))<1000);
  assert.equal((await P.acesso(C)).ok,true);
  assert.ok(P.darDias(C,3,STAFF,now)>=ate+3*86400000-1000,"soma ao que já tem");
  assert.throws(()=>P.darDias(C,0,STAFF),/1 a 3650/);
  assert.throws(()=>P.darDias("abc",5,STAFF),/inválido/);
  const linha=P.contasAdmin({q:"cortesia"}).find(r=>r.id===C);
  assert.ok(linha&&linha.ativo&&linha.cortesia>now);
  const html=require("../web/components/admin-security").page({userId:STAFF,csrf:"a".repeat(64),isAdmin:true},{q:"cortesia"});
  assert.match(html,/Liberar dias grátis/);assert.match(html,/960000000000000021/);
  assert.doesNotMatch(html,/<i>Cortesia<\/i>/,"nome escapado");
  P.tirarDias(C,STAFF);
  assert.equal((await P.acesso(C)).ok,false);
  // Quem comprou o vitalício não recebe dias (já é pra sempre).
  pagar(C,P.SLUG_VIDA,sql(now));
  assert.throws(()=>P.darDias(C,7,STAFF),/vitalício/);
});

test("painel principal da BLACK HOLE acompanha os campeonatos dos organizadores (filtro, selo, lista e aviso)",async()=>{
  const sala=P.criarSala(OUTRO,"Copa <b>Org</b>");
  const {code}=P.gerarCodigo(OUTRO,sala);
  await P.resgatarCodigo(J2,code);
  // Filtro: id negativo = campeonato do organizador; os participantes são quem entrou com os códigos dele.
  assert.deepEqual(hidra.participants(-sala.id),[J2]);
  const lista=P.salasStaff();
  const s=lista.find(x=>x.id===sala.id);
  assert.ok(s,"o campeonato aparece na lista da staff");
  assert.equal(s.dono,"Outro");assert.equal(s.jogadores,1);assert.equal(s.codigos,1);
  assert.equal(P.origens().get(J2).nome,"Copa <b>Org</b>");
  // Telas e páginas: o nome do campeonato não vira HTML.
  const adm={userId:STAFF,isAdmin:true,user:{id:STAFF,username:"staff"},csrf:"x"};
  const page=require("../web/components/hidra").adminPage(adm,{tournamentId:-sala.id});
  assert.match(page,/Organizadores \(Hidra Controle\)/);
  assert.match(page,new RegExp(`value="${-sala.id}" selected`));
  assert.ok(!page.includes("<b>Org</b>"),"nome escapado no filtro");
  // Aviso grave no Discord da staff diz de qual campeonato e organizador o jogador veio.
  const sent=[];hidra.setNotifier(a=>{sent.push(a);return true;});
  try{
    const {code:pc}=hidra.createPairCode(J2);
    const hx=s=>require("node:crypto").createHash("sha256").update(s).digest("hex");
    const r=hidra.pair({code:pc,hwid:{machine:hx("m-org"),board:hx("b-org"),disk:hx("d-org")},device_name:"PC Org",app_version:"99.0.0",build_hash:hx("exe")});
    const dev=hidra.authDevice("Bearer "+r.token);
    hidra.addFindings(dev,{findings:[{code:"DRIVER_MATCH",severity:"high",label:"Driver do Cheat Engine",detail:"dbk64.sys"}]});
    await new Promise(res=>setImmediate(res));
    assert.equal(sent.length,1);
    assert.ok(sent[0].fields.some(([k,v])=>k==="Campeonato (Hidra Controle)"&&v==="Copa <b>Org</b> · organizador: Outro"));
  }finally{hidra.setNotifier(null);}
  const players=require("../web/components/hidra").adminPage(adm,{tab:"jogadores"});
  assert.ok(players.includes("Copa &lt;b&gt;Org&lt;/b&gt; · Outro"),"selo de origem no jogador");
  const sec=require("../web/components/admin-security").page(adm,{});
  assert.match(sec,/Campeonatos dos organizadores/);
  assert.match(sec,new RegExp(`/admin/hidra\\?torneio=${-sala.id}`));
  assert.ok(!sec.includes("<b>Org</b>"));
});
