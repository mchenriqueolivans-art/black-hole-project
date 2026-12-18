"use strict";
/* Criar campeonato pelo jogador (dono, 17 Dez 2026): taxa de R$ 1,00, rascunho, anti-cheat, API presa ao campeonato. */
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {once}=require("node:events");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-criar-")),"c.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.BIND_HOST="127.0.0.1";process.env.PORT="0";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const store=require("../src/store");
const licensing=require("../src/licensing");
const C=require("../src/criar-campeonato");
const {createHttp}=require("../src/http");

const ana="2222222222222227701",bia="2222222222222227702";
let server,base,sAna,sBia;
function signIn(id,name){community.syncDiscordProfile({id,username:name,global_name:name,avatar:null});const s=community.newSession(id,false);return {cookie:"winnerscup_session="+s.token,csrf:s.csrf};}
const get=(url,s)=>fetch(base+url,{redirect:"manual",headers:s?{Cookie:s.cookie}:{}});
const post=(url,fields,s)=>{
  const body=new URLSearchParams({csrf:s.csrf});
  for(const [k,v] of Object.entries(fields))for(const x of [].concat(v))body.append(k,x);
  return fetch(base+url,{method:"POST",redirect:"manual",headers:{Cookie:s.cookie,"Content-Type":"application/x-www-form-urlencoded"},body});
};
const futuro=(dias=3)=>{const d=new Date(Date.now()+dias*86400000);const p=n=>String(n).padStart(2,"0");return d.getUTCFullYear()+"-"+p(d.getUTCMonth()+1)+"-"+p(d.getUTCDate())+"T12:00";};
const campos=(extra={})=>({title:"Copa dos Players",game:"free-fire",formato:"pontos",modo:"squad4",capacity:"16",rounds:"3",fee:"0",
  first:"R$ 100",second:"R$ 50",third:"",mvp:"",dia:[futuro(3),futuro(4)],auto_inicio:"1",resultado:"manual",anticheat:"sem",...extra});
const pagarTaxa=id=>{const o=licensing.createOrder(id,C.SLUG);licensing.confirmOrderPayment(o.id,"teste-"+o.id);return o.id;};

test.before(async()=>{
  server=createHttp();if(!server.listening)await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
  sAna=signIn(ana,"Ana Criadora");sBia=signIn(bia,"Bia Criadora");
});
test.after(()=>server.close());

test("a taxa existe: produto de R$ 1,00",()=>{
  const p=licensing.product(C.SLUG);
  assert.ok(p&&p.active);assert.equal(Number(p.price_cents),100);
});

test("a tela /criar pede login e abre para quem entrou, com as duas abas",async()=>{
  const anon=await get("/criar");
  assert.equal(anon.status,302,"visitante vai para o login");
  const r=await get("/criar",sAna);
  assert.equal(r.status,200);
  const html=await r.text();
  assert.match(html,/Criar campeonato/);assert.match(html,/data-tab="anticheat"/);assert.match(html,/Anti-cheat/);
  assert.match(html,/Quem vencer, venceu/);assert.match(html,/Por pontuação/);assert.match(html,/Duelo 1x1/);
  assert.match(html,/Pague a taxa para criar/,"sem crédito o botão final fica travado");
  assert.match(html,/name="csrf"/);
});

test("sem pagar a taxa não cria campeonato",async()=>{
  const antes=store.row("SELECT COUNT(*) n FROM campeonato_jogador").n;
  const r=await post("/criar",campos(),sAna);
  assert.equal(r.status,402);
  assert.match(await r.text(),/taxa de R\$ 1,00/);
  assert.equal(store.row("SELECT COUNT(*) n FROM campeonato_jogador").n,antes);
});

