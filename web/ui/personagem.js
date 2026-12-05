"use strict";
/*
 * Criador de personagem dos overlays da live (dono, 2026-12-05).
 *
 * O personagem é desenhado em SVG a partir de poucos números (pele, rosto, olhos, boca,
 * cabelo, acessório, roupa) e três cores: não usa imagem nenhuma, então quase não pesa.
 * O mesmo arquivo roda no servidor (require) e no navegador (window.BHPersonagem),
 * para a prévia do gerador e a tela do OBS ficarem idênticas.
 *
 * Tudo que entra passa por normalizar(): só números das listas e cores #rrggbb.
 * Por isso o SVG pode ser montado como texto sem risco de injetar nada.
 */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.BHPersonagem=api;
})(typeof self!=="undefined"?self:this,function(){
  const PELES=["#ffe1c9","#f6c9a4","#e2a97c","#c68a5b","#9b6440","#6a4029","#b9a6ff","#8fd8c9"];
  const OPCOES={
    pele:["Clara","Média clara","Média","Morena","Escura","Bem escura","Lilás","Verde-água"],
    rosto:["Redondo","Oval","Quadrado"],
    olhos:["Normal","Brilho","Feliz","Sério"],
    boca:["Sorriso","Aberta","Neutra","Confiante"],
    cabelo:["Curto","Moicano","Longo","Rabo de cavalo","Cacheado","Coque","Careca","Boné"],
    ace:["Nenhum","Headset gamer","Óculos","Viseira"],
    roupa:["Moletom","Camisa de time"],
    pos:[["e","Esquerda"],["c","Centro"],["d","Direita"]]
  };
  const PADRAO={pele:1,rosto:0,olhos:1,boca:0,cabelo:0,cc:"2b1d3a",cr:"7c3aed",co:"6d28d9",ace:1,roupa:0,bo:1,pos:"c"};
  const CAMPOS=["pele","rosto","olhos","boca","cabelo","cc","cr","co","ace","roupa","bo","pos"];
  const HEX=/^[0-9a-f]{6}$/i;

  /** get(nome) devolve o texto do parâmetro (ou null). Valor fora da lista volta ao padrão. */
  function normalizar(get){
    const n=(k,lista)=>{const v=Number(get(k));return Number.isInteger(v)&&v>=0&&v<lista.length?v:PADRAO[k];};
    const cor=k=>{const v=String(get(k)||"").replace(/^#/,"");return HEX.test(v)?v.toLowerCase():PADRAO[k];};
    const pos=String(get("pos")||"");
    return {
      pele:n("pele",PELES),rosto:n("rosto",OPCOES.rosto),olhos:n("olhos",OPCOES.olhos),boca:n("boca",OPCOES.boca),
      cabelo:n("cabelo",OPCOES.cabelo),ace:n("ace",OPCOES.ace),roupa:n("roupa",OPCOES.roupa),
      cc:cor("cc"),cr:cor("cr"),co:cor("co"),
      bo:get("bo")==="0"?0:1,
      pos:OPCOES.pos.some(([v])=>v===pos)?pos:PADRAO.pos
    };
  }
  /** Parâmetros de URL do personagem (para montar o link do OBS). */
  const params=p=>CAMPOS.map(k=>[k,String(p[k])]);

  // Escurece (amt<0) ou clareia (amt>0) uma cor #rrggbb.
  function tom(hex,amt){
    const v=parseInt(hex.replace("#",""),16);
    const ch=s=>{const c=(v>>s)&255;const r=amt<0?c*(1+amt):c+(255-c)*amt;return Math.round(Math.max(0,Math.min(255,r)));};
    return "#"+[16,8,0].map(s=>ch(s).toString(16).padStart(2,"0")).join("");
  }

  function svg(entrada){
    const p=normalizar(k=>entrada&&entrada[k]!=null?String(entrada[k]):null);
    const pele=PELES[p.pele],pele2=tom(pele,-.16);
    const cab="#"+p.cc,cab2=tom(cab,-.3),roupa="#"+p.cr,roupa2=tom(roupa,-.25),olho="#"+p.co;
    const tinta="#2a1420";

    const rostos=[
      {forma:`<ellipse cx="200" cy="205" rx="106" ry="112"/>`,orelha:94},
      {forma:`<ellipse cx="200" cy="208" rx="96" ry="124"/>`,orelha:105},
      {forma:`<rect x="96" y="96" width="208" height="222" rx="72"/>`,orelha:97}
    ];
    const r=rostos[p.rosto];

    // cabelo: o que fica atrás da cabeça e o que fica na frente
    const franjaCurta=`<path d="M90 214C82 120 132 84 200 84s118 36 110 130c-10-46-24-68-48-78-26 24-72 26-112 4-30 10-50 30-60 74Z"/>`;
    const cachos=[[96,192],[100,152],[120,118],[150,96],[184,84],[218,84],[252,96],[282,118],[300,152],[304,192]]
      .map(([x,y])=>`<circle cx="${x}" cy="${y}" r="30"/>`).join("")+`<circle cx="140" cy="132" r="24"/><circle cx="200" cy="112" r="26"/><circle cx="260" cy="132" r="24"/>`;
    const cabelos=[
      {frente:franjaCurta},
      {frente:`<path d="M168 150c2-40 8-90 18-120l12 36 12-40 10 38 14-28c4 44 2 84-2 114-18-10-46-10-64 0Z"/>`},
      {atras:`<path d="M86 210C76 110 130 74 200 74s124 36 114 136l8 160c-22 22-46 10-54-20V230H132v120c-8 30-32 42-54 20Z"/>`,
        frente:`<path d="M92 206c-4-86 44-120 108-120s112 34 108 120c-12-56-46-82-108-86-40 2-70 20-82 46-10 14-20 26-26 40Z"/>`},
      {atras:`<path d="M286 120c66 0 86 80 62 170-8-40-26-68-48-84Z"/>`,frente:franjaCurta},
      {frente:cachos},
      {atras:`<circle cx="200" cy="72" r="38"/>`,frente:franjaCurta},
      {extra:`<ellipse cx="168" cy="124" rx="28" ry="12" fill="#fff" opacity=".18"/>`},
      {bone:true}
    ];
    const c=cabelos[p.cabelo];

    const olhoSvg=x=>[
      `<ellipse cx="${x}" cy="218" rx="18" ry="20" fill="#fff"/><circle cx="${x}" cy="220" r="11" fill="${olho}"/><circle cx="${x}" cy="220" r="5" fill="#111"/><circle cx="${x+4}" cy="215" r="3" fill="#fff"/>`,
      `<ellipse cx="${x}" cy="218" rx="21" ry="25" fill="#fff"/><circle cx="${x}" cy="221" r="16" fill="${olho}"/><circle cx="${x}" cy="221" r="8" fill="#111"/><circle cx="${x+6}" cy="214" r="5" fill="#fff"/><circle cx="${x-5}" cy="228" r="2.5" fill="#fff"/>`,
      `<path d="M${x-16} 224Q${x} 204 ${x+16} 224" stroke="${tinta}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
      `<ellipse cx="${x}" cy="220" rx="18" ry="13" fill="#fff"/><circle cx="${x}" cy="222" r="10" fill="${olho}"/><circle cx="${x}" cy="222" r="4.5" fill="#111"/><path d="M${x-21} 210L${x+21} 212" stroke="${pele2}" stroke-width="8" stroke-linecap="round"/>`
    ][p.olhos];
    const sobrancelhas=p.olhos===3
      ?`<path d="M140 182L178 192M222 192L260 182" stroke="${cab2}" stroke-width="7" stroke-linecap="round"/>`
      :`<path d="M142 190Q160 179 178 187M222 187Q240 179 258 190" stroke="${cab2}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
    const boca=[
      `<path d="M178 268Q200 292 222 268" stroke="${tinta}" stroke-width="6" fill="none" stroke-linecap="round"/>`,
      `<path d="M176 264Q200 308 224 264Z" fill="${tinta}"/><path d="M188 287Q200 297 212 287Q200 280 188 287Z" fill="#ff7a93"/>`,
      `<path d="M184 274H216" stroke="${tinta}" stroke-width="6" stroke-linecap="round"/>`,
      `<path d="M180 274Q206 286 224 264" stroke="${tinta}" stroke-width="6" fill="none" stroke-linecap="round"/>`
    ][p.boca];

    const roupas=[
      `<path d="M64 520C66 420 110 368 168 352q32 20 64 0c58 16 102 68 104 168Z" fill="${roupa}"/>
       <path d="M150 356q50 54 100 0-12 36-50 42-38-6-50-42Z" fill="${roupa2}"/>
       <path d="M186 398v40M214 398v40" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".75"/>
       <circle cx="200" cy="466" r="25" fill="#05030a" stroke="#a78bfa" stroke-width="4"/><ellipse cx="200" cy="466" rx="36" ry="9" fill="none" stroke="#d8ccff" stroke-width="3" transform="rotate(-14 200 466)"/>`,
      `<path d="M64 520C66 420 110 368 168 352q32 20 64 0c58 16 102 68 104 168Z" fill="${roupa}"/>
       <path d="M170 352l30 46 30-46Z" fill="${pele2}"/><path d="M166 350l34 52 34-52" stroke="${roupa2}" stroke-width="8" fill="none" stroke-linejoin="round"/>
       <path d="M86 470l64-32M314 470l-64-32" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity=".85"/>
       <circle cx="248" cy="432" r="15" fill="#05030a" stroke="#a78bfa" stroke-width="3"/>`
    ][p.roupa];

    const bone=c.bone?`<path d="M98 178c-6 28 0 48 10 58l10-40ZM302 178c6 28 0 48-10 58l-10-40Z" fill="${cab}"/>
      <path d="M92 176C92 100 140 78 200 78s108 22 108 98Z" fill="${roupa}"/>
      <path d="M90 174q110-24 228 0 14 14-16 18-104-14-206-2-18-4-6-16Z" fill="${roupa2}"/>
      <circle cx="200" cy="128" r="16" fill="#05030a" stroke="#a78bfa" stroke-width="3"/>`:"";

    const acessorios=[
      "",
      `<path d="M86 214C82 96 134 62 200 62s118 34 114 152" fill="none" stroke="#15151c" stroke-width="14"/>
       <path d="M90 200C88 100 136 70 200 70s112 30 110 130" fill="none" stroke="#a78bfa" stroke-width="2.5" opacity=".7"/>
       <rect x="66" y="184" width="36" height="74" rx="15" fill="#15151c"/><rect x="298" y="184" width="36" height="74" rx="15" fill="#15151c"/>
       <rect class="bh-pg-led" x="72" y="200" width="6" height="42" rx="3" fill="#a78bfa"/><rect class="bh-pg-led" x="322" y="200" width="6" height="42" rx="3" fill="#a78bfa"/>
       <path d="M84 250c8 50 44 50 78 42" stroke="#15151c" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="166" cy="291" r="9" fill="#a78bfa"/>`,
      `<g fill="#a78bfa" fill-opacity=".16" stroke="#111" stroke-width="6"><circle cx="160" cy="218" r="28"/><circle cx="240" cy="218" r="28"/></g>
       <path d="M188 216q12-8 24 0M132 214l-30-6M268 214l30-6" stroke="#111" stroke-width="6" fill="none" stroke-linecap="round"/>`,
      `<rect x="110" y="192" width="180" height="52" rx="26" fill="#5eead4" fill-opacity=".85" stroke="#15151c" stroke-width="6"/>
       <rect x="126" y="200" width="70" height="10" rx="5" fill="#fff" opacity=".55"/>
       <path d="M110 218H96M290 218h14" stroke="#15151c" stroke-width="8" stroke-linecap="round"/>`
    ][p.ace];

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 520" class="bh-pg-svg" aria-hidden="true">
<g fill="${cab}">${c.atras||""}</g>
${roupas}
<path d="M172 292h56v60q-28 18-56 0Z" fill="${pele2}"/>
<g fill="${pele}"><ellipse cx="${r.orelha}" cy="222" rx="16" ry="24"/><ellipse cx="${400-r.orelha}" cy="222" rx="16" ry="24"/>${r.forma}</g>
${p.bo?`<ellipse cx="146" cy="256" rx="17" ry="9" fill="#ff6b9a" opacity=".35"/><ellipse cx="254" cy="256" rx="17" ry="9" fill="#ff6b9a" opacity=".35"/>`:""}
<path d="M200 232q-7 16 3 20" stroke="${pele2}" stroke-width="4" fill="none" stroke-linecap="round"/>
${boca}
<g class="bh-pg-olhos${p.olhos===2?" is-fixo":""}">${olhoSvg(160)}${olhoSvg(240)}</g>
${sobrancelhas}
<g fill="${cab}">${c.frente||""}</g>${c.extra||""}${bone}
${acessorios}
</svg>`;
  }

  return {PELES,OPCOES,PADRAO,CAMPOS,normalizar,params,svg};
});
