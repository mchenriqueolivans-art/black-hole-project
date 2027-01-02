"use strict";
// Cofre (dono, 2026-12-03): endereço secreto + Discord do dono com sessão de painel + senha
// própria (hash scrypt, trava após 5 erros) + senha de novo em cada decisão de dinheiro.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-cofre-"));
process.env.DB_PATH=path.join(temp,"c.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";
process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
process.env.COFRE_PATH="cofre-teste-abcdefghijklmnop123";
delete process.env.COFRE_IDS;delete process.env.COFRE_REDEFINIR_SENHA;

const community=require("../src/community");
const store=require("../src/store");
const {createHttp}=require("../src/http");

const DONO="1005627760485597236",ana="2222222222222222222",adm="5555555555555555555";
const B="/cofre-teste-abcdefghijklmnop123";
const SENHA="Cofre-Teste-2026!";
let server,base,sDono,sDonoSemPainel,sAna,sAdm;
function signIn(id,name,admin){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,admin);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=(url,who,extra="")=>fetch(base+url,{redirect:"manual",headers:who?{Cookie:who.cookie+extra}:{}});
function post(url,who,fields,extra=""){
  return fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:who.cookie+extra,"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({csrf:who.csrf,...fields})});
}
const where=r=>r.headers.get("location")||"";
let unlockCookie="";
// Botões de saque (dono, 27 Dez 2026): cada um leva os dados da janela que pede a senha.
const botoesDoSaque=(html,id)=>[...html.matchAll(/data-cofre-saque="([^"]*)"/g)]
  .map(m=>JSON.parse(m[1].replace(/&quot;/g,'"').replace(/&#0?39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&"))).filter(x=>x.id===id);

test.before(async()=>{
  server=createHttp();
  if(!server.listening)await once(server,"listening");
  base="http://127.0.0.1:"+server.address().port;
  sDono=signIn(DONO,"Dono",true);sDonoSemPainel=signIn(DONO,"Dono",false);sAna=signIn(ana,"Ana",false);sAdm=signIn(adm,"Adm",true);
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("o cofre não aparece para quem não pode: mesmo 404 de endereço inventado",async()=>{
  // Visitante: o mesmo "entre para continuar" de um endereço inventado.
  const inv=await get("/nao-existe-xyz"),cof=await get(B);
  assert.equal(cof.status,inv.status);
  assert.equal(where(cof).split("?")[0],where(inv).split("?")[0]);
  assert.equal((await get("/nao-existe-xyz",sAna)).status,404);
  for(const who of [sAna,sAdm]){
    const r=await get(B,who);
    assert.equal(r.status,404,"membro e outro ADM recebem 404");
    assert.doesNotMatch(await r.text(),/cofre/i);
  }
  assert.equal((await post(B+"/entrar",sAdm,{senha:"x"})).status,404,"POST de outro ADM também é 404");
  // Dono sem a sessão de painel (Discord com 2FA) vai entrar pelo painel e volta para o cofre.
  const semPainel=await get(B,sDonoSemPainel);
  assert.equal(semPainel.status,302);
  assert.equal(where(semPainel),"/admin/login?next="+encodeURIComponent(B));
  // O botão de saque do /admin saiu: dinheiro só no cofre.
  assert.equal((await post("/admin/afiliados/saque",sAdm,{id:"1",status:"paid"})).status,404);
});

test("primeiro acesso: cria a senha forte; ela fica só como hash",async()=>{
  const tela=await get(B,sDono);
  assert.equal(tela.status,200);
  assert.equal(tela.headers.get("x-robots-tag"),"noindex, nofollow, noarchive");
  assert.match(await tela.text(),/Criar a senha do cofre/);
  assert.match(where(await post(B+"/criar-senha",sDono,{senha:"curta",confirmar:"curta"})),/erro=fraca/);
  assert.match(where(await post(B+"/criar-senha",sDono,{senha:SENHA,confirmar:SENHA+"x"})),/erro=diferente/);
  assert.match(where(await post(B+"/criar-senha",sDono,{senha:SENHA,confirmar:SENHA,csrf:"0".repeat(64)})),/erro=csrf/);
  assert.match(where(await post(B+"/criar-senha",sDono,{senha:SENHA,confirmar:SENHA})),/ok=senha-criada/);
  const row=store.row("SELECT pass_hash FROM cofre_state WHERE id=1");
  assert.match(row.pass_hash,/^scrypt\$/);
  assert.ok(!row.pass_hash.includes(SENHA),"senha nunca em texto");
  // Não dá para trocar a senha por cima sem COFRE_REDEFINIR_SENHA=1.
  assert.match(where(await post(B+"/criar-senha",sDono,{senha:"Outra-Senha-999",confirmar:"Outra-Senha-999"})),/erro=negado/);
  assert.match(await (await get(B,sDono)).text(),/Abrir o cofre/);
});

test("abrir o cofre: senha certa dá acesso preso à sessão; fecha com 10 min sem uso e nunca passa de 2 h",async()=>{
  assert.match(where(await post(B+"/entrar",sDono,{senha:"errada-123456"})),/erro=senha/);
  const ok=await post(B+"/entrar",sDono,{senha:SENHA});
  assert.match(where(ok),/ok=aberto/);
  const sc=ok.headers.get("set-cookie");
  assert.match(sc,/bh_cofre=[a-f0-9]{64}/);
  assert.match(sc,new RegExp("Path="+B));
  assert.match(sc,/HttpOnly/);assert.match(sc,/SameSite=Strict/);assert.match(sc,/Max-Age=7200(?:;|$)/,"o cookie dura no máximo 2 h (dono, 27 Dez 2026)");
  unlockCookie="; bh_cofre="+/bh_cofre=([a-f0-9]{64})/.exec(sc)[1];
  assert.match(await (await get(B,sDono,unlockCookie)).text(),/Saques/);
  // O mesmo cookie em outra sessão (mesmo dono) não abre.
  const outra=signIn(DONO,"Dono",true);
  assert.match(await (await get(B,outra,unlockCookie)).text(),/Abrir o cofre/);
  // Quem fecha é o servidor, não o cookie: 10 min sem uso, ou 2 h no total mesmo usando sem parar.
  const cofre=require("../src/cofre"),MIN=60*1000,t0=Date.now();
  const parado=cofre.unlock(DONO,"sessao-a",SENHA,t0);
  assert.equal(cofre.isUnlocked(parado,DONO,"sessao-b",t0+MIN),false,"outra sessão não usa o mesmo acesso");
  assert.equal(cofre.isUnlocked(parado,DONO,"sessao-a",t0+10*MIN),false,"10 min sem uso fecha");
  const usando=cofre.unlock(DONO,"sessao-a",SENHA,t0);
  for(let m=9;m<120;m+=9)assert.equal(cofre.isUnlocked(usando,DONO,"sessao-a",t0+m*MIN),true,"em uso continua aberto: "+m+" min");
  assert.equal(cofre.isUnlocked(usando,DONO,"sessao-a",t0+120*MIN),false,"2 h fecha mesmo em uso");
});

test("saque: cada decisão pede a senha; pagar e recusar uma vez só",async()=>{
  store.run("INSERT INTO account_pix_cpf(discord_id,cpf) VALUES(?,?)",ana,"52998224725");
  store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,?,?,CURRENT_TIMESTAMP)",ana,5000,"approved");
  const w1=Number(store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key) VALUES(?,?,?)",ana,2000,"529.982.247-25").lastInsertRowid);
  const tela=await (await get(B,sDono,unlockCookie)).text();
  assert.doesNotMatch(tela,/529\.982\.247-25/,"CPF inteiro só depois de Pagar (trava o saque)");
  assert.match(tela,/529\.\*\*\*\.\*\*\*-25/);
  const antes=botoesDoSaque(tela,w1);
  assert.deepEqual(antes.map(x=>x.acao),["iniciar","recusar"],"o 1º passo só trava; não dá para marcar como pago direto");
  assert.ok(antes.every(x=>x.cpf===""),"a janela também não leva o CPF antes da trava");
  assert.match(tela,/Depositou R\$\s?50,00 nos últimos 7 dias/,"alerta de depósito recente");
  // Sem o cofre aberto, nada.
  assert.match(where(await post(B+"/saque",sDono,{id:String(w1),acao:"iniciar",senha:SENHA})),/erro=negado/);
  assert.match(where(await post(B+"/saque",sDono,{id:String(w1),acao:"iniciar",senha:""},unlockCookie)),/erro=senha/);
  // "Já paguei o Pix" só depois de travar o saque.
  assert.match(where(await post(B+"/saque",sDono,{id:String(w1),acao:"pagar",senha:SENHA},unlockCookie)),/erro=sem-trava/);
  assert.equal(store.row("SELECT status FROM referral_withdrawals WHERE id=?",w1).status,"requested");
  assert.match(where(await post(B+"/saque",sDono,{id:String(w1),acao:"iniciar",senha:SENHA},unlockCookie)),/ok=saque-travado/);
  assert.equal(store.row("SELECT paying_by FROM referral_withdrawals WHERE id=?",w1).paying_by,DONO);
  const travado=await (await get(B,sDono,unlockCookie)).text();
  assert.match(travado,/529\.982\.247-25/,"CPF inteiro só no cofre, depois de travar");
  const depois=botoesDoSaque(travado,w1);
  assert.deepEqual(depois.map(x=>x.acao),["pagar","recusar"]);
  assert.equal(depois[0].cpf,"529.982.247-25");assert.match(depois[0].confirma,/já paguei/i);
  assert.throws(()=>require("../src/referrals").cancelWithdrawal(ana,w1),/já está pagando/,"jogador não cancela saque travado");
  assert.match(where(await post(B+"/saque",sDono,{id:String(w1),acao:"pagar",senha:SENHA,motivo:"Pix feito"},unlockCookie)),/ok=saque-pago/);
  const w=store.row("SELECT status,decided_by FROM referral_withdrawals WHERE id=?",w1);
  assert.equal(w.status,"paid");assert.equal(w.decided_by,DONO);
  assert.match(where(await post(B+"/saque",sDono,{id:String(w1),acao:"recusar",senha:SENHA},unlockCookie)),/erro=resolvido/);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='cofre.saque.pago'"));
});

test("depósito em análise: só o dono aceita ou recusa",async()=>{
  const d1=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status) VALUES(?,?,?)",ana,3000,"review").lastInsertRowid);
  const d2=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status) VALUES(?,?,?)",ana,1000,"review").lastInsertRowid);
  const d3=Number(store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,approved_at) VALUES(?,?,?,CURRENT_TIMESTAMP)",ana,700,"approved").lastInsertRowid);
  // Aceitar confere o Pix no Mercado Pago na hora; com ele desligado, nada entra no saldo.
  assert.match(where(await post(B+"/deposito",sDono,{id:String(d1),acao:"aceitar",senha:SENHA},unlockCookie)),/erro=mp-desligado/);
  assert.equal(store.row("SELECT status FROM wallet_deposits WHERE id=?",d1).status,"review");
  assert.match(await (await get(B+"?erro=mp-desligado",sDono,unlockCookie)).text(),/Mercado Pago ligado/);
  assert.match(where(await post(B+"/deposito",sDono,{id:String(d2),acao:"recusar",senha:SENHA},unlockCookie)),/ok=deposito-recusado/);
  assert.equal(store.row("SELECT status FROM wallet_deposits WHERE id=?",d2).status,"refused");
  assert.match(where(await post(B+"/deposito",sDono,{id:String(d3),acao:"recusar",senha:SENHA},unlockCookie)),/erro=resolvido/,"confirmado pelo Mercado Pago não se mexe");
});

test("5 senhas erradas travam o cofre por 30 minutos, até para a senha certa",async()=>{
  for(let i=0;i<4;i++)assert.match(where(await post(B+"/entrar",sDono,{senha:"errada-"+i+"xxxxx"})),/erro=senha/);
  assert.match(where(await post(B+"/entrar",sDono,{senha:"errada-final-xx"})),/erro=travado/);
  assert.match(where(await post(B+"/entrar",sDono,{senha:SENHA})),/erro=travado/);
  assert.match(where(await post(B+"/saque",sDono,{id:"1",acao:"pagar",senha:SENHA},unlockCookie)),/erro=travado/);
  assert.ok(store.row("SELECT 1 x FROM audit_logs WHERE event='cofre.travado'"));
  // Fechar o cofre apaga o acesso.
  store.run("UPDATE cofre_state SET locked_until=0,fails=0 WHERE id=1");
  const sair=await post(B+"/sair",sDono,{},unlockCookie);
  assert.match(sair.headers.get("set-cookie"),/Max-Age=0/);
  assert.match(await (await get(B,sDono,unlockCookie)).text(),/Abrir o cofre/);
});

test("limpar registros: some da tela o resolvido e o histórico; nada é apagado e o saldo não muda",async()=>{
  const ok=await post(B+"/entrar",sDono,{senha:SENHA});
  const ck="; bh_cofre="+/bh_cofre=([a-f0-9]{64})/.exec(ok.headers.get("set-cookie"))[1];
  const aberto=Number(store.run("INSERT INTO referral_withdrawals(discord_id,amount_cents,pix_key) VALUES(?,?,?)","2222222222222222222",1500,"529.982.247-25").lastInsertRowid);
  store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status) VALUES(?,?,?)","2222222222222222222",4321,"pending");
  const saldoAntes=require("../src/referrals").balance("2222222222222222222").available;
  const linhas=n=>Number(store.row("SELECT COUNT(*) n FROM "+n).n);
  const antes={w:linhas("referral_withdrawals"),d:linhas("wallet_deposits"),a:linhas("audit_logs")};
  assert.match(where(await post(B+"/limpar",sDono,{senha:"errada-xxxxxx"},ck)),/erro=senha/,"sem a senha não limpa");
  assert.match(where(await post(B+"/limpar",sDono,{senha:SENHA},ck)),/ok=limpo/);
  const tela=await (await get(B,sDono,ck)).text();
  assert.match(tela,/R\$\s?15,00/,"saque ainda aberto continua na tela");
  assert.doesNotMatch(tela,/R\$\s?20,00/,"saque já pago saiu da tela");
  assert.doesNotMatch(tela,/R\$\s?43,21/,"depósito esperando o Pix sai da tela");
  assert.equal(store.row("SELECT status FROM wallet_deposits WHERE amount_cents=4321").status,"pending","continua valendo se a pessoa pagar");
  assert.equal(linhas("referral_withdrawals"),antes.w);assert.equal(linhas("wallet_deposits"),antes.d);
  assert.ok(linhas("audit_logs")>antes.a,"auditoria só cresce");
  assert.equal(require("../src/referrals").balance("2222222222222222222").available,saldoAntes,"saldo igual");
  assert.ok(aberto>0);
});

test("afiliados HH: venda do Hidra e cancelar comissão pedem a senha do cofre",async()=>{
  store.run("UPDATE cofre_state SET locked_until=0,fails=0 WHERE id=1");
  const ok=await post(B+"/entrar",sDono,{senha:SENHA});
  const ck="; bh_cofre="+/bh_cofre=([a-f0-9]{64})/.exec(ok.headers.get("set-cookie"))[1];
  const hh=require("../src/afiliados-hh");
  const code=hh.codeOf(ana);
  assert.match(where(await post(B+"/hidra-venda",sAna,{codigo:code,valor:"1000",comprador:"Liga X",senha:SENHA})),/^$|entrar/,"membro não registra");
  assert.match(where(await post(B+"/hidra-venda",sDono,{codigo:code,valor:"1000",comprador:"Liga X",senha:"errada-xxxxxx"},ck)),/erro=senha/);
  assert.match(where(await post(B+"/hidra-venda",sDono,{codigo:"nao.existe",valor:"1000",comprador:"Liga X",senha:SENHA},ck)),/erro=hh-codigo/);
  assert.match(where(await post(B+"/hidra-venda",sDono,{codigo:"@"+code,valor:"1.500,50",comprador:"Liga X",senha:SENHA},ck)),/ok=hidra-venda/);
  const c=store.row("SELECT * FROM affiliate_commissions WHERE discord_id=? AND product='hidra'",ana);
  assert.deepEqual([c.paid_cents,c.amount_cents,c.status],[150050,45015,"a_liberar"]);
  assert.match(await (await get(B,sDono,ck)).text(),/Liga X/);
  assert.match(where(await post(B+"/comissao-cancelar",sDono,{id:String(c.id),senha:SENHA,acao:"cancelar"},ck)),/ok=comissao-cancelada/);
  assert.equal(store.row("SELECT status FROM affiliate_commissions WHERE id=?",c.id).status,"cancelada");
  assert.equal(require("../src/cofre").reaisToCents("1500.5"),150050);
  assert.ok(Number.isNaN(require("../src/cofre").reaisToCents("abc")));
});
