/* Partida Valendo (dono, 20 Dez 2026): lobby, salas e página da partida.
   Janelas na frente (lista de amigos, criar sala), aviso flutuante que some sozinho, código da equipe escondido,
   contador de pagar e de fila, e atualização sozinha enquanto espera alguém (nunca com janela aberta ou digitando). */
(function(){
  "use strict";
  var go=document.querySelector("[data-pv-go]");
  if(go){location.href=go.getAttribute("data-pv-go");return;}
  var pad=function(n){return(n<10?"0":"")+n;};
  // Aviso e janelas abertas pelo endereço (?ok=, ?erro=, ?abrir=) não voltam quando a página atualiza.
  try{
    var u=new URL(location.href),mudou=false;
    ["ok","erro","abrir"].forEach(function(k){if(u.searchParams.has(k)){u.searchParams.delete(k);mudou=true;}});
    if(mudou)history.replaceState(null,"",u.pathname+(u.searchParams.toString()?"?"+u.searchParams.toString():"")+u.hash);
  }catch(e){}
  document.querySelectorAll("[data-pv-toast]").forEach(function(t){
    var fecha=function(){t.classList.add("is-out");setTimeout(function(){t.remove();},350);};
    var x=t.querySelector("[data-pv-toast-x]");if(x)x.addEventListener("click",fecha);
    setTimeout(fecha,t.classList.contains("is-err")?7000:4500);
  });
  document.querySelectorAll("[data-pv-clock]").forEach(function(clock){
    var end=Number(clock.getAttribute("data-pv-clock"));
    var tick=function(){var s=Math.max(0,Math.floor((end-Date.now())/1000));clock.textContent=Math.floor(s/60)+":"+pad(s%60);};
    tick();setInterval(tick,1000);
  });
  var since=document.querySelector("[data-pv-since]");
  if(since){
    var start=Number(since.getAttribute("data-pv-since"));
    var up=function(){var s=Math.max(0,Math.floor((Date.now()-start)/1000));since.textContent=pad(Math.floor(s/60))+":"+pad(s%60);};
    up();setInterval(up,1000);
  }
  // Saldo escondido com o olhinho (dono, 21 Dez 2026): vale para todas as telas da Partida Valendo neste navegador.
  var SALDO="bh-pv-saldo-oculto";
  var pintaSaldo=function(){
    var off=false;try{off=localStorage.getItem(SALDO)==="1";}catch(e){}
    document.querySelectorAll("[data-pv-saldo]").forEach(function(b){b.textContent=off?"R$ •••••":b.getAttribute("data-pv-saldo");});
    document.querySelectorAll("[data-pv-saldo-eye]").forEach(function(e){e.setAttribute("aria-pressed",off?"true":"false");e.setAttribute("aria-label",off?"Mostrar saldo":"Esconder saldo");e.classList.toggle("is-off",off);});
  };
  document.querySelectorAll("[data-pv-saldo-eye]").forEach(function(e){
    e.addEventListener("click",function(){var off=false;try{off=localStorage.getItem(SALDO)==="1";localStorage.setItem(SALDO,off?"0":"1");}catch(x){}pintaSaldo();});
  });
  pintaSaldo();
  document.querySelectorAll("[data-pv-copy-ok]").forEach(function(b){
    b.addEventListener("click",function(){
      var t=b.getAttribute("data-pv-copy"),lb=b.querySelector("[data-pv-copy-label]"),old=lb?lb.textContent:"";
      if(navigator.clipboard)navigator.clipboard.writeText(t).then(function(){if(lb){lb.textContent=b.getAttribute("data-pv-copy-ok");setTimeout(function(){lb.textContent=old;},1800);}},function(){});
    });
  });
  document.querySelectorAll("[data-pv-copy]:not([data-pv-copy-ok])").forEach(function(b){
    var rot=b.textContent;
    b.addEventListener("click",function(){
      var t=b.getAttribute("data-pv-copy"),link=b.getAttribute("data-pv-copy-link");
      if(link)t+=" "+location.origin+link;   // convite: texto + link completo da sala
      var done=function(){b.textContent="Copiado!";setTimeout(function(){b.textContent=rot;},1800);};
      if(navigator.clipboard)navigator.clipboard.writeText(t).then(done,function(){});
    });
  });
  // Olho da senha: mostra/esconde o que foi digitado.
  document.querySelectorAll("[data-pv-eye]").forEach(function(b){
    var inp=b.parentNode.querySelector("input");if(!inp)return;
    b.addEventListener("click",function(){var on=inp.type==="password";inp.type=on?"text":"password";b.setAttribute("aria-pressed",on?"true":"false");b.setAttribute("aria-label",on?"Esconder senha":"Mostrar senha");});
  });
  // Resumo do Criar sala: "Battle Royale Solo · 16 jogadores · cada um por si".
  function reais(c){var r=(c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});return r.replace(",00","");}
  document.querySelectorAll("[data-pv-resumo]").forEach(function(f){
    var out=f.querySelector("[data-pv-resumo-out]"),custo=f.querySelector("[data-pv-custo]");if(!out)return;
    var EQ={"1":"Solo","2":"Duo","3":"Trio","4":"Squad"};
    var val=function(n){var x=f.querySelector('input[name="'+n+'"]:checked');return x?x.value:"";};
    var upd=function(){
      var modo=val("modo_jogo")||"br",n=Number(val("por_time")||1),q=Number(val("jogadores")||16),r=Number(val("rodadas")||1);
      var vi=f.querySelector("[data-pv-valor]"),c=Math.round(Number(String(vi?vi.value:"5").replace(",","."))*100)||0;
      out.textContent=modo==="br"
        ?"Battle Royale "+EQ[n]+" · "+q+" jogadores · "+(n===1?"cada um por si":(q/n)+" times de "+n)+" · "+reais(c)+" por jogador · prêmio até "+reais(c*q)
        :"Clash "+EQ[n]+" · 2 times de "+n+" · vence quem ganhar "+r+" rodada"+(r>1?"s":"")+" · "+reais(c)+" por jogador · prêmio "+reais(c*n*2);
      if(custo)custo.textContent=reais(c);
    };
    f.addEventListener("change",upd);f.addEventListener("input",upd);upd();
  });
  // Código da equipe: escondido por padrão.
  document.querySelectorAll("[data-pv-reveal]").forEach(function(b){
    var code=b.parentNode.querySelector("[data-pv-code]");if(!code)return;
    b.addEventListener("click",function(){
      var on=b.getAttribute("aria-pressed")!=="true";
      code.textContent=on?code.getAttribute("data-pv-code"):code.getAttribute("data-pv-mask");
      b.setAttribute("aria-pressed",on?"true":"false");b.textContent=on?"Esconder":"Mostrar";
    });
  });
  // Janelas na frente (<dialog>): o + abre a lista de amigos; Criar sala abre o formulário.
  var abre=function(d){if(!d)return;document.querySelectorAll("details[open]").forEach(function(x){x.open=false;});
    if(typeof d.showModal==="function"){if(!d.open)d.showModal();}else d.setAttribute("open","");
};
  document.querySelectorAll("[data-pv-open]").forEach(function(b){
    b.addEventListener("click",function(){abre(document.getElementById(b.getAttribute("data-pv-open")));});
  });
  // Vaga livre de quem ainda não está na sala: abre a janela de pagar já com o time escolhido.
  document.querySelectorAll("[data-pv-entrar]").forEach(function(b){
    b.addEventListener("click",function(){
      var d=document.getElementById("pv-entrar");if(!d)return;
      d.querySelectorAll("[data-pv-lado-in]").forEach(function(i){i.value=b.getAttribute("data-pv-entrar");});
      var nm=d.querySelector("[data-pv-lado-nome]");if(nm)nm.textContent=b.getAttribute("data-pv-entrar-nome")||"time";
      abre(d);
    });
  });
  // Criar sala estando na fila: antes de enviar, pergunta se quer sair da fila (janela na frente).
  document.querySelectorAll("form[data-pv-confirma]").forEach(function(f){
    f.addEventListener("submit",function(e){
      if(f.getAttribute("data-ok")==="1")return;
      var d=document.getElementById(f.getAttribute("data-pv-confirma"));if(!d)return;
      e.preventDefault();abre(d);
    });
  });
  document.querySelectorAll("[data-pv-confirma-ok]").forEach(function(b){
    b.addEventListener("click",function(){
      var id=b.getAttribute("data-pv-confirma-ok"),f=document.querySelector('form[data-pv-confirma="'+id+'"]');if(!f)return;
      var x=f.querySelector("[data-pv-sair-fila]");if(x)x.value="1";
      f.setAttribute("data-ok","1");
      var d=document.getElementById(id);if(d&&d.open)d.close();
      if(f.requestSubmit)f.requestSubmit();else f.submit();
    });
  });
  document.querySelectorAll("dialog").forEach(function(d){
    // data-pv-lock (Criar/Editar sala): só fecha no X — nem clicando fora, nem no Esc.
    if(d.hasAttribute("data-pv-lock"))d.addEventListener("cancel",function(e){e.preventDefault();});
    else d.addEventListener("click",function(e){if(e.target===d)d.close();});   // clicar fora fecha
    if(d.hasAttribute("data-pv-start-open")){
      // Aviso que veio junto (erro ao criar, pedido de amizade): vai para dentro da janela, senão fica atrás do fundo escuro.
      var t=document.querySelector("[data-pv-toast]");
      if(t){t.classList.add("is-in");var h2=d.querySelector("h2");d.insertBefore(t,h2?h2.nextSibling:d.firstChild);}
      abre(d);
    }
  });
  var filtro=document.querySelector("[data-pv-filter]");
  if(filtro)filtro.addEventListener("input",function(){
    var q=filtro.value.trim().toLowerCase();
    document.querySelectorAll("[data-pv-name]").forEach(function(li){li.hidden=Boolean(q)&&li.getAttribute("data-pv-name").indexOf(q)<0;});
  });
  // Caixas que abrem (Squad, Valor, Código da equipe): uma por vez, fecha ao clicar fora ou no Esc.
  var dds=document.querySelectorAll("[data-gf-dd]");
  dds.forEach(function(d){d.addEventListener("toggle",function(){if(d.open)dds.forEach(function(o){if(o!==d)o.open=false;});});});
  document.addEventListener("click",function(e){dds.forEach(function(d){if(d.open&&!d.contains(e.target))d.open=false;});});
  document.addEventListener("keydown",function(e){if(e.key==="Escape")dds.forEach(function(d){d.open=false;});});
  // Mini tutorial na primeira vez no lobby (dono, 21 Dez 2026): código da equipe, modo, valor e sala personalizada.
  var tutorial=false;
  (function(){
    var KEY="bh-pv-tutorial-v1";
    if(!document.querySelector("[data-pv-tutorial]"))return;
    try{if(localStorage.getItem(KEY)==="1")return;}catch(e){return;}
    var passos=[
      ["codigo","Código da equipe","Entre na equipe de um amigo pelo código. O seu código fica aqui, escondido, para ninguém ver na live."],
      ["modo","Troque o modo","X1, Duo, Trio ou Squad. Também dá para trocar clicando na caixa Squad, embaixo."],
      ["valor","Valor","Quanto cada jogador paga. Clique na caixa para trocar. Sem taxa: quem ganhar leva tudo."],
      ["sala","Sala personalizada","Crie ou entre numa sala com senha, de Battle Royale ou Clash."]
    ].filter(function(p){return document.querySelector('[data-pv-tut="'+p[0]+'"]');});
    if(!passos.length)return;
    tutorial=true;
    var i=0,fundo=document.createElement("div"),luz=document.createElement("div"),card=document.createElement("div");
    fundo.className="bh-tut-fundo";luz.className="bh-tut-luz";card.className="bh-tut-card";card.setAttribute("role","dialog");card.setAttribute("aria-live","polite");
    document.body.appendChild(fundo);document.body.appendChild(luz);document.body.appendChild(card);
    var fim=function(){try{localStorage.setItem(KEY,"1");}catch(e){}fundo.remove();luz.remove();card.remove();tutorial=false;window.removeEventListener("resize",mostra);};
    function mostra(){
      var p=passos[i],alvo=document.querySelector('[data-pv-tut="'+p[0]+'"]'),r=alvo.getBoundingClientRect(),m=8;
      luz.style.left=(r.left-m)+"px";luz.style.top=(r.top-m)+"px";luz.style.width=(r.width+m*2)+"px";luz.style.height=(r.height+m*2)+"px";
      card.innerHTML="";
      var k=document.createElement("small");k.textContent="Passo "+(i+1)+" de "+passos.length;
      var t=document.createElement("b");t.textContent=p[1];
      var d=document.createElement("p");d.textContent=p[2];
      var row=document.createElement("div");row.className="bh-tut-row";
      var pular=document.createElement("button");pular.type="button";pular.className="is-ghost";pular.textContent="Pular";pular.addEventListener("click",fim);
      var prox=document.createElement("button");prox.type="button";prox.textContent=i<passos.length-1?"Próximo":"Entendi";
      prox.addEventListener("click",function(){if(i<passos.length-1){i++;mostra();}else fim();});
      row.appendChild(pular);row.appendChild(prox);card.appendChild(k);card.appendChild(t);card.appendChild(d);card.appendChild(row);
      var cw=Math.min(320,window.innerWidth-24),below=r.bottom+m+14+190<window.innerHeight;
      card.style.width=cw+"px";
      card.style.left=Math.max(12,Math.min(window.innerWidth-cw-12,r.left+r.width/2-cw/2))+"px";
      card.style.top=(below?r.bottom+m+14:Math.max(12,r.top-m-14-card.offsetHeight))+"px";
      prox.focus();
    }
    window.addEventListener("resize",mostra);
    document.addEventListener("keydown",function(e){if(e.key==="Escape"&&tutorial)fim();});
    mostra();
  })();
  if(!document.querySelector("[data-pv-auto]"))return;
  // Não recarrega enquanto a pessoa digita, escolhe algo, está com um menu aberto ou com uma janela na frente.
  var mexeu=0;
  document.addEventListener("input",function(){mexeu=Date.now();});
  setInterval(function(){
    var a=document.activeElement;
    if(Date.now()-mexeu<15000||document.hidden||(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))||document.querySelector("details[open],dialog[open],.bh-inv")||tutorial)return;
    document.cookie="bh_auto=1;path=/;max-age=2;samesite=lax"; // recarga automática não conta como uso do painel
    location.reload();
  },5000);
})();
