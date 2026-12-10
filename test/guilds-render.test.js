"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const previousCwd=process.cwd();
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),"bh-guild-render-"));
process.env.DB_PATH=path.join(temporary,"test.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";
process.chdir(temporary); // dotenv must never read the app's real environment.
const community=require("../src/community");
const store=require("../src/store");
const guild={id:7,name:"Void <Arena>",tag:"VOID",description:"Jogue & vença",game_id:"valorant",owner_discord_id:"10000000000000001",owner_name:"Líder",created_at:"2026-11-14 12:00:00",logo_url:"https://images.example.com/void.png",member_count:3};
const members=[
 {discord_id:guild.owner_discord_id,display_name:"Líder",username:"lider",role:"owner",custom_role:"Fundador",is_staff:0},
 {discord_id:"10000000000000002",display_name:"Ana <Staff>",username:"ana",role:"member",custom_role:"Treinadora",is_staff:1},
 {discord_id:"10000000000000003",display_name:"Bruno",username:"bruno",role:"member",custom_role:"Duelista",is_staff:0}
];
const original={};
const fixture={guildsFor:()=>[guild],guildsGroupedByGame:()=>({"valorant":[guild]}),guildMembers:()=>members,member:(_,id)=>members.find(x=>x.discord_id===id),guildLogo:g=>g.logo_url||"",guildChampionships:()=>[{id:11,title:"Copa <Void>",starts_at:"2026-11-13T18:00:00Z",banner_url:"https://images.example.com/cup.png",placement:1,result:"campeao"}],listInvites:()=>[{id:9,expires_at:null,max_uses:1,uses:0,revoked:0}]};
for(const [name,value] of Object.entries(fixture)){original[name]=community[name];community[name]=value;}
const {guildDirectory,guildPage}=require("../web/components/guilds");
const session={userId:guild.owner_discord_id,csrf:"a".repeat(64)};
test.after(()=>{for(const [name,value] of Object.entries(original))community[name]=value;store.db.close();process.chdir(previousCwd);fs.rmSync(temporary,{recursive:true,force:true});});

test("diretório oferece entrar antes de criar e painéis de foto, criação e confirmação",()=>{
 const html=guildDirectory(session);
 assert.ok(html.indexOf('data-bh-open="guild-join"')<html.indexOf('data-bh-open="guild-create"'));
 for(const id of ["guild-join","guild-create","guild-photo-create"]){assert.match(html,new RegExp('<dialog[^>]+id="'+id+'"'));}
 assert.match(html,/Deseja confirmar a entrada na guilda\?/);
 assert.match(html,/data-guild-preview/);
 assert.match(html,/name="logo"[^>]+accept="image\/png,image\/jpeg,image\/webp"/);
 assert.match(html,/guildas\.css/);assert.match(html,/ui\/guildas\.js/);
 assert.match(html,/Void &lt;Arena&gt;/);assert.doesNotMatch(html,/<Arena>/);
});
test("página separa liderança e membros, mostra cargos, logo e histórico",()=>{
 const html=guildPage(guild,session);
 assert.match(html,/<h2>STAFF<\/h2>/);assert.doesNotMatch(html,/<h2>VIBE CODING<\/h2>/,"grupos vazios não ocupam a página");assert.match(html,/data-guild-members="staff"/);assert.match(html,/data-guild-members="members"/);
 assert.match(html,/<a href="\/perfil\/10000000000000002" aria-label="Ver perfil de VOID - Ana &lt;Staff&gt;">VOID - Ana &lt;Staff&gt;<\/a>/);
 assert.doesNotMatch(html,/<div class="bh-gl-title"><h1>Void &lt;Arena&gt;<\/h1><span class="bh-gu-tag">/);
 assert.doesNotMatch(html,/<div class="bh-gl-hero-foot">|<h2>Membros da guilda<\/h2>/);
 assert.match(html,/Treinadora/);assert.match(html,/Duelista/);assert.match(html,/class="bh-guild-layout"/);assert.match(html,/class="bh-player-card"/);
 assert.doesNotMatch(html,/<h2>Histórico de campeonatos<\/h2>/);
 const history=guildPage(guild,session,{tab:"historico"});
 assert.match(history,/Histórico de campeonatos/);assert.match(history,/Copa &lt;Void&gt;/);assert.match(history,/Campeão/);
 assert.match(html,/src="https:\/\/images.example.com\/void.png"/);
 assert.match(html,/data-bh-open="guild-config"/);assert.match(html,/data-bh-open="guild-invite"/);
 assert.match(html,/name="expires_in"/);assert.match(html,/Link indeterminado/);assert.match(html,/Uso único/);
 assert.doesNotMatch(html,/<style|\sstyle=|\sonclick=|<script(?![^>]*\bsrc=)/i);
});
test("visitante e integrante não recebem configuração nem dados dos convites",()=>{
 for(const viewer of [null,{userId:members[2].discord_id,csrf:session.csrf}]){
  const html=guildPage(guild,viewer);
  assert.doesNotMatch(html,/id="guild-config"|id="guild-invite"|action="\/guildas\/convite\/revogar"/);
 }
 assert.match(guildPage(guild,{userId:members[2].discord_id,csrf:session.csrf}),/action="\/guildas\/sair"/);
});
test("troca de identidade preserva a foto até uma escolha explícita e campos externos pertencem ao formulário",()=>{
 const html=guildPage({...guild,logo_url:"/uploads/guildas/7-aabbcc.webp"},session);
 assert.doesNotMatch(html,/name="logo_url"/);
 assert.match(html,/name="remove_logo" form="guild-identity-form" value="1"/);
 const directory=guildDirectory(session);
 assert.match(directory,/name="logo"[^>]+form="guild-create-form"/);
});
