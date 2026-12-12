"use strict";
/*
 * Overlays para lives (dono, 2026-12-05).
 *
 * /overlay/divulgacao  — página transparente para o OBS (Fonte de navegador). De tempo em
 *                        tempo aparece um cartão com o QR code e o link do site; some sozinho.
 *                        Parâmetros: c (código), a (intervalo s), d (duração s), t (frase),
 *                        fmt (h|v), lay/cfg (posição e brilho da caixa), teste=1; p e tam
 *                        continuam valendo nos links antigos.
 * /overlay/cena        — telas cheias: Começando em breve, Já volto e Encerramento, deitadas
 *                        (16:9) ou em pé (9:16), com contagem regressiva.
 *                        Parâmetros: tipo (inicio|volto|fim), fmt (h|v), min ou ate (HH:MM),
 *                        n (canal), c (código), fundo (1 a 5), layout (A a E), estilo (1 a 10),
 *                        anuncio (segundos entre as cartas; 0 = só o site), redes ig, tt, yt,
 *                        tw, kk, dc, xx (presente = ligada), lay (posições arrastadas) e cfg
 *                        (fonte, brilho e cor de cada caixa, pelo botão ⚙).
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
// Sem controles de direção do texto nem invisíveis soltos (auditoria e revisão, 2026-12-06). U+200C/U+200D,
// os seletores U+FE00-FE0F e as tags U+E0000-E007F ficam: fazem parte de emoji composto (\u2764\ufe0f\u200d\ud83d\udd25).
const textoLimpo=value=>String(value||"").replace(/[\u0000-\u001f\u007f\u00ad\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff\uffa0]/g,"").replace(/\s+/g," ").trim().slice(0,48);
const canalLimpo=value=>textoLimpo(value).replace(/^@+/,"").slice(0,30);
const codigoValido=value=>{
  const bruto=String(value||"").toUpperCase();
  return referrals.validCode(bruto)&&referrals.ownerOfCode(bruto)?bruto:"";
};
const semProtocolo=url=>url.replace(/^https?:\/\//,"").replace(/\/$/,"");

/**
 * Para onde cada QR leva. Com código: tudo passa pelo convite. Sem código: direto.
 * Hermes: a página de apresentação /hermes (2026-12-06; antes ia direto aos planos da loja). Hidra AC: não é vendido, a página dele é /hidra.
 */
