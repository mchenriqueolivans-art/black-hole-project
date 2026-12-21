"use strict";
// Sala do time, amigos por jogo, bloqueio, chat e chave de mata-mata (dono, 2026-12-01).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bh-sala-")),"t.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.BH_PAGAMENTO_SIMULADO="1";
const {config}=require("../src/config");
const store=require("../src/store");
const community=require("../src/community");
const social=require("../src/social");
const squads=require("../src/squads");
const brackets=require("../src/brackets");

let n=0;
// Regra do dono (2026-12-01): só quem é de uma guilda do jogo monta um time.
function room(captain,tid,name){
  const game=store.tournament(tid).game_id;
  if(!community.inGuildOfGame(String(captain),game))community.createGuild(String(captain),"Guilda "+String(captain).slice(-7),"G"+String(captain).slice(-4),"",game);
  return squads.createRoom(captain,tid,name);
}
function user(name="Jogador"){
  const id=String(940000000000000000n+BigInt(++n));
  community.syncDiscordProfile({id,username:"sala"+n,global_name:name+" "+n});
  return id;
}
function cup({fee=500,size=4,cap=12,format="quedas",game="free-fire"}={}){
  const t=store.createTournament({guildId:config.guildId,gameId:game,ownerId:"1",title:"Copa "+(++n),startsAt:"2026-12-05T20:00",
    mode:size===1?"solo":"squad",teamSize:size,capacity:cap,feeCents:fee,rounds:3,first:"R$ 48,00"});
  store.run("UPDATE tournaments SET status='open',format=? WHERE id=?",format,t.id);
  return store.tournament(t.id);
}
const befriend=(g,a,b)=>{social.requestFriend(a,g,b);social.answerFriend(b,g,a,true);};
const ok=(fn,re)=>assert.throws(fn,re);

test("amizade é global (vale para todos os jogos) e precisa ser aceita",()=>{
  const a=user(),b=user();
  social.requestFriend(a,"free-fire",b);
  assert.equal(social.areFriends("free-fire",a,b),false);
  assert.equal(social.friends(b).received.length,1);
  social.answerFriend(b,"free-fire",a,true);
  assert.equal(social.areFriends("free-fire",a,b),true);
  assert.equal(social.areFriends("valorant",a,b),true,"dono (2026-12-02): vale em todos os jogos");
  assert.equal(social.friends(a).friends.length,1);
});

test("amizades antigas por jogo viram uma só; a conversa antiga continua",()=>{
  const a=user(),b=user();
  const [low,high]=a<b?[a,b]:[b,a];
  store.run("INSERT INTO friendships(game_id,low_id,high_id,requested_by,status) VALUES('free-fire',?,?,?,'accepted'),('valorant',?,?,?,'pending')",low,high,a,low,high,a);
  store.run("INSERT INTO chat_messages(channel,sender_id,body,created_at) VALUES(?,?,?,?)",`dm:free-fire:${low}:${high}`,a,"mensagem antiga",Date.now());
  // Simula o módulo recém-carregado.
  delete require.cache[require.resolve("../src/social")];
  const fresh=require("../src/social");
  assert.equal(fresh.areFriends(null,a,b),true);
  assert.equal(store.row("SELECT COUNT(*) n FROM friendships WHERE low_id=? AND high_id=?",low,high).n,1,"uma amizade só");
  assert.equal(fresh.messages(b,null,a)[0].body,"mensagem antiga");
});

test("lista de conversas traz cada guilda com o jogo; canal da guilda por id; mensagens somem em 48h",()=>{
  const a=user(),b=user(),c=user();
  const ff=community.createGuild(a,"Guilda FF "+n,"FF"+n,"","free-fire").guild;
  const va=community.createGuild(a,"Guilda VA "+n,"VA"+n,"","valorant").guild;
  const mine=social.myGuilds(a);
  assert.deepEqual(mine.map(g=>g.gameName).sort(),["Free Fire","VALORANT"].sort());
  social.send(a,null,"g"+va.id,"bora treinar");
  assert.equal(social.messages(a,null,"g"+ff.id).length,0,"cada guilda tem o seu canal");
  assert.equal(social.messages(a,null,"g"+va.id)[0].body,"bora treinar");
  assert.throws(()=>social.messages(c,null,"g"+va.id),/não está nessa guilda/);
  befriend("free-fire",a,b);
  social.send(a,null,b,"oi");
  const old=Date.now()-49*3600*1000;
  store.run("UPDATE chat_messages SET created_at=? WHERE sender_id=?",old,a);
  assert.equal(social.messages(b,null,a).length,0,"passou de 48h, não aparece");
  assert.ok(social.purgeOld()>=2,"e a limpeza apaga do banco");
});

