"use strict";
process.env.HIDRA_MIN_APP_VERSION="1.0.0";
// Hidra AC — banimento automático só por arquivo marcado como "Hacker confirmado" (dono, 2026-12-02).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
process.env.DB_PATH=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bhc-autoban-")),"s.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.env.DISCORD_CLIENT_ID="1111111111111111111";
process.env.DISCORD_CLIENT_SECRET="discord-fake-secret-for-testing";
process.env.DISCORD_GUILD_ID="3333333333333333333";
process.env.PUBLIC_BASE_URL="https://blackholecup-bot.squareweb.app";
const community=require("../src/community");
const hidra=require("../src/hidra-ac");
// Frente 3 (dono, 2026-12-02): memória que aprende — PC reincidente, Discord de cheat e sinais fracos somados.
const M=require("../src/hidra-memoria");
const V=require("../src/hidra-veredito");
const D=require("../src/hidra-discord");
const store=require("../src/store");
const org="5555555555555555405";
const hx=s=>crypto.createHash("sha256").update("memoria:"+s).digest("hex");
let n=0;
function pc(parts={}){
  const id="2222222222222227"+String(10+(++n)).padStart(3,"0");
  community.syncDiscordProfile({id,username:"M"+n,global_name:"M"+n,avatar:null});
  const {code}=hidra.createPairCode(id);
  const hwid={machine:hx("m"+n),board:hx("b"+n),disk:hx("d"+n),...parts};
  const {token}=hidra.pair({code,hwid,device_name:"PC-"+n,app_version:"1.0.0"});
  return {id,hwid,token,device:()=>hidra.authDevice("Bearer "+token)};
}
const codes=id=>hidra.findings({status:"all",discordId:id}).map(f=>f.code);

test("PC reincidente: uma peça igual à de um PC banido vira alerta grave e manda para a fila (sem banir)",()=>{
  const a=pc();
  hidra.ban(org,a.id,"Cheat confirmado");
  const b=pc({board:a.hwid.board});
  assert.ok(codes(b.id).includes("HW_LINK_BANNED"));
  const f=hidra.findings({status:"all",discordId:b.id}).find(x=>x.code==="HW_LINK_BANNED");
  assert.equal(f.severity,"high");
  assert.match(f.detail,/placa-mãe igual ao PC de/);
  assert.equal(V.verdictOf(b.id).verdict,"suspeito");
  assert.doesNotThrow(()=>b.device(),"uma peça só não bane");
  // conferir de novo não repete o alerta
  M.checkDevice(store.row("SELECT id FROM hidra_devices WHERE discord_id=?",b.id).id);
  assert.equal(codes(b.id).filter(c=>c==="HW_LINK_BANNED").length,1);
});

test("PC reincidente ao contrário: banir alguém acusa PCs de outras contas que já tinham uma peça igual",()=>{
  const c=pc();
  const d=pc({disk:c.hwid.disk});
  assert.ok(!codes(c.id).includes("HW_LINK_BANNED"),"ninguém banido ainda");
  hidra.ban(org,d.id,"Spoofer");
  const f=hidra.findings({status:"all",discordId:c.id}).find(x=>x.code==="HW_LINK_BANNED");
  assert.ok(f,"c tinha o mesmo disco do banido");
  assert.match(f.detail,/disco/);
  hidra.liftBan(org,d.id);
});

test("Discord de cheat: marcar servidor dá alerta médio aos membros com Hidra; login de novo não repete; quem entra depois recebe",()=>{
  const e=pc(),f=pc();
  const G="9999999999999999001";
  D.saveGuilds(e.id,[{id:G,name:"Loja de Xit FF"}]);
  assert.ok(!codes(e.id).includes("DISCORD_CHEAT_GUILD"),"sem marcar, nada");
  D.markGuild(G,org,{note:"vende painel"});
  const alert=hidra.findings({status:"all",discordId:e.id}).find(x=>x.code==="DISCORD_CHEAT_GUILD");
  assert.ok(alert);assert.equal(alert.severity,"medium");assert.match(alert.detail,/Loja de Xit FF/);
  D.saveGuilds(e.id,[{id:G,name:"Loja de Xit FF"}]);
  assert.equal(codes(e.id).filter(c=>c==="DISCORD_CHEAT_GUILD").length,1,"não repete");
  D.saveGuilds(f.id,[{id:G,name:"Loja de Xit FF"}]);
  assert.ok(codes(f.id).includes("DISCORD_CHEAT_GUILD"),"entrou depois: alerta no login");
});

test("Discord aprendido: servidor com vários banidos vira sugestão; servidor oficial, marcado ou grande demais não",()=>{
  const x=pc(),y=pc(),z=pc();
  const H="9999999999999999002",OWN=process.env.DISCORD_GUILD_ID,BIG="9999999999999999003";
  for(const p of [x,y,z])D.saveGuilds(p.id,[{id:H,name:"Painel Free Fire VIP"},{id:OWN,name:"BLACK HOLE"},{id:BIG,name:"Comunidade Gamer"}]);
  // servidor grande: mais 12 contas sem ban
  for(let i=0;i<12;i++){const o="2222222222222228"+String(100+i);community.syncDiscordProfile({id:o,username:"o"+i,global_name:"o"+i,avatar:null});D.saveGuilds(o,[{id:BIG,name:"Comunidade Gamer"}]);}
  hidra.ban(org,x.id,"Painel");hidra.ban(org,y.id,"Painel");
  const sug=M.learnedGuilds();
  const h=sug.find(g=>g.guild_id===H);
  assert.ok(h,"2 banidos de 3 contas");
  assert.equal(h.banned,2);assert.equal(h.keyword,"painel");
  assert.ok(!sug.some(g=>g.guild_id===OWN),"servidor oficial nunca");
  assert.ok(!sug.some(g=>g.guild_id===BIG),"2 de 15 é pouco");
  D.markGuild(H,org);
  assert.ok(!M.learnedGuilds().some(g=>g.guild_id===H),"marcado sai da sugestão");
  assert.ok(codes(z.id).includes("DISCORD_CHEAT_GUILD"),"z (não banido) recebe o alerta");
});

test("sinais fracos: 8 avisos leves abertos viram Suspeito (7 não); Liberar descarta os leves também",()=>{
  const w=pc();
  for(let i=1;i<=7;i++)hidra.addFindings(w.device(),{findings:[{code:"PROCESS_MATCH",severity:"low",label:"Leve",detail:"leve "+i}]});
  assert.equal(V.verdictOf(w.id).verdict,"limpo");
  hidra.addFindings(w.device(),{findings:[{code:"PROCESS_MATCH",severity:"low",label:"Leve",detail:"leve 8"}]});
  const v=V.verdictOf(w.id);
  assert.equal(v.verdict,"suspeito");assert.equal(v.leves,8);
  assert.equal(V.release(org,w.id),8);
  assert.equal(V.verdictOf(w.id).verdict,"limpo");
});

test("tela: Assinaturas mostra Discord sugerido e marcado; a regra dos limites mostra o campo de leves",()=>{
  const session={userId:org,csrf:"t",name:"Org"};
  const html=require("../web/components/hidra-assinaturas").signaturesTab(session,"/admin/hidra?aba=assinaturas");
  assert.match(html,/Discord de cheat: sugeridos/);
  assert.match(html,/Discord de cheat: marcados/);
  assert.match(html,/Painel Free Fire VIP/);
  assert.match(html,/Arquivos sugeridos/);
  assert.match(require("../web/components/hidra-fila").limitsPanel(session,"/admin/hidra?aba=alertas"),/name="leves"/);
});
