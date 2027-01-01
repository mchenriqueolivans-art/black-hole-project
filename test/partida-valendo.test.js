"use strict";
// Partida Valendo do El Rush (dono, 20 Dez 2026): sala com senha, fila x1/duo/trio, todos pagam, capitães informam, staff decide.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-pv-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
const store=require("../src/store");
const community=require("../src/community");
const referrals=require("../src/referrals");
const pv=require("../src/partida-valendo");

let n=0;
function user(saldo=2000){
  const id=String(960000000000000000n+BigInt(++n));community.syncDiscordProfile({id,username:"pv"+n,global_name:"Rush "+n});
  if(saldo)store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'),datetime('now','-30 days'))",id,saldo);
  return id;
}
/** Pix que cai depois de a partida ser achada: quem estava sem saldo passa a ter. */
const cai=(id,v=2000)=>store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,?,'approved',datetime('now','-30 days'),datetime('now','-30 days'))",id,v);
const pronto=(id,fid)=>{const f=pv.fila(fid);return pv.marcarPronto(id,fid,true,{valor:f.valor_cents,porTime:f.por_time});};
const bal=id=>referrals.balance(id).available;

test("sala Clash Duo: a parte sai na hora, o dono aperta JOGAR, a senha aparece e o vencedor leva tudo",()=>{
  const [a,b,c,d,x]=[user(),user(),user(),user(),user()];
  const p=pv.criarSala(a,{gameId:"el-rush",nome:"Rush X",modoJogo:"clash",porTime:2,rodadas:3,opcoes:"construcao,dinheiro,xyz",valor:"5",senha:"rush123",salaJogo:"845120"});
  assert.equal(p.status,"aberta");assert.equal(bal(a),1500);
  assert.equal(p.times,2);assert.equal(p.rodadas,3);assert.equal(p.opcoes,"construcao,dinheiro","opção desconhecida não entra");
  pv.entrar(b,p.id,1);pv.entrar(c,p.id,2);
  assert.equal(pv.ver(pv.partida(p.id),a).senha,"rush123","o dono vê a senha que digitou");
  assert.equal(pv.ver(pv.partida(p.id),b).senha,null,"antes do JOGAR, os outros não veem");
  assert.throws(()=>pv.iniciar(a,p.id),/Faltam jogadores/);
  assert.throws(()=>pv.entrar(x,p.id,1),/completo/);
  pv.entrar(d,p.id,2);
  assert.equal(pv.partida(p.id).status,"aberta","completou, mas espera o dono");
  assert.throws(()=>pv.iniciar(b,p.id),/dono/);
  const full=pv.iniciar(a,p.id);
  assert.equal(full.status,"liberada");
  assert.equal(pv.ver(full,c).senha,"rush123");assert.equal(pv.ver(full,c).salaJogo,"845120");
  assert.equal(pv.ver(full,x).senha,null,"quem não joga não vê a senha");
  assert.throws(()=>pv.reportar(b,p.id,1),/capitão/,"só capitão informa");
  pv.reportar(a,p.id,1);
  const fim=pv.reportar(c,p.id,1);
  assert.equal(fim.status,"finalizada");
  assert.equal(bal(a),2500);assert.equal(bal(b),2500,"o pote de R$ 20 vai dividido para o time 1");
  assert.equal(bal(c),1500);assert.equal(bal(d),1500);
  assert.equal(referrals.balance(a).withdrawable,1500,"o prêmio fica na carência para sacar");
});