test("busca por nick do jogo e pedido cruzado vira amizade",()=>{
  const a=user(),b=user();
  store.run("INSERT INTO player_profiles(discord_id,game_id,nickname,ingame_id) VALUES(?,?,?,?)",b,"free-fire","RaioFF","8812001");
  assert.equal(social.searchPlayers(a,"free-fire","raio")[0].id,b);
  social.requestFriend(a,"free-fire","8812001");
  social.requestFriend(b,"free-fire",a);
  assert.equal(social.areFriends("free-fire",a,b),true);
});

test("chat entre amigos e da guilda; bloqueio corta conversa e amizade",()=>{
  const a=user(),b=user(),c=user();
  befriend("free-fire",a,b);
  social.send(a,"free-fire",b,"bora copa?");
  assert.equal(social.summary(b,"free-fire").unread,1);
  const msgs=social.messages(b,"free-fire",a);
  assert.equal(msgs[0].body,"bora copa?");
  assert.equal(social.summary(b,"free-fire").unread,0,"ler zera");
  ok(()=>social.send(a,"free-fire",c,"oi"),/não são amigos/);
  social.block(b,a);
  assert.equal(social.areFriends("free-fire",a,b),false);
  ok(()=>social.requestFriend(a,"free-fire",b),/Não foi possível/);
});

test("sala: convite de 15 s, quem aceita entra na próxima vaga, 30 s para chamar de novo",()=>{
  const t=cup();
  const cap=user("Cap"),x=user(),y=user(),z=user(),stranger=user();
  for(const p of [x,y,z])befriend("free-fire",cap,p);
  const r=room(cap,t.id,"Void Squad");
  const now=Date.now();
  const res=squads.invite(cap,r.id,[x,y,z,stranger],now);
  assert.equal(res.sent.length,3);
  assert.match(res.skipped[0].reason,/não é seu amigo/);
  const inv=squads.pendingInvites(y,now)[0];
  assert.equal(inv.you_pay,125,"R$ 5 dividido em 4");
  squads.respond(y,inv.id,"accept",now+1000);
  assert.equal(squads.view(cap,r.id).slots[1].member.id,y,"primeiro a aceitar vira titular 2");
  // convite de x vence em 15 s sem resposta: some do popup e vira cartão no chat privado (dono, 2026-12-03)
  const xInv=squads.pendingInvites(x,now)[0].id;
  assert.equal(squads.pendingInvites(x,now+16000).length,0,"popup sumiu");
  const card=social.messages(x,"all",cap).find(m=>m.kind==="squad_invite");
  assert.ok(card,"cartão no chat");
  assert.equal(card.squad.canAnswer,true);
  assert.equal(card.squad.team,"Void Squad");
  assert.equal(social.messages(cap,"all",x).find(m=>m.kind==="squad_invite").squad.canAnswer,false,"capitão só vê aguardando");
  squads.respond(x,xInv,"accept",now+17000);
  assert.ok(squads.view(cap,r.id).slots.some(s=>s.member&&s.member.id===x),"aceitou pelo chat e entrou");
  assert.equal(social.messages(x,"all",cap).find(m=>m.kind==="squad_invite").squad.status,"accepted");
  // z também foi para o chat; chamar z de novo antes de 30 s é ignorado; depois de 30 s volta o popup e o cartão antigo deixa de valer
  const zCard=social.messages(z,"all",cap).find(m=>m.kind==="squad_invite");
  assert.equal(squads.invite(cap,r.id,[z],now+20000).sent.length,0);
  assert.equal(squads.invite(cap,r.id,[z],now+31000).sent.length,1);
  assert.equal(squads.chatInviteView(z,zCard.squad.id).status,"cancelled");
  // quem não é amigo (só guilda) não recebe no chat: o convite só vence
});

