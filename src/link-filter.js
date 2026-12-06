"use strict";
/*
 * Filtro de links do chat (auditoria e revisão, 2026-12-06). Vale para a mensagem e para os nomes que
 * aparecem no chat: nome e TAG de guilda (community.js) e nome de time (squads.js). Links só de sites
 * conhecidos: golpe e convite de outro servidor ficam de fora.
 *
 * Antes de conferir, o texto é normalizado (só para conferir; a mensagem é gravada como veio):
 * letras de largura cheia viram normais (NFKC), os pontos U+3002, U+FF0E e U+FF61 viram ".", "\" vira "/"
 * e somem os caracteres invisíveis, que o navegador ignora num endereço.
 *
 * 1. Com http://, https:// ou www.: qualquer endereço conta (usuário@ e porta não enganam). Cada um
 *    é conferido, até o que vem dentro da consulta de um link liberado.
 * 2. Depois, esses links saem do texto (aprovados ou não) e o @ de rede social ("@joao.dev") é
 *    ignorado: o caminho de um link liberado ("instagram.com/maria.tech/") não vira outro link.
 * 3. Sem esquema: final que não é palavra do chat (com, xyz, fr, pt, ai, club...) sempre conta.
 *    Final que também é palavra (de, do, me, to, top, gg, lol, eu...) só conta com "//" antes ou com
 *    caminho, consulta ou porta logo depois ("/", "?x", "#x", ":8080"). Nunca pelo tamanho do nome,
 *    hífen ou número de partes: "Obrigado.De nada" e "Bem-vindo.De volta" passam.
 */
const SAFE_HOSTS=["blackholecup.com.br","youtube.com","youtu.be","twitch.tv","tiktok.com","instagram.com","x.com","twitter.com","kick.com"];
const LINK_MESSAGE="Por segurança, o chat só aceita links do site da BLACK HOLE, YouTube, Twitch, TikTok, Instagram, X e Kick.";
const safeHost=host=>SAFE_HOSTS.some(d=>host===d||host.endsWith("."+d));

// Invisíveis (largura zero, direção, preenchedores Hangul, braille vazio, seletores de variante e tags):
// somem só na conferência, então podem sair todos, até os que fazem parte de emoji composto.
const LINK_INVISIBLE=/[\u00ad\u034f\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\u{e0000}-\u{e007f}]/gu;
const linkText=text=>String(text).normalize("NFKC").replace(/[\u3002\uff0e\uff61]/g,".")
  .replace(LINK_INVISIBLE,"").replace(/\\/g,"/").toLowerCase();

// Finais que não são palavra do chat: contam mesmo sem http:// ou www.
const STRONG_TLDS=new Set(("com net org io xyz ly br ru cc tv info store click biz shop gift dev tk ml ga cf gq co cn su ws pw "+
  "icu cyou sbs cfd buzz website space tech host cloud fr pt ai club page uk sh nl pl cz kr ch dk au nz mx cl uy ec za ng "+
  "tr gr ua kz il sa sg hk tw vn th ph pk bd ro hu sk bg lt ee ge az gs cx fm st vg mobi asia xxx porn monster quest loan "+
  "racing science network systems solutions center finance casino bid xin beauty hair makeup boats homes autos").split(" "));
// Finais que também são palavra, abreviação ou sigla do chat (português, inglês e espanhol).
const WORD_TLDS=new Set(("de do me to top online gg gl lol eu us ar site app link live pro vip fun be win bet ao as na no se "+
  "so vc ne la li lu is it at am in my id mt td rs ve vi va nu mo fi si es cu ma pe pa ba mg ms al ac sc pr ca bo by im hm "+
  "ps yt tt dm sv lv gm gn bb ae ke jp ir hr py md mm kg km cd cm zip mov game games party stream support email promo cam "+
  "skin").split(" "));

// Fim de endereço em texto corrido: espaço, aspas, parênteses, vírgula...
const URL_END="[^\\s\"'<>()\\[\\]{}|^`,;]";
const SCHEME_HOST=/(?:https?:\/*|(?<![a-z0-9-])www\.)([^\s\/?#]*)/g;
const SCHEME_URL=new RegExp(`(?:https?:\\/*|(?<![a-z0-9-])www\\.)${URL_END}*`,"g");
// @ de rede social (só letras, números, _ e ponto; não é e-mail): ignorado, a não ser que venha caminho depois.
const SOCIAL_HANDLE=/(?<![a-z0-9._%+-])@[a-z0-9_]+(?:\.[a-z0-9_]+)*(?![a-z0-9_-]|\.[a-z0-9_])(?!\/|[?#][a-z0-9_%=&.-]|%[0-9a-f]{2}|:\d)/g;
const BARE=new RegExp(`(?<![a-z0-9-])((?:[a-z0-9-]+\\.)+[a-z0-9-]+)(?![a-z0-9-])(:\\d{2,5}(?!\\d))?([\\/?#%]${URL_END}*)?`,"g");
// Encurtadores de nome curto que a regra das palavras deixaria passar.
const SHORT_HOSTS=/(?<![a-z0-9-])(?:bit\.do|t\.me|wa\.me|rb\.gy|is\.gd|v\.gd|t\.ly|shorturl\.at)(?![a-z0-9-])/;
const pathSignal=p=>Boolean(p)&&(p[0]==="/"||/^[?#][a-z0-9_%=&.-]/.test(p)||/^%[0-9a-f]{2}/.test(p));
const isIp=labels=>labels.length===4&&labels.every(l=>/^\d{1,3}$/.test(l)&&Number(l)<=255);

function blockedLink(text){
  const t=linkText(text);
  for(const m of t.matchAll(SCHEME_HOST)){
    const host=m[1].slice(m[1].lastIndexOf("@")+1).replace(/[\p{P}\p{S}]+$/u,"").replace(/:\d+$/,"");
    if(!host)continue;
    // Endereço com letra de outra escrita, % ou outro truque: não é dos sites liberados.
    if(!/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(host)||!safeHost(host))return true;
  }
  const rest=t.replace(SCHEME_URL," ").replace(SOCIAL_HANDLE," ");
  if(SHORT_HOSTS.test(rest))return true;
  for(const m of rest.matchAll(BARE)){
    const host=m[1],labels=host.split("."),tail=labels.slice(1);
    const signal=Boolean(m[2])||pathSignal(m[3])||rest.slice(Math.max(0,m.index-2),m.index)==="//";
    let link;
    if(isIp(labels))link=signal;
    else if(tail.some(l=>STRONG_TLDS.has(l))){
      // "ok.com certeza" e "vamos.Com certeza": o "com" é a palavra, não o final .com.
      const comCerteza=!signal&&labels[labels.length-1]==="com"&&!tail.slice(0,-1).some(l=>STRONG_TLDS.has(l))&&
        /^\s+certeza(?![a-z])/.test(rest.slice(m.index+m[0].length));
      link=!comCerteza;
    }
    else link=signal&&tail.some(l=>WORD_TLDS.has(l));
    if(link&&!safeHost(host))return true;
  }
  return false;
}

module.exports={blockedLink,linkText,LINK_MESSAGE,SAFE_HOSTS};
