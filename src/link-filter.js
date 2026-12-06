"use strict";
/*
 * Filtro de links do chat (auditoria e revisões, 2026-12-06). O chat mostra a mensagem como TEXTO (link não
 * é clicável): o filtro é a defesa contra golpe copiado e colado e não pode atrapalhar conversa normal.
 * Links só de sites conhecidos (SAFE_HOSTS); golpe e convite de outro servidor ficam de fora.
 *
 * O texto é normalizado só para conferir (a mensagem é gravada como veio, menos os controles de direção,
 * que saem em security.semDirecao): NFKC (largura cheia vira normal; U+2024 e U+FE52 viram "."), os pontos
 * U+3002, U+FF0E e U+FF61 viram ".", "\" vira "/", tudo minúsculo, e somem os invisíveis
 * (Default_Ignorable_Code_Point e U+2800), que o navegador ignora num endereço.
 * Conferido de vários jeitos; barra se qualquer um acusar:
 * - os "brancos visíveis" (U+2800, U+3164, U+FFA0, U+115F, U+1160) removidos e trocados por espaço;
 * - o texto com U+202E como aparece na tela (trecho invertido);
 * - letras de outra escrita iguais às latinas (o, a, e, c, p... cirílicas e gregas) trocadas pelas latinas.
 *
 * 1. Esquema (http:// ou https://; "http:" seguido direto de endereço com ponto também vale) e "www."
 *    seguido de endereço com ponto: qualquer endereço conta. "http:404", "https:x" e "www.oi" não são link.
 * 2. Final que não é palavra do chat (com, net, org, xyz, ru, gift, link, click, shop, site, app, io...)
 *    conta sem nada: "golpe.com", "golpe.com," e "golpe.com." barram. "ok.com certeza" passa.
 * 3. Final que é palavra do chat (ai, pt, fr, ml, dev, de, do, me, top, gg, lol, tv...) só conta com sinal:
 *    "//" antes ou caminho/consulta colados ("/" + letra ou número, "?" + letra ou número, "#" + letra ou
 *    número). Com sinal, QUALQUER final de 2 a 24 letras (ou xn--) conta: "steam.community/id/x" barra.
 *    Porta sozinha não é sinal: "192.168.0.10:25565" (servidor de Minecraft) passa; IP com caminho barra.
 * 4. Link liberado (com esquema ou sem): o caminho é ignorado ("@joao.dev" e "/maria.tech/" no caminho
 *    passam); a consulta (depois de "?" ou "#") é conferida como texto.
 * 5. "@nome.xxx" de rede social é ignorado se o nome tiver só letras, números, "_" e ".", sem caminho e sem
 *    final da regra 2: "@joao.dev" passa; "@free-nitro.gift" e "@dlscord.gift" barram.
 * 6. Encurtadores de nome curto (bit.do, t.me, wa.me...) sempre barram.
 */
const SAFE_HOSTS=["blackholecup.com.br","youtube.com","youtu.be","twitch.tv","tiktok.com","instagram.com","x.com","twitter.com","kick.com"];
const LINK_MESSAGE="Por segurança, o chat só aceita links do site da BLACK HOLE, YouTube, Twitch, TikTok, Instagram, X e Kick.";
// Endereço com letra de outra escrita, % ou outro truque não é dos sites liberados.
const safeHost=host=>/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)&&SAFE_HOSTS.some(d=>host===d||host.endsWith("."+d));

// Invisíveis: somem na conferência. Brancos visíveis: aparecem como espaço (conferidos dos dois jeitos).
const INVISIBLE=/[\p{Default_Ignorable_Code_Point}\u2800]/gu;
const BLANK=/[\u115f\u1160\u2800\u3164\uffa0]/u;
const BLANKS=/[\u115f\u1160\u2800\u3164\uffa0]/gu;
const linkText=text=>String(text).normalize("NFKC").replace(/[\u3002\uff0e\uff61]/g,".")
  .replace(INVISIBLE,"").replace(/\\/g,"/").toLowerCase();
// U+202E mostra o trecho seguinte de trás para frente, até U+202C, U+2069 ou o fim da linha.
const RLO=/\u202e([^\u202c\u2069\n]*)/g;
const shown=text=>text.replace(RLO,(_,part)=>Array.from(part).reverse().join(""));
function views(text){
  const raw=String(text==null?"":text);
  const out=[raw];
  if(BLANK.test(raw))out.push(raw.replace(BLANKS," "));
  if(raw.includes("\u202e"))for(const v of out.slice())out.push(shown(v));
  return out;
}
// Letras cirílicas, gregas e armênias iguais às latinas (minúsculas, depois da normalização): "golpe.c\u043em" com
// "o" cirílico aparece como "golpe.com", e quem digita o endereço à mão cai no golpe.
const LOOKALIKE={"\u0430":"a","\u0435":"e","\u043e":"o","\u0440":"p","\u0441":"c","\u0443":"y","\u0445":"x",
  "\u0455":"s","\u0456":"i","\u0458":"j","\u04bb":"h","\u04cf":"l","\u0501":"d","\u051b":"q","\u051d":"w",
  "\u03b1":"a","\u03b9":"i","\u03ba":"k","\u03bd":"v","\u03bf":"o","\u03c1":"p","\u03c5":"u","\u03c7":"x",
  "\u0570":"h","\u0578":"n","\u057d":"u","\u0581":"g","\u0585":"o","\u0131":"i","\u0261":"g"};
