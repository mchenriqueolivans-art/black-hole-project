"use strict";
// Criar campeonato pelo jogador (dono, 17 Dez 2026): /criar. Duas abas (Campeonato e Anti-cheat), resumo ao vivo e
// um botão final. A taxa é R$ 1,00 (carteira ou Pix). Sem JavaScript a página continua inteira (todos os passos
// aparecem um embaixo do outro) e o servidor valida do mesmo jeito (src/criar-campeonato.js).
const c=require("./index");
const {html:h,money,fmtDayTime}=require("../../src/security");
const {config}=require("../../src/config");
const {assetUrl}=require("../../src/static-assets");
const C=require("../../src/criar-campeonato");
const games=require("../../src/games");
const types=require("../../src/tournament-types");

const ICO={
  trophy:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  check:'<path d="m5 12 5 5L20 7"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  hand:'<path d="M8 12V5a1.5 1.5 0 0 1 3 0v6M11 11V3.5a1.5 1.5 0 0 1 3 0V11M14 11V5a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6 7-2.5 0-4-1.3-5.2-3.2L4 14a1.5 1.5 0 0 1 2.4-1.7L8 14"/>',
  plug:'<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/>',
  copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
};
const ico=(k,s=20)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;
const hidden=(session)=>`<input type="hidden" name="csrf" value="${h(session.csrf)}">`;

