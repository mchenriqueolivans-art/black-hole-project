/*
 * Hidra AC — relatório de telagem (/admin/hidra/telagem/:id): o campo de busca filtra as linhas de
 * todas as tabelas (nome, caminho, data). Linhas suspeitas continuam no topo de cada seção.
 */
(function(){
  "use strict";
  var input=document.querySelector("[data-hidra-tl-filter]");
  if(!input)return;
  var rows=[].slice.call(document.querySelectorAll("table[data-hidra-tl] tbody tr"));
  var text=rows.map(function(r){return r.textContent.toLowerCase();});
  var timer=0;
  function apply(){
    var q=input.value.trim().toLowerCase();
    for(var i=0;i<rows.length;i++)rows[i].hidden=q!==""&&text[i].indexOf(q)<0;
  }
  input.addEventListener("input",function(){clearTimeout(timer);timer=setTimeout(apply,120);});
})();
