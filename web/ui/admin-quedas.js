"use strict";
// Quedas e placar (dono, 2026-12-03): prévia dos pontos de cada time enquanto o ADM digita,
// soma dos kills dos jogadores no campo "Abates" e aviso de colocação repetida.
(function(){
  var form=document.querySelector(".bh-q-form[data-score-form]");
  if(!form)return;
  var rules={};try{rules=JSON.parse(form.getAttribute("data-rules")||"{}");}catch(e){}
  var killPts=Number(form.getAttribute("data-kill-points")||0);
  var warn=form.querySelector("[data-q-warn]");
  var num=function(el){var v=el&&el.value!==""?Number(el.value):NaN;return isFinite(v)?v:NaN;};
  function refresh(){
    var seen={},dup=false;
    form.querySelectorAll("[data-q-team]").forEach(function(card){
      var place=card.querySelector("[data-q-place]"),kills=card.querySelector("[data-q-kills]"),out=card.querySelector("[data-q-pts]");
      var pks=card.querySelectorAll("[data-q-pk]"),sum=0,any=false;
      pks.forEach(function(i){var v=num(i);if(!isNaN(v)){sum+=v;any=true;}});
      if(pks.length)kills.placeholder=any?String(sum):"soma";
      var k=num(kills);if(isNaN(k))k=any?sum:0;
      var p=num(place);
      if(!isNaN(p)){if(seen[p])dup=true;seen[p]=true;}
      var pts=(isNaN(p)?0:(rules[p]||0))+k*killPts;
      if(out&&out.textContent!==String(pts)){out.textContent=String(pts);out.classList.remove("is-bump");void out.offsetWidth;out.classList.add("is-bump");}
      card.classList.toggle("is-filled",!isNaN(p));
    });
    form.querySelectorAll("[data-q-place]").forEach(function(i){var v=num(i);var n=0;form.querySelectorAll("[data-q-place]").forEach(function(j){if(num(j)===v)n++;});i.classList.toggle("is-dup",!isNaN(v)&&n>1);});
    if(warn)warn.hidden=!dup;
  }
  form.addEventListener("input",refresh);
  var okDup=false;
  form.addEventListener("submit",function(ev){
    refresh();
    if(okDup){okDup=false;return;}
    if(!warn||warn.hidden)return;
    var msg="Duas equipes estão com a mesma colocação. Salvar assim mesmo?";
    if(!(window.BHUI&&window.BHUI.confirm)){if(!window.confirm(msg))ev.preventDefault();return;}
    ev.preventDefault();
    var by=ev.submitter&&ev.submitter.form===form?ev.submitter:undefined;
    window.BHUI.confirm(msg,{title:"Colocação repetida",ok:"Salvar assim mesmo",danger:false}).then(function(yes){if(!yes)return;okDup=true;if(form.requestSubmit)form.requestSubmit(by);else form.submit();});
  });
  refresh();
})();