/** Prompt pronto para o jogador colar na IA (ou ler): usa a API de resultados da BLACK HOLE (a mesma dos campeonatos oficiais). */
/** Situação do campeonato em português (nunca a palavra do banco, em inglês). */
function statusPt(t){
  const st=String(t&&t.status||"");
  if(st==="draft")return "Rascunho";
  if(st==="open")return "Inscrições abertas";
  if(st==="cancelled")return "Cancelado";
  let fim=false;try{fim=Boolean(require("../../src/painel-campeonato").encerrado(t));}catch{fim=false;}
  return fim?"Encerrado":"Em andamento";
}
function promptApi({base,token,jogo="o meu jogo",nome="o meu campeonato",id}){
  const tk=token||"SUA_CHAVE_AQUI",cid=id||"ID_DO_CAMPEONATO";
  return `Você é um(a) desenvolvedor(a) sênior. Quero que ${jogo} envie sozinho os resultados de ${nome} para a plataforma BLACK HOLE, queda por queda, sem ninguém digitar nada.

AUTENTICAÇÃO (nas duas chamadas)
Authorization: Bearer ${tk}
A chave é secreta e vale só para este campeonato (número ${cid}). Guarde em variável de ambiente no servidor do jogo, nunca no cliente nem no GitHub.

1) LER OS TIMES (uma vez, antes de cada queda)
GET ${base}/api/v1/campeonatos/${cid}/times
Devolve {"ok":true,"queda_da_vez":1,"times":[{"inscricao":123,"nome":"Time Alfa","jogadores":[{"jogador":456,"nick":"Fulano"}]}]}
Use "inscricao" (time) e "jogador" (id) exatamente como vierem. "queda_da_vez" é a queda que pode ser enviada agora.

2) ENVIAR O RESULTADO (ao fim de cada queda)
POST ${base}/api/v1/resultados   (Content-Type: application/json, até 64 KB)
{
  "campeonato": ${cid},
  "queda": 1,
  "envio": "ID-UNICO-DESTE-ENVIO",
  "times": [
    { "inscricao": 123, "colocacao": 1, "jogadores": [ { "jogador": 456, "kills": 7 }, { "jogador": 457, "kills": 3 } ] },
    { "inscricao": 124, "colocacao": 2, "jogadores": [ { "jogador": 458, "kills": 2 } ] }
  ]
}
Regras: todos os times confirmados entram, cada um com colocação única (1 = campeão da queda); "kills" do time = soma dos jogadores; "envio" é um id novo por queda (6 a 64 letras, números, _ . : -). Repetir o MESMO envio com o MESMO conteúdo é seguro (devolve "repetido"); o mesmo "envio" com outro conteúdo dá 409. As quedas vão em ordem (1, 2, 3...).

RESPOSTAS
200 {"ok":true,"publicado":true} = publicado. 401 = chave errada ou trocada. 404 = campeonato não é deste token. 409 "nao_iniciado" = o organizador ainda não iniciou o campeonato (espere); "queda_fora_de_ordem" = mande a queda da vez. 422 = dado inválido (leia "mensagem"). 429 = muitas chamadas, espere 1 minuto. Em 5xx ou timeout, tente de novo com espera crescente (2 s, 4 s, 8 s; no máximo 5 vezes). Em 4xx não repita: corrija.

TESTE RÁPIDO (curl)
curl -H "Authorization: Bearer ${tk}" ${base}/api/v1/campeonatos/${cid}/times

ENTREGUE
1) o código que lê os times e envia o resultado ao fim de cada queda; 2) o tratamento de falha de rede e de 4xx/5xx; 3) como testar sem publicar de verdade (rode só o GET primeiro).`;
}
const baseUrl=()=>(config.publicBaseUrl||"https://blackholecup.com.br").replace(/\/+$/,"");
// Ícone de cada estilo (traço 24x24, dourado), para bater o olho e entender sem ler (dono, 18 Dez 2026).
const ICO_FMT=Object.freeze({
  vence:"M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4",
  pontos:"M4 20h16M7 16v-4M12 16V8M17 16V5",
  eliminacao:"M3 5h18M6 10h12M9 15h6M11 20h2",
  matchpoint:"M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z",
  chave:"M3 4h5v4H3zM3 16h5v4H3zM8 6h3v12H8M11 12h4M15 10h6v4h-6z",
  liga:"M4 6h16v14H4zM4 10h16M10 10v10M4 15h16",
  relampago:"M13 2L4 14h7l-1 8 9-12h-7z",
  duelo:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v4M12 13v4M7 12h4M13 12h4"
});
const icoFmt=(id,s=26)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${ICO_FMT[id]||ICO_FMT.chave}"/></svg>`;
// Ilustrações douradas do passo Formato (dono, 18 Dez 2026): desenho próprio em SVG, sem imagem baixada.
// Todas usam o degradê #crGold (definido uma vez no passo 2) e o mesmo quadro 120x80.
const SVG_DEFS=`<svg class="cr-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
  <linearGradient id="crGold" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="80"><stop offset="0" stop-color="#fff1c2"/><stop offset=".45" stop-color="#e8b84e"/><stop offset="1" stop-color="#8a5a14"/></linearGradient>
  <linearGradient id="crGoldSoft" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="80"><stop offset="0" stop-color="#e8b84e" stop-opacity=".55"/><stop offset="1" stop-color="#8a5a14" stop-opacity=".15"/></linearGradient>
</defs></svg>`;
const ART_TXT='font-family="Orbitron,Archivo,sans-serif" font-weight="900" text-anchor="middle" fill="#1a1206"';
const louro=`<path d="M38 70C25 61 22 44 30 30" fill="none" stroke="url(#crGold)" stroke-width="2.2" stroke-linecap="round"/>${[[31,62,-50],[27,53,-30],[26,44,-12],[28,36,8]].map(([x,y,r])=>`<ellipse cx="${x}" cy="${y}" rx="3.2" ry="6.5" transform="rotate(${r} ${x} ${y})"/>`).join("")}`;
const ARTE=Object.freeze({
  vence:`<g fill="url(#crGold)"><path d="M46 10h28v18a14 14 0 0 1-28 0z"/><path d="M46 14h-7a7 7 0 0 0 7 11M74 14h7a7 7 0 0 1-7 11" fill="none" stroke="url(#crGold)" stroke-width="3"/><rect x="57" y="42" width="6" height="10"/><rect x="49" y="52" width="22" height="5" rx="1.5"/><rect x="45" y="58" width="30" height="8" rx="2"/>${louro}<g transform="translate(120 0) scale(-1 1)">${louro}</g></g>`,
  pontos:`<g fill="url(#crGold)"><rect x="46" y="18" width="28" height="54" rx="2"/><rect x="16" y="34" width="29" height="38" rx="2"/><rect x="75" y="44" width="29" height="28" rx="2"/></g><text x="60" y="44" font-size="20" ${ART_TXT}>1</text><text x="30.5" y="58" font-size="15" ${ART_TXT}>2</text><text x="89.5" y="64" font-size="15" ${ART_TXT}>3</text>`,
  eliminacao:`<g fill="url(#crGold)"><path d="M20 10h80l-6 11H26z"/><path d="M31 25h58l-6 11H37z"/><path d="M42 40h36l-6 11H48z"/><path d="M52 55h16l-4 8h-8z"/></g><path d="M60 64v10M55 69l5 5 5-5" fill="none" stroke="url(#crGold)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  matchpoint:`<g fill="none" stroke="url(#crGold)" stroke-width="4"><circle cx="60" cy="40" r="31"/><circle cx="60" cy="40" r="20"/></g><circle cx="60" cy="40" r="10" fill="url(#crGold)"/><path d="M60 2v12M60 66v12M22 40h12M86 40h12" stroke="url(#crGold)" stroke-width="3" stroke-linecap="round"/>`,
  chave:`<g fill="url(#crGold)"><rect x="10" y="8" width="24" height="10" rx="2"/><rect x="10" y="26" width="24" height="10" rx="2"/><rect x="10" y="44" width="24" height="10" rx="2"/><rect x="10" y="62" width="24" height="10" rx="2"/><rect x="50" y="17" width="24" height="10" rx="2"/><rect x="50" y="53" width="24" height="10" rx="2"/><path d="M92 34l4 6 5-9 5 9 4-6-2 13H94z"/></g><path d="M34 13h8v18h-8M42 22h8M34 49h8v18h-8M42 58h8M74 22h8v36h-8M82 40h8" fill="none" stroke="url(#crGold)" stroke-width="2.4"/>`,
  liga:`<g fill="url(#crGoldSoft)" stroke="url(#crGold)" stroke-width="1.5"><rect x="14" y="8" width="92" height="18" rx="4"/><rect x="14" y="31" width="92" height="18" rx="4"/><rect x="14" y="54" width="92" height="18" rx="4"/></g><g fill="url(#crGold)"><path d="M22 21l2-7 3 3 3-5 3 5 3-3 2 7z"/><path d="M22 44l2-7 3 3 3-5 3 5 3-3 2 7z" opacity=".75"/><path d="M22 67l2-7 3 3 3-5 3 5 3-3 2 7z" opacity=".55"/></g><g font-family="Orbitron,Archivo,sans-serif" font-weight="800" fill="#f6dc93" font-size="8"><text x="46" y="20">#1</text><text x="46" y="43">#2</text><text x="46" y="66">#3</text><text x="99" y="20" text-anchor="end">320</text><text x="99" y="43" text-anchor="end">280</text><text x="99" y="66" text-anchor="end">240</text></g>`,
  relampago:`<circle cx="60" cy="40" r="32" fill="url(#crGoldSoft)"/><path d="M68 4L36 44h20l-6 32 34-44H64z" fill="url(#crGold)"/>`,
  duelo:`<g stroke="url(#crGold)" stroke-linecap="round"><path d="M38 60L86 10M82 60L34 10" stroke-width="6"/><path d="M30 50l16 16M90 50L74 66" stroke-width="5"/><path d="M26 72l7-7M94 72l-7-7" stroke-width="8"/></g>`
});
const arte=(id,cls="cr-fmt-art")=>`<svg class="${cls}" viewBox="0 0 120 80" aria-hidden="true" focusable="false">${ARTE[id]||ARTE.chave}</svg>`;
// Arte dos dois modos, maior e apagando para a esquerda.
const ARTE_MOD=Object.freeze({
  svs:`<g fill="url(#crGold)"><path d="M28 10l20 7v17c0 17-9 28-20 34-11-6-20-17-20-34V17z"/><path d="M92 10l20 7v17c0 17-9 28-20 34-11-6-20-17-20-34V17z"/></g><text x="60" y="47" font-size="16" font-family="Orbitron,Archivo,sans-serif" font-weight="900" text-anchor="middle" fill="url(#crGold)">VS</text><path d="M28 18l13 4.5v11c0 11-6 18.5-13 22.5-7-4-13-11.5-13-22.5v-11zM92 18l13 4.5v11c0 11-6 18.5-13 22.5-7-4-13-11.5-13-22.5v-11z" fill="none" stroke="#1a1206" stroke-opacity=".55" stroke-width="2"/><path d="M28 30l2.4 4.9 5.4.8-3.9 3.8.9 5.3-4.8-2.5-4.8 2.5.9-5.3-3.9-3.8 5.4-.8zM92 30l2.4 4.9 5.4.8-3.9 3.8.9 5.3-4.8-2.5-4.8 2.5.9-5.3-3.9-3.8 5.4-.8z" fill="#1a1206" fill-opacity=".6"/>`,
  br:`<path d="M8 36a32 26 0 0 1 64 0c-5-4-11-4-16 0-5-4-11-4-16 0-5-4-11-4-16 0-5-4-11-4-16 0z" fill="url(#crGold)"/><path d="M9 36l31 30M24 36l16 30M40 36v30M56 36L40 66M71 36L40 66" stroke="url(#crGold)" stroke-width="1.2"/><circle cx="40" cy="66" r="3.5" fill="url(#crGold)"/><path d="M40 69v8" stroke="url(#crGold)" stroke-width="3" stroke-linecap="round"/><path d="M84 18l28-6 5 1-4 3-28 6-7 5h-3l3-6zM96 15l-6-7h4l9 5M98 20l-2 7h3l5-8" fill="url(#crGold)"/>`
});
// Os três passos curtos do "Como funciona" de cada estilo, com ícone.
const PASSO_ICO=Object.freeze({
  quedas:"M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  soma:"M4 20h16M7 16v-4M12 16V8M17 16V5",
  coroa:"M3 18l2-10 5 4 2-7 2 7 5-4 2 10z",
  meta:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  corte:"M3 5h18M6 10h12M9 15h6M11 20h2",
  vs:"M4 6l4 12 4-12M20 7c-1-1-2-1-4-1-2 0-3 1-3 3s6 2 6 5-1 3-3 3c-2 0-3 0-4-1",
  sobe:"M12 20V5M6 11l6-6 6 6",
  raio:"M13 2L4 14h7l-1 8 9-12h-7z",
  topo:"M7 4h10v5a5 5 0 0 1-10 0zM8 21h8M12 17v4"
});
const PASSOS=Object.freeze({
  vence:[["quedas","Jogue a queda"],["topo","Fique em 1º"],["coroa","Leve o título"]],
  pontos:[["quedas","Jogue as quedas"],["soma","Some os pontos"],["coroa","Maior pontuação vence"]],
  eliminacao:[["quedas","Jogue a queda"],["corte","Últimos saem"],["coroa","Último de pé vence"]],
  matchpoint:[["quedas","Jogue as quedas"],["meta","Chegue à meta"],["coroa","Primeiro na meta vence"]],
  chave:[["vs","Confronto"],["sobe","Quem vence avança"],["coroa","Vença a final"]],
  liga:[["quedas","Dispute as rodadas"],["soma","Some os pontos"],["coroa","Lidere a tabela"]],
  relampago:[["raio","Jogos rápidos"],["sobe","Quem vence avança"],["coroa","Vença a final"]],
  duelo:[["vs","1 contra 1"],["sobe","Quem vence avança"],["coroa","Vença a final"]]
});
const icoPasso=id=>`<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${PASSO_ICO[id]}"/></svg>`;
const passosHtml=id=>(PASSOS[id]||[]).map(([ic,t],i)=>`${i?'<i class="cr-flow-seta" aria-hidden="true">&rarr;</i>':""}<span class="cr-flow-p"><span class="cr-flow-ico">${icoPasso(ic)}</span><small>${h(t)}</small></span>`).join("");
function cartaoFormato(f){
  return `<label class="cr-card cr-fmt" data-formato="${h(f.id)}" data-mods="${h(f.mods.join(" "))}" data-generos="${h(f.generos.join(" "))}"${f.solo?' data-solo="1"':""}${f.quedas?` data-quedas="${f.rounds}"`:""}${f.matchpoint?' data-matchpoint="1"':""}${f.chave==="quedas"?' data-pontua="1"':f.chave==null?' data-chave-auto="1"':""} data-rounds="${Number(f.rounds)||1}">
    <input type="radio" name="formato" value="${h(f.id)}" required>
    <span class="cr-card-in"><span class="cr-fmt-pic">${arte(f.id)}</span><span class="cr-fmt-ico" hidden>${icoFmt(f.id)}</span><span class="cr-fmt-txt"><b><i class="cr-dot" aria-hidden="true"></i>${h(f.nome)}</b><small>${h(f.resumo)}</small></span><em class="cr-fmt-rec" hidden>Recomendado</em></span>
    <template data-fmt-como>${passosHtml(f.id)}</template><template data-fmt-nota>${h(f.exemplo||"")}</template></label>`;
}
// Passo 2 começa aqui: Squad vs Squad (confronto direto) ou Battle Royale (todos na mesma partida).
function modulos(){
  return `<div class="cr-mods" role="radiogroup" aria-label="Modo">
    <label class="cr-card cr-mod" data-modulo="svs"><input type="radio" name="modulo" value="svs" required>
      <span class="cr-card-in"><i class="cr-dot" aria-hidden="true"></i><span class="cr-mod-txt"><b>Squad vs Squad</b><small>Confronto direto entre times.</small></span><svg class="cr-mod-art" viewBox="0 0 120 80" aria-hidden="true" focusable="false">${ARTE_MOD.svs}</svg></span></label>
    <label class="cr-card cr-mod" data-modulo="br"><input type="radio" name="modulo" value="br" required>
      <span class="cr-card-in"><i class="cr-dot" aria-hidden="true"></i><span class="cr-mod-txt"><b>Battle Royale</b><small>Todos na mesma partida, pontos por colocação e abates.</small><i data-mod-off hidden>Não existe neste jogo.</i></span><svg class="cr-mod-art" viewBox="0 0 120 80" aria-hidden="true" focusable="false">${ARTE_MOD.br}</svg></span></label>
  </div>`;
}
function tamanhos(){
  return `<div class="cr-sizes" data-sizes hidden><span class="cr-label"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6"/></svg><span data-sizes-label>Tamanho da equipe</span></span>
    <div class="cr-chips">${C.MODOS.map(m=>`<label class="cr-chip cr-modo" data-modo="${h(m.id)}" data-vagas="${m.vagas}" data-unidade="${h(m.unidade)}" data-size="${m.size}"><input type="radio" name="modo" value="${h(m.id)}" required><span data-svs="${m.size}x${m.size}" data-br="${h(m.size>3?"Squad "+m.size:m.nome)}">${h(m.nome)}</span></label>`).join("")}</div><small class="cr-total" data-total hidden></small></div>`;
}
// Passo Pontuação (dono, 18 Dez 2026): Padrão Black Hole marcado; Só colocação, Kill Race ou tabela própria.
// Mesmo visual do Formato: cartão preto com ilustração dourada e bolinha; embaixo, o painel da tabela de pontos.
const ARTE_PT=Object.freeze({
  ff:`<circle cx="52" cy="44" r="25" fill="url(#crGold)"/><circle cx="52" cy="44" r="18" fill="none" stroke="#1a1206" stroke-opacity=".45" stroke-width="2"/><path d="M40 8l12 14 12-14" fill="none" stroke="url(#crGold)" stroke-width="6" stroke-linejoin="round"/><text x="52" y="52" font-size="22" ${ART_TXT}>1</text><g fill="none" stroke="url(#crGold)" stroke-width="3" stroke-linecap="round"><circle cx="94" cy="56" r="11"/><path d="M94 40v8M94 64v8M78 56h8M102 56h8"/></g>`,
  colocacao:ARTE.pontos,
  kill:`<g fill="none" stroke="url(#crGold)" stroke-width="4" stroke-linecap="round"><circle cx="50" cy="40" r="26"/><circle cx="50" cy="40" r="11"/><path d="M50 4v14M50 62v14M14 40h14M72 40h14"/></g><text x="98" y="34" font-size="18" font-family="Orbitron,Archivo,sans-serif" font-weight="900" text-anchor="middle" fill="url(#crGold)">+1</text>`,
  personalizada:`<g stroke="url(#crGold)" stroke-width="4" stroke-linecap="round"><path d="M30 10v60M60 10v60M90 10v60"/></g><g fill="url(#crGold)" stroke="#1a1206" stroke-width="2"><rect x="21" y="42" width="18" height="12" rx="4"/><rect x="51" y="18" width="18" height="12" rx="4"/><rect x="81" y="52" width="18" height="12" rx="4"/></g>`
});
const MIRA=`<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>`;
// Painel da tabela em grupos com nome (dono, 18 Dez 2026): Ponto de vitória (1º), Colocação do time (2º em
// diante) e Abate. edit=true troca os números por casinhas para a pontuação personalizada.
function gruposPontos(tabela,abate,edit){
  // Tabela no estilo das ligas: duas colunas, 1º a 12º, linhas alternadas, "VITÓRIA!" no 1º (dono, 18 Dez 2026).
  const pts=pos=>Number(tabela[pos]||0);
  const val=pos=>edit?`<input type="number" min="0" max="1000" value="${pts(pos)}" data-pos="${pos}" aria-label="Pontos do ${pos}º lugar" inputmode="numeric" disabled>`:`<b>${pts(pos)}</b>`;
  const rows=Array.from({length:12},(_,i)=>i+1).map(pos=>`<li${pos===1?' class="is-vit"':""}><span>${pos===1?"VITÓRIA!":pos+"º lugar"}</span><em>${val(pos)}<small>PTS</small></em></li>`).join("");
  const ab=edit?`<input type="number" name="pontos_abate" min="0" max="100" value="${abate}" aria-label="Pontos por abate" inputmode="numeric" disabled>`:`<b>${abate?"+"+abate:"0"}</b>`;
  return `<ol class="cr-ptl">${rows}</ol>
    <div class="cr-ptp-abate${abate||edit?"":" is-zero"}">${MIRA}<span class="cr-ptg-t">Abate</span>${ab}<small>${abate||edit?"PTS por abate":"não vale"}</small></div>`;
}
function painelPontos(p){
  if(p.id==="kill")return `<div class="cr-ptp"><div class="cr-ptp-grupos"><p class="cr-ptp-vazio"><b>Colocação não vale ponto.</b>Só os abates contam: quem mais elimina, mais pontua.</p><div class="cr-ptp-abate">${MIRA}<span class="cr-ptg-t">Abate</span><b>+${p.abate}</b><small>PTS por abate</small></div></div></div>`;
  return `<div class="cr-ptp"><div class="cr-ptp-grupos">${gruposPontos(p.tabela,p.abate,false)}</div></div>`;
}
function pontuacao(){
  const ff=Object.entries(C.TABELA_FF).map(([p,v])=>`${p}:${v}`).join("\n");
  return `<div class="cr-pontua" data-pontua-box>
    <div class="cr-pts">${C.PONTUACOES.map(p=>`<label class="cr-card cr-pt" data-pt="${h(p.id)}"><input type="radio" name="pontuacao" value="${h(p.id)}"${p.id==="ff"?" checked":""} required>
      <span class="cr-card-in"><span class="cr-fmt-pic">${`<svg class="cr-fmt-art" viewBox="0 0 120 80" aria-hidden="true" focusable="false">${ARTE_PT[p.id]||""}</svg>`}</span><span class="cr-fmt-txt"><b><i class="cr-dot" aria-hidden="true"></i>${h(p.nome)}</b><small>${h(p.resumo)}</small></span>${p.id==="ff"?'<em class="cr-fmt-rec">Padrão</em>':""}</span>
      ${p.tabela?`<template data-pt-tabela>${painelPontos(p)}</template>`:""}</label>`).join("")}</div>
    <div class="cr-pt-ver" data-pt-ver></div>
    <div class="cr-pt-custom" data-pt-custom hidden>
      <div class="cr-ptp"><div class="cr-ptp-grupos is-edit">${gruposPontos(Object.fromEntries(Array.from({length:12},(_,i)=>[i+1,C.TABELA_FF[i+1]||0])),1,true)}</div></div>
      <input type="hidden" name="tabela" value="${h(ff)}" disabled>
    </div>
  </div>
  <p class="cr-help cr-pt-sem" data-pt-sem hidden>Este estilo é decidido no confronto: quem vence avança. Não precisa de tabela de pontos.</p>`;
}
function cartaoJogo(g,marcado=false){
  const art=c.GAME_ART&&c.GAME_ART[g.id],th=art&&(art.thumb||art);
  const src=assetUrl(th?th.src:"images/jogo-"+g.id+".webp");
  return `<label class="cr-card cr-game" data-game="${h(g.id)}" data-nome="${h(g.name)}" data-genero="${h(types.genreOf(g.id))}">
    <input type="radio" name="game" value="${h(g.id)}" required${marcado?" checked":""}>
    <span class="cr-card-in"><img src="${h(src)}" alt="" loading="lazy" decoding="async"><span class="cr-game-shade" aria-hidden="true"></span><b>${h(g.name)}</b></span></label>`;
}