test("sala completa: prêmio, pagamento simulado dividido e confirmação na chave",()=>{
  const t=cup();
  const cap=user(),a=user(),b=user(),c=user(),extra=user(),late=user();
  for(const p of [a,b,c,extra,late])befriend("free-fire",cap,p);
  const r=room(cap,t.id,"Time Pago");
  const now=Date.now();
  squads.invite(cap,r.id,[a,b,c,extra,late],now);
  for(const p of [a,b,c,extra])squads.respond(p,squads.pendingInvites(p,now)[0].id,"accept",now+500);
  const v=squads.view(cap,r.id);
  assert.equal(v.filled,4);
  assert.equal(v.slots[4].member.id,extra,"o quinto vira reserva");
  assert.equal(squads.pendingInvites(late,now+600).length,0,"convite que sobrou é cancelado");
  ok(()=>squads.pay(a,r.id),/divisão do prêmio/);
  squads.setPrize(cap,r.id,"advanced",20);
  assert.equal(squads.view(cap,r.id).slots[0].member.prize,Math.round(4800*0.4),"dono 20% + 20% de titular");
  ok(()=>squads.pay(extra,r.id),/titulares/);
  for(const p of [cap,a,b])squads.pay(p,r.id);
  assert.equal(squads.view(cap,r.id).room.status,"open");
  const last=squads.pay(c,r.id);
  assert.equal(last.confirmed,true);
  const reg=store.registration(last.registration_id);
  assert.equal(reg.status,"confirmed");
  assert.equal(reg.team_name,"Time Pago");
  ok(()=>room(a,t.id,"Outro"),/já está/);
});

test("popup: bloquear pelo convite recusa e impede novos convites",()=>{
  const t=cup({fee:0});
  const cap=user(),p=user();
  befriend("free-fire",cap,p);
  const r=room(cap,t.id,"Livre");
  squads.invite(cap,r.id,[p]);
  squads.respond(p,squads.pendingInvites(p)[0].id,"block");
  assert.equal(social.isBlocked(cap,p),true);
  assert.equal(squads.invite(cap,r.id,[p],Date.now()+60000).sent.length,0);
});

test("chave espelhada: BYE passa direto e vencedor avança",()=>{
  const t=cup({fee:0,size:1,cap:8,format:"mata-mata"});
  const caps=[user(),user(),user(),user(),user()];
  for(const c of caps){const r=room(c,t.id,"T"+c.slice(-3));squads.setPrize(c,r.id,"equal");squads.confirmFree(c,r.id);}
  const b=brackets.build(t.id);
  assert.equal(b.size,8);
  assert.equal(b.rounds.map(r=>r.name).join(","),"Quartas,Semifinal,Final");
  const byes=b.rounds[0].matches.filter(m=>m.bye).length;
  assert.equal(byes,3);
  const real=b.rounds[0].matches.find(m=>m.a&&m.b);
  const after=brackets.setWinner(t.id,1,real.slot,real.a.reg,"admin");
  assert.equal(after.rounds[0].matches[real.slot].winner,real.a.reg);
  assert.ok(after.rounds[1].matches.some(m=>(m.a&&m.a.reg===real.a.reg)||(m.b&&m.b.reg===real.a.reg)));
});

test("chave mostra um time confirmado aguardando adversário",()=>{
  const t=cup({fee:0,size:1,cap:8,format:"mata-mata"}),captain=user();
  const r=room(captain,t.id,"Primeiro time");
  squads.setPrize(captain,r.id,"equal");squads.confirmFree(captain,r.id);
  const html=require("../web/components/squad").bracketPage({userId:captain,isAdmin:false},store.tournament(t.id),{canWatch:true});
  assert.match(html,/id="quedas"/,"aba Quedas no lugar de Partidas (dono, 12 Dez)");
  assert.match(html,/Primeiro time/);
  assert.doesNotMatch(html,/<span class="bh-ch-round is-gold">Campeão<\/span>/);
  assert.doesNotMatch(html,/aria-label="venceu"/);
  assert.match(html,/href="#quedas"/);
  assert.match(html,/href="#cronograma"/);
  assert.match(html,/href="#times"/);
  assert.doesNotMatch(html,/href="#historico"/,"Histórico entrou em Partidas");
  assert.match(html,/href="#premiacao"/);
  assert.match(html,/Troféu em disputa/);
});