test("com a taxa paga cria como rascunho e o crédito é gasto uma vez só",async()=>{
  const order=pagarTaxa(ana);
  assert.equal(C.creditoLivre(ana),order);
  const r=await post("/criar",campos(),sAna);
  assert.equal(r.status,200);
  const html=await r.text();
  assert.match(html,/Copa dos Players/);assert.match(html,/Publicar e abrir inscrições/);
  const row=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=?",ana);
  assert.equal(row.order_id,order);assert.equal(row.formato,"pontos");assert.equal(JSON.parse(row.dias_json).length,2);
  const t=store.row("SELECT * FROM tournaments WHERE id=?",row.tournament_id);
  assert.equal(t.status,"draft");assert.equal(String(t.owner_id),ana);assert.equal(t.game_id,"free-fire");
  assert.equal(t.mode,"squad");assert.equal(Number(t.players_per_team),4);assert.equal(Number(t.capacity),16);
  assert.equal(t.prize_third,"A definir","prêmio vazio vira A definir");
  assert.equal(C.creditoLivre(ana),null,"o crédito acabou");
  const de=await post("/criar",campos({title:"Segunda copa"}),sAna);
  assert.equal(de.status,402,"não dá para criar duas com um pagamento");
});

test("só o dono vê e publica o rascunho",async()=>{
  const row=store.row("SELECT tournament_id id FROM campeonato_jogador WHERE owner_id=?",ana);
  assert.equal((await get("/criar/meu/"+row.id,sBia)).status,404);
  const fora=await post("/criar/publicar",{id:String(row.id)},sBia);
  assert.equal(fora.status,404);
  assert.equal(store.row("SELECT status FROM tournaments WHERE id=?",row.id).status,"draft");
  const ok=await post("/criar/publicar",{id:String(row.id)},sAna);
  assert.equal(ok.status,302);
  assert.equal(store.row("SELECT status FROM tournaments WHERE id=?",row.id).status,"open");
});

test("validação: nome, banner, datas e formato errados são recusados sem gastar a taxa",async()=>{
  pagarTaxa(bia);
  for(const [extra,re] of [
    [{title:"ab"},/nome do campeonato/],
    [{banner:"http://x.com/a.png"},/HTTPS/],
    [{dia:[]},/data e a hora/],
    [{dia:[futuro(5),futuro(4)]},/em ordem/],
    [{dia:["2020-01-01T12:00"]},/futuro/],
    [{formato:"duelo",game:"free-fire"},/formato/],
    [{formato:"vence",modo:"solo",capacity:"1"},/Vagas/],
    [{fee:"abc"},/inscrição inválido/]
  ]){
    const r=await post("/criar",campos(extra),sBia);
    assert.equal(r.status,400,JSON.stringify(extra));
    assert.match(await r.text(),re,JSON.stringify(extra));
  }
  assert.ok(C.creditoLivre(bia),"o crédito continua inteiro");
});

test("anti-cheat: sem assinatura do HIDRA Security recusa e não gasta a taxa; sem anti-cheat passa",async()=>{
  const r=await post("/criar",campos({anticheat:"com"}),sBia);
  assert.equal(r.status,402);
  assert.match(await r.text(),/HIDRA Security/);
  assert.ok(C.creditoLivre(bia));
});

test("anti-cheat: com o HIDRA Security ativo o campeonato nasce ligado a uma sala do painel",async()=>{
  const dani="2222222222222227704",s=signIn(dani,"Dani");
  const o=licensing.createOrder(dani,"hidra-controle-7-dias");licensing.confirmOrderPayment(o.id,"teste-ac-"+o.id);
  pagarTaxa(dani);
  const page=await (await get("/criar?aba=anticheat",s)).text();
  assert.match(page,/HIDRA Security ativo até/);
  const r=await post("/criar",campos({anticheat:"com",title:"Copa limpa"}),s);
  assert.equal(r.status,200);
  const row=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=?",dani);
  assert.equal(row.anticheat,1);assert.ok(row.sala_id,"sala criada no painel");
  assert.match(await r.text(),/Anti-cheat ligado/);
});

test("solo = 16 vagas de jogador; valorant só mata-mata/duelo e duelo trava em solo",async()=>{
  const r=await post("/criar",campos({game:"valorant",formato:"duelo",modo:"squad5",capacity:"16"}),sBia);
  assert.equal(r.status,400);assert.match(await r.text(),/só Solo/);
  const ok=await post("/criar",campos({game:"valorant",formato:"duelo",modo:"solo",capacity:"16",dia:futuro(6)}),sBia);
  assert.equal(ok.status,200);
  const t=store.row("SELECT t.* FROM tournaments t JOIN campeonato_jogador c ON c.tournament_id=t.id WHERE c.owner_id=? ORDER BY t.id DESC",bia);
  assert.equal(t.mode,"solo");assert.equal(t.category,"duelo");assert.equal(Number(t.capacity),16);
});