test("Battle Royale: times, troca de vaga, dono passa liderança, remove, edita; JOGAR com 2 times; todos os capitães confirmam",()=>{
  const [a,b,c,d,e]=[user(),user(),user(),user(),user()];
  assert.throws(()=>pv.criarSala(a,{gameId:"el-rush",modoJogo:"br",porTime:2,jogadores:12,valor:"2"}),/8, 16/);
  assert.throws(()=>pv.criarSala(a,{gameId:"el-rush",nome:"ab",modoJogo:"br",porTime:1,jogadores:8,valor:"2"}),/3 a 20/);
  const p=pv.criarSala(a,{gameId:"el-rush",nome:"Rush BR",modoJogo:"br",porTime:2,jogadores:16,valor:"2"});
  assert.equal(p.times,8);assert.equal(p.senha,null,"senha vazia: a API cria quando começar");
  pv.entrar(b,p.id,1);
  assert.throws(()=>pv.entrar(c,p.id,1),/completo/);
  pv.entrar(c,p.id,3);
  assert.equal(pv.ver(pv.partida(p.id),c).eu.capitao,true,"primeiro do time vira capitão");
  pv.trocar(c,p.id,5);
  assert.equal(pv.ver(pv.partida(p.id),c).eu.lado,5);
  pv.assistir(e,p.id);
  assert.equal(pv.ver(pv.partida(p.id),e).espectadores.length,1);
  assert.throws(()=>pv.editarSala(a,p.id,{nome:"Rush BR",jogadores:8}),/time 05/,"não diminui com gente no time 05");
  pv.editarSala(a,p.id,{nome:"Rush BR 2",jogadores:24,opcoes:["municao"],salaJogo:"999"});
  assert.equal(pv.partida(p.id).times,12);assert.equal(pv.partida(p.id).nome,"Rush BR 2");
  pv.entrar(d,p.id,5);
  pv.remover(a,p.id,d);assert.equal(bal(d),2000,"removido recebe de volta");
  assert.throws(()=>pv.remover(b,p.id,c),/dono/);
  pv.passarLideranca(a,p.id,b);
  assert.throws(()=>pv.iniciar(a,p.id),/dono/);
  const lib=pv.iniciar(b,p.id);
  assert.equal(lib.status,"liberada");
  assert.equal(pv.ver(lib,e).semSenha,true,"sem senha, espera a API ou a staff");
  pv.definirSenha("staff1",p.id,"br777");
  assert.equal(pv.ver(pv.partida(p.id),e).senha,"br777","espectador vê a senha depois do JOGAR");
  assert.throws(()=>pv.reportar(a,p.id,2),/Diga qual time/,"time sem ninguém não ganha");
  assert.equal(pv.reportar(a,p.id,5).status,"resultado");
  const fim=pv.reportar(c,p.id,5);
  assert.equal(fim.status,"finalizada");
  assert.equal(bal(c),2000-200+600,"o time 05 (só ele) leva os R$ 6");
});

test("sem saldo não entra; sair antes devolve; dono sai e a liderança passa; cancelar devolve para todos",()=>{
  const [a,b,pobre]=[user(),user(),user(100)];
  const p=pv.criarSala(a,{gameId:"el-rush",porTime:2,valor:"3",senha:"abc"});
  assert.throws(()=>pv.entrar(pobre,p.id,2),/Saldo insuficiente/);
  pv.entrar(b,p.id,2);assert.equal(bal(b),1700);
  pv.sair(b,p.id);assert.equal(bal(b),2000,"saiu e recebeu de volta");
  pv.entrar(b,p.id,2);
  pv.sair(a,p.id);
  assert.equal(pv.partida(p.id).criador_id,b,"o dono saiu: a liderança passa");assert.equal(bal(a),2000);
  const c=pv.cancelarSala(b,p.id);
  assert.equal(c.status,"cancelada");assert.equal(bal(b),2000);
  assert.throws(()=>pv.criarSala(a,{gameId:"free-fire",porTime:1,valor:"5",senha:"abc"}),/não existe nesse jogo/);
  assert.throws(()=>pv.criarSala(a,{gameId:"el-rush",porTime:1,valor:"0,50",senha:"abc"}),/mínimo/);
});

