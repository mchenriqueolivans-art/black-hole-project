"use strict";
/*
 * Recortes de CSS gerados (2026-12-14): páginas que usavam só um pedaço de uma folha grande passam a
 * baixar só esse pedaço, com as MESMAS regras, na MESMA ordem e com as @keyframes que elas usam.
 *
 *   web/look.css         <- web/player-hub.css  (regras com .bh-look-*: fundo, moldura e nome da /loja)
 *   web/game-choose.css  <- web/game.css        (escolha do módulo em /jogo/:id, com o brilho bh-gm-sweep)
 *
 * Os arquivos de origem continuam inteiros (perfil, aparência, missões, campeonatos e inscrição usam).
 * Mudou a origem? Rode `node test/css-recortes.js`. O teste test/css-recortes.test.js falha se o recorte
 * estiver desatualizado, então as cópias nunca divergem. (Fica em test/ porque scripts/ não vai para o git.)
 */
const fs=require("node:fs");
const path=require("node:path");

const WEB=path.join(__dirname,"..","web");
const RECORTES=Object.freeze([
  {saida:"look.css",origem:"player-hub.css",seletor:/\.bh-look-/},
  {saida:"game-choose.css",origem:"game.css",seletor:/\.bh-game-(?:choose|module)|\.bh-gx-back(?![\w-])/}
]);

/** Divide um trecho de CSS em itens de primeiro nível, guardando o texto original de cada um. */
function itens(css,inicio=0,fim=css.length){
  const out=[];
  let i=inicio;
  while(i<fim){
    const lead=i;
    while(i<fim&&/\s/.test(css[i]))i++;
    if(i>=fim){out.push({tipo:"espaco",texto:css.slice(lead,fim)});break;}
    if(css.startsWith("/*",i)){
      const end=css.indexOf("*/",i+2);
      if(end<0)throw new Error("Comentário sem fim no CSS.");
      i=end+2;
      out.push({tipo:"comentario",texto:css.slice(lead,i)});
      continue;
    }
    // Cabeçalho (seletor ou @regra) até "{" ou ";".
    let j=i,aspas=null;
    while(j<fim){
      const ch=css[j];
      if(aspas){if(ch==="\\")j++;else if(ch===aspas)aspas=null;}
      else if(ch==='"'||ch==="'")aspas=ch;
      else if(css.startsWith("/*",j)){j=css.indexOf("*/",j+2)+1;}
      else if(ch==="{"||ch===";")break;
      j++;
    }
    const cabeca=css.slice(i,j).trim();
    if(css[j]===";"||j>=fim){out.push({tipo:"instrucao",cabeca,texto:css.slice(lead,Math.min(j+1,fim)),antes:css.slice(lead,i)});i=j+1;continue;}
    // Corpo até a chave que fecha.
    let k=j+1,nivel=1;aspas=null;
    while(k<fim&&nivel>0){
      const ch=css[k];
      if(aspas){if(ch==="\\")k++;else if(ch===aspas)aspas=null;}
      else if(ch==='"'||ch==="'")aspas=ch;
      else if(css.startsWith("/*",k)){k=css.indexOf("*/",k+2)+1;}
      else if(ch==="{")nivel++;
      else if(ch==="}")nivel--;
      k++;
    }
    if(nivel!==0)throw new Error("Chave sem fechar no CSS: "+cabeca.slice(0,60));
    const item={tipo:cabeca.startsWith("@")?"arroba":"regra",cabeca,antes:css.slice(lead,i),texto:css.slice(i,k),abertura:css.slice(i,j+1)};
    if(/^@(media|supports|container|layer)\b/.test(cabeca))item.dentro=itens(css,j+1,k-1);
    out.push(item);
    i=k;
  }
  return out;
}

const nomeKeyframes=cabeca=>(/^@(?:-webkit-)?keyframes\s+([\w-]+)/.exec(cabeca)||[])[1]||null;
const nomeProperty=cabeca=>(/^@property\s+(--[\w-]+)/.exec(cabeca)||[])[1]||null;
const cita=(texto,nome)=>new RegExp("(^|[^\\w-])"+nome.replace(/[-]/g,"\\-")+"(?![\\w-])").test(texto);

/** Recorta do CSS as regras cujo seletor casa com `seletor`, mais as @keyframes/@property que elas citam. */
function recortar(css,seletor){
  const lista=itens(css);
  const pedacos=[];// {indice, texto} na ordem do arquivo
  lista.forEach((item,indice)=>{
    if(item.tipo==="regra"&&seletor.test(item.cabeca))pedacos.push({indice,texto:item.texto});
    else if(item.dentro){
      const regras=item.dentro.filter(x=>x.tipo==="regra"&&seletor.test(x.cabeca));
      if(!regras.length)return;
      // Mesmo cabeçalho e mesma quebra de linha do original, só com as regras do recorte.
      const ultimo=item.dentro[item.dentro.length-1];
      const fim=ultimo&&ultimo.tipo==="espaco"?ultimo.texto:"";
      pedacos.push({indice,texto:item.abertura+regras.map(r=>r.antes+r.texto).join("")+fim+"}"});
    }
  });
  const usado=pedacos.map(p=>p.texto).join("\n");
  lista.forEach((item,indice)=>{
    if(item.tipo!=="arroba")return;
    const nome=nomeKeyframes(item.cabeca)||nomeProperty(item.cabeca);
    if(nome&&cita(usado,nome))pedacos.push({indice,texto:item.texto});
  });
  return pedacos.sort((a,b)=>a.indice-b.indice).map(p=>p.texto);
}

/** Fim de linha da folha: CRLF no checkout do Windows, LF no Linux (CI e deploy, o git guarda LF). */
const fimDeLinha=css=>/\r\n/.test(css)?"\r\n":"\n";
/** Conteúdo completo de um recorte (com o aviso de arquivo gerado), com o mesmo fim de linha da origem. */
function gerar({saida,origem,seletor}){
  const css=fs.readFileSync(path.join(WEB,origem),"utf8");
  const eol=fimDeLinha(css);
  const regras=recortar(css,seletor).map(t=>t.replace(/\r?\n/g,eol));
  const aviso=`/* GERADO por test/css-recortes.js a partir de ${origem}. Não editar à mão: mude ${origem} e rode o script. */`;
  return [aviso,...regras].join(eol)+eol;
}

if(require.main===module){
  for(const r of RECORTES){
    fs.writeFileSync(path.join(WEB,r.saida),gerar(r));
    console.log("gerado web/"+r.saida);
  }
}
module.exports={RECORTES,itens,recortar,gerar,fimDeLinha};
