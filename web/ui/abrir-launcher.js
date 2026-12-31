/* Botões de fila do Discord (dono, 31 Dez 2026): quem tem o launcher cai no app; quem não tem segue no site.
 * O navegador não conta se o programa existe. Se ele existe, a página perde o foco (pergunta do navegador, aviso do
 * Windows ou o próprio launcher); se nada acontece em 3 segundos, a pessoa vai para a fila no site, como sempre foi. */
(function(){
  "use strict";
  var card=document.querySelector("[data-abrir]");if(!card)return;
  var app=card.getAttribute("data-abrir"),site=card.getAttribute("data-site"),titulo=card.querySelector("h1"),texto=card.querySelector("p"),relogio=0;
  var saiu=function(){
    if(!relogio)return;clearTimeout(relogio);relogio=0;
    titulo.textContent="A fila abre no launcher";texto.textContent="Se o navegador ou o Windows perguntar, permita abrir o BLACK HOLE.";
  };
  var tenta=function(){relogio=setTimeout(function(){relogio=0;location.replace(site);},3000);location.href=app;};
  addEventListener("blur",saiu);
  document.addEventListener("visibilitychange",function(){if(document.hidden)saiu();});
  card.querySelector("[data-de-novo]").addEventListener("click",function(){clearTimeout(relogio);relogio=0;});
  // Aba aberta por trás: espera a pessoa olhar para ela.
  if(document.hidden)document.addEventListener("visibilitychange",function v(){if(!document.hidden){document.removeEventListener("visibilitychange",v);tenta();}});
  else tenta();
})();