const LOOKALIKES=new RegExp("["+Object.keys(LOOKALIKE).join("")+"]","g");
const HAS_LOOKALIKE=new RegExp(LOOKALIKES.source);

// Finais que não são palavra do chat: contam mesmo sem nada.
const STRONG_TLDS=new Set(("com net org xyz ru gift link click shop site app io ly uk info biz store tk ga cf gq co cn su ws "+
  "pw cc icu cyou sbs cfd buzz website space tech host cloud page nl pl cz kr dk au nz mx cl uy ec za ng tr gr ua kz il sa "+
  "sg hk tw vn th ph pk bd ro hu sk bg lt ee ge az gs cx vg mobi asia xxx porn monster loan racing science network systems "+
  "solutions center finance casino bid xin beauty hair makeup boats homes autos ink community money \u0440\u0444").split(" "));
// Finais que também são palavra, abreviação ou sigla do chat (português, inglês e espanhol): só contam com sinal.
// Os que não estão em nenhuma lista também só contam com sinal; estes servem para "youtube.com.golpe.top".
const WORD_TLDS=new Set(("ai pt fr ml st sh ch club quest dev de do me to top online gg gl lol eu us as no la ae vc tv br ar "+
  "live pro vip fun be win bet ao na se so ne li lu is it at am in my id mt td rs ve vi va nu mo fi si es cu ma pe pa ba mg "+
  "ms al ac sc pr ca bo by im hm ps yt tt dm sv lv gm gn bb ke jp ir hr py md mm kg km cd cm fm zip mov game games party "+
  "stream support email promo cam skin gratis digital best team black red blue pink green gold ninja rocks world today news "+
  "love life zone run fit lat futbol bio art fan fans chat social plus one tips guru wiki bar pub cafe city land show video "+
  "film movie music band rip wtf poker men").split(" "));
const strong=label=>STRONG_TLDS.has(label)||/^xn--[a-z0-9-]+$/.test(label);
const known=label=>strong(label)||WORD_TLDS.has(label);
const anyFinal=label=>/^(?:\p{L}{2,24}|xn--[a-z0-9-]+)$/u.test(label);

