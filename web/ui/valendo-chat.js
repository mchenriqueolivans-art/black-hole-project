/* Chat da partida (dono, 31 Dez 2026), no canto esquerdo embaixo da tela da partida. Pergunta ao site a cada 2,5 s se
   chegou mensagem (mais devagar com a aba escondida). "Todos" / "Time" escolhe para quem vai a próxima. As mensagens são
   postas como texto, nunca como HTML. */
(function(){
  "use strict";
  var caixa=null,lista=null,ult=0,espera=null,vez=0;
  function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
  function depois(ms){clearTimeout(espera);espera=setTimeout(puxa,ms!=null?ms:document.hidden?15000:2500);}
  function nota(t){var v=lista.querySelector(".bh-sc-nota");if(v)v.remove();if(!t)return;lista.appendChild(el("li","bh-sc-nota",t));lista.scrollTop=lista.scrollHeight;}
  function poe(m){
    var li=el("li",(m.meu?"is-meu ":"")+"is-t"+m.lado+(m.time?" is-time":""));
    li.appendChild(el("b","",m.meu?"Você":m.nome));if(m.time)li.appendChild(el("em","","Time"));
    // Sala do jogo mandada pelo formulário (dono, 2 Jan 2027): vira um cartão com ID e senha para copiar.
    var sala=/^Sala do jogo · ID: (\S{1,40})(?: · Senha: (\S{1,40}))?$/.exec(m.texto);
    if(sala){li.classList.add("is-sala");var k=el("div","bh-sc-sala");
      [["ID da sala",sala[1]],["Senha",sala[2]||""]].forEach(function(x){if(!x[1])return;var r=el("p");r.appendChild(el("small","",x[0]));r.appendChild(el("code","",x[1]));
        var c=el("button","bh-sc-cp","Copiar");c.type="button";c.setAttribute("data-sc-cp",x[1]);r.appendChild(c);k.appendChild(r);});
      li.appendChild(k);}
    else li.appendChild(el("span","",m.texto));
    if(!m.meu){var d=el("button","bh-sc-den","Denunciar");d.type="button";d.setAttribute("data-sc-den",m.id);li.appendChild(d);}
    lista.appendChild(li);
  }
  function puxa(){
    if(!caixa||!caixa.isConnected)return;
    var eu=++vez,de=caixa;
    document.cookie="bh_auto=1;path=/;max-age=2;samesite=lax"; // não conta como uso do painel
    fetch("/valendo/"+de.getAttribute("data-sala-chat")+"/chat?apos="+ult,{credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"}})
      .then(function(r){if(!r.ok)throw r.status;return r.json();}).then(function(d){
        if(eu!==vez||de!==caixa)return;
        var f=caixa.querySelector("[data-sc-form]");if(f)f.hidden=!d.escreve;
        var novas=d.msgs.filter(function(m){return m.id>ult;});
        if(novas.length){
          var fundo=lista.scrollHeight-lista.scrollTop-lista.clientHeight<60;nota("");
          novas.forEach(function(m){poe(m);ult=m.id;});
          while(lista.children.length>120)lista.firstChild.remove();
          if(fundo||novas.some(function(m){return m.meu;}))lista.scrollTop=lista.scrollHeight;
        }else if(!ult&&!lista.children.length)nota(d.escreve?"Fale com quem está na partida.":"Você acompanha o chat de quem joga.");
        depois();
      }).catch(function(s){if(s!==403&&s!==404)depois(6000);});
  }
  function liga(){
    var n=document.querySelector("[data-sala-chat]");if(n===caixa)return;
    clearTimeout(espera);caixa=n;ult=0;vez++;
    if(n){lista=n.querySelector("[data-sc-ls]");puxa();}
  }
  function manda(acao,corpo){return fetch(acao,{method:"POST",credentials:"same-origin",body:new URLSearchParams(corpo)}).then(function(r){return r.json().catch(function(){return {};}).then(function(d){if(!r.ok)throw d.erro||"Não deu certo agora. Tente de novo.";return d;});},function(){throw "Sem conexão. Tente de novo.";});}
  document.addEventListener("submit",function(e){
    var f=e.target;if(!f.matches||!f.matches("[data-sc-form]"))return;e.preventDefault();
    var c=f.elements.texto,t=c.value.trim();if(!t||f.getAttribute("aria-busy")==="true")return;
    f.setAttribute("aria-busy","true");
    manda(f.getAttribute("action"),new FormData(f)).then(function(){c.value="";depois(0);},function(x){nota(x);}).then(function(){f.removeAttribute("aria-busy");c.focus({preventScroll:true});});
  });
  // ID e senha da sala: vão como uma mensagem do chat, no formato que o cartão acima reconhece.
  document.addEventListener("submit",function(e){
    var f=e.target;if(!f.matches||!f.matches("[data-sc-sala]"))return;e.preventDefault();
    var c=caixa&&caixa.querySelector("[data-sc-form]");if(!c)return;
    var id=f.elements.sid.value.trim().replace(/\s+/g,""),se=f.elements.ssenha.value.trim().replace(/\s+/g,"");if(!id)return;
    var d=new FormData(c);d.set("texto","Sala do jogo · ID: "+id+(se?" · Senha: "+se:""));
    manda(c.getAttribute("action"),d).then(function(){f.reset();depois(0);},function(x){nota(x);});
  });
  document.addEventListener("click",function(e){
    var cp=e.target.closest?e.target.closest("[data-sc-cp]"):null;
    if(cp){var t=cp.getAttribute("data-sc-cp");(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){cp.textContent="Copiado";setTimeout(function(){cp.textContent="Copiar";},1500);},function(){cp.textContent=t;});return;}
    var p=e.target.closest?e.target.closest("[data-sc-para],[data-sc-den]"):null;if(!p)return;
    if(p.hasAttribute("data-sc-para")){
      var h=p.form.elements.time,time=h.value!=="1";h.value=time?"1":"0";p.textContent=time?"Time":"Todos";p.classList.toggle("is-time",time);
      p.setAttribute("aria-label",time?"Falar só com o time. Clique para falar com todos":"Falar com todos. Clique para falar só com o time");p.form.elements.texto.focus({preventScroll:true});return;
    }
    if(!p.classList.contains("is-certeza")){p.classList.add("is-certeza");p.textContent="Denunciar mesmo?";setTimeout(function(){if(p.isConnected&&!p.disabled){p.classList.remove("is-certeza");p.textContent="Denunciar";}},3000);return;}
    p.disabled=true;var f=caixa.querySelector("[data-sc-form]"),d=new FormData(f);d.set("msg",p.getAttribute("data-sc-den"));d.delete("texto");
    manda("/valendo/chat/denunciar",d).then(function(){p.textContent="Denunciada";},function(x){p.textContent=String(x);});
  });
  // Votação de quem ganhou abre 15 s depois de a partida começar: conta na tela e mostra os botões na hora.
  setInterval(function(){
    var agora=Date.now();
    document.querySelectorAll("[data-pe-conta]").forEach(function(p){var b=p.querySelector("b"),f=Math.ceil((Number(p.getAttribute("data-pe-conta"))-agora)/1000);if(f<=0)p.remove();else if(b)b.textContent=f;});
    document.querySelectorAll("[data-pe-libera]").forEach(function(f){if(Number(f.getAttribute("data-pe-libera"))<=agora){f.removeAttribute("data-pe-libera");f.hidden=false;}});
  },500);
  document.addEventListener("bh:tela",liga);document.addEventListener("bh:mudou",liga);
  document.addEventListener("visibilitychange",function(){if(!document.hidden&&caixa)depois(0);});
  liga();
})();
