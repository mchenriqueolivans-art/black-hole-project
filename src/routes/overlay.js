"use strict";
/*
 * Overlays para lives (dono, 2026-12-05).
 *
 * /overlay/divulgacao  — página transparente para o OBS (Fonte de navegador). De tempo em
 *                        tempo aparece um cartão com o QR code e o link do site; some sozinho.
 *                        Parâmetros: c (código de convite), a (intervalo em s), d (duração em s),
 *                        p (id|ie|sd|se), tam (p|m|g), t (texto), teste=1.
 * /overlay/cena        — telas cheias: Começando em breve, Já volto e Encerramento, deitadas
 *                        (16:9) ou em pé (9:16), com contagem regressiva.
 *                        Parâmetros: tipo (inicio|volto|fim), fmt (h|v), min ou ate (HH:MM),
 *                        n (canal), c (código), fundo (1 a 5), layout (A a E) e lay (posições
 *                        arrastadas no editor), anuncio (segundos entre as cartas; 0 = só o site).
 *                        Redes: ig, tt, yt, tw, kk, dc, xx; ordem (ex.: tt,yt,ig); rl formato.
 *                        Letras: estilo (1 a 10); por parte (t título, r relógio, s redes):
 *                        f? fonte (0 = a do estilo) e g? brilho 0-100; gc cor do brilho.
 * /overlay             — gerador (precisa de conta), em abas, com a prévia como no OBS.
 *
 * As duas páginas do OBS são abertas ao visitante (o OBS não tem sessão) e só leem.
 * Com o código de afiliado, todo QR passa por /c/CODIGO (o streamer ganha o convidado);
 * os dos produtos usam /c/CODIGO?ir=hermes|hidra para cair direto no produto.
 */
const {config}=require("../config");
const qr=require("../qr");
const referrals=require("../referrals");
const {html:h}=require("../security");
const {assetUrl}=require("../static-assets");

/* ---------- utilidades ---------- */
const qrCache=new Map();
function qrSvg(target){
  let image=qrCache.get(target);
  if(!image){
    image=qr.svg(target);
    if(qrCache.size>=200)qrCache.delete(qrCache.keys().next().value);
    qrCache.set(target,image);
  }
  return image;
}

