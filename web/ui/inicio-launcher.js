/* Início do launcher (dono, 2 Jan 2027): clicar num jogo da fileira troca o destaque (imagem, nome, JOGAR, CAMPEONATOS e a
   cor). Clicar no jogo que já está no destaque abre a página dele. Sem script, cada capa é só um link. */
(function(){
  "use strict";
  var lh=document.querySelector(".bh-lh");if(!lh)return;
  var q=function(s){return lh.querySelector(s);},capas=[].slice.call(lh.querySelectorAll("[data-lh-jogo]"));
  var img=q("[data-lh-img]"),nome=q("[data-lh-nome]"),quando=q("[data-lh-quando]"),jogar=q("[data-lh-jogar]"),camp=q("[data-lh-camp]"),chip=q("[data-lh-salas]");
  lh.setAttribute("data-jogo",(capas[0]&&capas[0].getAttribute("data-lh-jogo"))||"");
  lh.addEventListener("click",function(e){
    var c=e.target.closest("[data-lh-jogo]");if(!c||e.metaKey||e.ctrlKey)return;
    if(c.classList.contains("is-on"))return;
    e.preventDefault();
    capas.forEach(function(x){x.classList.toggle("is-on",x===c);});
    lh.setAttribute("data-jogo",c.getAttribute("data-lh-jogo"));
    img.style.opacity="0";var nova=new Image();nova.onload=nova.onerror=function(){img.src=nova.src;img.style.opacity="";};nova.src=c.getAttribute("data-img");
    nome.textContent=c.getAttribute("data-nome");quando.textContent=c.getAttribute("data-quando");
    jogar.href=c.getAttribute("data-jogar");jogar.setAttribute("aria-label","Jogar "+c.getAttribute("data-nome"));camp.href=c.getAttribute("data-camp");
    var n=Number(c.getAttribute("data-salas"))||0;chip.hidden=!n;chip.textContent=n+(n===1?" sala aberta":" salas abertas");
  });
})();