const MEDALHAS=[["first","1º lugar","gold","1"],["second","2º lugar","silver","2"],["third","3º lugar","bronze","3"],["mvp","MVP","mvp","★"]];
function premios(){
  // Dinheiro e item separados (dono, 18 Dez 2026): o dinheiro é pago pelo caixa; o item, por fora. Pode ter os dois.
  return `<div class="cr-prizes">${MEDALHAS.map(([name,label,k,sym])=>`<div class="cr-prize is-${k}" role="group" aria-label="Prêmio do ${label}"><span class="cr-prize-top"><span class="cr-medal">${sym}</span><b>${label}</b></span>
    <label class="cr-prize-rs"><span aria-hidden="true">R$</span><input class="cr-input" name="${name}_rs" inputmode="decimal" maxlength="12" placeholder="${name==="first"?"100":"0"}" autocomplete="off" aria-label="Dinheiro do ${label} em reais"></label>
    <input class="cr-input" name="${name}" maxlength="90" placeholder="+ item (opcional). Ex.: skin" autocomplete="off" aria-label="Item do ${label}"></div>`).join("")}</div>
    <p class="cr-prize-note">Dinheiro: só o número, e ele sai do caixa do campeonato para o saldo de quem ganhar. Item (skin, diamantes...) você entrega por fora. O 1º lugar precisa de um dos dois.</p>`;
}

