/* Chat da guilda na aba GUILDA do launcher (dono, 15 Dez 2026). Usa a mesma API do balão do chat. */
(function(){
  "use strict";
  var root=document.querySelector(".lg[data-guild]");var meta=document.querySelector('meta[name="bh-csrf"]');
  // Mesma escolha de animações da Partida Valendo; sem escolha, segue o aparelho.
  var quer=null;try{quer=localStorage.getItem("bh-pv-mov");}catch(e){}
  document.documentElement.setAttribute("data-mov",(quer==null?!(window.matchMedia&&matchMedia("(prefers-reduced-motion:reduce)").matches):quer==="1")?"on":"off");
  if(!root||!meta||!window.fetch)return;
  var csrf=meta.getAttribute("content"),url="/api/social/conversa/g"+root.getAttribute("data-guild");
  var list=root.querySelector("[data-msgs]"),form=root.querySelector("[data-form]"),input=root.querySelector("[data-input]"),send=root.querySelector("[data-send]");
  var last=0,busy=false,again=false,seen={};
  function api(method,body){
    var o={method:method,credentials:"same-origin",headers:{"X-CSRF-Token":csrf,"Accept":"application/json"}};
    if(body){o.headers["Content-Type"]="application/json";o.body=JSON.stringify(body);}
    return fetch(method==="GET"?url+"?depois="+last:url,o).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.message||"Falha");return j;});});
  }
  function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
  function av(p){var s=el("span","lg-av");if(p.avatar){var i=el("img");i.src=p.avatar;i.alt="";i.referrerPolicy="no-referrer";s.appendChild(i);}else s.textContent=(p.name||"?").charAt(0);return s;}
  function load(){
    if(busy){again=true;return;}busy=true;
    api("GET").then(function(r){
      var near=list.scrollHeight-list.scrollTop-list.clientHeight<80;
      var hint=list.querySelector(".lg-hint");
      (r.messages||[]).forEach(function(m){
        if(seen[m.id])return;seen[m.id]=1;last=Math.max(last,m.id);
        var row=el("div","lg-msg"+(m.mine?" is-mine":""));
        if(!m.mine)row.appendChild(av(m.from));
        var b=el("div","lg-bub");
        if(!m.mine)b.appendChild(el("b",null,m.from.name));
        b.appendChild(el("span",m.kind==="removed"?"lg-removed":null,m.body||""));
        b.appendChild(el("small",null,new Date(m.at).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})));
        row.appendChild(b);list.appendChild(row);
      });
      if(hint&&list.querySelector(".lg-msg"))hint.remove();
      else if(hint)hint.querySelector("[data-hint]").textContent="Nenhuma mensagem ainda. Mande a primeira!";
      if(near||(r.messages||[]).length)list.scrollTop=list.scrollHeight;
    }).catch(function(e){var hint=list.querySelector(".lg-hint");if(hint)hint.querySelector("[data-hint]").textContent=e.message;})
      .then(function(){busy=false;if(again){again=false;load();}});
  }
  form.addEventListener("submit",function(ev){
    ev.preventDefault();var t=input.value.trim();if(!t)return;send.disabled=true;
    api("POST",{texto:t}).then(function(){input.value="";load();}).catch(function(e){window.alert(e.message||"Não foi possível enviar.");})
      .then(function(){send.disabled=false;input.focus();});
  });
  load();setInterval(function(){if(!document.hidden)load();},2500);
  input.focus();
})();
