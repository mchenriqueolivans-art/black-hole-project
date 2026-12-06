"use strict";
// Cartão de jogador desenhado no servidor (dono, 2026-12-06).
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bh-card-"));
process.env.DB_PATH=path.join(temp,"card.sqlite");
process.env.MP_PAYMENTS_ENABLED="false";

const {cardName}=require("../web/components/player-hub");
const card=require("../src/player-card");

test("nome do cartão junta espaços repetidos e caracteres invisíveis",()=>{
  assert.equal(cardName("!                       DEFEAT 嘿"),"! DEFEAT 嘿");
  assert.equal(cardName("ㅤㅤ Ana​ ⠀ Void "),"Ana Void");
  assert.equal(cardName("   "),"Jogador");
});

test("desenha um PNG 1080x1350 com nome em chinês, emoji e sem foto",async()=>{
  assert.ok(card.available(),"biblioteca de desenho instalada");
  const png=await card.draw({name:"! DEFEAT 嘿 🔥",handle:"@defeat",guild:"[AC] BLACK HOLE",lfg:true,roles:["Coach"],
    stats:[[2,"campeonatos"],[1,"títulos"],[1,"pódios"],[598,"abates"]],
    medals:[{name:"Fundador",tier:"rara",tierName:"Rara",icon:"M2 18l3-10 5 5 2-8 2 8 5-5 3 10zM2 21h20"}],url:"blackholecup.com.br/@defeat"},null);
  assert.deepEqual([...png.subarray(0,4)],[0x89,0x50,0x4e,0x47]);
  assert.equal(png.readUInt32BE(16),1080);assert.equal(png.readUInt32BE(20),1350);
});

test("jogador inexistente não tem cartão",async()=>{
  assert.equal(await card.pngFor("99999999999999999"),null);
});