test("capitães discordam: vai para a staff, que decide ou cancela",()=>{
  const [a,b]=[user(),user()];
  const p=pv.criarSala(a,{gameId:"el-rush",porTime:1,valor:"10",senha:"xyz"});
  pv.entrar(b,p.id,2);pv.iniciar(a,p.id);
  pv.reportar(a,p.id,1);
  assert.equal(pv.reportar(b,p.id,2).status,"disputa");
  assert.ok(pv.pendentesStaff()>=1);
  assert.equal(pv.decidir("staff1",p.id,"lado2").status,"finalizada");
  assert.equal(bal(b),3000);assert.equal(bal(a),1000);
  const [c,d]=[user(),user()];
  const q=pv.criarSala(c,{gameId:"el-rush",porTime:1,valor:"10",senha:"xyz"});pv.entrar(d,q.id,2);pv.iniciar(c,q.id);
  assert.equal(pv.decidir("staff1",q.id,"cancelar").status,"cancelada");
  assert.equal(bal(c),2000);assert.equal(bal(d),2000);
});

test("fila: duo precisa do squad completo, acha outro duo igual e tem 5 minutos para todos pagarem",()=>{
  const [a,b,c,d,e]=[user(0),user(0),user(0),user(),user(0)];
  const s1=pv.montarSquad(a,{gameId:"el-rush",porTime:2,valor:"5"});
  assert.throws(()=>pv.procurar(a,s1.id),/Falta 1/);
  pv.entrarSquad(b,s1.codigo);assert.throws(()=>pv.procurar(a,s1.id),/apertar Pronto/);pronto(b,s1.id);
  assert.equal(pv.procurar(a,s1.id).status,"procurando");
  const s2=pv.montarSquad(c,{gameId:"el-rush",porTime:2,valor:"10"});pv.entrarSquad(d,s2.codigo);pronto(d,s2.id);
  assert.equal(pv.procurar(c,s2.id).status,"procurando","valor diferente não casa");
  pv.sairSquad(c);
  const s3=pv.montarSquad(c,{gameId:"el-rush",porTime:2,valor:"5"});pv.entrarSquad(e,s3.codigo);pronto(e,s3.id);
  assert.equal(pv.procurar(c,s3.id).status,"achou");
  const m=pv.ativaDe(a);
  assert.equal(m.status,"pagando");assert.equal(m.origem,"fila");
  for(const id of [a,b,c,e])cai(id);
  for(const id of [a,b,c])pv.pagar(id,m.id);
  assert.equal(pv.partida(m.id).status,"pagando");
  const lib=pv.pagar(e,m.id);
  assert.equal(lib.status,"liberada");
  assert.equal(pv.ver(lib,a).semSenha,true,"sem API, a senha espera a staff");
  pv.definirSenha("staff1",m.id,"fila777","123");
  assert.equal(pv.ver(pv.partida(m.id),e).senha,"fila777");
});

test("fila: quem não paga no prazo cancela e devolve para quem pagou; o squad volta a montar",()=>{
  const [a,b]=[user(),user(0)];
  const s1=pv.montarSquad(a,{gameId:"el-rush",porTime:1,valor:"2"});
  const s2=pv.montarSquad(b,{gameId:"el-rush",porTime:1,valor:"2"});
  assert.equal(pv.fila(s2.id).status,"achou");
  const m=pv.ativaDe(a);assert.equal(bal(a),1800,"quem tem saldo paga na hora");
  store.run("UPDATE pv_partidas SET prazo_pagar=datetime('now','-1 minutes') WHERE id=?",m.id);
  pv.expirar(true);
  assert.equal(pv.partida(m.id).status,"cancelada");
  assert.equal(bal(a),2000);
  assert.equal(pv.fila(s1.id).status,"montando");
});

test("Pix da parte: o depósito cai e já entra na sala",()=>{
  const [a,b]=[user(),user(0)];
  const p=pv.criarSala(a,{gameId:"el-rush",porTime:1,valor:"5",senha:"pix123"});
  const dep=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at,valendo_id,valendo_lado) VALUES(?,500,'approved',CURRENT_TIMESTAMP,?,2)",b,p.id).lastInsertRowid);
  pv.pagarDoDeposito(store.row("SELECT * FROM wallet_deposits WHERE id=?",dep));
  const v=pv.ver(pv.partida(p.id),b);
  assert.equal(v.status,"aberta");assert.equal(v.eu.lado,2);assert.equal(v.eu.pago,true);assert.equal(bal(b),0);
});