/** Aba Campeonato: passos de 1 a 6. */
function abaCampeonato(ac){
  // Carrossel (dono, 18 Dez 2026): cartões com a arte do jogo, os 4 principais primeiro; a fila anda de lado
  // um cartão por vez, pelas setas ou sozinha a cada 5 s, igual à vitrine da aba Jogos.
  const PRIMEIROS=["fate-trigger","valorant","gta-vi","fortnite"];
  const so=ac&&ac.soJogo?games.findGame(ac.soJogo):null;
  const gamesList=so?[so]:[...games.GAMES].sort((a,b)=>{const ia=PRIMEIROS.indexOf(a.id),ib=PRIMEIROS.indexOf(b.id);return (ia<0?99:ia)-(ib<0?99:ib);});
  return `<section class="cr-pane" data-pane="campeonato" id="campeonato">
  <ol class="cr-steps" data-steps aria-label="Passos"><li data-go="1">Básico</li><li data-go="2">Formato</li><li data-go="3">Disputa</li><li data-go="4">Pontuação</li><li data-go="5">Prêmios</li><li data-go="6">Cronograma</li><li data-go="7">Resultados</li><li data-go="8">Anti-cheat</li></ol>

  ${SVG_DEFS}
  <fieldset class="cr-step" data-step="1"><legend><em>1</em> O básico</legend>
    <label class="cr-label" for="cr-title">Nome do campeonato</label>
    <input class="cr-input" id="cr-title" name="title" required minlength="3" maxlength="80" placeholder="Ex.: VOID CUP · Abertura" autocomplete="off" autofocus>
    <span class="cr-label cr-label-jogo">SELECIONE O JOGO:</span>
    <div class="cr-gcar" data-gcar>
      <button type="button" class="cr-gcar-arrow" data-gcar-dir="-1" aria-label="Jogos anteriores">&#8249;</button>
      <div class="cr-gcar-view"><div class="cr-games cr-gcar-track" data-gcar-track>${gamesList.map(g=>cartaoJogo(g,Boolean(so))).join("")}</div></div>
      <button type="button" class="cr-gcar-arrow" data-gcar-dir="1" aria-label="Mais jogos">&#8250;</button>
    </div>
    <div class="cr-fim">
      <div class="cr-fim-campos"><span class="cr-label">Banner</span>
      <div class="cr-banner">
        <label class="cr-pick"><input type="radio" name="banner_modo" value="oficial" checked><span>Arte oficial do jogo <small>(recomendado)</small></span></label>
        <label class="cr-pick"><input type="radio" name="banner_modo" value="meu"><span>Meu banner <small>(link HTTPS)</small></span></label>
        <input class="cr-input" name="banner" type="url" maxlength="1000" placeholder="https://..." data-banner-url hidden>
      </div></div>
      <div class="cr-nav"><span></span><button type="button" class="cr-btn" data-next>Continuar</button></div>
    </div>
  </fieldset>

  <fieldset class="cr-step" data-step="2"><legend><em>2</em> Como o campeonato funciona</legend>
    ${modulos()}
    <div class="cr-estilos" data-estilos hidden><span class="cr-sec">Formato de disputa</span>
      <div class="cr-gcar cr-fcar" data-fcar>
        <button type="button" class="cr-gcar-arrow" data-gcar-dir="-1" aria-label="Estilos anteriores">&#8249;</button>
        <div class="cr-gcar-view"><div class="cr-fmts cr-gcar-track" data-gcar-track>${C.FORMATOS.map(cartaoFormato).join("")}</div></div>
        <button type="button" class="cr-gcar-arrow" data-gcar-dir="1" aria-label="Mais estilos">&#8250;</button>
      </div>
      <div class="cr-fmt-info" data-fmt-info hidden aria-live="polite">
        <div class="cr-fi-txt"><span class="cr-fmt-info-ico" data-fmt-info-ico></span><div><b>Como funciona: <span data-fmt-info-nome></span></b><small data-fmt-info-resumo></small></div></div>
        <div class="cr-flow" data-fmt-info-como></div>
        <p class="cr-fi-nota"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg><span data-fmt-info-nota></span></p>
      </div>
    </div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="3"><legend><em>3</em> Configuração da disputa</legend>
    <div class="cr-opts" data-opts hidden>
    ${tamanhos()}
    <div class="cr-vagas" data-vagas-box><label class="cr-label" for="cr-capacity"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6"/></svg><span data-vagas-label>Vagas</span></label>
      <div class="cr-num"><button type="button" class="cr-num-b" data-num="-1" aria-label="Menos vagas">&minus;</button><input class="cr-input cr-short" id="cr-capacity" name="capacity" type="number" min="2" max="${C.MAX_VAGAS}" value="16" required inputmode="numeric"><button type="button" class="cr-num-b" data-num="1" aria-label="Mais vagas">+</button></div><small class="cr-num-u" data-vagas-unit>times</small>
      <p class="cr-help" data-vagas-help>Solo: vagas de jogadores. Duo em diante: vagas de times.</p></div>
    </div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="4"><legend><em>4</em> Pontuação</legend>
    ${pontuacao()}
    <div class="cr-opts cr-opts-quedas">
    <div class="cr-quedas" data-quedas-box hidden><label class="cr-label" for="cr-rounds"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/></svg>Quedas</label>
      <div class="cr-num"><button type="button" class="cr-num-b" data-num="-1" aria-label="Menos quedas">&minus;</button><input class="cr-input cr-short" id="cr-rounds" name="rounds" type="number" min="1" max="20" value="3" inputmode="numeric"><button type="button" class="cr-num-b" data-num="1" aria-label="Mais quedas">+</button></div><small class="cr-num-u">partidas</small></div>
    <div class="cr-meta" data-meta-box hidden><label class="cr-label" for="cr-meta"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/></svg>Meta</label>
      <div class="cr-num"><button type="button" class="cr-num-b" data-num="-5" aria-label="Menos pontos">&minus;</button><input class="cr-input cr-short" id="cr-meta" name="match_pontos" type="number" min="10" max="1000" value="80" inputmode="numeric" disabled><button type="button" class="cr-num-b" data-num="5" aria-label="Mais pontos">+</button></div><small class="cr-num-u">pontos</small></div>
    </div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="5"><legend><em>5</em> Inscrição e premiação</legend>
    <div class="cr-money">
      <div class="cr-pay">
        <div class="cr-payb"><label class="cr-payb-t" for="cr-fee"><span class="cr-payb-ico"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v4c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 10v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4M4 14v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4"/></svg></span>Valor da inscrição</label>
          <div class="cr-money-field"><input class="cr-input" id="cr-fee" name="fee" type="number" min="0" max="10000" step="0.01" value="0" inputmode="decimal"><span>R$</span></div>
          <p class="cr-payb-h"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8v.01"/></svg>Coloque 0 para inscrição grátis.</p></div>
        <div class="cr-payb"><label class="cr-payb-t" for="cr-pct"><span class="cr-payb-ico"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 5L5 19M7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM16.5 18a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/></svg></span>Porcentagem do organizador</label>
          <div class="cr-money-field"><input class="cr-input" id="cr-pct" name="organizador_pct" type="number" min="0" max="100" step="1" value="10" inputmode="numeric"><span>%</span></div>
          <p class="cr-payb-h"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8v.01"/></svg>Quanto você fica do total arrecadado. O resto vai para a premiação.</p></div>
      </div>
      <div class="cr-calc" data-calc aria-live="polite">
        <span class="cr-calc-t"><span class="cr-payb-ico"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 20v-6M12 20V9M19 20V4"/></svg></span>Soma das inscrições</span>
        <div class="cr-calc-line"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6"/></svg><span data-calc-conta>16 vagas × R$ 0,00</span><b data-calc-total>R$ 0,00</b></div>
        <div class="cr-calc-line is-me"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 1 1-3-6.7M21 5l-9 9-3-3"/></svg><span data-calc-pct>Você fica com 10%</span><b data-calc-org>R$ 0,00</b></div>
        <div class="cr-calc-line is-prize"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9c-2-4-6-4-6-1.5S9 9 12 9zM12 9c2-4 6-4 6-1.5S15 9 12 9z"/></svg><span>Sobra para a premiação</span><b data-calc-premio>R$ 0,00</b></div></div>
    </div>
    <span class="cr-sec">Premiação</span>${premios()}
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="6"><legend><em>6</em> Cronograma</legend>
    <div class="cr-crono">
      <div class="cr-crono-top"><span class="cr-crono-t"><span class="cr-payb-ico"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg></span>Dias do campeonato</span>
        <small>Horário de Brasília. O Dia 1 é o início.</small><span class="cr-crono-soma" data-crono-soma hidden></span></div>
      <div class="cr-crono-atalhos" data-atalhos><span>Atalhos <em data-atalho-dia>· Dia 1</em></span>
        <button type="button" data-qd="0">Hoje</button><button type="button" data-qd="1">Amanhã</button><button type="button" data-qd="sab">Sábado</button><button type="button" data-qd="dom">Domingo</button><i></i>
        <button type="button" data-qt="18:00">18:00</button><button type="button" data-qt="19:00">19:00</button><button type="button" data-qt="20:00">20:00</button><button type="button" data-qt="21:00">21:00</button><button type="button" data-qt="22:00">22:00</button></div>
      <ol class="cr-days" data-days>
        <li class="cr-day is-sel"><span class="cr-day-dot">1</span><div class="cr-day-card"><span class="cr-day-n">Dia 1 · início</span><div class="cr-when"><input class="cr-input cr-d" inputmode="numeric" maxlength="10" placeholder="dd/mm/aaaa" autocomplete="off" data-d required aria-label="Data do Dia 1"><input class="cr-input cr-t" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" data-t required aria-label="Hora do Dia 1"><input type="hidden" name="dia" data-dia></div><div class="cr-day-q" data-day-q><button type="button" class="cr-num-b" data-dq="-1" aria-label="Menos quedas neste dia">&minus;</button><b data-dq-n>3</b><button type="button" class="cr-num-b" data-dq="1" aria-label="Mais quedas neste dia">+</button><small>quedas</small><input type="hidden" name="dia_quedas" data-dq-v value="3"></div><button type="button" class="cr-x" aria-label="Tirar este dia" hidden>×</button></div></li>
      </ol>
      <button type="button" class="cr-day-add" data-add-day><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg> Adicionar dia</button>
    </div>
    <input type="hidden" name="auto_inicio" value="1">
    <div class="cr-auto"><div class="cr-auto-h"><span class="cr-payb-ico"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg></span><div><b>O campeonato anda sozinho</b><small>Você não precisa abrir nada no horário.</small></div></div>
      <ol class="cr-auto-p">
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 4l14 8-14 8z"/></svg></span><div><b>Começa na hora</b><small>No horário do Dia 1 as inscrições fecham e a Queda 1 abre.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/></svg></span><div><b>Queda fecha com o resultado</b><small>Pela API o jogo envia sozinho. No manual você lança tudo numa tela só.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2"/></svg></span><div><b>Próxima abre sozinha</b><small>Mesmo dia: na hora. Dia seguinte: no horário daquele dia.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg></span><div><b>Pódio no fim</b><small>Na última queda o campeonato encerra e o ranking final é publicado.</small></div></li>
      </ol></div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  <fieldset class="cr-step" data-step="7"><legend><em>7</em> Como entram os resultados</legend>
    <div class="cr-grid cr-two">
      <label class="cr-card cr-res"><input type="radio" name="resultado" value="manual" checked>
        <span class="cr-card-in"><i>${ico("hand",26)}</i><b>Manual</b><small>Você lança o resultado de cada partida. Simples e sem código.</small></span></label>
      <label class="cr-card cr-res"><input type="radio" name="resultado" value="api">
        <span class="cr-card-in"><i>${ico("plug",26)}</i><b>Automático com API</b><small>O seu jogo manda os resultados sozinho. O campeonato anda sem você.</small></span></label>
    </div>
    <div class="cr-api" data-api hidden>
      <button type="button" class="cr-apicopy" data-copy="[data-prompt]">
        <span class="cr-payb-ico"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M16 18l6-6-6-6M8 6l-6 6 6 6"/></svg></span>
        <span class="cr-apicopy-t"><b>Como gerar uma API do seu jogo</b><small>Clique para copiar o prompt pronto. Cole numa IA ou mande para quem faz o jogo.</small></span>
        <span class="cr-apicopy-st" data-copy-st><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg><span>Copiar</span></span>
      </button>
      <textarea class="cr-code" readonly hidden tabindex="-1" aria-hidden="true" data-prompt>${h(promptApi({base:baseUrl()}))}</textarea>
      <ol class="cr-auto-p cr-api-mods">
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 9h11v11H9zM5 15H4V4h11v1"/></svg></span><div><b>1. Copie o prompt</b><small>No botão acima. Ele explica tudo o que o jogo precisa fazer.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 8V4M8 4h8M5 8h14v11H5zM9 13h.01M15 13h.01M9 17h6"/></svg></span><div><b>2. Cole na IA</b><small>ChatGPT, Claude ou o dev do jogo escreve o código que envia o resultado.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 7a4 4 0 1 1-3.5 6L4 20.5V17h3v-3h3l1.5-1.5A4 4 0 0 1 15 7zM17 9h.01"/></svg></span><div><b>3. Coloque o token</b><small>Ao criar o campeonato você recebe a chave secreta. Ela aparece uma vez só.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 22V4M4 4h13l-2 4 2 4H4"/></svg></span><div><b>4. Pronto</b><small>No fim de cada queda o jogo envia, o ranking atualiza e a próxima queda abre.</small></div></li>
      </ol>
      <label class="cr-label" for="cr-api-url">API do seu jogo <small>(opcional, para ler o histórico depois)</small></label>
      <input class="cr-input" id="cr-api-url" name="api_url" type="url" maxlength="300" placeholder="https://api.meujogo.com/partidas">
    </div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><button type="button" class="cr-btn" data-next>Continuar</button></div>
  </fieldset>

  ${passoAnticheat(ac)}
  </section>`;
}