const PRODUTO_DESTINO={hermes:"/otimizador",hidra:"/hidra"};
function destinos(origin,codigo){
  const via=(ir,direto)=>codigo?`${origin}/c/${codigo}${ir?`?ir=${ir}`:""}`:`${origin}${direto}`;
  const montar=(ir,direto,texto)=>({url:via(ir,direto),texto:semProtocolo(`${origin}${texto}`)});
  return {
    site:{aff:montar("","/",codigo?`/c/${codigo}`:"/"),site:montar("","/","/")},
    hermes:{aff:montar("hermes",PRODUTO_DESTINO.hermes,codigo?`/c/${codigo}`:"/otimizador"),site:{url:`${origin}${PRODUTO_DESTINO.hermes}`,texto:semProtocolo(`${origin}/otimizador`)}},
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
<link rel="icon" type="image/png" sizes="64x64" href="${assetUrl("images/icone-blackhole-64.png")}">
<link rel="preload" href="${assetUrl("fonts/archivo-latin.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl("tokens.css")}"><link rel="stylesheet" href="${assetUrl("overlay.css")}">
</head>`;

/* ---------- Caixas posicionáveis (telas e cartão) ----------
 * Cada elemento tem x, y, escala (%) e alinhamento (e: x é a borda esquerda; c: o centro;
 * d: a borda direita). As posições arrastadas no editor vêm no parâmetro lay e a
 * configuração de cada caixa (fonte, brilho, cor do brilho) no parâmetro cfg. O
 * ui/overlay.js aplica tudo pelo CSSOM (a CSP do site bloqueia estilo inline no HTML).
 */
const IDS_REDES=["ig","tt","yt","tw","kk","dc","xx"];
const IDS_CAIXAS=["marca","canal","titulo","relogio","cartas","cartao",...IDS_REDES.map(id=>"rede-"+id)];
const ID_CAIXA=`(${IDS_CAIXAS.join("|")})`;
const ITEM_LAY=new RegExp(`^${ID_CAIXA}\\.(-?\\d{1,4})\\.(-?\\d{1,4})\\.(\\d{2,3})\\.([ecd])$`);
const ITEM_CFG=new RegExp(`^${ID_CAIXA}\\.(\\d{1,2})\\.(\\d{1,3})\\.([0-9a-f]{6})$`);
/** Lista "id.a.b.c~id.a.b.c" só com itens válidos e sem repetir caixa. */
function listaLimpa(valor,regra,valido){
  const vistos=new Set();
  return String(valor||"").toLowerCase().split("~").slice(0,IDS_CAIXAS.length).filter(item=>{
    const m=regra.exec(item);
    if(!m||vistos.has(m[1])||!valido(m))return false;
    vistos.add(m[1]);return true;
  }).join("~");
}
/** lay = "titulo.120.250.100.e~cartas.1250.230.100.e" (x, y, escala %, alinhamento). */
const layLimpo=valor=>listaLimpa(valor,ITEM_LAY,m=>{
  const [x,y,s]=[Number(m[2]),Number(m[3]),Number(m[4])];
  return x>=-600&&x<=2600&&y>=-600&&y<=2600&&s>=30&&s<=250;
});
/** cfg = "titulo.2.70.a78bfa" (fonte 0-11, brilho 0-100, cor do brilho). */
const cfgLimpo=valor=>listaLimpa(valor,ITEM_CFG,m=>Number(m[2])<=11&&Number(m[3])<=100);

/* ---------- Cartão de divulgação ---------- */
const INTERVALOS=[[120,"A cada 2 min"],[300,"A cada 5 min"],[600,"A cada 10 min"],[900,"A cada 15 min"],[1800,"A cada 30 min"]];
const DURACOES=[[10,"10 segundos"],[15,"15 segundos"],[20,"20 segundos"],[30,"30 segundos"]];
const MENSAGENS_PADRAO=["Campeonatos valendo prêmio","Monte seu time e se inscreva","HIDRA Optimizer e Hidra AC anti-cheat"];
// Overlay Live do jogador (dono, 2026-12-06): ?u=nick põe o QR da página /@nick e estas frases.
const MENSAGENS_JOGADOR=["Me ajude como criador","Acesse meu Perfil Profissional","Campeonatos valendo prêmios","Acesse meu perfil e todas minhas redes"];
const handleValido=value=>{
  const bruto=String(value||"").replace(/^@+/,"").toLowerCase();
  return /^[a-z0-9_.]{3,20}$/.test(bruto)&&require("../player-hub").byHandle(bruto)?bruto:"";
};
// p (canto) e tam ficaram dos links antigos: sem posição arrastada, o canto escolhe o lugar.
const CANTOS=["id","ie","sd","se"];
const PADRAO={a:300,d:15,p:"id",tam:"m",mod:1,saida:"horizonte"};
// Modelos do cartão (overlay.css). O 2 é o vertical, pensado para live no celular.
// Os números ficam os mesmos de antes (3, 8 e 9 saíram), para links já salvos continuarem certos.
const MODELOS_CARTAO=[[1,"Clássico"],[2,"Vertical"],[4,"Ingresso"],[5,"Neon"],
  [6,"Vidro"],[7,"Holográfico"],[10,"Mínimo"]];
// Como o cartão sai: 10 versões do buraco negro (overlay.css) ou sumindo de leve.
const SAIDAS=[["buraco","1 · Redemoinho"],["espaguete","2 · Espaguetificação"],["horizonte","3 · Horizonte de eventos"],
  ["implosao","4 · Implosão"],["lente","5 · Lente gravitacional"],["orbita","6 · Órbita"],["portal","7 · Portal"],
  ["supernova","8 · Supernova"],["fatias","9 · Fatias"],["dobra","10 · Dobra espacial"],["simples","Some de leve"]];

function lerOpcoes(sp){
  const d=inteiro(sp.get("d"),5,60,PADRAO.d);
  const teste=sp.get("teste")==="1";
  // O intervalo conta do começo de uma aparição ao começo da próxima: sempre maior que a duração.
  const a=teste?d+5:Math.max(inteiro(sp.get("a"),30,3600,PADRAO.a),d+5);
  const p=CANTOS.includes(sp.get("p"))?sp.get("p"):PADRAO.p;
  const tam=["p","m","g"].includes(sp.get("tam"))?sp.get("tam"):PADRAO.tam;
  const fmt=sp.get("fmt")==="v"?"v":"h";
  const modPedido=inteiro(sp.get("mod"),1,10,PADRAO.mod);
  const mod=MODELOS_CARTAO.some(([v])=>v===modPedido)?modPedido:PADRAO.mod;
  const saida=SAIDAS.some(([v])=>v===sp.get("saida"))?sp.get("saida"):PADRAO.saida;
  // Com o @ do jogador o QR leva à página dele, não ao convite de afiliado.
  const u=handleValido(sp.get("u"));
  return {a,d,p,tam,fmt,mod,saida,lay:layLimpo(sp.get("lay")),cfg:cfgLimpo(sp.get("cfg")),t:textoLimpo(sp.get("t")),c:u?"":codigoValido(sp.get("c")),u,teste};
}

function cartaoHtml(o,dest,{ambos=false}={}){
  const mensagens=o.t?[o.t]:o.u?MENSAGENS_JOGADOR:MENSAGENS_PADRAO;
  const aff=Boolean(o.c);
  return `<div class="bh-ov-card" data-tam="${h(o.tam)}" data-mod="${o.mod}" data-aff="${aff?"1":"0"}">
  <div class="bh-ov-qr">${qrPar(dest.site,{aff,ambos})}</div>
  <div class="bh-ov-info">
    <div class="bh-ov-brand"><img src="${assetUrl("images/icone-blackhole-192.png")}" alt="" width="40" height="40"><span>BLACK HOLE</span></div>
    <p class="bh-ov-msg" data-msgs="${h(JSON.stringify(mensagens))}">${h(mensagens[0])}</p>
    <p class="bh-ov-cta">Aponte a câmera ou acesse</p>
    <p class="bh-ov-link">${linkPar(dest.site,{aff,ambos})}</p>
    <span class="bh-ov-bar" aria-hidden="true"><i></i></span>
  </div>
</div>
<div class="bh-ov-buraco" aria-hidden="true"><i class="bh-sc-halo"></i><span class="bh-sc-diskwrap"><i class="bh-sc-disk"></i></span></div>
<div class="bh-ov-nucleo" aria-hidden="true"></div>
<div class="bh-ov-buraco bh-ov-frente" aria-hidden="true"><span class="bh-sc-diskwrap"><i class="bh-sc-disk"></i></span></div>`;
}
/** Palco transparente (1920x1080 ou 1080x1920) com a caixa do cartão. */
const palcoCartao=(o,dest,{ambos=false,extra=""}={})=>`<div class="bh-sc bh-sc--cartao" data-fmt="${h(o.fmt)}" data-p="${h(o.p)}" data-saida="${h(o.saida)}" data-lay="${h(o.lay)}" data-cfg="${h(o.cfg)}">${extra}
  <div class="bh-sc-el" data-el="cartao">${cartaoHtml(o,dest,{ambos})}</div>
</div>`;

function overlayPage(req,o){
  const origin=siteOrigin(req);
  if(!origin)return null;
  const dest=destinos(origin,o.c);
  if(o.u){const pagina={url:`${origin}/@${o.u}`,texto:semProtocolo(`${origin}/@${o.u}`)};dest.site={aff:pagina,site:pagina};}
  return `${docHead("overlay")}<body class="bh-ov" data-bh-overlay data-intervalo="${o.a}" data-duracao="${o.d}"${o.teste?" data-teste":""}>
<div class="bh-sc-frame bh-sc-frame--full bh-sc-frame--transparente" data-fmt="${h(o.fmt)}">${palcoCartao(o,dest)}</div>
<script defer src="${assetUrl("ui/overlay.js")}"></script>
</body></html>`;
}

/* ---------- Telas da live ----------
 * Cada tela tem um FUNDO (5 opções, só CSS) e CAIXAS que o streamer posiciona: marca,
 * @ do canal, título, relógio, cartas e uma caixa para cada rede social ligada.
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
// [número, nome, descrição, formatos, número na tela]: "h" só deitado, "v" só em pé (celular), "hv" nos dois.
// Em pé os botões aparecem como 1 2 3 4; o valor no link continua 1 6 7 8.
const FUNDOS=[[1,"Split","Arte do produto na metade direita, que troca junto com a carta.","hv"],
  [2,"Órbita","Buraco negro grande girando à direita.","h"],
  [3,"Nebulosa","Nuvens de nebulosa roxa e ciano se mexendo devagar.","h"],
  [4,"Synthwave","Chão de grade neon e o buraco negro como sol no horizonte.","h"],
  [5,"Hiperespaço","Estrelas passando em velocidade de dobra.","h"],
  [6,"Meteoros","Riscos de luz cruzando o céu na diagonal.","v","2"],
  [7,"Cristais","Cristais brilhantes subindo e girando.","v","3"],
  [8,"Chuva digital","Colunas de luz caindo, estilo código.","v","4"]];
const fundoServe=(n,fmt)=>FUNDOS.some(([v,,,f])=>v===n&&f.includes(fmt));
const FUNDO_PADRAO=1;
// Visual do buraco negro das telas (parâmetro bn).
const BURACOS=[[1,"Clássico","Anel de luz e disco roxo inclinado."],[2,"Lente","Disco quase de lado e a luz curvando por cima e por baixo."],
  [3,"Fogo","Disco laranja e vermelho."],[4,"Gelo","Disco azul e ciano."],[5,"Linha","Só contornos finos, sem brilho."],
  [6,"Quasar","Jatos de luz saindo para cima e para baixo."],[7,"Duplo","Dois discos se cruzando."],[8,"Eclipse","Coroa dourada em volta do núcleo."],
  [9,"Espiral","Braços de espiral girando em volta."],[10,"Pulsar","Ondas de luz saindo do núcleo."],
  [11,"VOID (igual ao site)","O buraco negro 3D da página inicial, com a luz curvando de verdade."]];
const BURACO_PADRAO=11;
// O 11 usa o motor WebGL da home (motion/void-hole.js): só carrega quando é preciso.
const BURACO_VOID=11;
// Layouts prontos (as posições ficam no ui/overlay.js). Em pé usa A ou B.
// Em pé só A e B (C, D e E ficariam iguais na tela estreita).
const LAYOUTS=[["A","Clássico"],["B","Central"],["C","Invertido","","h"],["D","Rodapé","","h"],["E","Cartas no centro","","h"]];
const ANUNCIOS=[[12,"A cada 12 s"],[20,"A cada 20 s"],[30,"A cada 30 s"],[60,"A cada 1 min"],[0,"Só o QR do site"]];
// As cartas: frente com o produto, verso com o QR.
const CARTAS=[
  {id:"site",img:"images/icone-blackhole-192.png",kicker:"Campeonatos",nome:"BLACK HOLE",tag:"Campeonatos valendo prêmio",verso:"Escaneie e jogue com a gente"},
  {id:"hermes",img:"images/hermes-logo.webp",kicker:"Otimizador de PC",nome:"HIDRA Optimizer",tag:"Mais FPS e menos travadas no seu jogo",verso:"Escaneie e conheça o HIDRA"},
  {id:"hidra",img:"images/hidra-anticheater.webp",kicker:"Anti-cheat oficial",nome:"Hidra AC",tag:"Jogo limpo nos nossos campeonatos",verso:"Escaneie e baixe o Hidra"}
];
// Arte da metade da tela (fundo Split): troca junto com a carta ativa.
const ARTES=[["site","images/buraco-negro-roxo-poster.webp"],["hermes","images/home-hermes.webp"],["hidra","images/hidra-anticheater.webp"]];

/* Redes sociais. Os ícones de Instagram, TikTok, YouTube, Twitch e Discord são os da
 * biblioteca Phosphor que o site já usa (web/vendor/phosphor, MIT); X e Kick não existem
 * nela e usam ícones genéricos (arroba e raio). O texto aceita só letras, números e . _ - / @ (até 32). */
const fs=require("node:fs");
const path=require("node:path");
const iconePhosphor=nome=>{
  try{
    const svg=fs.readFileSync(path.join(__dirname,"..","..","web","vendor","phosphor",nome+".svg"),"utf8");
    const m=/<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/.exec(svg);
    // Só o desenho (paths); o arquivo é da própria biblioteca, versionado no repositório.
    return m&&!/<script|on\w+=/i.test(m[2])?{viewBox:m[1],corpo:m[2],cheio:true}:null;
  }catch{return null;}
};
const REDES=[
  ["ig","Instagram",iconePhosphor("instagram-logo")],
  ["tt","TikTok",iconePhosphor("tiktok-logo")],
  ["yt","YouTube",iconePhosphor("youtube-logo")],
  ["tw","Twitch",iconePhosphor("twitch-logo")],
  ["kk","Kick",{viewBox:"0 0 24 24",corpo:'<path d="M13.5 2 5 13.5h6L10 22l9-12h-6.2z"/>',cheio:true}],
  ["dc","Discord",iconePhosphor("discord-logo")],
  ["xx","X",{viewBox:"0 0 24 24",corpo:'<path d="M12 2a10 10 0 1 0 5.6 18.3l-1.1-1.7A8 8 0 1 1 20 12v1.2a2 2 0 0 1-4 0V7.5h-2v.8A4.5 4.5 0 1 0 14.4 15a4 4 0 0 0 7.6-1.8V12A10 10 0 0 0 12 2Zm0 12.5A2.5 2.5 0 1 1 14.5 12 2.5 2.5 0 0 1 12 14.5Z"/>',cheio:true}]
].map(([id,nome,ico])=>[id,nome,ico||{viewBox:"0 0 24 24",corpo:'<circle cx="12" cy="12" r="8"/>',cheio:true}]);
const redeLimpa=(id,valor)=>{
  let v=String(valor||"").replace(/[^A-Za-z0-9._\-\/@]/g,"").slice(0,32);
  if(id!=="dc")v=v.replace(/^@+/,"");
  return v;
};
const redeTexto=(id,v)=>id==="dc"?v:`@${v}`;
const iconeHtml=ico=>`<svg viewBox="${h(ico.viewBox)}" fill="currentColor" aria-hidden="true">${ico.corpo}</svg>`;
const ICONE_CFG=iconePhosphor("gear-six");

// Estilos de letra de partida. As fontes ficam em web/fonts/overlay.
const ESTILOS=[
  [1,"Neon"],[2,"Impacto"],[3,"Arcade"],[4,"Futuro"],[5,"Elegante"],
  [6,"Grafite"],[7,"Esports"],[8,"Cromado"],[9,"Minimal"],[10,"Glitch"]
];
const ESTILO_PADRAO=1;
// Fontes que cada caixa pode usar (botão ⚙; 0 = a do estilo). Ver overlay.css.
const FONTES=["Do estilo","Archivo (do site)","Orbitron","Bebas Neue","Press Start (arcade)","Audiowide",
  "Playfair itálico","Permanent Marker","Russo One","Exo 2 itálico","Space Grotesk","Rubik Glitch"];

function lerCena(sp){
  const tipo=Object.hasOwn(TIPOS,sp.get("tipo")||"")?sp.get("tipo"):"inicio";
  const fmt=Object.hasOwn(FORMATOS,sp.get("fmt")||"")?sp.get("fmt"):"h";
  const ate=HORA.test(sp.get("ate")||"")?sp.get("ate"):"";
  const min=ate?0:inteiro(sp.get("min"),0,180,0);
  const fundoPedido=inteiro(sp.get("fundo"),1,FUNDOS.length,FUNDO_PADRAO);
  const fundo=fundoServe(fundoPedido,fmt)?fundoPedido:FUNDO_PADRAO;
  const layout=LAYOUTS.some(([id,,,so])=>id===sp.get("layout")&&(!so||so.includes(fmt)))?sp.get("layout"):"A";
  const anuncio=sp.get("anuncio")==="0"?0:inteiro(sp.get("anuncio"),8,600,20);
  // Rede ligada = parâmetro presente (pode vir sem texto: aparece só o ícone e o nome).
  const redes=Object.fromEntries(IDS_REDES.filter(id=>sp.has(id)).map(id=>[id,redeLimpa(id,sp.get(id))]));
  const estilo=inteiro(sp.get("estilo"),1,ESTILOS.length,ESTILO_PADRAO);
  const bn=inteiro(sp.get("bn"),1,BURACOS.length,BURACO_PADRAO);
  return {tipo,fmt,ate,min,fundo,layout,lay:layLimpo(sp.get("lay")),cfg:cfgLimpo(sp.get("cfg")),anuncio,redes,estilo,bn,
    n:canalLimpo(sp.get("n")),c:codigoValido(sp.get("c"))};
}

/* Na prévia do gerador (ambos) as telas Começando, Já volto e Encerramento começam escondidas: as artes delas só
 * baixam quando a tela aparece. A cena do OBS (/overlay/cena) não usa isso e baixa tudo na hora, como antes. */
const LAZY=' loading="lazy"';
function cartaHtml(carta,par,{aff,ambos}){
  return `<div class="bh-ad" data-ad="${carta.id}"><div class="bh-ad-inner">
    <div class="bh-ad-face bh-ad-front">
      <div class="bh-ad-media"><img src="${assetUrl(carta.img)}" alt=""${ambos?LAZY:""} decoding="async"></div>
      <div class="bh-ad-txt"><p class="bh-ad-kicker">${h(carta.kicker)}</p><p class="bh-ad-nome">${h(carta.nome)}</p><p class="bh-ad-tag">${h(carta.tag)}</p></div>
    </div>
    <div class="bh-ad-face bh-ad-back">
      <div class="bh-ad-media bh-ad-qr">${qrPar(par,{aff,ambos})}</div>
      <div class="bh-ad-txt"><p class="bh-ad-kicker">${h(carta.nome)}</p><p class="bh-ad-nome">${h(carta.verso)}</p><p class="bh-ad-link">${linkPar(par,{aff,ambos})}</p></div>
    </div>
  </div></div>`;
}

/** Camadas do fundo. Na prévia (ambos) vão todas, para trocar de fundo sem recarregar. */
function fundoHtml(fundo,{ambos,bn}){
  const quer=n=>ambos||fundo===n;
  const comVoid=ambos||bn===BURACO_VOID;
  return `<div class="bh-sc-fundo" aria-hidden="true">
    ${quer(3)?`<div class="bh-sc-neb"><i></i><i></i><i></i></div>`:""}
    ${quer(4)?`<div class="bh-sc-synth"><i class="bh-sc-chao"></i><i class="bh-sc-horizonte"></i></div>`:""}
    ${quer(5)?`<div class="bh-sc-warp"><i></i><i></i></div>`:""}
    ${ambos||fundo>=6?`<div class="bh-sc-fx">${"<i></i>".repeat(8)}</div>`:""}
    <div class="bh-sc-stars"></div>
    <div class="bh-sc-bh"><i class="bh-sc-halo"></i><i class="bh-sc-core"></i><span class="bh-sc-diskwrap"><i class="bh-sc-disk"></i></span><i class="bh-sc-x1"></i><i class="bh-sc-x2"></i>${comVoid?`<div class="bh-sc-void" data-void-hole></div>`:""}</div>
    ${quer(1)?`<div class="bh-sc-arte">${ARTES.map(([id,img])=>`<img data-arte="${id}" src="${assetUrl(img)}" alt=""${ambos?LAZY:""} decoding="async">`).join("")}</div>`:""}
  </div>`;
}

/**
 * Uma tela, desenhada em 1920x1080 (ou 1080x1920) e encaixada no quadro pelo ui/overlay.js.
 * ambos: põe os QR com e sem afiliado, todas as camadas de fundo e todas as redes (ocultas),
 * para a prévia trocar ao vivo.
 */
function cenaHtml(tipo,{fmt="h",canal="",min=0,ate="",fundo=FUNDO_PADRAO,layout="A",lay="",cfg="",anuncio=20,redes={},estilo=ESTILO_PADRAO,bn=BURACO_PADRAO,dest,aff=true,ambos=false}){
  const temRedes=Object.keys(redes).length>0;
  const t=TIPOS[tipo];
  const el=(id,conteudo,oculto=false)=>`<div class="bh-sc-el" data-el="${id}"${oculto?" hidden":""}>${conteudo}</div>`;
  const caixasRedes=REDES.filter(([id])=>ambos||Object.hasOwn(redes,id)).map(([id,nome,ico])=>{
    const ligada=Object.hasOwn(redes,id),v=redes[id]||"";
    return el("rede-"+id,`<div class="bh-sc-rede" data-rede="${id}"><span class="bh-sc-rede-ico">${iconeHtml(ico)}</span><span class="bh-sc-rede-txt"><small>${h(nome)}</small><b data-rede-txt>${v?h(redeTexto(id,v)):""}</b></span></div>`,!ligada);
  }).join("");
  return `<div class="bh-sc" data-tipo="${h(tipo)}" data-fmt="${h(fmt)}" data-fundo="${fundo}" data-layout="${h(layout)}" data-lay="${h(lay)}" data-cfg="${h(cfg)}" data-aff="${aff?"1":"0"}" data-estilo="${estilo}" data-bn="${bn}"${temRedes?" data-redes":""} data-anuncio="${anuncio}"${min?` data-min="${min}"`:""}${ate?` data-ate="${h(ate)}"`:""}${!min&&!ate?" data-sem-tempo":""}>
  ${fundoHtml(fundo,{ambos,bn})}
  ${el("marca",`<span class="bh-sc-brand"><img src="${assetUrl("images/icone-blackhole-192.png")}" alt="" width="56" height="56">BLACK HOLE ESPORTS</span>`)}
  ${el("canal",`<span class="bh-sc-canal" data-sc-canal>@${h(canal)}</span>`,!canal)}
  ${el("titulo",`<p class="bh-sc-kicker">${h(t.kicker)}</p><div class="bh-sc-titulo"><h1 class="bh-sc-title">${h(t.titulo)}</h1></div><p class="bh-sc-sub">${h(t.sub)}</p>`)}
  ${el("relogio",`<div class="bh-sc-tempo"><p class="bh-sc-rotulo">${h(t.rotulo)}</p><p class="bh-sc-timer" data-sc-timer>--:--</p><p class="bh-sc-agora">${h(t.agora)}</p></div>`,!min&&!ate&&!ambos)}
  ${caixasRedes}
  ${el("cartas",`<div class="bh-sc-ads">${CARTAS.map(c=>cartaHtml(c,dest[c.id],{aff,ambos})).join("")}</div>`)}
</div>`;
}

function cenaPage(req,o){
  const origin=siteOrigin(req);
  if(!origin)return null;
  return `${docHead(TIPOS[o.tipo].titulo)}<body class="bh-cena" data-bh-cena>
<div class="bh-sc-frame bh-sc-frame--full" data-fmt="${h(o.fmt)}">${cenaHtml(o.tipo,{fmt:o.fmt,canal:o.n,min:o.min,ate:o.ate,fundo:o.fundo,layout:o.layout,lay:o.lay,cfg:o.cfg,anuncio:o.anuncio,redes:o.redes,estilo:o.estilo,bn:o.bn,dest:destinos(origin,o.c),aff:Boolean(o.c)})}</div>
<script defer src="${assetUrl("ui/overlay.js")}"></script>
${o.bn===BURACO_VOID?`<script type="module" src="${assetUrl("motion/void-hole.js")}"></script>\n`:""}</body></html>`;
}

/* ---------- Gerador em abas (/overlay) ---------- */
/* Interface de uma live vertical, genérica (sem marca de app nenhum), por cima da prévia
 * em pé: mostra o que os comentários, o botão Seguir e a barra de baixo escondem. */
const COMENTARIOS=[["luna.gg","bora começar!! 🔥"],["kaio_fps","qual o link do campeonato?"],["mari","entrei pelo QR 👀"],["zeca77","manda o @ do discord"],["drk.void","GG demais"]];
const celularUi=()=>`<div class="bh-celular" data-celular hidden aria-hidden="true">
  <div class="bh-celular-topo">
    <span class="bh-celular-perfil"><i class="bh-celular-avatar"></i><span><b data-celular-canal>seucanal</b><small>9.999 curtidas</small></span><em>Seguir</em></span>
    <span class="bh-celular-direita"><i></i><i></i><i></i><small>1,2 mil</small><b>✕</b></span>
  </div>
  <div class="bh-celular-chips"><span>🏆 Ranking diário</span><span>Explorar</span></div>
  <div class="bh-celular-meta"><span>Meta de seguidores</span><b>7/9</b><i></i></div>
  <ul class="bh-celular-chat">${COMENTARIOS.map(([nome,texto])=>`<li><i class="bh-celular-mini"></i><span><b>${h(nome)}</b>${h(texto)}</span></li>`).join("")}
    <li class="bh-celular-entrou"><i class="bh-celular-mini"></i><span><b>novo_player</b>entrou</span></li></ul>
  <div class="bh-celular-base"><span>Adicionar comentário…</span><i>🎁</i><i>🌹</i><i>↗</i></div>
</div>`;
const opcoesHtml=(lista,atual)=>lista.map(([valor,texto])=>`<option value="${h(valor)}"${String(valor)===String(atual)?" selected":""}>${h(texto)}</option>`).join("");
const campo=(label,conteudo,extra="")=>`<label class="bh-ovs-field"${extra}><span>${h(label)}</span>${conteudo}</label>`;
const botoesRadio=(nome,lista,atual,classe="bh-ovs-modelos")=>`<div class="${classe}">${lista.map(([v,t,desc,so,rotulo])=>
  `<label title="${h(desc?`${t}: ${desc}`:t)}"${so&&so!=="hv"?` data-so="${h(so)}"`:""}><input type="radio" name="${h(nome)}" value="${h(v)}"${String(v)===String(atual)?" checked":""} data-nome="${h(t)}"${rotulo?` data-rotulo="${h(rotulo)}"`:""}><span>${h(rotulo||v)}</span></label>`).join("")}</div>`;

function generatorPage(req,session){
  const {page}=require("../../web/components/index");
  let codigo="";
  try{codigo=referrals.inviteCode(session.userId);}catch{codigo="";}
  const origin=siteOrigin(req);
  const dest=destinos(origin,codigo);
  const aff=Boolean(codigo);
  const abas=[["cartao","Cartão QR"],["inicio","Começando"],["volto","Já volto"],["fim","Encerramento"],["redes","Redes"]];
  const comQuadro=new Set(["cartao","inicio","volto","fim"]);
  // Prévia do cartão: palco por cima de uma "partida" genérica desenhada em CSS (sem jogo específico).
  const jogo=`<div class="bh-jogo" aria-hidden="true"><i class="bh-jogo-ceu"></i><i class="bh-jogo-serra"></i><i class="bh-jogo-chao"></i>
      <i class="bh-jogo-mira"></i><i class="bh-jogo-mapa"></i><i class="bh-jogo-vida"></i><i class="bh-jogo-municao"></i><span class="bh-sc-live">AO VIVO</span></div>`;
  const quadros=abas.filter(([id])=>comQuadro.has(id)).map(([id])=>`<div class="bh-sc-frame bh-ovs-frame is-editavel" data-fmt="h" data-ovs-frame="${id}"${id==="cartao"?"":" hidden"}>${
    id==="cartao"?palcoCartao({...PADRAO,fmt:"h",lay:"",cfg:"",t:"",c:codigo},dest,{ambos:true,extra:jogo})
      :cenaHtml(id,{fmt:"h",min:5,dest,aff,ambos:true})}</div>`).join("");
  const popFontes=FONTES.map((f,i)=>`<option value="${i}">${h(f)}</option>`).join("");
  const body=`<section class="bh-ovs" data-ovs data-base="${h(origin)}" data-codigo="${h(codigo)}">
  <header class="bh-ovs-head">
    <div class="bh-ovs-titulo"><p class="bh-ovg-kicker">Para streamers</p><h1>Overlays da live</h1></div>
    <nav class="bh-ovs-tabs" role="tablist" aria-label="Tipo de overlay">${abas.map(([id,nome],i)=>
      `<button type="button" role="tab" class="bh-ovs-tab" data-ovs-tab="${id}" aria-selected="${i===0}">${h(nome)}</button>`).join("")}</nav>
  </header>
  <div class="bh-ovs-body">
    <form class="bh-ovs-side" data-ovs-form>
      <input type="hidden" name="lay_h" value=""><input type="hidden" name="lay_v" value="">
      <input type="hidden" name="clay_h" value=""><input type="hidden" name="clay_v" value="">
      <input type="hidden" name="cfg" value="">
      <div class="bh-ovs-seg" role="radiogroup" aria-label="Formato" data-show="cartao inicio volto fim">
        <label><input type="radio" name="fmt" value="h" checked><span>Deitado 16:9</span></label>
        <label><input type="radio" name="fmt" value="v"><span>Em pé 9:16</span></label>
      </div>
      <label class="bh-ovs-check bh-ovs-celular-op" data-so-vertical hidden><input type="checkbox" name="celular" value="1" checked><span>Ver como fica no celular (live vertical)</span></label>
      <div class="bh-ovs-group" data-show="cartao">
        <div class="bh-ovs-row">
          ${campo("Frequência",`<select name="a">${opcoesHtml(INTERVALOS,PADRAO.a)}</select>`)}
          ${campo("Tempo na tela",`<select name="d">${opcoesHtml(DURACOES,PADRAO.d)}</select>`)}
        </div>
        ${campo("Frase (opcional)",`<input type="text" name="t" maxlength="48" placeholder="Sem frase, alterna 3 frases">`)}
        <fieldset class="bh-ovs-set"><legend>Modelo do cartão <span data-ovs-mod-nome>1 · Clássico</span></legend>
          ${botoesRadio("mod",MODELOS_CARTAO,PADRAO.mod,"bh-ovs-modelos bh-ovs-modelos--7")}
        </fieldset>
        <div class="bh-ovs-row">
          ${campo("Saída",`<select name="saida">${opcoesHtml(SAIDAS,PADRAO.saida)}</select>`)}
          <button type="button" class="bh-ovs-sorte" data-ver-saida>▶ Ver a saída</button>
        </div>
      </div>
      ${["inicio","volto","fim"].map(tipo=>`<fieldset class="bh-ovs-set" data-show="${tipo}" hidden><legend>Fundo <span data-ovs-fundo-nome="${tipo}">${FUNDO_PADRAO} · ${h(FUNDOS[FUNDO_PADRAO-1][1])}</span></legend>
        ${botoesRadio("fundo_"+tipo,FUNDOS,FUNDO_PADRAO,"bh-ovs-modelos bh-ovs-modelos--5")}</fieldset>`).join("")}
      <div class="bh-ovs-group" data-show="inicio volto fim" hidden>
        <fieldset class="bh-ovs-set"><legend>Layout <span data-ovs-layout-nome>A · Clássico</span></legend>
          ${botoesRadio("layout",LAYOUTS,"A","bh-ovs-modelos bh-ovs-modelos--5")}
        </fieldset>
        ${campo("Buraco negro",`<select name="bn">${BURACOS.map(([v,t])=>`<option value="${v}"${v===BURACO_PADRAO?" selected":""}>${v} · ${h(t)}</option>`).join("")}</select>`)}
        <fieldset class="bh-ovs-set"><legend>Estilo das letras <span data-ovs-estilo-nome>${ESTILO_PADRAO} · ${h(ESTILOS[ESTILO_PADRAO-1][1])}</span></legend>
          ${botoesRadio("estilo",ESTILOS,ESTILO_PADRAO)}
        </fieldset>
        <fieldset class="bh-ovs-set"><legend>Contagem regressiva</legend>
          <label class="bh-ovs-radio"><input type="radio" name="tempo" value="pre" checked><b>Pronto</b><select name="min" aria-label="Minutos">${MINUTOS.map(m=>`<option value="${m}"${m===5?" selected":""}>${m} min</option>`).join("")}</select></label>
          <label class="bh-ovs-radio"><input type="radio" name="tempo" value="livre"><b>Personalizado</b><input type="number" name="minLivre" min="1" max="180" value="7" aria-label="Minutos"><small>min</small></label>
          <label class="bh-ovs-radio"><input type="radio" name="tempo" value="hora"><b>Horário</b><input type="time" name="ate" value="20:00" aria-label="Horário"></label>
          <label class="bh-ovs-radio"><input type="radio" name="tempo" value="nao"><b>Sem contagem</b></label>
        </fieldset>
        <div class="bh-ovs-row">
          ${campo("Nome do canal",`<input type="text" name="n" maxlength="30" placeholder="ex.: seucanal">`)}
          ${campo("Cartas HIDRA Optimizer/Hidra AC",`<select name="anuncio">${opcoesHtml(ANUNCIOS,20)}</select>`)}
        </div>
      </div>
      <div class="bh-ovs-group" data-show="redes" hidden>
        <p class="bh-ovs-help">Marque a rede para ela aparecer na tela. Cada uma vira uma caixa que você arrasta na prévia.</p>
        <div class="bh-ovs-redes">${REDES.map(([id,nome,ico])=>
          `<label class="bh-ovs-rede"><input type="checkbox" name="on_${id}" value="1"><span class="bh-ovs-rede-ico" data-rede="${id}">${iconeHtml(ico)}</span><span class="bh-ovs-rede-nome">${h(nome)}</span><input type="text" name="${id}" maxlength="32" autocomplete="off" placeholder="${id==="dc"?"discord.gg/seuconvite":"@seuperfil"}" aria-label="${h(nome)}"></label>`).join("")}</div>
      </div>
      ${aff?`<label class="bh-ovs-check"><input type="checkbox" name="afiliado" value="1" checked><span>QR com meu link de afiliado (<b>/c/${h(codigo)}</b>)</span></label>`:""}
      <div class="bh-ovs-link">
        <span class="bh-ovs-linklabel">Link para o OBS <small data-ovs-tamanho>· 1920 × 1080</small></span>
        <div class="bh-ovg-copy"><input type="text" readonly data-ovs-link aria-label="Link para o OBS"><button class="bh-ovg-btn" type="button" data-ov-copy>Copiar</button></div>
        <a class="bh-ovg-ghost" href="#" data-ovs-open target="_blank" rel="noopener">Abrir em tela cheia</a>
      </div>
    </form>
    <dialog class="bh-ovs-tuto" data-tuto aria-labelledby="bh-tuto-titulo">
      <div class="bh-ovs-tuto-topo"><h2 id="bh-tuto-titulo">Como colocar no OBS</h2><button type="button" class="bh-ovs-pop-x" data-tuto-fechar aria-label="Fechar">✕</button></div>
      <ol class="bh-ovs-tuto-passos">
        <li><b>Monte aqui.</b> Escolha a tela, o fundo e arraste as caixas na prévia do jeito que quiser.</li>
        <li><b>Copie o link.</b> Clique em <em>Copiar</em> embaixo de “Link para o OBS”.</li>
        <li><b>Crie a fonte.</b> No OBS, na caixa <em>Fontes</em>, clique em <em>+</em> e escolha <em>Navegador</em>. Dê um nome (ex.: <em>Começando</em>) e clique em OK.</li>
        <li><b>Cole e ajuste o tamanho.</b> Em <em>URL</em> cole o link. Em <em>Largura</em> e <em>Altura</em> use <strong data-tuto-tam>1920 × 1080</strong>.</li>
        <li><b>Marque</b> “Atualizar navegador quando a cena se tornar ativa”, para a contagem começar do zero toda vez que você trocar para a cena. Deixe o CSS personalizado como já vem.</li>
        <li><b>Encaixe na tela.</b> Clique com o botão direito na fonte → <em>Transformar</em> → <em>Ajustar à tela</em> (Ctrl+F).</li>
        <li data-tuto-so="cartao"><b>Cartão QR por cima do jogo.</b> O fundo é transparente: deixe a fonte do cartão acima da captura do jogo. Ele aparece sozinho no tempo que você escolheu.</li>
        <li data-tuto-so="v"><b>Live em pé.</b> Use uma cena 1080 × 1920 (Configurações → Vídeo → Resolução base) ou um plugin de canal vertical, e coloque a fonte nela.</li>
        <li><b>Mudou algo?</b> Copie o link de novo, dê dois cliques na fonte no OBS e troque a URL.</li>
      </ol>
      <button type="button" class="bh-ovg-btn" data-tuto-fechar>Entendi</button>
    </dialog>
    <div class="bh-ovs-stage">
      <div class="bh-ovs-obsbar"><i aria-hidden="true"></i><i aria-hidden="true"></i><i aria-hidden="true"></i><span>OBS · Prévia · <b data-ovs-cena>Cartão QR</b></span><button type="button" class="bh-ovs-tuto-btn" data-tuto-abrir>Como colocar no OBS</button><em aria-hidden="true">● AO VIVO</em></div>
      <div class="bh-ovs-screen" data-ovs-screen>${quadros}
        ${celularUi()}
        <div class="bh-ovs-pop" data-pop hidden role="dialog" aria-label="Configurar caixa">
          <div class="bh-ovs-pop-topo"><b data-pop-nome>Título</b><button type="button" class="bh-ovs-pop-x" data-pop-fechar aria-label="Fechar">✕</button></div>
          <label class="bh-ovs-pop-linha" data-pop-fonte><span>Fonte</span><select data-pop-campo="f">${popFontes}</select></label>
          <label class="bh-ovs-pop-linha"><span>Brilho</span><input type="range" min="0" max="100" step="5" data-pop-campo="g"><output data-pop-saida>0</output></label>
          <label class="bh-ovs-pop-linha"><span>Cor</span><input type="color" data-pop-campo="c"></label>
          <div class="bh-ovs-pop-linha"><span>Alinhar</span><div class="bh-ovs-alinha"><button type="button" data-pop-alinha="e" title="Esquerda">⟸</button><button type="button" data-pop-alinha="c" title="Centro">⇔</button><button type="button" data-pop-alinha="d" title="Direita">⟹</button></div></div>
          <button type="button" class="bh-ovs-mini" data-pop-restaurar>Restaurar esta caixa</button>
        </div>
      </div>
    </div>
  </div>
  <template data-icone-cfg>${ICONE_CFG?iconeHtml(ICONE_CFG):"⚙"}</template>
</section>`;
  return page({title:"Overlays da live",body,styles:["overlay.css"],scripts:["ui/overlay.js"],modules:["motion/void-hole.js"]});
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

module.exports={createOverlayRoutes,lerOpcoes,lerCena,layLimpo,cfgLimpo,destinos,PRODUTO_DESTINO,MENSAGENS_JOGADOR};