test("fila Squad (4 jogadores): monta com 4, acha outro squad de 4 e o lobby mostra cada estado",()=>{
  const view=require("../web/components/valendo");
  const t1=[user(0),user(0),user(0),user(0)],t2=[user(0),user(0),user(0),user(0)];
  const sess=id=>({userId:id,name:"Rush",csrf:"x"});
  const lobby=(id,q={})=>view.hubPage(sess(id),"el-rush",{saldo:2000,...q});
  let html=lobby(t1[0],{modo:"4",valor:"10"});
  for(const aba of ["X1","Duo","Trio","Squad","Sala personalizada"])assert.match(html,new RegExp(`>${aba}<`),"aba "+aba);
  assert.equal((html.match(/bh-lob-card is-empty/g)||[]).length,3,"Squad: você no meio e 3 vagas para convidar");
  const s1=pv.montarSquad(t1[0],{gameId:"el-rush",porTime:4,valor:"10"});
  assert.equal(s1.por_time,4);
  for(const id of t1.slice(1,3))pv.entrarSquad(id,s1.codigo);
  assert.throws(()=>pv.procurar(t1[0],s1.id),/Falta 1/);
  html=lobby(t1[1]);
  assert.match(html,new RegExp(s1.codigo),"a vaga mostra o código do squad");
  assert.equal((html.match(/class="bh-lob-card(?: is-me)?"/g)||[]).length,3,"quem entrou aparece no cartão");
  pv.entrarSquad(t1[3],s1.codigo);
  for(const id of t1.slice(1))pronto(id,s1.id);
  assert.equal(pv.procurar(t1[0],s1.id).status,"procurando");
  assert.match(lobby(t1[0]),/data-pv-since=/,"procurando: o JOGAR vira contador");
  const s2=pv.montarSquad(t2[0],{gameId:"el-rush",porTime:4,valor:"10"});
  for(const id of t2.slice(1)){pv.entrarSquad(id,s2.codigo);pronto(id,s2.id);}
  assert.equal(pv.procurar(t2[0],s2.id).status,"achou");
  const m=pv.ativaDe(t1[2]);
  assert.equal(m.por_time,4);assert.equal(m.status,"pagando");
  html=lobby(t1[2]);
  assert.match(html,/bh-lob-vs/,"achou: os dois times com VS");
  assert.equal((html.match(/FALTA PAGAR/g)||[]).length,8);
  assert.match(html,/action="\/valendo\/pagar"/);
  for(const id of [...t1,...t2]){cai(id);pv.pagar(id,m.id);}
  assert.equal(pv.partida(m.id).status,"liberada");
  assert.equal(bal(t1[0]),1000);
});

test("squad: o capitão troca Duo→Trio→Squad sem desfazer; menor só se couber; quem não é capitão não troca",()=>{
  const [a,b]=[user(),user()];
  const s=pv.montarSquad(a,{gameId:"el-rush",porTime:2,valor:"5"});pv.entrarSquad(b,s.codigo);
  assert.throws(()=>pv.mudarSquad(b,{porTime:3}),/capitão/);
  assert.equal(pv.mudarSquad(a,{porTime:3}).por_time,3);
  assert.equal(pv.mudarSquad(a,{porTime:4,valor:"10"}).valor_cents,1000);
  assert.throws(()=>pv.mudarSquad(a,{porTime:1}),/já tem 2/);
  assert.equal(pv.mudarSquad(a,{porTime:2}).por_time,2);
  pronto(b,s.id);assert.equal(pv.procurar(a,s.id).status,"procurando");
  assert.throws(()=>pv.mudarSquad(a,{porTime:3}),/Cancele a busca/);
  pv.pararBusca(a);pv.sairSquad(a);
});