/** Passo 7 (na hora de criar): com ou sem anti-cheat, e a compra do HIDRA Security (o painel é pago pelo organizador; o jogador baixa de graça). */
function passoAnticheat({acesso,planos,aviso}){
  const tem=acesso&&acesso.ok;
  const vida=acesso&&acesso.ate>=Date.parse("2900-01-01");
  const status=tem?`<p class="cr-ok">${ico("check",16)} ${acesso.staff?"Acesso da organização":vida?"HIDRA Security vitalício ativo":"HIDRA Security ativo até "+h(fmtDayTime(new Date(Number(acesso.ate)).toISOString()))}</p>`:"";
  const [sem,vit]=planos;
  const preco=p=>p?money(p.price_cents):"";
  // Planos como escolha (dono, 18 Dez 2026): o semanal já vem marcado e um botão só leva ao plano escolhido.
  const card=(p,tipo)=>p?`<label class="cr-plan${tipo==="vit"?" is-best":""}">
      <input type="radio" name="plano_ac" value="${h(p.slug)}" data-href="/loja/checkout?plano=${encodeURIComponent(p.slug)}" data-nome="${tipo==="vit"?"vitalício":"semanal"}" data-preco="${h(preco(p))}"${tipo==="vit"?"":" checked"}>
      ${tipo==="vit"?'<span class="cr-tag">MELHOR CUSTO</span>':'<span class="cr-tag is-pop">MAIS ESCOLHIDO</span>'}
      <span class="cr-plan-top"><i class="cr-dot"></i><b>${tipo==="vit"?"Vitalício":"Semanal"}</b></span>
      <span class="cr-plan-preco">${tipo==="vit"&&Number(p.price_cents)===30000?'<s>R$ 700,00</s>':""}<strong>${h(preco(p))}</strong></span>
      <small>${tipo==="vit"?"Pague uma vez e use para sempre, em todos os campeonatos.":"A cada 7 dias. Ideal para o campeonato da semana."}</small></label>`:"";
  const primeiro=sem||vit;
  const cta=primeiro?`<a class="cr-btn cr-buy cr-plan-go" data-plan-go href="/loja/checkout?plano=${encodeURIComponent(primeiro.slug)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4"/></svg><span data-plan-go-t>Assinar ${sem?"semanal":"vitalício"} · ${h(preco(primeiro))}</span></a>`:"";
  return `<fieldset class="cr-step" data-step="8"><legend><em>8</em> Anti-cheat</legend>
    <p class="cr-q">Deseja iniciar o campeonato com ou sem o anti-cheat?</p>
    <p class="cr-help">Os jogadores baixam o anti-cheat <b>de graça</b>. Quem assina é você, o organizador: é o painel que mostra as telas ao vivo, libera o código de cada jogador e bane quem trapacear.</p>
    ${aviso?`<p class="cr-warn">${h(aviso)}</p>`:""}
    <div class="cr-grid cr-two">
      <label class="cr-card cr-ac"><input type="radio" name="anticheat" value="sem" checked>
        <span class="cr-card-in"><i>${ico("bolt",26)}</i><b>Sem anti-cheat</b><small>Jogo na confiança. Não custa nada.</small></span></label>
      <label class="cr-card cr-ac is-pro"><input type="radio" name="anticheat" value="com">
        <span class="cr-card-in"><i>${ico("shield",26)}</i><b>Com HIDRA Security</b><small>O mesmo anti-cheat das copas da BLACK HOLE, em qualquer jogo.</small></span></label>
    </div>
    <div class="cr-ac-more" data-ac-more hidden>
      <ol class="cr-auto-p cr-ac-mods">
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/></svg></span><div><b>Ao vivo</b><small>Telas, alertas e quem ficou sem sinal.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 4h18v12H3zM8 20h8M12 16v4"/></svg></span><div><b>PC verificado</b><small>Programas suspeitos aparecem na hora.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 7a4 4 0 1 1-3.5 6L4 20.5V17h3v-3h3l1.5-1.5A4 4 0 0 1 15 7zM17 9h.01"/></svg></span><div><b>Código por jogador</b><small>Um código para cada um, de uso único.</small></div></li>
        <li><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.7 5.7l12.6 12.6"/></svg></span><div><b>Banir do campeonato</b><small>Com o motivo registrado.</small></div></li>
      </ol>
      ${status}
      ${tem?"":`<div class="cr-plans" data-plans>${card(sem,"sem")}${card(vit,"vit")}</div>
        <div class="cr-plan-bar">${cta}<p class="cr-help">Pagamento seguro na loja. Depois de pagar, <a href="/criar">atualize esta tela</a>: o que você preencheu fica guardado enquanto esta janela estiver aberta.</p></div>`}
      <p class="cr-help">Com o plano ativo, o campeonato já nasce ligado ao seu painel <b>Hidra Controle</b> (aba no launcher).</p>
    </div>
    <div class="cr-nav"><button type="button" class="cr-btn is-ghost" data-prev>Voltar</button><span></span></div>
  </fieldset>`;
}

