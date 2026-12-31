/* Doar (dono, 13 Dez 2026): valor, DOAR COM saldo ou Pix. Sem estilo inline (CSP). */
(function(){
  "use strict";
  var dlg=document.getElementById("doar-dlg");
  if(!dlg)return;
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  var input=dlg.querySelector("[data-doar-input]"),show=dlg.querySelector("[data-doar-show]"),msg=dlg.querySelector("[data-doar-msg]");
  var to=dlg.getAttribute("data-doar");
  function brl(v){var n=Number(String(v||"").replace(/\./g,"").replace(",","."))||0;return "R$ "+n.toFixed(2).replace(".",",").replace(/\B(?=(\d{3})+(?!\d))/g,".");}
  function paint(){show.textContent=brl(input.value);
    dlg.querySelectorAll("[data-doar-v]").forEach(function(b){b.classList.toggle("is-on",b.getAttribute("data-doar-v")===String(input.value).trim());});}
  dlg.querySelectorAll("[data-doar-v]").forEach(function(b){b.addEventListener("click",function(){input.value=b.getAttribute("data-doar-v");paint();});});
  input.addEventListener("input",function(){input.value=input.value.replace(/[^\d,]/g,"");paint();});
  function say(t,ok){msg.textContent=t;msg.classList.toggle("is-ok",!!ok);}
  dlg.querySelectorAll("[data-doar-via]").forEach(function(b){b.addEventListener("click",function(){
    var via=b.getAttribute("data-doar-via"),btns=dlg.querySelectorAll("[data-doar-via]");
    var own=dlg.hasAttribute("data-doar-own");
    // No pr\u00f3prio cart\u00e3o (dono, 14 Dez 2026): SALDO segue pr\u00e9via (n\u00e3o d\u00e1 para doar a si mesmo); PIX vira dep\u00f3sito real na pr\u00f3pria carteira.
    if(own&&via!=="pix"){say("Pr\u00e9via do seu cart\u00e3o: quem visitar o seu perfil doa por aqui.",true);return;}
    if(!csrfMeta){location.href="/entrar";return;}
    var pw=dlg.querySelector("[data-doar-senha]"),body={valor:input.value,via:via};
    if(via==="saldo"&&pw){if(!pw.value){say("Digite sua senha de saque para doar com o saldo.",false);pw.focus();return;}body.senha=pw.value;pw.value="";}
    btns.forEach(function(x){x.disabled=true;});say(via==="pix"?"Abrindo o Pix…":"Doando…",true);
    fetch(own?"/api/carteira/deposito":"/api/doar/"+encodeURIComponent(to),{method:"POST",credentials:"same-origin",
      headers:{"Accept":"application/json","Content-Type":"application/json","X-CSRF-Token":csrfMeta.getAttribute("content")},
      body:JSON.stringify(body)})
    .then(function(r){return r.json().catch(function(){return {};}).then(function(j){if(!r.ok)throw new Error(j.message||"Não deu certo. Tente de novo.");return j;});})
    .then(function(j){
      if(j.url){location.href=j.url;return;}
      if(own){say("Dep\u00f3sito de "+brl(input.value)+" feito na sua carteira.",true);return;}
      say("Doação de "+brl(input.value)+" enviada. Valeu!",true);
    })
    .catch(function(e){say(e.message||"Não deu certo.",false);})
    .then(function(){btns.forEach(function(x){x.disabled=false;});});
  });});
  if(new URLSearchParams(location.search).get("doacao")==="ok"&&dlg.showModal){dlg.showModal();say("Pix recebido? Assim que o banco confirmar, a doação cai na carteira. Valeu!",true);}
  paint();
})();
