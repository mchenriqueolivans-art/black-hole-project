"use strict";
/*
 * Tela de entrada (login) — único comportamento: o controle de "reduzir
 * animações". O login é um documento isolado (sem o motor/rodapé globais),
 * então espelha aqui a mesma escolha salva pelo core.js em localStorage
 * ("bh-reduce"). A cena 3D (motion/blackhole.js) já lê essa mesma chave.
 */
(function(){
  var root=document.documentElement;
  var reduced=false;
  try{reduced=localStorage.getItem("bh-reduce")==="1";}catch(e){}
  if(reduced)root.classList.add("bh-reduce");
  // Variante em vídeo: com animação reduzida, o vídeo não toca nem carrega a reprodução.
  var video=document.querySelector(".bh-auth-video");
  if(video&&reduced){video.removeAttribute("autoplay");video.pause();}
  var btn=document.querySelector("[data-bh-motion-toggle]");
  if(!btn)return;
  btn.setAttribute("aria-pressed",reduced?"true":"false");
  btn.textContent=reduced?"Ativar animações":"Reduzir animações";
  btn.addEventListener("click",function(){
    var now=false;
    try{
      now=localStorage.getItem("bh-reduce")==="1";
      localStorage.setItem("bh-reduce",now?"0":"1");
    }catch(e){}
    location.reload();
  });
})();