test("API: a chave do jogador só enxerga o campeonato dele e usa a API de resultados que já existia",async()=>{
  const cara=signIn("2222222222222227703","Caio");
  pagarTaxa("2222222222222227703");pagarTaxa("2222222222222227703");
  const um=await post("/criar",campos({resultado:"api",title:"Copa com API"}),cara);
  assert.equal(um.status,200);
  const html=await um.text();
  const token=/value="(bhr_[A-Za-z0-9_-]{43})"/.exec(html);
  assert.ok(token,"a chave aparece na tela, uma vez");
  assert.match(html,/Authorization: Bearer bhr_/);
  assert.match(html,/\/api\/v1\/campeonatos\/\d+\/times/);
  const row=store.row("SELECT * FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id DESC","2222222222222227703");
  assert.ok(!JSON.stringify(store.row("SELECT * FROM game_api_keys WHERE id=?",row.api_key_id)).includes(token[1]),"só o hash fica no banco");
  const outro=await post("/criar",campos({resultado:"api",title:"Outra copa"}),cara);
  assert.equal(outro.status,200);
  const rows=store.all("SELECT tournament_id id FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id","2222222222222227703");
  const [a,b]=rows.map(r=>r.id);
  const view=id=>fetch(base+"/api/v1/campeonatos/"+id+"/times",{headers:{Authorization:"Bearer "+token[1]}});
  assert.equal((await view(a)).status,200,"o campeonato da chave");
  assert.equal((await view(b)).status,404,"outro campeonato do mesmo jogador e jogo");
  // Campeonato do site, de outro dono, no mesmo jogo.
  const oficial=store.createTournament({guildId:"3333333333333333333",ownerId:"5555555555555555555",title:"Copa oficial",gameId:"free-fire",
    startsAt:"2027-03-01T00:00:00.000Z",mode:"squad",teamSize:2,capacity:16,feeCents:0,rounds:1});
  assert.equal((await view(oficial.id)).status,404,"não vê campeonato oficial");
});

test("girar a chave invalida a anterior",async()=>{
  const cara="2222222222222227703",s=signIn(cara,"Caio");
  const row=store.row("SELECT tournament_id id FROM campeonato_jogador WHERE owner_id=? ORDER BY tournament_id",cara);
  const antes=store.row("SELECT api_key_id k FROM campeonato_jogador WHERE tournament_id=?",row.id).k;
  const r=await post("/criar/chave",{id:String(row.id)},s);
  assert.equal(r.status,200);
  const depois=store.row("SELECT api_key_id k FROM campeonato_jogador WHERE tournament_id=?",row.id).k;
  assert.notEqual(antes,depois);
  assert.ok(store.row("SELECT revoked_at FROM game_api_keys WHERE id=?",antes).revoked_at,"a antiga foi revogada");
});

test("pagar a taxa pela carteira: sem saldo volta para /criar com erro, e o produto passa pela rota",async()=>{
  const r=await post("/loja/carteira",{slug:C.SLUG,origem:"criar"},sBia);
  assert.equal(r.status,302);
  assert.match(r.headers.get("location"),/^\/criar\?(erro|pago)/);
});

test("porcentagem do organizador: 0 a 100, guardada com o campeonato",async()=>{
  const eva="2222222222222227705",s=signIn(eva,"Eva");
  pagarTaxa(eva);
  const ruim=await post("/criar",campos({organizador_pct:"150"}),s);
  assert.equal(ruim.status,400);assert.match(await ruim.text(),/0 a 100/);
  assert.ok(C.creditoLivre(eva),"a taxa não foi gasta");
  const ok=await post("/criar",campos({organizador_pct:"15",fee:"5"}),s);
  assert.equal(ok.status,200);
  assert.equal(store.row("SELECT organizador_pct p FROM campeonato_jogador WHERE owner_id=?",eva).p,15);
});
