"use strict";
// Inscrição paga pelo site com PAGAMENTOS DESLIGADOS (MP_PAYMENTS_ENABLED=false).
// Garante que: (a) inscrição paga é recusada e NADA vai para o Mercado Pago;
// (b) o fluxo gratuito continua confirmando na hora, sem cobrança.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-site-paid-off-"));
process.env.DB_PATH=path.join(temp,"off.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";

const store=require("../src/store");
const community=require("../src/community");
const siteRegistration=require("../src/site-registration");
const mp=require("../src/mercadopago");
const {config}=require("../src/config");

const GUILD=process.env.DISCORD_GUILD_ID;
let mpCalls=0;
// Qualquer tentativa de falar com o Mercado Pago no teste é falha de segurança.
mp.checkout=async()=>{mpCalls++;throw new Error("mp.checkout não pode ser chamado com pagamentos desligados");};

let seq=0;
function tournamentWith(feeCents) {
  seq++;
  const t=store.createTournament({
    guildId:GUILD,ownerId:"4444444444444444444",title:"BLACK HOLE OFF "+seq,
    startsAt:new Date(Date.now()+86400000).toISOString(),
    mode:"squad",teamSize:4,capacity:4,feeCents,rounds:3,vehicle:"Livre",
    first:"Troféu",second:"Medalha",mvp:"Destaque"
  });
  // Fixture: evento aberto (gratuito abre normal; pago representa um legado aberto antes da trava).
  store.run("UPDATE tournaments SET status='open' WHERE id=?",t.id);
  return store.tournament(t.id);
}
function captain(discordId) {
  community.syncDiscordProfile({id:discordId,username:"capitao_"+discordId.slice(-3)});
  // Só o líder de guilda inscreve: cada capitão do teste lidera a sua (mesmo jogo do campeonato).
  if(!community.guildsFor(discordId).length)community.createGuild(discordId,"Guilda "+discordId.slice(-4),"G"+discordId.slice(-4),"","legacy");
  return {userId:discordId};
}
function form(t,teamName) {
  return new URLSearchParams({tournament_id:String(t.id),team_name:teamName,teammates:""});
}

test("pagamentos off: inscrição paga é recusada e o Mercado Pago não é chamado",async()=>{
  assert.equal(config.paymentsEnabled,false,"guarda: pagamentos têm que estar desligados no teste");
  const t=tournamentWith(1500);
  const session=captain("2000000000000000001");
  await assert.rejects(()=>siteRegistration.enroll(session,form(t,"VOID OFF")),/não foram liberadas/);
  assert.equal(mpCalls,0,"nenhuma chamada ao Mercado Pago");
  assert.equal(store.counts(t.id).pending,0,"nenhuma reserva de vaga criada");
  assert.equal(store.counts(t.id).confirmed,0);
});

test("pagamentos off: inscrição gratuita continua confirmando na hora",async()=>{
  const t=tournamentWith(0);
  const session=captain("2000000000000000002");
  const result=await siteRegistration.enroll(session,form(t,"VOID GRATIS"));
  assert.equal(result.registration.status,"confirmed");
  assert.equal(result.checkoutUrl,null,"gratuito não tem checkout");
  assert.equal(mpCalls,0);
  assert.equal(store.counts(t.id).confirmed,1);
});

test.after(()=>{store.db.close();fs.rmSync(temp,{recursive:true,force:true});});