// Fim de endereço em texto corrido: espaço, aspas, parênteses, vírgula...
const URL_CHAR="[^\\s\"'<>()\\[\\]{}|^`,;]";
const HOST_DOT=`(?=${URL_CHAR.replace("^","^\\/?#")}*\\.[\\p{L}\\p{N}])`;
const SCHEME=new RegExp(`(?:https?:(?:\\/{2,}|\\/?${HOST_DOT})|(?<![\\p{L}\\p{N}\\p{M}-])www\\.${HOST_DOT})${URL_CHAR}*`,"gu");
// @ de rede social: não é e-mail (nada colado antes do @) e não tem caminho nem consulta depois.
const SOCIAL_HANDLE=/(?<![\p{L}\p{N}\p{M}._%+-])@[a-z0-9_]+(?:\.[a-z0-9_]+)*(?![\p{L}\p{N}\p{M}_-]|\.[\p{L}\p{N}_])(?!\/|[?#][\p{L}\p{N}_%])/gu;
// Endereço sem esquema: nomes com ponto; ponto no fim só antes de porta ou caminho ("golpe.top./x"); porta; caminho.
const LABEL="[\\p{L}\\p{N}\\p{M}-]+";
const BARE=new RegExp(`(?<![\\p{L}\\p{N}\\p{M}-])((?:${LABEL}\\.)+${LABEL})(?![\\p{L}\\p{N}\\p{M}-])(\\.(?=[:\\/?#%]))?`+
  `(:\\d{0,5}(?!\\d))?([\\/?#%]${URL_CHAR}*)?`,"gu");
// Encurtadores de nome curto que a regra das palavras deixaria passar.
const SHORT_HOSTS=/(?<![\p{L}\p{N}\p{M}-])(?:bit\.do|t\.me|wa\.me|rb\.gy|is\.gd|v\.gd|t\.ly|shorturl\.at)(?![\p{L}\p{N}\p{M}-])/u;
// Caminho ou consulta colados: "/" + letra ou número (ou "/" no fim), "?x", "#x", "%2f".
const pathSignal=p=>/^\/(?:[\p{L}\p{N}@_%~\/?#=&+-]|$)/u.test(p)||/^[?#][\p{L}\p{N}_%]/u.test(p)||/^%[0-9a-f]{2}/.test(p);

/** Endereço que conta como link nesta sequência com pontos, ou null (não é link). */
function linkHost(labels,signal,after){
  const n=labels.length,last=labels[n-1],host=labels.join(".");
  if(n===4&&labels.every(l=>/^\d{1,3}$/.test(l)&&Number(l)<=255))return signal?host:null;
  // "ok.com certeza" e "vamos.Com certeza": o "com" é a palavra, não o final .com.
  const comCerteza=!signal&&last==="com"&&!labels.slice(1,-1).some(strong)&&/^\s+certeza(?![\p{L}\p{N}])/u.test(after);
  if(!comCerteza&&(strong(last)||(signal&&anyFinal(last))))return host;
  // Final forte no meio: o endereço vai até o último final conhecido. "youtube.com.Vem ver" é youtube.com;
  // "youtube.com.golpe.top" e "golpe.com.de" são o endereço inteiro.
  const first=labels.findIndex((l,i)=>i>0&&i<n-1&&strong(l));
  if(first<0)return null;
  let end=first;
  for(let i=n-1;i>first;i--)if(known(labels[i])){end=i;break;}
  return labels.slice(0,end+1).join(".");
}
const decode=s=>{
  let out=s.replace(/\+/g," ");
  for(let i=0;i<2;i++){try{const d=decodeURIComponent(out);if(d===out)break;out=d;}catch{break;}}
  return out;
};
// Link liberado: o caminho é ignorado (só outro endereço com esquema conta); a consulta é conferida como texto.
function queueTail(tail,queue){
  if(!tail)return;
  const q=tail.search(/[?#]/);
  const path=q<0?tail:tail.slice(0,q);
  if(/https?:|www\./.test(path))queue.push({text:path,full:false});
  if(q<0)return;
  const query=linkText(decode(tail.slice(q+1)));
  if(/[.\/]/.test(query))queue.push({text:query,full:true});
}

function blockedText(t){
  // Endereço IPv6 com esquema ("http://[::1]/x"): nunca é dos sites liberados.
  if(/https?:\/{2,}\[/.test(t))return true;
  const queue=[{text:t,full:true}];
  for(let steps=0;queue.length;steps++){
    if(steps>200)return true;   // texto feito para multiplicar a conferência
    const {text,full}=queue.shift();
    let blocked=false;
    let rest=text.replace(SCHEME,url=>{
      const body=url.startsWith("www.")?url:url.replace(/^https?:\/*/,"");
      const cut=body.search(/[\/?#]/);
      const hostPart=cut<0?body:body.slice(0,cut);
      // Usuário@ e porta não enganam; pontuação no fim não faz parte do endereço.
      const host=hostPart.slice(hostPart.lastIndexOf("@")+1).replace(/:\d*$/,"").replace(/[\p{P}\p{S}]+$/u,"");
      if(blocked||!host)return " ";
      if(!safeHost(host))blocked=true;
      else queueTail(cut<0?"":body.slice(cut),queue);
      return " ";
    });
    if(blocked)return true;
    if(!full)continue;
    rest=rest.replace(SOCIAL_HANDLE,h=>strong(h.slice(h.lastIndexOf(".")+1))?h:" ");
    if(SHORT_HOSTS.test(rest))return true;
    BARE.lastIndex=0;
    for(let m;(m=BARE.exec(rest));){
      const labels=m[1].split("."),skip=(m[2]||"").length+(m[3]||"").length,tail=m[4]||"";
      const signal=pathSignal(tail)||rest.slice(Math.max(0,m.index-2),m.index)==="//";
      const host=linkHost(labels,signal,rest.slice(m.index+m[0].length));
      // Não é link: o que vem depois (caminho, consulta) é conferido como texto.
      if(!host){BARE.lastIndex=m.index+m[1].length+skip;continue;}
      if(!safeHost(host))return true;
      if(host===m[1])queueTail(tail,queue);
      // Só o começo é o endereço ("youtube.com.Vem ver"): o que vem depois é conferido como texto.
      else BARE.lastIndex=m.index+m[1].length+skip;
    }
  }
  return false;
}
function blockedLink(text){
  for(const v of views(text)){
    const t=linkText(v);
    if(blockedText(t))return true;
    if(HAS_LOOKALIKE.test(t)&&blockedText(t.replace(LOOKALIKES,c=>LOOKALIKE[c])))return true;
  }
  return false;
}

module.exports={blockedLink,linkText,LINK_MESSAGE,SAFE_HOSTS};
