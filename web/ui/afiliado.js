/*
 * Loja — formulário "Quero ser afiliado" (P3ninha).
 * Envia por fetch e mostra a confirmação dentro do próprio painel. Sem JavaScript o
 * formulário continua funcionando: o servidor recebe o POST e volta para a /loja.
 */
(function(){
  "use strict";
  var form=document.querySelector("[data-affiliate-form]");
  if(!form||!window.fetch||!window.URLSearchParams)return;
  var message=form.querySelector("[data-affiliate-msg]"),done=document.querySelector("[data-affiliate-done]");
  var button=form.querySelector('[type="submit"]'),busy=false;
  function say(text){if(message){message.textContent=text||"";message.hidden=!text;}}
  // WhatsApp: deixa só números, parênteses, espaço, + e traço enquanto a pessoa digita.
  var phone=form.elements.whatsapp;
  if(phone)phone.addEventListener("input",function(){phone.value=phone.value.replace(/[^\d()+\- ]/g,"").slice(0,20);});
  form.addEventListener("submit",function(event){
    event.preventDefault();
    if(busy)return;
    if(typeof form.reportValidity==="function"&&!form.reportValidity())return;
    var body=new URLSearchParams();
    new FormData(form).forEach(function(value,key){if(typeof value==="string")body.append(key,value);});
    busy=true;button.disabled=true;say("");
    fetch(form.action,{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"X-Requested-With":"fetch"},body:body})
      .then(function(response){
        var type=response.headers.get("content-type")||"";
        if(type.indexOf("application/json")<0)throw new Error("Sua sessão pode ter expirado. Entre novamente e tente de novo.");
        return response.json().then(function(result){
          if(!response.ok||!result.ok)throw new Error(result.error||"Não foi possível enviar. Tente novamente.");
        });
      })
      .then(function(){form.hidden=true;if(done){done.hidden=false;var close=done.querySelector("button");if(close)close.focus();}form.reset();})
      .catch(function(error){say(error.message);})
      .then(function(){busy=false;button.disabled=false;});
  });
})();
