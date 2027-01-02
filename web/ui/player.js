/* Meus jogos no perfil (modelo "Cartas com nome"): setas da fila de cartas e o atalho #perfil-<jogo>.
 * Sem JavaScript as setas ficam escondidas e a fila continua deslizando com o dedo ou o teclado. */
(function(){
  "use strict";
  const caixa=document.querySelector("[data-cartas]");
  if(!caixa)return;
  const fila=caixa.querySelector(".bh-cartas-fila"),setas=[...caixa.querySelectorAll("[data-cartas-ir]")];
  const calmo=matchMedia("(prefers-reduced-motion:reduce)");
  function mostra(){
    const resta=fila.scrollWidth-fila.clientWidth;
    for(const s of setas)s.hidden=Number(s.dataset.cartasIr)<0?fila.scrollLeft<4:fila.scrollLeft>resta-4;
  }
  caixa.addEventListener("click",function(ev){
    const s=ev.target.closest("[data-cartas-ir]");
    if(s)fila.scrollBy({left:Number(s.dataset.cartasIr)*fila.clientWidth,behavior:calmo.matches?"auto":"smooth"});
  });
  fila.addEventListener("scroll",mostra,{passive:true});
  if(window.ResizeObserver)new ResizeObserver(mostra).observe(fila);else addEventListener("resize",mostra);
  function pedido(){
    const id=location.hash.slice(1);
    if(!/^perfil-[a-z0-9-]+$/.test(id))return;
    const carta=document.getElementById(id);
    if(!carta||!fila.contains(carta))return;
    fila.scrollLeft=carta.offsetLeft-fila.offsetLeft;
    carta.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
  }
  addEventListener("hashchange",pedido);
  mostra();pedido();
})();