/** Aba Anti-cheat (painel): bloqueada até existir um campeonato; depois libera o painel Hidra Controle. */
function abaPainel({lista,acesso,aba}){
  const tem=acesso&&acesso.ok;
  const com=lista.filter(t=>Number(t.anticheat)===1);
  const corpo=!lista.length
    ?`<div class="cr-lock">${ico("lock",34)}<b>Bloqueado</b><span>Crie um campeonato para desbloquear.</span><button type="button" class="cr-btn" data-goto-tab="campeonato">Ir para o campeonato</button></div>`
    :`<h2 class="cr-h2">Painel do anti-cheat</h2>
      <p class="cr-help">${com.length?"Seus campeonatos com anti-cheat ligado:":"Nenhum campeonato seu usa anti-cheat ainda. Escolha \"Com HIDRA Security\" no último passo ao criar o próximo."}</p>
      ${com.length?`<ul class="cr-list">${com.map(t=>`<li><a href="/criar/meu/${Number(t.id)}">${h(t.title)}</a></li>`).join("")}</ul>`:""}
      ${tem?`<a class="cr-btn is-big" href="/hidra/controle">Abrir o painel Hidra Controle</a>`:`<p class="cr-warn">O painel precisa do HIDRA Security ativo. Assine no último passo do campeonato.</p>`}`;
  return `<section class="cr-pane" data-pane="anticheat" id="anticheat" hidden>${corpo}</section>`;
}
/** Com a taxa paga não aparece nada: a tela liberada já diz tudo (dono, 17 Dez 2026). */
const taxa=()=>"";
/** Tela de criar BLOQUEADA até pagar a taxa: só o cartão de pagamento (formulários próprios, fora do principal). */
function paywall(session,{preco,saldo}){
  const pay=(path,label,cls="")=>`<form method="post" action="${path}" class="cr-inline">${hidden(session)}<input type="hidden" name="slug" value="${h(C.SLUG)}"><input type="hidden" name="origem" value="criar"><button class="cr-btn${cls}" type="submit">${h(label)}</button></form>`;
  const semSaldo=saldo<preco;
  return `<div class="cr-lock cr-paywall" data-paywall>${ico("lock",34)}<b>Bloqueado</b><span>Pague ${h(money(preco))} para liberar a criação do campeonato.<br>Um pagamento, um campeonato. Seu saldo: ${h(money(saldo))}.</span>
    <div class="cr-fee-act">${semSaldo?`<a class="cr-btn" href="?carteira=abrir">Adicionar saldo</a>`:pay("/loja/carteira","Pagar "+money(preco)+" com a carteira")}${config.paymentsEnabled?`<a class="cr-btn is-ghost" href="/loja/pix-criar">Pagar com Pix</a>`:""}</div>
    <div class="cr-pro-glass"><b>Desbloqueie seu campeonato PRO · Premium</b><span>E acrescente a sua maior segurança: o HIDRA ANT CHEATER.</span><small>Seu campeonato profissional, promovido e seguro.</small></div></div>`;
}
function meusLista(lista){
  if(!lista.length)return "";
  return `<div class="cr-mine"><span class="cr-k">SEUS CAMPEONATOS</span><ul>${lista.slice(0,5).map(t=>`<li><a href="/criar/meu/${Number(t.id)}">${h(t.title)}</a><small>${t.status==="draft"?"Rascunho":t.status==="open"?"Inscrições abertas":statusPt(t)}</small></li>`).join("")}</ul></div>`;
}

/** Página principal. */
function criarPage(session,{credito=null,saldo=0,acesso=null,erro="",ok="",aba="campeonato",lista=[],planos=[null,null],avisoAc="",soJogo=""}={}){
  const preco=Number((C.produto()||{}).price_cents||100);
  // Sem a taxa paga: só o cartão de pagamento, sem a barra do lado (ela aparece depois de pagar; dono, 19 Dez 2026).
  const aside=credito?`<aside class="cr-side">
    <div class="cr-brand">${ico("trophy",30)}<div><small>BLACK HOLE</small><b>Criar campeonato</b></div></div>
    <nav class="cr-tabs" aria-label="Seções">
      <button type="button" class="cr-tab${aba==="campeonato"?" is-on":""}" data-tab="campeonato">${ico("trophy",18)}<span>Campeonato</span></button>
      <button type="button" class="cr-tab${aba==="anticheat"?" is-on":""}" data-tab="anticheat">${ico("shield",18)}<span>Anti-cheat</span></button>
    </nav>
    <div class="cr-summary" aria-live="polite"><div class="cr-preview" data-preview><div class="cr-prev-art" data-prev-art></div><div class="cr-prev-body"><small data-prev-formato>DUELO 1X1</small><b data-prev-title>Nome do campeonato</b><span data-prev-info>Escolha o jogo</span></div></div><span class="cr-k">RESUMO</span><ul data-summary><li class="is-empty">Preencha os passos ao lado.</li></ul></div>
    ${meusLista(lista)}
  </aside>`:"";
  const body=`<div class="cr${credito?"":" is-locked"}">
  ${aside}
  <main class="cr-main">
    ${erro?`<p class="cr-flash is-bad" role="alert">${h(erro)}</p>`:ok?`<p class="cr-flash" role="status">${h(ok)}</p>`:""}
    ${taxa({credito,preco})}
    ${credito?"":paywall(session,{preco,saldo})}
    <form method="post" action="/criar" class="cr-form${credito?"":" is-locked"}" data-form data-credito="${credito?"1":"0"}" data-aba="${h(credito?aba:"campeonato")}" novalidate>
      ${hidden(session)}
      ${abaCampeonato({acesso,planos,aviso:avisoAc,soJogo})}
      ${abaPainel({lista,acesso,aba})}
      <div class="cr-final"><div class="cr-final-sum" data-final-sum></div>
        <button class="cr-btn is-big" type="submit"${credito?"":" disabled"} data-submit>${credito?"Criar campeonato":"Pague a taxa para criar"}</button></div>
    </form>
  </main></div>`;
  return c.page({title:"Criar campeonato",bare:true,motion:false,styles:["criar.css"],scripts:["ui/criar.js"],body});
}

