"use strict";
// Painel › Boxes (dono, 2 Jan 2027): só o dono vê quanto cada jogador gastou em Box e registra para onde foi o dinheiro.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {once}=require("node:events");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-admboxes-"));
const DONO="5555555555555555555",OUTRO="5555555555555555556",ANA="2222222222222222222",BIA="2222222222222222223";
Object.assign(process.env,{DB_PATH:path.join(temp,"a.sqlite"),MP_PAYMENTS_ENABLED:"false",BIND_HOST:"127.0.0.1",PORT:"0",ADMIN_DISCORD_IDS:`${DONO},${OUTRO}`,COFRE_IDS:DONO});
const store=require("../src/store"),community=require("../src/community"),boxes=require("../src/boxes"),missions=require("../src/missions");
const {createHttp}=require("../src/http");
let server,base,dono,outro,ana;
const entra=(id,nome,adm)=>{community.syncDiscordProfile({id,username:nome.toLowerCase(),global_name:nome,avatar:null});const s=community.newSession(id,adm);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};};
const ver=async(quem,url="/admin/boxes")=>{const r=await fetch(base+url,{redirect:"manual",headers:{Cookie:quem.cookie}});return {status:r.status,html:await r.text()};};
const manda=async(quem,acao,campos,csrf=quem.csrf)=>{
  const r=await fetch(base+"/admin/boxes/"+acao,{method:"POST",redirect:"manual",headers:{Cookie:quem.cookie,Origin:base,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({csrf,_csrf:csrf,...campos})});
  return {status:r.status,vai:decodeURIComponent(r.headers.get("location")||"")};
};
const compra=(id,r,pedido)=>boxes.comprar(id,r,{pedido,visto:boxes.proximo(id,r).chave});

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  process.env.PUBLIC_BASE_URL=base;
  dono=entra(DONO,"Dono",true);outro=entra(OUTRO,"Outro",true);ana=entra(ANA,"Ana",false);entra(BIA,"Bia",false);
  for(const id of [ANA,BIA]){
    store.run("INSERT INTO wallet_deposits(discord_id,amount_cents,status,created_at,approved_at) VALUES(?,9000,'approved',datetime('now','-30 days'),datetime('now','-30 days'))",id);
    missions.comprarElite(id);
  }
  compra(ANA,"epica","pedido-ana-1");compra(ANA,"rara","pedido-ana-2");compra(BIA,"comum","pedido-bia-1");
});
test.after(()=>{server.close();store.db.close();fs.rmSync(temp,{recursive:true,force:true});});

test("só o dono abre e mexe: jogador e outro administrador ficam de fora",async()=>{
  assert.equal((await ver(ana)).status,403);assert.notEqual((await ver(outro)).status,200);
  assert.doesNotMatch((await ver(outro)).html,/Quem comprou/);
  const antes=boxes.entregas().length;
  for(const q of [ana,outro])for(const a of ["entregar","desfazer","temporada"])assert.equal((await manda(q,a,{valor:"1",para:ANA,raridade:"lendaria",id:"1"})).status,403);
  assert.equal(boxes.entregas().length,antes);assert.equal(store.row("SELECT COUNT(*) v FROM boxes WHERE raridade='lendaria'").v,0);
  assert.notEqual((await manda(dono,"temporada",{para:ANA,raridade:"lendaria"},"0".repeat(64))).status,302,"sem o código da sessão não passa");
  assert.equal(store.row("SELECT COUNT(*) v FROM boxes WHERE raridade='lendaria'").v,0);
});

test("mostra quanto cada jogador gastou e as compras de um só",async()=>{
  const t=(await ver(dono)).html;
  assert.match(t,/Ana[\s\S]*?R\$\s?20,00/);assert.match(t,/Bia[\s\S]*?R\$\s?2,00/);assert.match(t,/R\$\s?22,00/,"total vendido");
  assert.doesNotMatch(t,/style="|onclick=/,"sem estilo nem código solto (CSP)");
  const u=(await ver(dono,"/admin/boxes?jogador="+ANA)).html,c=u.slice(u.indexOf('id="compras"'),u.indexOf("Registrar entrega do dinheiro"));
  assert.match(c,/Compras de Ana/);assert.doesNotMatch(c,/Bia/);
});

test("entrega do dinheiro: não passa do que está livre e dá para desfazer",async()=>{
  assert.match((await manda(dono,"entregar",{valor:"5,00",para:"Instituição"})).vai,/erro=.*livre para entregar/,"comprado agora ainda não está livre");
  store.run("UPDATE box_compras SET criado_em=datetime('now','-8 days')");
  assert.equal(boxes.caixa().falta,2200);
  for(const [valor,erro] of [["abc",/Digite o valor/],["0",/Digite o valor/],["-5",/Digite o valor/],["22,01",/livre para entregar/]])assert.match((await manda(dono,"entregar",{valor,para:"Instituição"})).vai,erro,valor);
  assert.match((await manda(dono,"entregar",{valor:"5,00",para:"Instituição",comprovante:"javascript:alert(1)"})).vai,/https:\/\//);
  assert.match((await manda(dono,"entregar",{valor:"12,50",para:"Instituição <b>"})).vai,/ok=entrega/);
  assert.equal(boxes.caixa().falta,950);
  const t=(await ver(dono)).html;assert.match(t,/Instituição &lt;b&gt;/);assert.match(t,/R\$\s?12,50/);assert.match(t,/1 entrega registrada</);
  const id=boxes.entregas()[0].id;
  assert.match((await manda(dono,"desfazer",{id})).vai,/ok=desfeita/);assert.equal(boxes.caixa().falta,2200);
  assert.match((await manda(dono,"desfazer",{id})).vai,/já foi desfeita/);assert.equal(boxes.caixa().falta,2200);
});

test("Box da temporada: uma Lendária por conta e uma Singularidade só",async()=>{
  assert.match((await manda(dono,"temporada",{para:ANA,raridade:"lendaria"})).vai,/ok=temporada/);
  assert.match((await manda(dono,"temporada",{para:ANA,raridade:"lendaria"})).vai,/já recebeu/);
  assert.match((await manda(dono,"temporada",{para:BIA,raridade:"singularidade"})).vai,/ok=temporada/);
  assert.match((await manda(dono,"temporada",{para:ANA,raridade:"singularidade"})).vai,/já foi entregue/);
  assert.match((await manda(dono,"temporada",{para:ANA,raridade:"epica"})).vai,/erro=/,"as outras não saem por aqui");
  assert.match((await manda(dono,"temporada",{para:"9999999999999999999",raridade:"lendaria"})).vai,/erro=/,"conta que não existe");
});

test("erro aparece num painel no meio da tela, com o motivo e o botão de fechar, sem virar código",async()=>{
  const t=(await ver(dono,"/admin/boxes?erro="+encodeURIComponent("Só tem <i>R$ 1,00</i> livre"))).html;
  assert.match(t,/<dialog class="bh-adm-erro" open[\s\S]*?Só tem &lt;i&gt;R\$ 1,00&lt;\/i&gt; livre[\s\S]*?Fechar<\/button>/);
});
