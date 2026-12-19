/* Passo 1 da inscrição: Criar um time, Usar um time da minha guilda ou Tenho código (dono, 17 Dez 2026). */
(function(){
  "use strict";
  var root=document.querySelector(".bh-sn[data-tournament]");
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  if(!root||!csrfMeta)return;
  var tid=Number(root.getAttribute("data-tournament")),csrf=csrfMeta.getAttribute("content");
  var error=root.querySelector(".bh-sn-error");
  function api(url,body){
    return fetch(url,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","Accept":"application/json","X-CSRF-Token":csrf},body:JSON.stringify(body)})
      .then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.message||"Não foi possível concluir.");return j;});});
  }
  root.querySelectorAll("[data-sn-form]").forEach(function(form){
    form.addEventListener("click",function(){root.querySelectorAll(".bh-sn-card").forEach(function(c){c.classList.toggle("is-on",c===form);});});
    form.addEventListener("submit",function(ev){
      ev.preventDefault();error.hidden=true;
      var kind=form.getAttribute("data-sn-form"),btn=form.querySelector("button[type=submit]");
      if(btn)btn.disabled=true;
      var req=kind==="codigo"?api("/api/salas/entrar",{codigo:(form.querySelector("input").value||"").trim().toUpperCase()})
        :kind==="guilda"?api("/api/salas",{torneio:tid,time_guilda:Number(form.querySelector("select").value)})
        :api("/api/salas",{torneio:tid,nome:kind==="criar"?form.querySelector("input").value:"",salvo:kind==="salvo"});
      req.then(function(r){location.href="/sala/"+r.room_id+"?novo=1";})
        .catch(function(e){error.textContent=e.message;error.hidden=false;if(btn)btn.disabled=false;});
    });
  });
  var code=root.querySelector("#sn-codigo");
  if(code)code.addEventListener("input",function(){code.value=code.value.toUpperCase().replace(/[^A-Z0-9-]/g,"");});
})();
