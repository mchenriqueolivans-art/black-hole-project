/*
 * Loja · Pacotes e caixas — DEMONSTRAÇÃO (dono, 2026-12-07). Tela da caixa → roleta → resultado.
 * Nada é cobrado nem salvo: o sorteio aqui é só para mostrar a animação. Quando virar de verdade, o sorteio
 * passa para o servidor e esta tela só anima até o item que o servidor mandar.
 */
(function(){
  "use strict";
  var root=document.querySelector("[data-bx-root]"),modal=document.querySelector("[data-bx-modal]");
  if(!root||!modal||typeof modal.showModal!=="function")return;
  var D;try{D=JSON.parse(root.querySelector("[data-bx-data]").textContent);}catch(e){return;}
  var $=function(s){return modal.querySelector(s);};
  var scene=$("[data-bx-scene]"),title=$("[data-bx-title]"),sub=$("[data-bx-sub]"),grid=$("[data-bx-grid]"),legend=$("[data-bx-legend]");
  var list=$("[data-bx-list]"),reel=$("[data-bx-reel]"),track=$("[data-bx-track]"),win=$("[data-bx-win]"),winTile=$("[data-bx-wintile]"),winR=$("[data-bx-winr]");
  var go=$("[data-bx-go]"),goLabel=$("[data-bx-golabel]");
  var tpl=$("[data-bx-tiles]").content;
  var box=null,state="idle",timers=[];
  function clear(){timers.forEach(clearTimeout);timers=[];}
  function tile(i){return tpl.querySelector('[data-it="'+i+'"]').cloneNode(true);}
  function items(b){var out=[];D.pool.forEach(function(it,i){if(b.odds[it.r])out.push(i);});return out;}
  function pick(b){
    var rs=Object.keys(b.odds),tot=0,r,i;rs.forEach(function(k){tot+=b.odds[k];});
    var x=Math.random()*tot;for(i=0;i<rs.length;i++){x-=b.odds[rs[i]];if(x<0){r=rs[i];break;}}r=r||rs[rs.length-1];
    var its=items(b).filter(function(j){return D.pool[j].r===r;});return its[Math.floor(Math.random()*its.length)];
  }
  function view(v){
    state=v;scene.setAttribute("data-state",v);
    list.hidden=v!=="idle";reel.hidden=v!=="spin";win.hidden=v!=="won";
    go.disabled=v==="spin";
    title.textContent=v==="spin"?"Abrindo…":v==="won"?"Você ganhou!":"Abrir caixa";
    goLabel.textContent=(v==="won"?"Abrir outra · ":"Abrir caixa · ")+box.price;
  }
  function show(id){
    box=D.boxes.filter(function(b){return b.id===id;})[0];if(!box)return;clear();
    scene.className="bh-cs-scene bh-bx--"+id;
    [].forEach.call(modal.querySelectorAll("[data-bx-crate]"),function(el){el.hidden=el.getAttribute("data-bx-crate")!==id;});
    sub.innerHTML="";sub.appendChild(document.createTextNode("Abrir "));var b=document.createElement("b");b.textContent="Caixa "+box.name;sub.appendChild(b);
    grid.innerHTML="";items(box).forEach(function(i){grid.appendChild(tile(i));});
    legend.innerHTML="";Object.keys(box.odds).forEach(function(r){var s=document.createElement("span");s.className="bh-cs-lg bh-it-r-"+r;s.textContent=D.rar[r].name+" "+box.odds[r]+"%";legend.appendChild(s);});
    view("idle");
  }
  function spin(){
    if(!box||state==="spin")return;clear();
    var won=pick(box),N=46,STOP=38;
    track.innerHTML="";track.classList.remove("is-run");track.style.transform="translateX(0)";
    for(var k=0;k<N;k++){var t=tile(k===STOP?won:pick(box));if(k===STOP)t.classList.add("is-win");track.appendChild(t);}
    view("spin");
    requestAnimationFrame(function(){requestAnimationFrame(function(){
      var first=track.children[0],w=first.getBoundingClientRect().width+12;
      var center=reel.getBoundingClientRect().width/2;
      var jitter=(Math.random()-.5)*w*.6;
      track.classList.add("is-run");
      track.style.transform="translateX("+(center-(STOP*w+w/2)+jitter)+"px)";
    });});
    timers.push(setTimeout(function(){
      winTile.innerHTML="";var t=tile(won);t.classList.add("is-big");winTile.appendChild(t);
      var r=D.pool[won].r;winR.textContent=D.rar[r].name;winR.className="bh-cs-win-r bh-it-r-"+r;
      scene.setAttribute("data-rar",r);view("won");
    },6200));
  }
  root.addEventListener("click",function(e){var b=e.target.closest("[data-bx-open]");if(!b)return;show(b.getAttribute("data-bx-open"));if(!modal.open)modal.showModal();});
  go.addEventListener("click",spin);
  modal.addEventListener("click",function(e){if(e.target.closest("[data-bx-close]")){clear();modal.close();}});
  modal.addEventListener("close",clear);
})();