/** Depois de criar (e na lista): estado, publicar, anti-cheat, token e prompt da API. */
/**
 * Andamento do campeonato criado (dono, 18 Dez 2026): quedas por dia com o estado de cada uma e, com o
 * campeonato rolando, o lançamento rápido da queda da vez (colocação e abates de todos os times de uma vez).
 */
function andamento(session,t,s){
  if(!s||t.format==="mata-mata")return "";
  const hora=x=>{const m=/T(\d\d:\d\d)/.exec(String(x||""));return m?m[1]:"";};
  const diaDe=x=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(x||""));return m?Number(m[3])+" "+["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"][Number(m[2])-1]:"";};
  // Quedas publicadas de verdade (a API pode publicar fora de ordem).
  const feitas=new Set((s.feitasNos||[]).map(Number));
  const grupos=[];
  for(const r of s.lista){
    const k=String(r.scheduled_at||"").slice(0,10);
    let g=grupos[grupos.length-1];
    if(!g||g.k!==k){g={k,itens:[]};grupos.push(g);}
    g.itens.push(r);
  }
  const estado=r=>feitas.has(r.round_no)?["is-done","Publicada"]:r.status==="live"?["is-live","Ao vivo"]:["","Aguardando"];
  const dias=grupos.map((g,i)=>`<li class="cr-and-dia"><div class="cr-and-h"><span class="cr-pub-n">${String(i+1).padStart(2,"0")}</span><b>${i===0?"Dia 1 · início":"Dia "+(i+1)}</b><small>${h(diaDe(g.k))}${hora(g.itens[0].scheduled_at)?" · "+h(hora(g.itens[0].scheduled_at)):""}</small></div>
    <ol class="cr-and-q">${g.itens.map(r=>{const [c,l]=estado(r);return `<li class="${c}"><b>${h(r.label||"Queda "+r.round_no)}</b><small>${hora(r.scheduled_at)?h(hora(r.scheduled_at))+" · ":""}${l}</small></li>`;}).join("")}</ol></li>`).join("");
  const api=t.resultado==="api";
  let topo;
  if(s.encerrado)topo=`<p class="cr-and-st is-done">${ico("check",16)} Campeonato encerrado. O pódio está publicado.</p>`;
  else if(t.status==="draft")topo=`<p class="cr-and-st">Publique para abrir as inscrições. Depois disso, tudo anda sozinho no horário.</p>`;
  else if(t.status==="open")topo=`<p class="cr-and-st">Na hora do Dia 1 as inscrições fecham e a Queda 1 abre sozinha. Precisa de pelo menos 1 time confirmado.</p>`;
  else topo=`<p class="cr-and-st is-live"><i></i> Ao vivo · ${s.feitas} de ${s.total} quedas publicadas</p>`;
  let lanca="";
  if(t.status==="closed"&&s.vez&&!s.encerrado){
    const n=s.times.length;
    lanca=s.vez.status!=="live"?`<p class="cr-help">A ${h(s.vez.label||"próxima queda")} abre sozinha ${s.vez.scheduled_at?"em "+h(diaDe(s.vez.scheduled_at))+" às "+h(hora(s.vez.scheduled_at)):"em instantes"}.</p>`
    :n?`<form method="post" action="/criar/queda" class="cr-lanca">${hidden(session)}<input type="hidden" name="id" value="${Number(t.id)}"><input type="hidden" name="round" value="${Number(s.vez.round_no)}">
      <div class="cr-lanca-h"><b>Lançar ${h(s.vez.label||"Queda "+s.vez.round_no)}</b><small>${api?"O seu jogo envia sozinho pela API. Use aqui só se a API falhar.":"Digite a colocação e os abates de cada time e publique. A próxima queda abre sozinha."}</small></div>
      <div class="cr-lanca-t"><span>Time</span><span>Colocação</span><span>Abates</span></div>
      ${s.times.map(x=>`<div class="cr-lanca-r"><b>${h(x.team_name)}</b><input class="cr-input" name="pos_${Number(x.id)}" type="number" min="1" max="${n}" inputmode="numeric" placeholder="1 a ${n}" required><input class="cr-input" name="kills_${Number(x.id)}" type="number" min="0" max="999" inputmode="numeric" placeholder="0"></div>`).join("")}
      <button class="cr-btn" type="submit">Publicar ${h(s.vez.label||"queda")}</button></form>`
    :`<p class="cr-help">Nenhum time confirmado nesta queda.</p>`;
  }
  return `<section class="cr-pub-card cr-and" id="quedas"><h2 class="cr-h2">Andamento</h2>${topo}<ol class="cr-and-dias">${dias}</ol>${lanca}</section>`;
}

