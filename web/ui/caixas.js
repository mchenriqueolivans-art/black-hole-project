/*
 * Loja · Pacotes e caixas — DEMONSTRAÇÃO da abertura (dono, 2026-12-07). Nada é cobrado nem salvo: o sorteio aqui é
 * só para mostrar a animação. Quando virar de verdade, o sorteio passa para o servidor.
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-bx-root]"),modal=document.querySelector("[data-bx-modal]");
  if(!root||!modal||typeof modal.showModal!=="function")return;
  var data;try{data=JSON.parse(root.querySelector("[data-bx-data]").textContent);}catch(e){return;}
  var byId={};data.forEach(function(b){byId[b.id]=b;});
  var stage=modal.querySelector("[data-bx-stage]"),win=modal.querySelector("[data-bx-win]");
  var rar=modal.querySelector("[data-bx-rar]"),prize=modal.querySelector("[data-bx-prize]");
  var current=null,timers=[];
  function clear(){timers.forEach(clearTimeout);timers=[];}
  function pick(b){
    var total=0,i;for(i=0;i<b.prizes.length;i++)total+=b.prizes[i][1];
    var r=Math.random()*total;for(i=0;i<b.prizes.length;i++){r-=b.prizes[i][1];if(r<0)return i;}
    return b.prizes.length-1;
  }
  function run(id){
    var b=byId[id];if(!b)return;current=id;clear();
    [].forEach.call(modal.querySelectorAll("[data-bx-big]"),function(el){el.hidden=el.getAttribute("data-bx-big")!==id;});
    stage.className="bh-bx-stage bh-bx--"+id+" is-shake";win.hidden=true;
    var i=pick(b),top=i===b.prizes.length-1;
    timers.push(setTimeout(function(){stage.classList.remove("is-shake");stage.classList.add("is-open");},1100));
    timers.push(setTimeout(function(){
      rar.textContent=top?"Prêmio máximo!":"Você tirou";prize.textContent=b.prizes[i][0];
      win.classList.toggle("is-top",top);win.hidden=false;
    },1500));
  }
  root.addEventListener("click",function(e){
    var btn=e.target.closest("[data-bx-open]");if(!btn)return;
    if(!modal.open)modal.showModal();run(btn.getAttribute("data-bx-open"));
  });
  modal.addEventListener("click",function(e){
    if(e.target===modal||e.target.closest("[data-bx-close]")){clear();modal.close();return;}
    if(e.target.closest("[data-bx-again]")&&current)run(current);
  });
  modal.addEventListener("close",clear);
})();