test("central do mata-mata mostra confronto e histórico somente após resultado real",()=>{
  const t=cup({fee:0,size:1,cap:2,format:"mata-mata",game:"valorant"});
  const a=user(),b=user();
  for(const [captain,name] of [[a,"Hidra Cup"],[b,"Leviatan"]]){
    const r=room(captain,t.id,name);
    squads.setPrize(captain,r.id,"equal");squads.confirmFree(captain,r.id);
  }
  const page=()=>require("../web/components/squad").bracketPage({userId:a,isAdmin:true},store.tournament(t.id),{canWatch:true});
  const before=page();
  assert.match(before,/Hidra Cup/);
  assert.match(before,/Leviatan/);
  assert.doesNotMatch(before,/Resultado aguardando confirmação/,"cartões de partida saíram (dono, 12 Dez)");
  assert.doesNotMatch(before,/data-pick=|bh-live-org/,"a chave n\u00e3o \u00e9 operada nesta p\u00e1gina (dono, 12 Dez)");
  const final=brackets.build(t.id).rounds.at(-1).matches[0];
  brackets.setWinner(t.id,final.round,final.slot,final.a.reg,"admin");
  const after=page();
  assert.match(after,/data-p="1"><div class="bh-pod-card">[^]*?Hidra Cup/,"campeão no 1º lugar do pódio");
  assert.match(after,/Campeão desta edição/);
});

test("sala do time no jeito do lobby: tela cheia, perfil, código, carteira, cartões e Prêmio · botão · Inscrição (dono, 21 Dez 2026)",()=>{
  const t=cup({fee:500,size:4,game:"valorant"});
  const cap=user("Capitão");
  const r=room(cap,t.id,"Void Five");
  const requestContext=require("../src/request-context");
  const pages=require("../web/components/squad");
  const html=requestContext.run({session:{userId:cap,csrf:"x",name:"Capitão"},path:"/sala/"+r.id},()=>pages.roomPage({userId:cap,csrf:"x",name:"Capitão"},r.id));
  assert.match(html,/<div class="bh-sala is-tl" data-room="\d+" data-game="valorant"/,"cor do jogo pelo data-game");
  assert.doesNotMatch(html,/class="bh-header|<footer/,"tela cheia, sem cabeçalho e rodapé do site");
  assert.match(html,/data-tl-copy="\d+"/,"perfil copia o ID");
  assert.match(html,/href="\/jogo\/valorant\/campeonatos">‹ Voltar <b>\/\/ Campeonatos<\/b>/);
  assert.match(html,/Código da equipe<\/span><b data-sala-code-text data-masked="BH-••••••">BH-••••••<\/b>/,"código escondido por padrão");
  assert.doesNotMatch(html,new RegExp(">"+r.code+"<"),"o código não aparece na tela");
  assert.match(html,/data-tl-saldo="R\$/,"carteira com olhinho");
  assert.match(html,/<em class="is-y">Copa \d+<\/em><em>VALORANT<\/em><em>Por quedas<\/em>/);
  assert.match(html,/data-sala-pbox[^]*data-sala-cta[^]*data-sala-ibox/,"Prêmio · botão · Inscrição");
  assert.match(html,/data-tl-chat/,"chat do time no canto");
  assert.match(html,/sala-time\.css/);
  // A sala de espera do launcher continua no layout dela.
  const lobby=requestContext.run({session:{userId:cap,csrf:"x"},path:"/launcher/sala"},()=>pages.roomPage({userId:cap,csrf:"x"},r.id,{lobby:true}));
  assert.match(lobby,/class="bh-sala is-sd is-lobby"/);
  assert.doesNotMatch(lobby,/sala-time\.css/);
});

test("personagens dos cartões da sala existem e estão registrados",()=>{
  const {assetUrl}=require("../src/static-assets");
  for(const [g,k] of [["free-fire",4],["valorant",5],["fortnite",4],["fate-trigger",4],["superhero",4]])
    for(let i=1;i<=k;i++){
      const f="images/sala-"+g+"-"+i+".webp";
      assert.ok(fs.existsSync(path.join(__dirname,"..","web",f)),f);
      assert.ok(assetUrl(f),f+" registrado");
    }
  const js=fs.readFileSync(path.join(__dirname,"..","web","ui","sala.js"),"utf8");
  assert.match(js,/TL_ART=\{"free-fire":4,"valorant":5,"fortnite":4,"fate-trigger":4,"superhero":4\}/);
});