function meuPage(session,t,{token="",erro="",ok="",eventos=[],quedas=null}={}){
  const dias=(()=>{try{return JSON.parse(t.dias_json||"[]");}catch{return [];}})();
  const aberto=t.status==="open";
  const publicar=t.status==="draft"?`<form method="post" action="/criar/publicar" class="cr-inline">${hidden(session)}<input type="hidden" name="id" value="${Number(t.id)}"><button class="cr-btn is-big" type="submit">Publicar e abrir inscrições</button></form>
    <p class="cr-help">Enquanto for rascunho, ninguém vê o campeonato.</p>`
    :`<p class="cr-ok">${ico("check",16)} ${aberto?"Inscrições abertas":statusPt(t)}. <a href="/torneio/${Number(t.id)}">Ver a página do campeonato</a></p>
    <a class="cr-btn is-big" href="/criar">← Voltar ao painel</a>`;
  const api=t.resultado==="api"?`<section class="cr-card-box"><h2 class="cr-h2">Resultados automáticos (API)</h2>
    ${token?`<p class="cr-warn">Este é o seu token. <b>Ele aparece só agora</b>: copie e guarde. Se perder, gere outro (o antigo para de valer).</p>
      <label class="cr-label">Token</label><div class="cr-copyrow"><input class="cr-input" readonly value="${h(token)}" data-token><button type="button" class="cr-btn is-ghost" data-copy="[data-token]">${ico("copy",16)} Copiar</button></div>`
      :`<p class="cr-help">O token foi mostrado uma vez, na criação. Se perdeu, gere outro: o antigo para de valer.</p>
        <form method="post" action="/criar/chave" class="cr-inline">${hidden(session)}<input type="hidden" name="id" value="${Number(t.id)}"><button class="cr-btn is-ghost" type="submit">Gerar novo token</button></form>`}
    <label class="cr-label">Prompt pronto (cole na IA ou envie para quem faz o jogo)</label>
    <textarea class="cr-code" readonly rows="14" data-prompt>${h(promptApi({base:baseUrl(),id:t.id,token,jogo:(games.findGame(t.game_id)||{}).name||"o meu jogo",nome:t.title}))}</textarea>
    <button type="button" class="cr-btn is-ghost" data-copy="[data-prompt]">${ico("copy",16)} Copiar prompt</button>
    <p class="cr-help">Envios recebidos pela API: <b>${eventos.length}</b>${eventos.filter(e=>e.status==="published").length?" ("+eventos.filter(e=>e.status==="published").length+" publicados)":""}.</p></section>`:"";
  const ac=t.anticheat?`<section class="cr-card-box"><h2 class="cr-h2">Anti-cheat ligado</h2><p class="cr-help">Abra o painel <b>Hidra Controle</b> (aba no launcher BLACK HOLE) para gerar o código de cada jogador e acompanhar ao vivo.</p><a class="cr-btn" href="/hidra/controle">Abrir o Hidra Controle</a></section>`:"";
  // Prévia antes de publicar (dono, 17 Dez 2026): topo igual ao da página do campeonato (troféu dourado da HIDRA).
  const MESES=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
  const curto=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(s||""));return m?{dia:Number(m[3])+" "+MESES[Number(m[2])-1],hora:m[4]+":"+m[5]}:null;};
  const dd=dias.map(curto).filter(Boolean);
  const jogo=(games.findGame(t.game_id)||{}).name||"";
  const modo=C.MODOS.find(m=>m.mode===t.mode&&m.size===Number(t.players_per_team))||C.MODOS.find(m=>m.mode===t.mode)||{nome:"",unidade:"vagas"};
  const fmt=C.FORMATOS.find(f=>f.id===t.formato)||{nome:"",resumo:""};
  const rascunho=t.status==="draft";
  const chip=x=>`<span class="cr-pub-chip">${h(x)}</span>`;
  const chips=[dd[0]?dd[0].dia:"",Number(t.capacity)+" "+modo.unidade,modo.nome,fmt.nome].filter(Boolean).map(chip).join("");
  const premios=[["1º lugar","gold","1",t.prize_first],["2º lugar","silver","2",t.prize_second],["3º lugar","bronze","3",t.prize_third],["MVP","mvp","★",t.prize_mvp]]
    .map(([l,k,s,v])=>`<li class="cr-p1-prize is-${k}"><span class="cr-medal">${s}</span><span><b>${l}</b><em title="${h(v||"A definir")}">${h(v||"A definir")}</em></span></li>`).join("");
  // Cronograma: cabe na faixa (até 4 dias à vista; o resto vira "+N dias").
  const MAX_DIAS=4;
  const crono=dd.length?dd.slice(0,MAX_DIAS).map((d,i)=>`<li><span class="cr-pub-n">${String(i+1).padStart(2,"0")}</span><div><b>${i===0?"Início":"Dia "+(i+1)}</b><small>${h(d.dia)} · ${h(d.hora)}</small></div></li>`).join("")
      +(dd.length>MAX_DIAS?`<li class="is-mais"><small>+ ${dd.length-MAX_DIAS} dia(s)</small></li>`:"")
    :`<li><div><b>A definir</b></div></li>`;
  const regras=[
    ["Inscrição",Number(t.fee_cents)>0?money(t.fee_cents):"Grátis"],
    ["Quedas",String(Number(t.rounds)||"—")],
    ["Formato",fmt.nome||"—"],
    ["Resultados",t.resultado==="api"?"Automático (API)":"Manual"],
    ["Anti-cheat",t.anticheat?"HIDRA Security":"Sem anti-cheat"],
    ["Começa sozinho",Number(t.auto_inicio)?"Sim":"Não"],
  ].map(([k,v])=>`<li><span>${h(k)}</span><b>${h(v)}</b></li>`).join("");
  // Rascunho (dono, 18 Dez 2026): PUBLICAR CAMPEONATO em destaque e CANCELAR CAMPEONATO com confirmação.
  const acao=rascunho?`<form method="post" action="/criar/publicar">${hidden(session)}<input type="hidden" name="id" value="${Number(t.id)}">
      <button class="cr-btn cr-pub-go cr-p1-go" type="submit">PUBLICAR CAMPEONATO</button></form>
      <p class="cr-help">Só você vê esta prévia. Ao publicar, as inscrições abrem na hora.</p>
      <details class="cr-p1-cancel"><summary>CANCELAR CAMPEONATO</summary>
        <div class="cr-p1-cancel-box"><b>Cancelar este campeonato?</b><small>Ele some e a taxa de criação volta para o seu saldo.</small>
        <form method="post" action="/criar/cancelar">${hidden(session)}<input type="hidden" name="id" value="${Number(t.id)}"><input type="hidden" name="confirma" value="APAGAR">
        <button class="cr-btn cr-p1-cancel-yes" type="submit">Sim, cancelar</button></form></div></details>`
    :`<p class="cr-ok">${ico("check",16)} ${aberto?"Inscrições abertas":statusPt(t)}</p>
      <a class="cr-btn cr-pub-go" href="/torneio/${Number(t.id)}">Ver a página do campeonato</a>`;
  const extras=rascunho?api:andamento(session,t,quedas)+ac+api; // rascunho: uma tela só, sem rolagem (dono, 18 Dez 2026)
  // Prévia numa tela só (dono, 18 Dez 2026): arte e título em cima; premiação, cronograma, regras e publicar na faixa de baixo.
  const body=`<div class="cr cr-pub">
    <section class="cr-p1">
      <img class="cr-pub-art" src="${h(assetUrl("images/campeonato-banner.webp"))}" alt="" width="2048" height="875" fetchpriority="high">
      <div class="cr-pub-shade"></div>
      <header class="cr-p1-top"><a class="cr-pub-back" href="/criar">Voltar ao painel</a>
        ${erro?`<p class="cr-p1-flash is-bad" role="alert">${h(erro)}</p>`:ok?`<p class="cr-p1-flash" role="status">${ico("check",16)} ${h(ok)}</p>`:""}</header>
      <div class="cr-p1-hero">
        <p class="cr-pub-kick">${h(jogo.toUpperCase())}<i></i>${rascunho?"PRÉVIA · RASCUNHO":statusPt(t).toUpperCase()}</p>
        <h1>${h(t.title)}</h1>
        <p class="cr-pub-lead">${rascunho?"É assim que os jogadores vão ver o seu campeonato.":t.status==="open"?"Seu campeonato está no ar. Acompanhe as inscrições.":t.status==="closed"?"Seu campeonato está rolando. Acompanhe as quedas no painel.":"Este campeonato já terminou."}</p>
        <div class="cr-pub-chips">${chips}</div>
      </div>
      <div class="cr-p1-band">
        <section class="cr-p1-card"><h2 class="cr-p1-h">Premiação</h2><ul class="cr-p1-prizes">${premios}</ul></section>
        <section class="cr-p1-card"><h2 class="cr-p1-h">Cronograma</h2><ol class="cr-pub-days">${crono}</ol></section>
        <section class="cr-p1-card"><h2 class="cr-p1-h">Como vai ser</h2><ul class="cr-pub-rules">${regras}</ul></section>
        <aside class="cr-p1-card is-cta"><span class="cr-k">${rascunho?"PRONTO PARA PUBLICAR?":"PUBLICADO"}</span>${acao}</aside>
      </div>
    </section>
    ${extras?`<div class="cr-pub-body"><div class="cr-pub-main">${extras}</div></div>`:""}
  </div>`;  return c.page({title:t.title,bare:true,motion:false,styles:["criar.css"],scripts:["ui/criar.js"],body});
}

/**
 * Pagar a taxa do CRIAR com Pix (dono, 19 Dez 2026: "o botão do Pix tá bugado"). O launcher abre a loja no navegador
 * da pessoa só como link, sem os dados do formulário; por isso o botão do CRIAR é um link para cá e o pagamento de
 * verdade (POST com csrf para /loja/comprar) sai desta página, já no navegador.
 */
function pixCriarPage(session,{preco,pago=false,ligado=true}){
  const corpo=pago
    ?`${ico("check",34)}<b>Taxa já paga</b><span>Volte ao launcher e abra a aba CRIAR: a criação do campeonato já está liberada.</span>`
    :!ligado
    ?`${ico("lock",34)}<b>Pix indisponível</b><span>O Pix está desligado agora. No launcher, pague com o saldo da carteira.</span>`
    :`${ico("lock",34)}<b>Pagar a taxa com Pix</b><span>Taxa para liberar a criação de 1 campeonato: <b>${h(money(preco))}</b>.<br>Depois de pagar, volte ao launcher e abra a aba CRIAR de novo.</span>
      <form method="post" action="/loja/comprar" class="cr-inline">${hidden(session)}<input type="hidden" name="slug" value="${h(C.SLUG)}"><input type="hidden" name="origem" value="criar"><button class="cr-btn is-ghost" type="submit">Pagar ${h(money(preco))} com Pix</button></form>`;
  const body=`<div class="cr is-locked cr-pix"><main class="cr-main"><div class="cr-lock cr-paywall">${corpo}</div></main></div>`;
  return c.page({title:"Pagar com Pix",bare:true,motion:false,styles:["criar.css"],body});
}
module.exports={criarPage,meuPage,promptApi,pixCriarPage};
