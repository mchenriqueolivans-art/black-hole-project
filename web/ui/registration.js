/*
 * BLACK HOLE — inscrição: o líder escolhe os membros da guilda que vão jogar.
 * Conta os selecionados (capitão + membros + nomes de fora) e trava quando a
 * equipe está completa. Sem JS o formulário funciona igual: o servidor valida o limite.
 */
(function(){
  "use strict";
  var form=document.querySelector("[data-reg-form]");
  if(!form)return;
  var max=Number(form.getAttribute("data-reg-max"))||0;
  var boxes=form.querySelectorAll("[data-reg-member]");
  var outside=form.querySelector("[data-reg-outside]");
  var count=form.querySelector("[data-reg-count]");
  var error=form.querySelector("[data-reg-error]");
  function outsideCount(){
    if(!outside)return 0;
    return outside.value.split(/\r?\n|,/).filter(function(line){return line.trim();}).length;
  }
  function picked(){var n=0;for(var i=0;i<boxes.length;i++)if(boxes[i].checked)n++;return n;}
  function refresh(){
    var chosen=picked(),extra=chosen+outsideCount(),full=extra>=max;
    if(count)count.textContent=String(1+extra);
    for(var i=0;i<boxes.length;i++){
      var locked=full&&!boxes[i].checked;
      boxes[i].disabled=locked;
      boxes[i].closest(".bh-rg-member").classList.toggle("is-locked",locked);
    }
    form.classList.toggle("is-over",extra>max);
    if(error){
      if(extra>max){error.textContent="A equipe passou do limite: tire "+(extra-max)+" jogador(es).";error.hidden=false;}
      else{error.hidden=true;error.textContent="";}
    }
    return extra<=max;
  }
  form.addEventListener("change",refresh);
  if(outside)outside.addEventListener("input",refresh);
  form.addEventListener("submit",function(event){if(!refresh())event.preventDefault();});
  refresh();
})();
