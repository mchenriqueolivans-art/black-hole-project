/* Baralho de jogos da tela de início (dono, 30 Dez 2026). Só troca classes e textos; o movimento é todo do CSS.
   Animação: vale a escolha do botão "Ligar animações" do lobby; sem escolha, segue o aparelho. */
(function(){
  "use strict";
  var car=document.querySelector("[data-car]");if(!car)return;
  var raiz=document.documentElement,q=function(s){return car.querySelector(s);},pista=q("[data-car-pista]"),capas=[].slice.call(car.querySelectorAll("[data-car-capa]")),n=capas.length,atual=0;
  var quer=null;try{quer=localStorage.getItem("bh-pv-mov");}catch(e){}
  var calmo=window.matchMedia&&matchMedia("(prefers-reduced-motion:reduce)").matches;
  raiz.setAttribute("data-mov",(quer==null?!calmo:quer==="1")?"on":"off");
  function mostra(i){
    atual=(i%n+n)%n;var c=capas[atual],nome=c.getAttribute("data-nome");
    capas.forEach(function(x,k){var d=((k-atual)%n+n)%n;x.className="bh-car-capa "+(d<4?"is-c"+d:d===n-1?"is-fim":"is-fora");x.setAttribute("aria-current",String(!d));});
    car.setAttribute("data-jogo",c.getAttribute("data-car-capa"));
    q("[data-car-nome]").textContent=nome;q("[data-car-de]").textContent=nome;q("[data-car-quando]").textContent=c.getAttribute("data-quando");
    var j=q("[data-car-jogar]");j.href=c.getAttribute("data-jogar");j.setAttribute("aria-label","Jogar "+nome);
    q("[data-car-camp]").href=c.getAttribute("data-camp");
  }
  q("[data-car-volta]").addEventListener("click",function(){mostra(atual-1);});
  q("[data-car-vai]").addEventListener("click",function(){mostra(atual+1);});
  // Clicar numa carta de trás traz ela para a frente; clicar na da frente abre o jogo.
  var x0=null,y0=0,arrastou=false;
  pista.addEventListener("click",function(e){
    var c=e.target.closest("[data-car-capa]");if(!c)return;
    if(arrastou){e.preventDefault();arrastou=false;return;}
    var i=capas.indexOf(c);if(i!==atual&&!e.metaKey&&!e.ctrlKey){e.preventDefault();mostra(i);}
  });
  pista.addEventListener("pointerdown",function(e){x0=e.clientX;y0=e.clientY;arrastou=false;});
  window.addEventListener("pointerup",function(e){
    if(x0===null)return;var dx=e.clientX-x0,dy=e.clientY-y0;x0=null;
    if(Math.abs(dx)<40||Math.abs(dx)<Math.abs(dy)*1.3)return;
    arrastou=true;setTimeout(function(){arrastou=false;},350);mostra(atual+(dx<0?1:-1));
  });
  window.addEventListener("pointercancel",function(){x0=null;});
  // Roda do mouse em cima das cartas passa os jogos (dono, 31 Dez 2026): uma carta por giro, no touchpad também.
  var soma=0,ultima=0,solta=0;pista.setAttribute("data-lenis-prevent","");
  pista.addEventListener("wheel",function(e){
    if(e.ctrlKey)return;
    var d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;if(!d)return;
    e.preventDefault();
    var agora=Date.now();clearTimeout(solta);solta=setTimeout(function(){soma=0;},220);
    if(agora-ultima<240)return;
    soma+=e.deltaMode===1?d*34:d;if(Math.abs(soma)<40)return;
    ultima=agora;mostra(atual+(soma>0?1:-1));soma=0;
  },{passive:false});
  document.addEventListener("keydown",function(e){
    if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||(e.key!=="ArrowLeft"&&e.key!=="ArrowRight"))return;
    if(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.nodeName)||e.target.isContentEditable||document.querySelector("dialog[open]"))return;
    e.preventDefault();mostra(atual+(e.key==="ArrowRight"?1:-1));
  });
  car.classList.add("is-viva");
  requestAnimationFrame(function(){requestAnimationFrame(function(){car.classList.add("is-pronta");});});   // a primeira pintura não anima
})();
