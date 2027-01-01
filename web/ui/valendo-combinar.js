/* Pagar para outro jogador (dono, 31 Dez 2026): janela "Quem paga por quem" do lobby da Partida Valendo.
   Mexer em um jogador tira ou põe nos outros, na proporção de cada um, então a soma sempre fecha no valor do time (paga)
   e em 100% (recebe). O servidor confere tudo de novo. Ouve no document: a janela é trocada sem recarregar a página. */
(function(){
  "use strict";
  var $$=function(r,s){return [].slice.call(r.querySelectorAll(s));},num=function(x){return Number(x)||0;};
  var reais=function(c){return (c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}).replace(",00","");};
  var linhas=function(a){return $$(a,"[data-comb-l]");},ler=function(a){return linhas(a).map(function(l){return num(l.querySelector("[data-comb-h]").value);});};
  var aba=function(f,t){return f.querySelector('[data-comb="'+t+'"]');};
  /** Reparte v em partes inteiras na proporção dos pesos; a sobra vai para os maiores restos. */
  function reparte(v,pesos){
    var t=pesos.reduce(function(a,b){return a+b;},0);if(!t){pesos=pesos.map(function(){return 1;});t=pesos.length;}
    var ex=pesos.map(function(p){return v*p/t;}),out=ex.map(Math.floor),falta=v-out.reduce(function(a,b){return a+b;},0);
    ex.map(function(x,i){return [x-out[i],i];}).sort(function(a,b){return b[0]-a[0]||a[1]-b[1];}).slice(0,falta).forEach(function(x){out[x[1]]++;});
    return out;
  }
  function pinta(f){
    var total=num(f.getAttribute("data-total")),premio=num(f.getAttribute("data-premio")),igual=f.querySelector("[data-comb-modo]").value==="igual";
    var paga=ler(aba(f,"paga")),rec=ler(aba(f,"recebe")),n=paga.length,ganha;
    if(igual){var p=Math.floor(premio/n);ganha=rec.map(function(_,i){return i?p:premio-p*(n-1);});}
    else{var maior=rec.indexOf(Math.max.apply(null,rec));ganha=rec.map(function(x){return Math.floor(premio*x/100);});ganha[maior]+=premio-ganha.reduce(function(a,b){return a+b;},0);}
    [["paga",paga,total],["recebe",rec,100]].forEach(function(t){
      var a=aba(f,t[0]),bar=$$(a,".bh-comb-barra i");
      linhas(a).forEach(function(l,i){
        var v=t[1][i];l.querySelector("[data-comb-i]").value=v;l.querySelector("[data-comb-i]").style.setProperty("--p",(v/t[2]*100)+"%");
        l.querySelector("[data-comb-v]").textContent=t[0]==="paga"?reais(v):v+"%";bar[i].style.flexGrow=String(v);bar[i].textContent=v/t[2]>.12?(t[0]==="paga"?reais(v):v+"%"):"";
        var b=l.querySelectorAll("[data-comb-passo]");b[0].disabled=v<=0;b[1].disabled=v>=t[2];
      });
    });
    var quem=linhas(aba(f,"paga"));
    quem.forEach(function(l,i){var x=f.querySelector('[data-comb-f="'+l.getAttribute("data-comb-l")+'"]');if(!x)return;
      x.querySelector("[data-f-paga]").textContent=paga[i]?reais(paga[i]):"nada";x.querySelector("[data-f-recebe]").textContent=ganha[i]?reais(ganha[i]):"nada";x.classList.toggle("is-zero",!ganha[i]&&!!paga[i]);});
    var rap=function(a,k,on){var b=aba(f,a).querySelector('[data-comb-rap="'+k+'"]');if(b)b.setAttribute("aria-pressed",String(on));};
    var so=function(v,t){return v[0]===t;},cada=num(f.getAttribute("data-valor"));
    rap("paga","cada",paga.every(function(v){return v===cada;}));rap("paga","eu",so(paga,total));
    rap("recebe","igual",igual);rap("recebe","eu",!igual&&so(rec,100));rap("recebe","pagou",!igual&&reparte(100,paga).join()===rec.join());
  }
  function grava(a,v){linhas(a).forEach(function(l,i){l.querySelector("[data-comb-h]").value=String(v[i]);});}
  function muda(l,v){
    var f=l.closest("[data-pv-comb]"),a=l.closest("[data-comb]"),recebe=a.getAttribute("data-comb")==="recebe",total=recebe?100:num(f.getAttribute("data-total"));
    var ls=linhas(a),k=ls.indexOf(l),at=ler(a);v=Math.max(0,Math.min(total,Math.round(v)));
    var outros=at.filter(function(_,i){return i!==k;}),novo=reparte(total-v,outros);
    grava(a,at.map(function(_,i){return i===k?v:novo[i<k?i:i-1];}));
    if(recebe)f.querySelector("[data-comb-modo]").value="livre";
    pinta(f);
  }
  /** Abriu a janela: volta ao que está salvo no squad (o que foi mexido e não salvo não fica). */
  function abre(f){
    $$(f,"[data-comb-l]").forEach(function(l){l.querySelector("[data-comb-h]").value=l.querySelector("[data-comb-i]").getAttribute("data-de");});
    var m=f.querySelector("[data-comb-modo]");m.value=m.getAttribute("data-de");vai(f,"paga");pinta(f);
  }
  function vai(f,t){["paga","recebe"].forEach(function(x){aba(f,x).hidden=x!==t;f.querySelector('[data-comb-tab="'+x+'"]').setAttribute("aria-selected",String(x===t));});}
  document.addEventListener("input",function(e){if(e.target.matches&&e.target.matches("[data-comb-i]")){
    var i=e.target,max=num(i.max),v=num(i.value);if(max-v<num(i.step))v=max;   // o passo do controle nem sempre cai no fim
    muda(i.closest("[data-comb-l]"),v);}});
  document.addEventListener("click",function(e){
    var b=e.target.closest?e.target.closest('[data-comb-passo],[data-comb-rap],[data-comb-tab],[data-pv-open="pv-combinar"]'):null;if(!b)return;
    if(b.hasAttribute("data-pv-open")){var d=document.querySelector("#pv-combinar [data-pv-comb]");if(d)abre(d);return;}
    var f=b.closest("[data-pv-comb]");
    if(b.hasAttribute("data-comb-tab")){vai(f,b.getAttribute("data-comb-tab"));return;}
    var a=b.closest("[data-comb]"),recebe=a.getAttribute("data-comb")==="recebe",total=num(f.getAttribute("data-total"));
    if(b.hasAttribute("data-comb-passo")){var l=b.closest("[data-comb-l]");muda(l,num(l.querySelector("[data-comb-h]").value)+num(b.getAttribute("data-comb-passo"))*(recebe?5:total>=4000?500:100));return;}
    var k=b.getAttribute("data-comb-rap"),n=linhas(a).length,modo=f.querySelector("[data-comb-modo]");
    if(recebe){modo.value=k==="igual"?"igual":"livre";grava(a,k==="eu"?linhas(a).map(function(_,i){return i?0:100;}):k==="pagou"?reparte(100,ler(aba(f,"paga"))):reparte(100,linhas(a).map(function(){return 1;})));}
    else grava(a,linhas(a).map(function(_,i){return k==="eu"?(i?0:total):total/n;}));
    pinta(f);
  });
})();