test("chamar amigo: monta o squad, o convite aparece em /api/convites e aceitar entra no squad",()=>{
  const social=require("../src/social");
  const [a,b,c,x]=[user(),user(),user(),user()];
  social.requestFriend(a,null,b);social.answerFriend(b,null,a,true);
  social.requestFriend(a,null,c);social.answerFriend(c,null,a,true);
  assert.throws(()=>pv.convidar(a,x,{gameId:"el-rush",porTime:2,valor:"5"}),/amigo/,"só amigo");
  assert.throws(()=>pv.convidar(a,b,{gameId:"el-rush",porTime:1,valor:"5"}),/X1/);
  const r=pv.convidar(a,b,{gameId:"el-rush",porTime:2,valor:"5"});
  assert.equal(r.fila.por_time,2);
  assert.throws(()=>pv.convidar(a,b,{gameId:"el-rush"}),/já chamou/);
  assert.throws(()=>pv.convidar(a,c,{gameId:"el-rush"}),/vaga/,"Duo: uma vaga só, já tem um chamado");
  const inv=pv.convitesPara(b);
  assert.equal(inv.length,1);assert.equal(inv[0].kind,"valendo");assert.equal(inv[0].modo,"Duo");assert.equal(inv[0].premio,1000);
  assert.deepEqual(pv.pendentesDoSquad(r.fila.id),[b]);
  const ok=pv.responderConvite(b,inv[0].id,"accept");
  assert.equal(ok.url,"/jogo/el-rush/valendo");
  assert.equal(pv.verFila(pv.filaDe(a),a).membros.length,2);
  assert.throws(()=>pv.responderConvite(b,inv[0].id,"accept"),/não está mais/);
  // Trio: chama o segundo amigo, que recusa; o convite vencido some
  pv.mudarSquad(a,{porTime:3});
  const r2=pv.convidar(a,c,{gameId:"el-rush"});
  assert.equal(pv.responderConvite(c,r2.id,"decline").status,"declined");
  const r3=pv.convidar(a,c,{gameId:"el-rush"},Date.now());
  assert.equal(pv.convitesPara(c,Date.now()+pv.CONVITE_MS+1).length,0,"15 s depois o convite vence");
  assert.throws(()=>pv.responderConvite(c,r3.id,"accept",Date.now()+pv.CONVITE_MS+1),/tempo/);
  pv.sairSquad(a);
  assert.equal(pv.convitesPara(c).length,0);
});

