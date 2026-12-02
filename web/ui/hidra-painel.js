/*
 * Hidra AC — painel ao vivo (/admin/hidra): recarrega a cada 10 s para a staff ver quem está
 * protegido agora. Não recarrega enquanto a pessoa mexe num campo ou com a aba escondida.
 * O seletor de campeonato envia sozinho ao trocar.
 */
(function(){
  "use strict";
  var select=document.querySelector("[data-hidra-autosubmit]");
  if(select)select.addEventListener("change",function(){if(select.form)select.form.submit();});
  var busy=false;
  document.addEventListener("focusin",function(e){busy=/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);});
  document.addEventListener("focusout",function(){busy=false;});
  setInterval(function(){
    if(busy||document.hidden)return;
    window.location.reload();
  },10000);
})();
