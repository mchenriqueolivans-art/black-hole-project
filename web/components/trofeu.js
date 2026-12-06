"use strict";
/*
 * Troféu oficial (arte do dono, media/trofeu-blackhole.webp, 512x640) em duas larguras pelo srcset. A de 416 px é a
 * mesma arte, só reduzida: cobre tela 3x no celular (o troféu aparece com 136 px) e o PC comum. A de 512 continua
 * para quem precisa dela (PC com tela 2x). `sizes` = largura em que o troféu aparece em cada página
 * (página do campeonato: score.css; ranking do campeonato na guilda: guildas.css).
 */
const {html:h}=require("../../src/security");
const {assetUrl}=require("../../src/static-assets");

function trofeuAttrs(sizes){
  const big=assetUrl("media/trofeu-blackhole.webp");
  return `src="${h(big)}" srcset="${h(assetUrl("media/trofeu-blackhole-416.webp"))} 416w, ${h(big)} 512w" sizes="${h(sizes)}" width="512" height="640"`;
}
module.exports={trofeuAttrs};