/** Endereço do site: o domínio oficial ou, no teste local, o host da requisição. */
function siteOrigin(req){
  const host=String(req.headers.host||"");
  return String(config.publicBaseUrl||(/^[a-z0-9.-]+(?::\d+)?$/i.test(host)?"http://"+host:"")).replace(/\/+$/,"");
}
const inteiro=(value,min,max,fallback)=>{
  if(value===null||value==="")return fallback;
  const n=Math.round(Number(value));
  return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;
};
const textoLimpo=value=>String(value||"").replace(/[\u0000-\u001f\u007f]/g,"").replace(/\s+/g," ").trim().slice(0,48);
const canalLimpo=value=>textoLimpo(value).replace(/^@+/,"").slice(0,30);
const codigoValido=value=>{
  const bruto=String(value||"").toUpperCase();
  return referrals.validCode(bruto)&&referrals.ownerOfCode(bruto)?bruto:"";
};
const semProtocolo=url=>url.replace(/^https?:\/\//,"").replace(/\/$/,"");

/**
 * Para onde cada QR leva. Com código: tudo passa pelo convite. Sem código: direto.
 * Hermes: planos na loja. Hidra AC: não é vendido, a página dele é /hidra.
 */
const PRODUTO_DESTINO={hermes:"/loja#hermes",hidra:"/hidra"};
function destinos(origin,codigo){
  const via=(ir,direto)=>codigo?`${origin}/c/${codigo}${ir?`?ir=${ir}`:""}`:`${origin}${direto}`;
  const montar=(ir,direto,texto)=>({url:via(ir,direto),texto:semProtocolo(`${origin}${texto}`)});
  return {
    site:{aff:montar("","/",codigo?`/c/${codigo}`:"/"),site:montar("","/","/")},
    hermes:{aff:montar("hermes",PRODUTO_DESTINO.hermes,codigo?`/c/${codigo}`:"/loja"),site:{url:`${origin}${PRODUTO_DESTINO.hermes}`,texto:semProtocolo(`${origin}/loja`)}},
    hidra:{aff:montar("hidra",PRODUTO_DESTINO.hidra,codigo?`/c/${codigo}`:"/hidra"),site:{url:`${origin}${PRODUTO_DESTINO.hidra}`,texto:semProtocolo(`${origin}/hidra`)}}
  };
}
/** QR com e sem afiliado (a tela mostra um conforme data-aff). */
const qrPar=(par,{aff,ambos})=>ambos
  ?`<div data-qr="aff">${qrSvg(par.aff.url)}</div><div data-qr="site">${qrSvg(par.site.url)}</div>`
  :qrSvg((aff?par.aff:par.site).url);
const linkPar=(par,{aff,ambos})=>ambos
  ?`<span data-qr="aff">${h(par.aff.texto)}</span><span data-qr="site">${h(par.site.texto)}</span>`
  :h((aff?par.aff:par.site).texto);

const docHead=titulo=>`<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>BLACK HOLE — ${h(titulo)}</title>
<link rel="preload" href="${assetUrl("fonts/archivo-latin.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl("tokens.css")}"><link rel="stylesheet" href="${assetUrl("overlay.css")}">
</head>`;

/* ---------- Cartão de divulgação ---------- */
const POSICOES={id:"Inferior direito",ie:"Inferior esquerdo",sd:"Superior direito",se:"Superior esquerdo"};
const TAMANHOS={p:"Pequeno",m:"Médio",g:"Grande"};
const INTERVALOS=[[120,"A cada 2 min"],[300,"A cada 5 min"],[600,"A cada 10 min"],[900,"A cada 15 min"],[1800,"A cada 30 min"]];
const DURACOES=[[10,"10 segundos"],[15,"15 segundos"],[20,"20 segundos"],[30,"30 segundos"]];
const MENSAGENS_PADRAO=["Campeonatos valendo prêmio","Monte seu time e se inscreva","Otimizador Hermes e anti-cheat Hidra"];
const PADRAO={a:300,d:15,p:"id",tam:"m"};

function lerOpcoes(sp){
  const d=inteiro(sp.get("d"),5,60,PADRAO.d);
  const teste=sp.get("teste")==="1";
  // O intervalo conta do começo de uma aparição ao começo da próxima: sempre maior que a duração.
  const a=teste?d+5:Math.max(inteiro(sp.get("a"),30,3600,PADRAO.a),d+5);
  const p=Object.hasOwn(POSICOES,sp.get("p")||"")?sp.get("p"):PADRAO.p;
  const tam=Object.hasOwn(TAMANHOS,sp.get("tam")||"")?sp.get("tam"):PADRAO.tam;
  return {a,d,p,tam,t:textoLimpo(sp.get("t")),c:codigoValido(sp.get("c")),teste};
}

function cartaoHtml(o,dest,{ambos=false}={}){
  const mensagens=o.t?[o.t]:MENSAGENS_PADRAO;
  const aff=Boolean(o.c);
  return `<div class="bh-ov-card" data-pos="${h(o.p)}" data-tam="${h(o.tam)}" data-aff="${aff?"1":"0"}">
  <div class="bh-ov-qr">${qrPar(dest.site,{aff,ambos})}</div>
  <div class="bh-ov-info">
    <div class="bh-ov-brand"><img src="${assetUrl("images/icone-blackhole-192.png")}" alt="" width="40" height="40"><span>BLACK HOLE</span></div>
    <p class="bh-ov-msg" data-msgs="${h(JSON.stringify(mensagens))}">${h(mensagens[0])}</p>
    <p class="bh-ov-cta">Aponte a câmera ou acesse</p>
    <p class="bh-ov-link">${linkPar(dest.site,{aff,ambos})}</p>
    <span class="bh-ov-bar" aria-hidden="true"><i></i></span>
  </div>
</div>`;
}

function overlayPage(req,o){
  const origin=siteOrigin(req);
  if(!origin)return null;
  return `${docHead("overlay")}<body class="bh-ov" data-bh-overlay data-intervalo="${o.a}" data-duracao="${o.d}"${o.teste?" data-teste":""}>
${cartaoHtml(o,destinos(origin,o.c))}
<script defer src="${assetUrl("ui/overlay.js")}"></script>
</body></html>`;
}

/* ---------- Telas da live ----------
 * Cada tela tem um FUNDO (5 opções, só CSS) e ELEMENTOS que o streamer posiciona: marca,
 * @ do canal, título, relógio, redes e cartas. A posição de cada um vem de um layout pronto
 * (layout=A..E) e, se a pessoa arrastou no editor, do parâmetro lay. O ui/overlay.js aplica
 * as posições (transform pelo CSSOM, que a CSP permite).
 */
const TIPOS={
  inicio:{nome:"Começando",kicker:"Ao vivo em breve",titulo:"Começando em breve",rotulo:"A live começa em",agora:"Começando agora!",sub:"Chama a galera e pega a água: já já tem jogo."},
  volto:{nome:"Já volto",kicker:"Pausa rápida",titulo:"Já volto",rotulo:"Volto em",agora:"Voltando agora!",sub:"Não sai daí: a live continua em instantes."},
  fim:{nome:"Encerramento",kicker:"Fim da live",titulo:"Obrigado por assistir",rotulo:"Encerrando em",agora:"Até a próxima!",sub:"Segue o canal e jogue os próximos campeonatos com a gente."}
};
const FORMATOS={h:"Deitado 16:9",v:"Em pé 9:16"};
const MINUTOS=[1,2,3,5,10,15,20,30,45,60];
const HORA=/^([01]\d|2[0-3]):[0-5]\d$/;
// Fundos (o 1 é o Split que o dono escolheu; os outros 4 são novos). Ver overlay.css.
const FUNDOS=[[1,"Split","Arte do produto na metade direita, que troca junto com a carta."],
  [2,"Órbita","Buraco negro grande girando à direita."],
  [3,"Nebulosa","Nuvens de nebulosa roxa e ciano se mexendo devagar."],
  [4,"Synthwave","Chão de grade neon e o buraco negro como sol no horizonte."],
  [5,"Hiperespaço","Estrelas passando em velocidade de dobra."]];
const FUNDO_PADRAO=1;
// Layouts prontos (as posições ficam no ui/overlay.js). Em pé usa A ou B.
const LAYOUTS=[["A","Clássico"],["B","Central"],["C","Invertido"],["D","Rodapé"],["E","Cartas no centro"]];
const ELEMENTOS=[["marca","Marca"],["canal","@ do canal"],["titulo","Título"],["relogio","Relógio"],["redes","Redes"],["cartas","Cartas"]];
const ITEM_LAY=/^(marca|canal|titulo|relogio|redes|cartas)\.(-?\d{1,4})\.(-?\d{1,4})\.(\d{2,3})\.([ecd])$/;
/** lay = "titulo.120.250.100.e~cartas.1250.230.100.e" (x, y, escala %, alinhamento). */
function layLimpo(valor){
  const vistos=new Set();
  return String(valor||"").split("~").slice(0,ELEMENTOS.length).filter(item=>{
    const m=ITEM_LAY.exec(item);
    if(!m||vistos.has(m[1]))return false;
    const [x,y,s]=[Number(m[2]),Number(m[3]),Number(m[4])];
    if(x<-600||x>2600||y<-600||y>2600||s<30||s>250)return false;
    vistos.add(m[1]);return true;
  }).join("~");
}
const ANUNCIOS=[[12,"A cada 12 s"],[20,"A cada 20 s"],[30,"A cada 30 s"],[60,"A cada 1 min"],[0,"Só o QR do site"]];
// As cartas: frente com o produto, verso com o QR.
const CARTAS=[
  {id:"site",img:"images/icone-blackhole-192.png",kicker:"Campeonatos",nome:"BLACK HOLE",tag:"Campeonatos valendo prêmio",verso:"Escaneie e jogue com a gente"},
  {id:"hermes",img:"images/hermes-logo.webp",kicker:"Otimizador de PC",nome:"Hermes Optimizer",tag:"Mais FPS e menos travadas no seu jogo",verso:"Escaneie e veja os planos"},
  {id:"hidra",img:"images/hidra-anticheater.webp",kicker:"Anti-cheat oficial",nome:"Hidra AC",tag:"Jogo limpo nos nossos campeonatos",verso:"Escaneie e baixe o Hidra"}
];
// Arte da metade da tela (fundo Split): troca junto com a carta ativa.
const ARTES=[["site","images/buraco-negro-roxo-poster.webp"],["hermes","images/home-hermes.webp"],["hidra","images/hidra-anticheater.webp"]];
/* Redes sociais na tela. Ícones genéricos (não são os logotipos das marcas), com o nome
 * e a cor de cada rede. O texto aceita só letras, números e . _ - / @ (até 32). */
const REDES=[
  ["ig","Instagram",'<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="1.2" fill="currentColor" stroke="none"/>'],
  ["tt","TikTok",'<path d="M9 18.5a3 3 0 1 1-3-3"/><path d="M9 18.5V4.5c1 2.6 3 4.2 6 4.4"/>'],
  ["yt","YouTube",'<rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor"/>'],
  ["tw","Twitch",'<path d="M4 4h16v10l-4 4h-4l-3 3v-3H4z"/><path d="M11 8v4M15 8v4"/>'],
  ["kk","Kick",'<path d="M13 2 5 13h6l-1 9 8-11h-6z"/>'],
  ["dc","Discord",'<path d="M6 8h12a3 3 0 0 1 3 3v3a4 4 0 0 1-4 4c-1.5 0-2.3-1-3-2h-4c-.7 1-1.5 2-3 2a4 4 0 0 1-4-4v-3a3 3 0 0 1 3-3Z"/><path d="M8 11v3M6.5 12.5h3"/><circle cx="15.5" cy="11.5" r=".9" fill="currentColor"/><circle cx="17.5" cy="13.5" r=".9" fill="currentColor"/>'],
  ["xx","X",'<circle cx="12" cy="12" r="4"/><path d="M16 8v5a2.5 2.5 0 0 0 5 0v-1a9 9 0 1 0-3.5 7.1"/>']
];
const redeLimpa=(id,valor)=>{
  let v=String(valor||"").replace(/[^A-Za-z0-9._\-\/@]/g,"").slice(0,32);
  if(id!=="dc")v=v.replace(/^@+/,"");
  return v;
};
const redeTexto=(id,v)=>id==="dc"?v:`@${v}`;
// Estilos de letra das telas (fonte e jeito das redes). As fontes ficam em web/fonts/overlay.
const ESTILOS=[
  [1,"Neon"],[2,"Impacto"],[3,"Arcade"],[4,"Futuro"],[5,"Elegante"],
  [6,"Grafite"],[7,"Esports"],[8,"Cromado"],[9,"Minimal"],[10,"Glitch"]
];
const ESTILO_PADRAO=1;
// Fontes que cada parte pode usar por cima do estilo (0 = a do estilo). Ver overlay.css.
const FONTES=["Do estilo","Archivo (do site)","Orbitron","Bebas Neue","Press Start (arcade)","Audiowide",
  "Playfair itálico","Permanent Marker","Russo One","Exo 2 itálico","Space Grotesk","Rubik Glitch"];
const PARTES=[["t","Título"],["r","Relógio"],["s","Redes sociais"]];
const FORMATOS_REDES=[["","Do estilo"],["linha","Linha"],["coluna","Coluna"],["grade","Grade"]];
const IDS_REDES=REDES.map(([id])=>id);
/** Fonte e brilho de cada parte; ordem e formato das redes. (O tamanho agora é a caixa.) */
function lerAjustes(sp){
  const aj={gc:/^[0-9a-f]{6}$/i.test(sp.get("gc")||"")?sp.get("gc").toLowerCase():"a78bfa"};
  for(const [p] of PARTES){
    aj["f"+p]=inteiro(sp.get("f"+p),0,FONTES.length-1,0);
    aj["g"+p]=inteiro(sp.get("g"+p),0,100,0);
  }
  const pedida=String(sp.get("ordem")||"").split(",").filter((id,i,lista)=>IDS_REDES.includes(id)&&lista.indexOf(id)===i);
  aj.ordem=[...pedida,...IDS_REDES.filter(id=>!pedida.includes(id))];
  aj.rl=FORMATOS_REDES.some(([v])=>v&&v===sp.get("rl"))?sp.get("rl"):"";
  return aj;
}
const AJUSTE_PADRAO=lerAjustes(new URLSearchParams());
/** Atributos dos ajustes na tela (o ui/overlay.js aplica o brilho). */
const ajusteAttrs=aj=>PARTES.map(([p])=>`${aj["f"+p]?` data-f${p}="${aj["f"+p]}"`:""} data-g${p}="${aj["g"+p]}"`).join("")+` data-gc="${h(aj.gc)}"`;
const redesHtml=(redes,{ambos=false,ordem=IDS_REDES,rl=""}={})=>{
  const lista=ordem.map(id=>REDES.find(r=>r[0]===id)).filter(r=>r&&(ambos||redes[r[0]]));
  if(!lista.length)return "";
  return `<ul class="bh-sc-redes" aria-label="Redes sociais"${rl?` data-rl="${h(rl)}"`:""}>${lista.map(([id,nome,ico])=>{
    const v=redes[id]||"";
    return `<li class="bh-sc-rede" data-rede="${id}"${v?"":" hidden"}><span class="bh-sc-rede-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ico}</svg></span><span class="bh-sc-rede-txt"><small>${h(nome)}</small><b data-rede-txt>${v?h(redeTexto(id,v)):""}</b></span></li>`;
  }).join("")}</ul>`;
};

function lerCena(sp){
  const tipo=Object.hasOwn(TIPOS,sp.get("tipo")||"")?sp.get("tipo"):"inicio";
  const fmt=Object.hasOwn(FORMATOS,sp.get("fmt")||"")?sp.get("fmt"):"h";
  const ate=HORA.test(sp.get("ate")||"")?sp.get("ate"):"";
  const min=ate?0:inteiro(sp.get("min"),0,180,0);
  const fundo=inteiro(sp.get("fundo"),1,FUNDOS.length,FUNDO_PADRAO);
  const layout=LAYOUTS.some(([id])=>id===sp.get("layout"))?sp.get("layout"):"A";
  const anuncio=sp.get("anuncio")==="0"?0:inteiro(sp.get("anuncio"),8,600,20);
  const redes=Object.fromEntries(REDES.map(([id])=>[id,redeLimpa(id,sp.get(id))]).filter(([,v])=>v));
  const estilo=inteiro(sp.get("estilo"),1,ESTILOS.length,ESTILO_PADRAO);
  return {tipo,fmt,ate,min,fundo,layout,lay:layLimpo(sp.get("lay")),anuncio,redes,estilo,aj:lerAjustes(sp),
    n:canalLimpo(sp.get("n")),c:codigoValido(sp.get("c"))};
}

function cartaHtml(carta,par,{aff,ambos}){
  return `<div class="bh-ad" data-ad="${carta.id}"><div class="bh-ad-inner">
    <div class="bh-ad-face bh-ad-front">
      <div class="bh-ad-media"><img src="${assetUrl(carta.img)}" alt="" decoding="async"></div>
      <div class="bh-ad-txt"><p class="bh-ad-kicker">${h(carta.kicker)}</p><p class="bh-ad-nome">${h(carta.nome)}</p><p class="bh-ad-tag">${h(carta.tag)}</p></div>
    </div>
    <div class="bh-ad-face bh-ad-back">
      <div class="bh-ad-media bh-ad-qr">${qrPar(par,{aff,ambos})}</div>
      <div class="bh-ad-txt"><p class="bh-ad-kicker">${h(carta.nome)}</p><p class="bh-ad-nome">${h(carta.verso)}</p><p class="bh-ad-link">${linkPar(par,{aff,ambos})}</p></div>
    </div>
  </div></div>`;
}

/** Camadas do fundo. Na prévia (ambos) vão todas, para trocar de fundo sem recarregar. */
function fundoHtml(fundo,{ambos}){
  const quer=n=>ambos||fundo===n;
  return `<div class="bh-sc-fundo" aria-hidden="true">
    ${quer(3)?`<div class="bh-sc-neb"><i></i><i></i><i></i></div>`:""}
    ${quer(4)?`<div class="bh-sc-synth"><i class="bh-sc-chao"></i><i class="bh-sc-horizonte"></i></div>`:""}
    ${quer(5)?`<div class="bh-sc-warp"><i></i><i></i></div>`:""}
    <div class="bh-sc-stars"></div>
    <div class="bh-sc-bh"><i class="bh-sc-halo"></i><i class="bh-sc-core"></i><span class="bh-sc-diskwrap"><i class="bh-sc-disk"></i></span></div>
    ${quer(1)?`<div class="bh-sc-arte">${ARTES.map(([id,img])=>`<img data-arte="${id}" src="${assetUrl(img)}" alt="" decoding="async">`).join("")}</div>`:""}
  </div>`;
}

/**
 * Uma tela, desenhada em 1920x1080 (ou 1080x1920) e encaixada no quadro pelo ui/overlay.js.
 * ambos: põe os QR com e sem afiliado e todas as camadas de fundo, para a prévia trocar ao vivo.
 */
function cenaHtml(tipo,{fmt="h",canal="",min=0,ate="",fundo=FUNDO_PADRAO,layout="A",lay="",anuncio=20,redes={},estilo=ESTILO_PADRAO,aj=AJUSTE_PADRAO,dest,aff=true,ambos=false}){
  const temRedes=Object.keys(redes).length>0;
  const t=TIPOS[tipo];
  const blocoRedes=redesHtml(redes,{ambos,ordem:aj.ordem,rl:aj.rl});
  const el=(id,conteudo,oculto=false)=>`<div class="bh-sc-el" data-el="${id}"${oculto?" hidden":""}>${conteudo}</div>`;
  return `<div class="bh-sc" data-tipo="${h(tipo)}" data-fmt="${h(fmt)}" data-fundo="${fundo}" data-layout="${h(layout)}" data-lay="${h(lay)}" data-aff="${aff?"1":"0"}" data-estilo="${estilo}"${ajusteAttrs(aj)}${temRedes?" data-redes":""} data-anuncio="${anuncio}"${min?` data-min="${min}"`:""}${ate?` data-ate="${h(ate)}"`:""}${!min&&!ate?" data-sem-tempo":""}>
  ${fundoHtml(fundo,{ambos})}
  ${el("marca",`<span class="bh-sc-brand"><img src="${assetUrl("images/icone-blackhole-192.png")}" alt="" width="56" height="56">BLACK HOLE ESPORTS</span>`)}
  ${el("canal",`<span class="bh-sc-canal" data-sc-canal>@${h(canal)}</span>`,!canal)}
  ${el("titulo",`<p class="bh-sc-kicker">${h(t.kicker)}</p><div class="bh-sc-titulo"><h1 class="bh-sc-title">${h(t.titulo)}</h1></div><p class="bh-sc-sub">${h(t.sub)}</p>`)}
  ${el("relogio",`<div class="bh-sc-tempo"><p class="bh-sc-rotulo">${h(t.rotulo)}</p><p class="bh-sc-timer" data-sc-timer>--:--</p><p class="bh-sc-agora">${h(t.agora)}</p></div>`,!min&&!ate&&!ambos)}
  ${blocoRedes?el("redes",blocoRedes,!temRedes):""}
  ${el("cartas",`<div class="bh-sc-ads">${CARTAS.map(c=>cartaHtml(c,dest[c.id],{aff,ambos})).join("")}</div>`)}