test("sala por código e tela de salas: entra pelo PV-XXXXXX; lobby em tela cheia sem cabeçalho nem rodapé",()=>{
  const view=require("../web/components/valendo");
  const [a,b]=[user(),user()];
  const p=pv.criarSala(a,{gameId:"el-rush",porTime:2,valor:"3",senha:"abc123"});
  assert.equal(pv.partidaPorCodigo(p.codigo.toLowerCase()).id,p.id);
  assert.throws(()=>pv.partidaPorCodigo("PV-NADA00"),/não encontrada/);
  const salas=view.hubPage({userId:b,name:"B",csrf:"x"},"el-rush",{saldo:2000,modo:"sala",filtro:"2"});
  assert.match(salas,/Salas personalizadas/);assert.match(salas,new RegExp(`href="/valendo/${p.id}"`));
  assert.match(salas,/id="pv-criar"/);
  assert.doesNotMatch(salas,/bh-footer|class="bh-header/,"sem cabeçalho e rodapé do site");
  const lob=view.hubPage({userId:b,name:"B",csrf:"x"},"el-rush",{saldo:2000,modo:"3"});
  assert.match(lob,/data-pv-open="pv-amigos"/,"o + abre a lista de amigos");
  assert.match(lob,/Código da equipe/);
  assert.doesNotMatch(lob,/bh-pv-flash/,"aviso não fica no meio da tela");
  pv.sair(a,p.id);
});

test("tela da sala: dono, quem entra, espectador, valendo, fim e partida da fila aparecem sem erro",()=>{
  const view=require("../web/components/valendo");
  const [a,b,e,x]=[user(),user(),user(),user()];
  const sess=id=>({userId:id,name:"R",csrf:"x"});
  const p=pv.criarSala(a,{gameId:"el-rush",nome:"Tela BR",modoJogo:"br",porTime:1,jogadores:8,opcoes:["construcao"],valor:"2",senha:"tela1"});
  let html=view.partidaPage(sess(a),pv.ver(pv.partida(p.id),a),{saldo:2000,abrir:"editar"});
  assert.match(html,/Tela BR/);assert.doesNotMatch(html,/id="pv-editar"/,"editar a sala saiu (31 Dez 2026)");assert.match(html,/action="\/valendo\/iniciar"/);
  assert.equal((html.match(/class="bh-sala-time /g)||[]).length,8,"8 times no BR solo de 8");
  assert.match(html,/data-pv-copy="tela1"/,"o dono vê a própria senha");
  html=view.partidaPage(sess(x),pv.ver(pv.partida(p.id),x),{saldo:2000});
  assert.match(html,/data-pv-entrar="2"/);assert.doesNotMatch(html,/tela1/,"quem está de fora não vê a senha");
  pv.entrar(b,p.id,4);pv.assistir(e,p.id);
  html=view.partidaPage(sess(e),pv.ver(pv.partida(p.id),e),{saldo:2000});
  assert.match(html,/Deixar de assistir/);assert.doesNotMatch(html,/tela1/);
  pv.iniciar(a,p.id);
  html=view.partidaPage(sess(e),pv.ver(pv.partida(p.id),e),{saldo:2000});
  assert.match(html,/tela1/,"espectador vê a senha depois do JOGAR");
  html=view.partidaPage(sess(b),pv.ver(pv.partida(p.id),b),{saldo:2000});
  assert.match(html,/id="pv-resultado"/);
  pv.reportar(a,p.id,4);pv.reportar(b,p.id,4);
  assert.match(view.partidaPage(sess(a),pv.ver(pv.partida(p.id),a),{saldo:2000}),/Time 04 venceu/);
  const [c,d]=[user(),user(0)];
  pv.montarSquad(c,{gameId:"el-rush",porTime:1,valor:"2"});pv.montarSquad(d,{gameId:"el-rush",porTime:1,valor:"2"});
  const f=pv.ativaDe(c);
  html=view.partidaPage(sess(d),pv.ver(f,d),{saldo:2000});
  assert.match(html,/Time Azul/);assert.match(html,/action="\/valendo\/pagar"/);
  assert.doesNotMatch(html,/Desistir|valendo\/sair/);assert.doesNotMatch(view.hubPage(sess(c),"el-rush",{saldo:2000}),/Desistir|valendo\/sair/);
  pv.pagar(c,f.id);assert.throws(()=>pv.sair(c,f.id),/não pode ser cancelada/);assert.throws(()=>pv.sair(d,f.id),/não pode ser cancelada/);
  assert.equal(pv.partida(f.id).status,"pagando");assert.equal(bal(c),1800);
  store.run("UPDATE pv_partidas SET prazo_pagar=datetime('now','-1 minutes') WHERE id=?",f.id);pv.expirar(true);assert.equal(bal(c),2000,"o outro não pagou: o prazo cancela e devolve");
  assert.match(view.partidaPage(sess(c),pv.ver(pv.partida(f.id),c),{saldo:2000}),/Cancelada/);
});

test("convidar amigo para a sala: popup com o nome da sala; aceitar leva para a sala sem cobrar",()=>{
  const social=require("../src/social");
  const [a,b]=[user(),user()];
  social.requestFriend(a,null,b);social.answerFriend(b,null,a,true);
  const p=pv.criarSala(a,{gameId:"el-rush",nome:"Convite X",modoJogo:"clash",porTime:1,valor:"2"});
  pv.convidarSala(a,p.id,b);
  assert.throws(()=>pv.convidarSala(a,p.id,b),/já chamou/);
  const inv=pv.convitesPara(b).find(i=>i.url==="/valendo/"+p.id);
  assert.ok(inv);assert.match(inv.titulo,/Convite X/);
  assert.equal(pv.responderConvite(b,inv.id,"accept").url,"/valendo/"+p.id);
  assert.equal(bal(b),2000,"aceitar não cobra: ele paga ao escolher a vaga");
  pv.cancelarSala(a,p.id);
});

test("criar sala estando no squad: montando sai sozinho; procurando só com confirmação; partida achada bloqueia",()=>{
  const [a,b,c]=[user(),user(),user()];
  const s=pv.montarSquad(a,{gameId:"el-rush",porTime:2,valor:"5"});pv.entrarSquad(b,s.codigo);
  const p1=pv.criarSala(b,{gameId:"el-rush",nome:"Sai Squad",modoJogo:"clash",porTime:1,valor:"2"});
  assert.equal(pv.filaDe(b),null,"saiu do squad ao criar");assert.equal(pv.verFila(pv.filaDe(a),a).membros.length,1);
  pv.cancelarSala(b,p1.id);
  pv.sairSquad(a);
  pv.montarSquad(a,{gameId:"el-rush",porTime:1,valor:"5"});
  assert.equal(pv.filaDe(a).status,"procurando");
  assert.throws(()=>pv.criarSala(a,{gameId:"el-rush",nome:"Na Fila",modoJogo:"clash",porTime:1,valor:"2"}),/fila/);
  const p2=pv.criarSala(a,{gameId:"el-rush",nome:"Na Fila",modoJogo:"clash",porTime:1,valor:"2"},{sairDaFila:true});
  assert.equal(p2.status,"aberta");assert.equal(pv.filaDe(a),null);
  pv.cancelarSala(a,p2.id);
  pv.montarSquad(c,{gameId:"el-rush",porTime:1,valor:"10"});pv.montarSquad(b,{gameId:"el-rush",porTime:1,valor:"10"});
  assert.equal(pv.ativaDe(c).status,"liberada");
  assert.throws(()=>pv.criarSala(c,{gameId:"el-rush",nome:"Achou",modoJogo:"clash",porTime:1,valor:"2"},{sairDaFila:true}),/Partida Valendo/);
  pv.cancelar(pv.ativaDe(c).id,null,"teste");
});

test("fila: sozinho num valor, a tela diz em qual modo e valor tem gente esperando",()=>{
  store.run("UPDATE pv_fila SET status='saiu' WHERE status='procurando'");
  const tela=id=>require("../web/components/valendo").hubPage({userId:id,csrf:"c"},"el-rush",{});
  const [a,b,c,d]=[user(),user(),user(),user()];
  const entra=(id,valor)=>pv.montarSquad(id,{gameId:"el-rush",porTime:1,valor});
  entra(a,"5");
  assert.deepEqual(pv.verFila(pv.filaDe(a),a).outras,[]);assert.match(tela(a),/você é o primeiro na fila/);
  entra(b,"50");
  assert.match(tela(a),/tem gente no <b>X1 de R\$\s?50/);assert.match(tela(b),/tem gente no <b>X1 de R\$\s?5\b/);
  assert.ok(!tela(a).includes(b),"não diz quem é");
  entra(c,"10");
  assert.deepEqual(pv.verFila(pv.filaDe(a),a).outras.map(o=>o.valor),[1000,5000],"o valor mais perto primeiro");
  assert.match(tela(a),/e em mais 1/);
  pv.sairSquad(b);pv.sairSquad(c);assert.match(tela(a),/você é o primeiro na fila/);
  assert.equal(entra(d,"5").status,"achou","mesmo modo e valor continua achando na hora");
});
test("pronto (dono, 31 Dez 2026): chamar de novo não volta pronto; mudar o valor zera; achou, sai da carteira",()=>{
  store.run("UPDATE pv_fila SET status='saiu' WHERE status IN ('procurando','montando')");
  const tela=id=>require("../web/components/valendo").hubPage({userId:id,csrf:"c"},"el-rush",{saldo:bal(id)});
  const [a,b,c,d]=[user(),user(),user(),user()],mk=()=>pv.montarSquad(a,{gameId:"el-rush",porTime:2,valor:"5"});
  let s=mk();pv.entrarSquad(b,s.codigo);
  assert.match(tela(a),/NÃO PRONTO/);assert.ok(!tela(a).includes('action="/valendo/procurar"'),"sem Jogar até o outro dar Pronto");
  assert.match(tela(b),/action="\/valendo\/pronto"/);
  assert.throws(()=>pronto(a,s.id),/capitão/);assert.throws(()=>pronto(c,s.id),/não está mais/);
  pronto(b,s.id);assert.match(tela(a),/action="\/valendo\/procurar"/);
  pv.marcarPronto(b,s.id,false);assert.throws(()=>pv.procurar(a,s.id),/apertar Pronto/);pronto(b,s.id);
  // expulso e chamado de volta; squad desfeito e refeito: os dois começam sem pronto
  pv.expulsarDoSquad(a,b);pv.entrarSquad(b,pv.fila(s.id).codigo);assert.throws(()=>pv.procurar(a,s.id),/apertar Pronto/);
  pronto(b,s.id);pv.sairSquad(b);pv.sairSquad(a);s=mk();pv.entrarSquad(b,s.codigo);assert.throws(()=>pv.procurar(a,s.id),/apertar Pronto/);
  pronto(b,s.id);pv.mudarSquad(a,{valor:"10"});assert.throws(()=>pv.procurar(a,s.id),/apertar Pronto/,"aceitou R$ 5, não R$ 10");
  pronto(b,s.id);pv.procurar(a,s.id);assert.equal(bal(b),2000,"procurando ainda não cobra");
  const o=pv.montarSquad(c,{gameId:"el-rush",porTime:2,valor:"10"});pv.entrarSquad(d,o.codigo);pronto(d,o.id);
  assert.equal(pv.procurar(c,o.id).status,"achou");
  assert.equal(pv.ativaDe(a).status,"liberada");for(const id of [a,b,c,d])assert.equal(bal(id),1000,"cobrado uma vez");
});
test("mesmo aparelho: não casa e a tela diz o motivo, sem dizer quem é",()=>{
  store.run("UPDATE pv_fila SET status='saiu' WHERE status IN ('procurando','montando')");
  const tela=id=>require("../web/components/valendo").hubPage({userId:id,csrf:"c"},"el-rush",{});
  const [a,b,c]=[user(),user(),user()],L=require("../src/contas-ligadas"),nav=L.newBrowserId();
  for(const id of [a,b])L.record(id,{browserId:nav});
  const entra=id=>pv.montarSquad(id,{gameId:"el-rush",porTime:1,valor:"2"}).status;
  assert.equal(entra(a),"procurando");assert.equal(entra(b),"procurando");
  assert.match(tela(a),/mesmo aparelho que a sua/);assert.ok(!tela(a).includes(b));
  assert.equal(entra(c),"achou","quem é de outro aparelho entra normal");
});
test("pronto só vale para o valor que a tela mostrava; suspenso depois de entrar não procura, não casa e não é cobrado",()=>{
  store.run("UPDATE pv_fila SET status='saiu' WHERE status IN ('procurando','montando')");
  const [a,b,c]=[user(),user(),user()],s=pv.montarSquad(a,{gameId:"el-rush",porTime:2,valor:"2"});pv.entrarSquad(b,s.codigo);
  const viu={valor:200,porTime:2};pv.mudarSquad(a,{valor:"50"});
  assert.throws(()=>pv.marcarPronto(b,s.id,true,viu),/mudou o valor/);assert.throws(()=>pv.marcarPronto(b,s.id),/mudou o valor/);
  pv.mudarSquad(a,{valor:"2"});pronto(b,s.id);
  const pune=id=>store.run("INSERT INTO pv_punicoes(discord_id,tipo,ate,motivo,por) VALUES(?,'suspenso',?,'teste','m')",id,Date.now()+864e5);
  pune(b);assert.throws(()=>pv.procurar(a,s.id),/não pode jogar/);assert.throws(()=>pronto(b,s.id),/não pode jogar/);
  store.run("DELETE FROM pv_punicoes");pv.sairSquad(b);pv.sairSquad(a);
  pv.montarSquad(a,{gameId:"el-rush",porTime:1,valor:"2"});pune(a);
  assert.equal(pv.montarSquad(c,{gameId:"el-rush",porTime:1,valor:"2"}).status,"procurando","não casa com quem foi suspenso esperando");
  assert.equal(bal(a),2000);store.run("DELETE FROM pv_punicoes");
});
