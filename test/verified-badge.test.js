"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-verified-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.chdir(temporary); // dotenv must never read the app's real environment.
const community=require("../src/community");
const store=require("../src/store");
const identity=require("../web/components/identity");
const {adminVerified}=require("../web/components/admin");
const A="10000000000000001",B="10000000000000002";
community.syncDiscordProfile({id:A,username:"ana_void",global_name:"Ana <Void>",avatar:null});
community.syncDiscordProfile({id:B,username:"bruno",global_name:"Bruno 100%",avatar:null});
const session={userId:A,csrf:"a".repeat(64)};
test.after(()=>{store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

test("selo só aparece depois de concedido pelo ADM e sai quando retirado",()=>{
 const card=()=>identity.identityCard({account:community.account(A)});
 assert.doesNotMatch(card(),/bh-id-verified/);
 community.adminSetVerified(A,true,B);
 assert.match(card(),/<h1 class="bh-id-name">Ana &lt;Void&gt;<span class="bh-id-verified" role="img" aria-label="Perfil verificado"/);
 assert.doesNotMatch(card(),/\sstyle=|\son[a-z]+=/i);
 assert.deepEqual(community.verifiedAccounts().map(u=>u.discord_id),[A]);
 community.adminSetVerified(A,false,B);
 assert.doesNotMatch(card(),/bh-id-verified/);
 assert.equal(community.verifiedAccounts().length,0);
});
test("o formulário do jogador não concede nem apaga o selo",()=>{
 community.updateFicha(B,{verified:true,device:"PC"});
 assert.notEqual(community.account(B).profile.verified,true);
 community.adminSetVerified(B,true,A);
 community.updateFicha(B,{device:"Celular"});
 assert.equal(community.account(B).profile.verified,true);
 community.adminSetVerified(B,false,A);
});
test("busca do painel acha por nome, @usuário e ID, sem curinga solto",()=>{
 assert.deepEqual(community.searchAccounts("ana").map(u=>u.discord_id),[A]);
 assert.deepEqual(community.searchAccounts("@bruno").map(u=>u.discord_id),[B]);
 assert.deepEqual(community.searchAccounts(B).map(u=>u.discord_id),[B]);
 assert.deepEqual(community.searchAccounts("%%"),[]);
 assert.deepEqual(community.searchAccounts("100%").map(u=>u.discord_id),[B]);
 assert.deepEqual(community.searchAccounts("a"),[]);
 assert.throws(()=>community.adminSetVerified("10000000000000009",true,A),/Conta não encontrada/);
});
test("tela do painel lista resultado e verificados com formulário protegido",()=>{
 community.adminSetVerified(A,true,B);
 const html=adminVerified(session,"<bruno");
 assert.doesNotMatch(html,/<bruno/);
 const page=adminVerified(session,"bruno");
 assert.match(page,/action="\/admin\/verificado"/);assert.match(page,/name="csrf" value="a{64}"/);
 assert.match(page,/Verificados \(1\)/);assert.match(page,/Ana &lt;Void&gt;/);assert.match(page,/Remover selo/);assert.match(page,/>Verificar</);
});
test("botão de compartilhar aparece só quando pedido e aponta para o perfil público",()=>{
 const account=community.account(A);
 assert.doesNotMatch(identity.identityCard({account}),/bh-id-share/);
 const html=identity.identityCard({account,showShare:true,showConfig:true});
 assert.match(html,/class="bh-id-settings bh-id-share"[^>]*data-bh-open="compartilhar-perfil"/);
 assert.ok(html.indexOf("bh-id-share")>html.indexOf("Configurar perfil"),"compartilhar fica depois da configuração");
 const modal=identity.shareModal(account);
 assert.ok(modal.includes('id="compartilhar-perfil"')&&modal.includes('data-share-path="/perfil/10000000000000001"'));
 assert.match(modal,/data-share-tab="qr"/);assert.match(modal,/data-share-tab="link"/);
 assert.ok(modal.includes('data-src="/perfil/10000000000000001/qr.svg"'));
 assert.ok(modal.includes('href="/perfil/10000000000000001/qr.png" download'));
 assert.doesNotMatch(modal,/\sstyle=|\son[a-z]+=/i);
 assert.doesNotMatch(html,/\sstyle=|\son[a-z]+=/i);
});
test("Busco guilda: aparece no lugar da guilda, trava e some para quem tem guilda",()=>{
 const C="10000000000000003";
 community.syncDiscordProfile({id:C,username:"caio",global_name:"Caio",avatar:null});
 const card=()=>identity.identityCard({account:community.account(C),guild:community.guildsFor(C)[0]||null});
 assert.match(card(),/data-id-noguild data-lfg="0"/);
 community.updateFicha(C,{lfg:"on"});
 assert.match(card(),/data-id-noguild data-lfg="1"><span class="bh-id-lfg">Busco guilda<\/span>/);
 const {myAccount:onlyAccount,settingsPage}=require("../web/components/account");const myAccount=(s,o)=>onlyAccount(s,o)+settingsPage(s,o);
 assert.match(myAccount({userId:C,csrf:"b".repeat(64)}),/name="lfg" value="on" checked>/);
 const created=community.createGuild(C,"Guilda do Caio","CAIO","","valorant");
 assert.ok(!(community.account(C).profile.roles||[]).includes("lfg"),"entrar em guilda apaga o aviso");
 community.updateFicha(C,{lfg:"on"});
 assert.ok(!(community.account(C).profile.roles||[]).includes("lfg"),"com guilda, o servidor ignora a opção");
 const page=myAccount({userId:C,csrf:"b".repeat(64)});
 assert.match(page,/<label class="bh-check" data-locked="1"><input type="checkbox" name="lfg" value="on" disabled>/);
 assert.doesNotMatch(page,/bh-dash-hello/);
 assert.doesNotMatch(card(),/data-id-noguild/);
 assert.ok(created.guild.id>0);
});
test("QR Code: estrutura válida, SVG e PNG bem formados, texto longo recusado",()=>{
 const qr=require("../src/qr");
 const m=qr.matrix("https://blackholecup.com.br/perfil/1234567890123456789");
 assert.equal(m.length,33);assert.ok(m.every(row=>row.length===33));
 for(const [x,y] of [[0,0],[26,0],[0,26]]){ // três marcadores de canto 7x7
  assert.ok(m[y][x]&&m[y+6][x+6]&&m[y+3][x+3]&&!m[y+1][x+1]&&!m[y+5][x+5]);
 }
 assert.equal(m[25][8],true,"módulo escuro fixo");
 assert.ok(qr.svg("oi").startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"'));
 const png=qr.png("oi",4);
 assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 assert.equal(png.readUInt32BE(16),29*4);
 assert.throws(()=>qr.matrix("x".repeat(300)),/longo demais/);
});
test("Setup: salva só tipos conhecidos, aparece na ficha e some ao desmarcar",()=>{
 const D="10000000000000004";
 community.syncDiscordProfile({id:D,username:"duda",global_name:"Duda",avatar:null});
 const {myAccount:onlyAccount,settingsPage}=require("../web/components/account");const myAccount=(s,o)=>onlyAccount(s,o)+settingsPage(s,o);
 const {playerProfile}=require("../web/components/profile");
 const page=()=>myAccount({userId:D,csrf:"d".repeat(64)});
 assert.match(page(),/name="setup_on_mouse" value="on" data-setup-toggle="mouse" data-ph-max="5" data-ph-group="setup">/);
 assert.match(page(),/<div class="bh-fp-setup" data-fp-setup hidden><\/div>/);
 assert.doesNotMatch(playerProfile(D),/bh-fp-setup/);
 community.updateFicha(D,{setup:{mouse:"  LA-1 4K ",keyboard:"GK61 <Yellow>",geladeira:"Frost",monitor:""}});
 assert.deepEqual(community.account(D).profile.setup,{keyboard:"GK61 <Yellow>",mouse:"LA-1 4K"});
 const html=page();
 assert.match(html,/name="setup_on_mouse" value="on" data-setup-toggle="mouse" data-ph-max="5" data-ph-group="setup" checked>/);
 assert.match(html,/name="setup_mouse" maxlength="48" autocomplete="off" placeholder="Modelo do seu mouse" value="LA-1 4K"/);
 assert.match(html,/<small>Teclado<\/small><b>GK61 &lt;Yellow&gt;<\/b>/);
 assert.doesNotMatch(html,/<Yellow>|Frost/);
 assert.match(playerProfile(D),/<small>Mouse<\/small><b>LA-1 4K<\/b>/);
 community.updateFicha(D,{setup:{mouse:"",keyboard:""}});
 assert.equal(community.account(D).profile.setup,undefined);
});
test("página do jogo abre as janelas de guilda ali mesmo; GTA 6 fica Em breve",()=>{
 const requestContext=require("../src/request-context");
 const {gameArea}=require("../web/components/game");
 const viewer={session:{userId:A,csrf:"e".repeat(64)}};
 const valorant=requestContext.run(viewer,()=>gameArea("valorant"));
 assert.doesNotMatch(valorant,/href="\/guildas\?game=/,"nada leva para a tela antiga de guildas");
 // Dono (2026-12-02): no topo do jogo o botão é "Ver guilda" (a sua, ou a lista); criar fica na página de guildas.
 // Página de campeonatos refeita (19 Dez 2026): sem botões de guilda no topo; as janelas continuam na página.
 assert.doesNotMatch(valorant,/data-bh-open="guild-create"/);
 assert.match(valorant,/<dialog[^>]+id="guild-join"/);assert.match(valorant,/<dialog[^>]+id="guild-create"/);assert.match(valorant,/<dialog[^>]+id="guild-photo-create"/);
 assert.match(valorant,/guildas\.css/);assert.match(valorant,/ui\/guildas\.js/);
 assert.match(valorant,/<option value="valorant" selected>/);
 assert.match(valorant,/<option value="gta-vi" disabled>GTA 6 — em breve<\/option>/);
 const visitor=gameArea("valorant");
 assert.match(visitor,/href="\/entrar\?next=%2Fjogo%2Fvalorant%2Fcampeonatos"/);assert.doesNotMatch(visitor,/<dialog[^>]+id="guild-join"/);
 const gta=requestContext.run(viewer,()=>gameArea("gta-vi",{view:"guildas"}));
 assert.match(gta,/<span class="bh-ga-soon">Em breve<\/span>/);assert.match(gta,/chegam em breve/);
 assert.doesNotMatch(gta,/data-bh-open="guild-create"|data-bh-open="guild-join"|Criar guilda/);
 assert.throws(()=>community.createGuild(B,"Vice City","VICE","","gta-vi"),/em breve/);
});