</div>`;
}

function cenaPage(req,o){
  const origin=siteOrigin(req);
  if(!origin)return null;
  return `${docHead(TIPOS[o.tipo].titulo)}<body class="bh-cena" data-bh-cena>
<div class="bh-sc-frame bh-sc-frame--full" data-fmt="${h(o.fmt)}">${cenaHtml(o.tipo,{fmt:o.fmt,canal:o.n,min:o.min,ate:o.ate,fundo:o.fundo,layout:o.layout,lay:o.lay,anuncio:o.anuncio,redes:o.redes,estilo:o.estilo,aj:o.aj,dest:destinos(origin,o.c),aff:Boolean(o.c)})}</div>
<script defer src="${assetUrl("ui/overlay.js")}"></script>
</body></html>`;
}

/* ---------- Gerador em abas (/overlay) ---------- */
const opcoesHtml=(lista,atual)=>lista.map(([valor,texto])=>`<option value="${h(valor)}"${String(valor)===String(atual)?" selected":""}>${h(texto)}</option>`).join("");
const campo=(label,conteudo,extra="")=>`<label class="bh-ovs-field"${extra}><span>${h(label)}</span>${conteudo}</label>`;
const botoesRadio=(nome,lista,atual,classe="bh-ovs-modelos")=>`<div class="${classe}">${lista.map(([v,t,desc])=>
  `<label title="${h(desc?`${t}: ${desc}`:t)}"><input type="radio" name="${h(nome)}" value="${h(v)}"${String(v)===String(atual)?" checked":""} data-nome="${h(t)}"><span>${h(v)}</span></label>`).join("")}</div>`;

function generatorPage(req,session){
  const {page}=require("../../web/components/index");
  let codigo="";
  try{codigo=referrals.inviteCode(session.userId);}catch{codigo="";}
  const origin=siteOrigin(req);
  const dest=destinos(origin,codigo);
  const aff=Boolean(codigo);
  const abas=[["cartao","Cartão QR"],["inicio","Começando"],["volto","Já volto"],["fim","Encerramento"],["redes","Redes"],["letras","Letras"]];
  // Redes e Letras mostram a tela do "Começando" enquanto a pessoa ajusta.
  const comQuadro=new Set(["cartao","inicio","volto","fim"]);
  const cartaoPrevia=`<div class="bh-sc bh-sc--jogo" data-fmt="h">
      <img class="bh-sc-jogo" src="${assetUrl("images/heroi-free-fire.webp")}" alt="" decoding="async">
      <span class="bh-sc-live" aria-hidden="true">AO VIVO</span>
      ${cartaoHtml({...PADRAO,t:"",c:codigo},dest,{ambos:true})}
    </div>`;
  const quadros=abas.filter(([id])=>comQuadro.has(id)).map(([id])=>`<div class="bh-sc-frame bh-ovs-frame${id==="cartao"?"":" is-editavel"}" data-fmt="h" data-ovs-frame="${id}"${id==="cartao"?"":" hidden"}>${
    id==="cartao"?cartaoPrevia:cenaHtml(id,{fmt:"h",min:5,dest,aff,ambos:true})}</div>`).join("");
  const body=`<section class="bh-ovs" data-ovs data-base="${h(origin)}" data-codigo="${h(codigo)}">
  <header class="bh-ovs-head">
    <div class="bh-ovs-titulo"><p class="bh-ovg-kicker">Para streamers</p><h1>Overlays da live</h1></div>
    <nav class="bh-ovs-tabs" role="tablist" aria-label="Tipo de overlay">${abas.map(([id,nome],i)=>
      `<button type="button" role="tab" class="bh-ovs-tab" data-ovs-tab="${id}" aria-selected="${i===0}">${h(nome)}</button>`).join("")}</nav>
  </header>
  <div class="bh-ovs-body">
    <form class="bh-ovs-side" data-ovs-form>
      <div class="bh-ovs-group" data-show="cartao">
        <p class="bh-ovs-help">Um cartão com o QR aparece por cima do jogo de tempo em tempo e some sozinho.</p>
        <div class="bh-ovs-row">
          ${campo("Frequência",`<select name="a">${opcoesHtml(INTERVALOS,PADRAO.a)}</select>`)}
          ${campo("Tempo na tela",`<select name="d">${opcoesHtml(DURACOES,PADRAO.d)}</select>`)}
        </div>
        <div class="bh-ovs-row">
          ${campo("Posição",`<select name="p">${opcoesHtml(Object.entries(POSICOES),PADRAO.p)}</select>`)}
          ${campo("Tamanho",`<select name="tam">${opcoesHtml(Object.entries(TAMANHOS),PADRAO.tam)}</select>`)}
        </div>
        ${campo("Frase (opcional)",`<input type="text" name="t" maxlength="48" placeholder="Sem frase, alterna 3 frases">`)}
      </div>
      ${["inicio","volto","fim"].map(tipo=>`<fieldset class="bh-ovs-set" data-show="${tipo}" hidden><legend>Fundo da tela ${h(TIPOS[tipo].nome)} <span data-ovs-fundo-nome="${tipo}">${FUNDO_PADRAO} · ${h(FUNDOS[FUNDO_PADRAO-1][1])}</span></legend>
        ${botoesRadio("fundo_"+tipo,FUNDOS,FUNDO_PADRAO,"bh-ovs-modelos bh-ovs-modelos--5")}</fieldset>`).join("")}
      <div class="bh-ovs-group" data-show="inicio volto fim" hidden>
        <fieldset class="bh-ovs-set"><legend>Layout <span data-ovs-layout-nome>A · Clássico</span></legend>
          ${botoesRadio("layout",LAYOUTS,"A","bh-ovs-modelos bh-ovs-modelos--5")}
          <input type="hidden" name="lay_h" value=""><input type="hidden" name="lay_v" value="">
        </fieldset>
        <div class="bh-ovs-editor" data-editor>
          <p class="bh-ovs-help" data-editor-dica>Na prévia, <b>arraste</b> cada caixa para mudar de lugar e puxe o <b>canto</b> para aumentar ou diminuir.</p>
          <div class="bh-ovs-editor-sel" data-editor-sel hidden>
            <b data-editor-nome>Título</b>
            <div class="bh-ovs-alinha" role="group" aria-label="Alinhamento">
              <button type="button" data-alinha="e" title="Alinhar à esquerda">⟸</button><button type="button" data-alinha="c" title="Centralizar">⇔</button><button type="button" data-alinha="d" title="Alinhar à direita">⟹</button>
            </div>
            <button type="button" class="bh-ovs-mini" data-centraliza title="Levar para o meio da tela">Meio da tela</button>
          </div>
          <button type="button" class="bh-ovs-mini" data-layout-zerar>Desfazer arrastes (voltar ao layout)</button>
        </div>
        <div class="bh-ovs-seg" role="radiogroup" aria-label="Formato">
          <label><input type="radio" name="fmt" value="h" checked><span>Deitado 16:9</span></label>
          <label><input type="radio" name="fmt" value="v"><span>Em pé 9:16</span></label>
        </div>
        <fieldset class="bh-ovs-set"><legend>Contagem regressiva</legend>
          <label class="bh-ovs-radio"><input type="radio" name="tempo" value="pre" checked><b>Pronto</b><select name="min" aria-label="Minutos">${MINUTOS.map(m=>`<option value="${m}"${m===5?" selected":""}>${m} min</option>`).join("")}</select></label>
          <label class="bh-ovs-radio"><input type="radio" name="tempo" value="livre"><b>Personalizado</b><input type="number" name="minLivre" min="1" max="180" value="7" aria-label="Minutos"><small>min</small></label>
          <label class="bh-ovs-radio"><input type="radio" name="tempo" value="hora"><b>Horário</b><input type="time" name="ate" value="20:00" aria-label="Horário"></label>
          <label class="bh-ovs-radio"><input type="radio" name="tempo" value="nao"><b>Sem contagem</b></label>
        </fieldset>
        <div class="bh-ovs-row">
          ${campo("Nome do canal",`<input type="text" name="n" maxlength="30" placeholder="ex.: seucanal">`)}
          ${campo("Cartas Hermes/Hidra",`<select name="anuncio">${opcoesHtml(ANUNCIOS,20)}</select>`)}
        </div>
      </div>
      <div class="bh-ovs-group" data-show="redes" hidden>
        <p class="bh-ovs-help">Só aparecem as redes preenchidas. Use as setas para mudar a ordem; a posição na tela você arrasta na prévia.</p>
        <input type="hidden" name="ordem" value="${h(AJUSTE_PADRAO.ordem.join(","))}">
        <div class="bh-ovs-redes" data-redes-lista>${REDES.map(([id,nome])=>
          `<div class="bh-ovs-rede" data-rede-linha="${id}"><label><span>${h(nome)}</span><input type="text" name="${id}" maxlength="32" autocomplete="off" placeholder="${id==="dc"?"discord.gg/seuconvite":"@seuperfil"}"></label>
            <button type="button" class="bh-ovs-seta" data-rede-sobe aria-label="Subir ${h(nome)}">↑</button><button type="button" class="bh-ovs-seta" data-rede-desce aria-label="Descer ${h(nome)}">↓</button></div>`).join("")}</div>
        <fieldset class="bh-ovs-set"><legend>Formato</legend>
          <div class="bh-ovs-seg bh-ovs-seg--4">${FORMATOS_REDES.map(([v,t])=>`<label><input type="radio" name="rl" value="${v}"${v===""?" checked":""}><span>${h(t)}</span></label>`).join("")}</div>
        </fieldset>
      </div>
      <div class="bh-ovs-group" data-show="letras" hidden>
        <fieldset class="bh-ovs-set"><legend>Estilo de partida <span data-ovs-estilo-nome>${ESTILO_PADRAO} · ${h(ESTILOS[ESTILO_PADRAO-1][1])}</span></legend>
          <div class="bh-ovs-modelos">${ESTILOS.map(([n,nome])=>
            `<label title="${h(nome)}"><input type="radio" name="estilo" value="${n}"${n===ESTILO_PADRAO?" checked":""} data-nome="${h(nome)}"><span>${n}</span></label>`).join("")}</div>
        </fieldset>
        ${PARTES.map(([p,nome])=>`<fieldset class="bh-ovs-parte"><legend>${h(nome)}</legend>
          ${campo("Fonte",`<select name="f${p}">${FONTES.map((f,i)=>`<option value="${i}">${h(f)}</option>`).join("")}</select>`)}
          <label class="bh-ovs-range"><span>Brilho</span><input type="range" name="g${p}" min="0" max="100" step="5" value="0"><output data-saida="g${p}">0</output></label>
        </fieldset>`).join("")}
        <p class="bh-ovs-help">O tamanho de cada parte você muda puxando o canto da caixa na prévia.</p>
        <div class="bh-ovs-row">
          ${campo("Cor do brilho",`<input type="color" name="gc" value="#${AJUSTE_PADRAO.gc}">`)}
          <button type="button" class="bh-ovs-sorte" data-ajustes-zerar>Voltar ao estilo</button>
        </div>
      </div>
      ${aff?`<label class="bh-ovs-check"><input type="checkbox" name="afiliado" value="1" checked><span>QR com meu link de afiliado (<b>/c/${h(codigo)}</b>)</span></label>`:""}
      <div class="bh-ovs-link">
        <span class="bh-ovs-linklabel">Link para o OBS <small data-ovs-tamanho>· 1920 × 1080</small></span>
        <div class="bh-ovg-copy"><input type="text" readonly data-ovs-link aria-label="Link para o OBS"><button class="bh-ovg-btn" type="button" data-ov-copy>Copiar</button></div>
        <a class="bh-ovg-ghost" href="#" data-ovs-open target="_blank" rel="noopener">Abrir em tela cheia</a>
        <details class="bh-ovs-obs"><summary>Como colocar no OBS</summary>
          <ol><li>Em <b>Fontes</b>, clique em <b>+</b> e escolha <b>Navegador</b>.</li><li>Cole o link no campo <b>URL</b>.</li><li>Use o tamanho indicado acima e confirme.</li></ol>
        </details>
      </div>
    </form>
    <div class="bh-ovs-stage">
      <div class="bh-ovs-obsbar" aria-hidden="true"><i></i><i></i><i></i><span>OBS · Prévia · <b data-ovs-cena>Cartão QR</b></span><em>● AO VIVO</em></div>
      <div class="bh-ovs-screen">${quadros}</div>
    </div>
  </div>
</section>`;
  return page({title:"Overlays da live",body,styles:["overlay.css"],scripts:["ui/overlay.js"]});
}

function createOverlayRoutes({send,errorPage}){
  /** Retorna true quando a rota foi tratada. */
  function handle(req,res,u,current){
    if(req.method!=="GET")return false;
    const pagina=u.pathname==="/overlay/divulgacao"?overlayPage(req,lerOpcoes(u.searchParams))
      :u.pathname==="/overlay/cena"?cenaPage(req,lerCena(u.searchParams)):undefined;
    if(pagina!==undefined){
      if(!pagina)errorPage(res,400,"Endereço do site indisponível.");
      else send(res,200,pagina);
      return true;
    }
    if(u.pathname==="/overlay"){
      // O portão de sessão em http.js já manda quem não entrou para o login.
      if(!current){errorPage(res,403,"Entre com a sua conta para gerar o overlay.");return true;}
      send(res,200,generatorPage(req,current));
      return true;
    }
    return false;
  }
  return {handle};
}

module.exports={createOverlayRoutes,lerOpcoes,lerCena,layLimpo,destinos,PRODUTO_DESTINO};
