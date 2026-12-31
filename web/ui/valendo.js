/* Partida Valendo (dono, 20 Dez 2026): lobby, salas e página da partida.
   Janelas na frente (lista de amigos, criar sala), aviso flutuante que some sozinho, código da equipe escondido,
   contador de pagar e de fila, e atualização sozinha enquanto espera alguém.
   Sem recarregar (dono, 27 Dez 2026): a tela piscava a cada 5 s e a lista de amigos fechava ao chamar. Agora a página
   nova vem em segundo plano e só o que mudou é trocado no lugar (veja "atualiza" no fim). Por isso os cliques são
   ouvidos no document: valem também para o que entrar depois. */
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
  var alvoDe=function(e,sel){return e.target&&e.target.closest?e.target.closest(sel):null;};
  var noClique=function(sel,fn){document.addEventListener("click",function(e){var b=alvoDe(e,sel);if(b)fn(b,e);});};
  // Expulsar pede um segundo clique (o botão muda de texto por 3 s): evita tirar alguém sem querer.
  document.addEventListener("click",function(e){
    var b=alvoDe(e,"[data-pv-certeza]");if(!b||b.classList.contains("is-certeza"))return;
    e.preventDefault();
    var antes=b.innerHTML;b.classList.add("is-certeza");b.textContent=b.getAttribute("data-pv-certeza");
    setTimeout(function(){if(b.isConnected&&!b.disabled){b.classList.remove("is-certeza");b.innerHTML=antes;}},3000);
  });
  var fechaToast=function(t){if(!t||t.classList.contains("is-out"))return;t.classList.add("is-out");setTimeout(function(){t.remove();},350);};
  var ligaToast=function(t){setTimeout(function(){fechaToast(t);},t.classList.contains("is-err")?7000:4500);};
  noClique("[data-pv-toast-x]",function(b){fechaToast(b.closest("[data-pv-toast]"));});
  document.querySelectorAll("[data-pv-toast]").forEach(ligaToast);
  // Relógios: prazo de pagar, tempo na fila e a contagem de cada convite. Um só contador para a página toda.
  var convites=new WeakMap(),venceu=false;
  var pintaRelogios=function(raiz){
    raiz.querySelectorAll("[data-pv-clock]").forEach(function(c){
      var s=Math.max(0,Math.floor((Number(c.getAttribute("data-pv-clock"))-Date.now())/1000));c.textContent=Math.floor(s/60)+":"+pad(s%60);});
    raiz.querySelectorAll("[data-pv-since]").forEach(function(c){
      var s=Math.max(0,Math.floor((Date.now()-Number(c.getAttribute("data-pv-since")))/1000));c.textContent=pad(Math.floor(s/60))+":"+pad(s%60);});
    if(raiz!==document)return;
    raiz.querySelectorAll("[data-pv-falta]").forEach(function(c){
      var v=c.getAttribute("data-pv-falta"),m=convites.get(c);
      if(!m||m.v!==v){m={v:v,fim:Date.now()+Number(v)};convites.set(c,m);}
      var s=Math.max(0,Math.ceil((m.fim-Date.now())/1000));c.textContent=s+"s";
      if(!s&&!m.ok){m.ok=true;venceu=true;}
    });
  };
  // Saldo escondido com o olhinho (dono, 21 Dez 2026): vale para todas as telas da Partida Valendo neste navegador.
  var SALDO="bh-pv-saldo-oculto";
  var pintaSaldo=function(raiz){
    var off=false;try{off=localStorage.getItem(SALDO)==="1";}catch(e){}
    raiz.querySelectorAll("[data-pv-saldo]").forEach(function(b){b.textContent=off?"R$ •••••":b.getAttribute("data-pv-saldo");});
    raiz.querySelectorAll("[data-pv-saldo-eye]").forEach(function(e){e.setAttribute("aria-pressed",off?"true":"false");e.setAttribute("aria-label",off?"Mostrar saldo":"Esconder saldo");e.classList.toggle("is-off",off);});
  };
  noClique("[data-pv-saldo-eye]",function(){var off=false;try{off=localStorage.getItem(SALDO)==="1";localStorage.setItem(SALDO,off?"0":"1");}catch(x){}pintaSaldo(document);});
  pintaSaldo(document);
  // A janela da carteira (ui/carteira.js) avisa o saldo novo depois de sacar, cancelar ou depositar.
  document.addEventListener("bh:saldo",function(e){
    var t=e.detail&&e.detail.texto;if(!t)return;
    document.querySelectorAll("[data-pv-saldo]").forEach(function(b){b.setAttribute("data-pv-saldo",t);});pintaSaldo(document);
  });
  noClique("[data-pv-copy]",function(b){
    var t=b.getAttribute("data-pv-copy"),link=b.getAttribute("data-pv-copy-link"),msg=b.getAttribute("data-pv-copy-ok")||"Copiado!";
    var lb=b.hasAttribute("data-pv-copy-ok")?b.querySelector("[data-pv-copy-label]"):b;
    if(link)t+=" "+location.origin+link;   // convite: texto + link completo da sala
    if(!navigator.clipboard||(lb&&lb.textContent===msg))return;
    navigator.clipboard.writeText(t).then(function(){
      if(!lb)return;
      var old=lb.textContent;lb.textContent=msg;setTimeout(function(){if(lb.textContent===msg)lb.textContent=old;},1800);
    },function(){});
  });
  // Olho da senha: mostra/esconde o que foi digitado.
  noClique("[data-pv-eye]",function(b){
    var inp=b.parentNode.querySelector("input");if(!inp)return;
    var on=inp.type==="password";inp.type=on?"text":"password";b.setAttribute("aria-pressed",on?"true":"false");b.setAttribute("aria-label",on?"Esconder senha":"Mostrar senha");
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
      // Capitão paga tudo (27 Dez 2026): o custo vira o do time inteiro e o resumo mostra como o prêmio cai no time.
      var cap=n>1&&val("paga")==="capitao",pm=val("premio_modo")||"igual",sel=f.querySelector('select[name="patrocinio"]'),pct=Number(sel?sel.value:20)||20;
      var bruto=modo==="br"?c*q:c*n*2,tx=Number(f.getAttribute("data-pv-taxa"))||0,pote=bruto-Math.floor(Math.round(bruto*tx*100)/10000),extra=pm==="patrocinio"?Math.floor(pote*pct/100):0,parte=Math.floor((pote-extra)/n);
      var divisao=pm==="capitao"?"tudo do capitão":pm==="patrocinio"?"capitão "+reais(pote-parte*(n-1))+", os outros "+reais(parte)+" cada":reais(parte)+" para cada um";
      if(cap)out.textContent=(modo==="br"?"Battle Royale "+EQ[n]+" · "+(q/n)+" times de "+n:"Clash "+EQ[n]+" · 2 times de "+n+" · "+r+" rodada"+(r>1?"s":""))
        +" · o capitão paga "+reais(c*n)+" pelo time · prêmio "+(modo==="br"?"até ":"")+reais(pote)+": "+divisao;
      else out.textContent=modo==="br"
        ?"Battle Royale "+EQ[n]+" · "+q+" jogadores · "+(n===1?"cada um por si":(q/n)+" times de "+n)+" · "+reais(c)+" por jogador · prêmio até "+reais(pote)
        :"Clash "+EQ[n]+" · 2 times de "+n+" · vence quem ganhar "+r+" rodada"+(r>1?"s":"")+" · "+reais(c)+" por jogador · prêmio "+reais(pote);
      if(custo){custo.textContent=reais(cap?c*n:c);var ct=f.querySelector("[data-pv-custo-txt]");if(ct)ct.textContent=cap?"as vagas do seu time custam":"a sua vaga custa";}
    };
    f.addEventListener("change",upd);f.addEventListener("input",upd);upd();
  });
  // Código da equipe: escondido por padrão.
  noClique("[data-pv-reveal]",function(b){
    var code=b.parentNode.querySelector("[data-pv-code]");if(!code)return;
    var on=b.getAttribute("aria-pressed")!=="true";
    if(!b.hasAttribute("data-pv-rot"))b.setAttribute("data-pv-rot",b.textContent);
    code.textContent=on?code.getAttribute("data-pv-code"):code.getAttribute("data-pv-mask");
    b.setAttribute("aria-pressed",on?"true":"false");b.textContent=on?"Esconder":b.getAttribute("data-pv-rot");
  });
  // Janelas na frente (<dialog>): o + abre a lista de amigos; Criar sala abre o formulário.
  var abre=function(d){if(!d)return;document.querySelectorAll("details[open]").forEach(function(x){x.open=false;});
    if(typeof d.showModal==="function"){if(!d.open)d.showModal();}else d.setAttribute("open","");
  };
  noClique("[data-pv-open]",function(b){abre(document.getElementById(b.getAttribute("data-pv-open")));});
  // Vaga livre de quem ainda não está na sala: abre a janela de pagar já com o time escolhido.
  noClique("[data-pv-entrar]",function(b){
    var d=document.getElementById("pv-entrar");if(!d)return;
    d.querySelectorAll("[data-pv-lado-in]").forEach(function(i){i.value=b.getAttribute("data-pv-entrar");});
    var nm=d.querySelector("[data-pv-lado-nome]");if(nm)nm.textContent=b.getAttribute("data-pv-entrar-nome")||"time";
    abre(d);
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
  var ligaJanela=function(d){
    // data-pv-lock (Criar/Editar sala): só fecha no X — nem clicando fora, nem no Esc.
    if(d.hasAttribute("data-pv-lock"))d.addEventListener("cancel",function(e){e.preventDefault();});
    else d.addEventListener("click",function(e){if(e.target===d)d.close();});   // clicar fora fecha
  };
  // Aviso com uma janela aberta: vai para dentro dela, senão fica atrás do fundo escuro.
  var avisoNaJanela=function(d,t){
    d.querySelectorAll("[data-pv-toast]").forEach(function(x){if(x!==t)x.remove();});
    var topo=d.querySelector(".bh-cs-head")||d.querySelector("h2");
    t.classList.add("is-in");topo.parentNode.insertBefore(t,topo.nextSibling);
  };
  document.querySelectorAll("dialog").forEach(function(d){
    ligaJanela(d);
    if(d.hasAttribute("data-pv-start-open")){
      var t=document.querySelector("[data-pv-toast]");if(t)avisoNaJanela(d,t);
      d.removeAttribute("data-pv-start-open");abre(d);
    }
  });
  var filtra=function(raiz){
    var f=document.querySelector("[data-pv-filter]");if(!f)return;
    var q=f.value.trim().toLowerCase();
    raiz.querySelectorAll("[data-pv-name]").forEach(function(li){li.hidden=Boolean(q)&&li.getAttribute("data-pv-name").indexOf(q)<0;});
  };
  document.addEventListener("input",function(e){if(alvoDe(e,"[data-pv-filter]"))filtra(document);});
  // Caixas que abrem (Squad, Valor, Código da equipe): uma por vez, fecha ao clicar fora ou no Esc.
  var caixas=function(fn){document.querySelectorAll("[data-gf-dd]").forEach(fn);};
  document.addEventListener("toggle",function(e){var d=e.target;if(d&&d.open&&d.hasAttribute&&d.hasAttribute("data-gf-dd"))caixas(function(o){if(o!==d)o.open=false;});},true);
  document.addEventListener("click",function(e){caixas(function(d){if(d.open&&!d.contains(e.target))d.open=false;});});
  document.addEventListener("keydown",function(e){if(e.key==="Escape")caixas(function(d){d.open=false;});});
  // Mini tutorial na primeira vez no lobby (dono, 21 Dez 2026): código da equipe, modo (com a sala personalizada) e valor.
  var tutorial=false;
  (function(){
    var KEY="bh-pv-tutorial-v1";
    if(!document.querySelector("[data-pv-tutorial]"))return;
    try{if(localStorage.getItem(KEY)==="1")return;}catch(e){return;}
    var passos=[
      ["codigo","Código da equipe","Entre na equipe de um amigo pelo código. O seu código fica aqui, escondido, para ninguém ver na live."],
      ["modo","Troque o modo","Clique aqui para escolher X1, Duo, Trio, Squad ou a Sala personalizada, com senha."],
      ["valor","Valor","Quanto cada jogador paga. Clique na caixa para trocar."]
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

  /* ---------- atualizar sem recarregar ---------- */
  // Mesmo tipo de peça: mesma tag, mesma primeira classe e mesma chave (amigo da lista, caixa Squad/Valor/Código).
  var chave=function(n){return n.nodeType!==1?String(n.nodeType):n.tagName+"|"+(n.classList[0]||"")+"|"+(n.getAttribute("data-pv-k")||n.getAttribute("data-pv-tut")||"");};
  // Estado que só existe no navegador (caixa aberta, carteira aberta): a página nova não sabe dele, então não apaga.
  var DAQUI={"open":1,"style":1,"aria-expanded":1,"aria-controls":1};
  // Peça montada aqui (cenário e personagem que se mexem): o servidor não conhece, então a página nova não apaga.
  var fixo=function(n){return n.nodeType===1&&n.hasAttribute("data-pv-fixo");};
  // Troca só o que mudou; quem já está na tela continua o mesmo elemento (nada pisca, a rolagem e o foco ficam).
  var troca=function(velho,novo){
    if(velho.isEqualNode(novo)||(velho.nodeType===1&&velho.classList.contains("is-certeza")))return;   // no meio do "Expulsar mesmo?" não mexe
    if(velho.nodeType!==1){velho.nodeValue=novo.nodeValue;return;}
    [].slice.call(velho.attributes).forEach(function(a){if(!DAQUI[a.name]&&!novo.hasAttribute(a.name))velho.removeAttribute(a.name);});
    [].slice.call(novo.attributes).forEach(function(a){if(!DAQUI[a.name]&&velho.getAttribute(a.name)!==a.value)velho.setAttribute(a.name,a.value);});
    var atual=velho.firstChild;
    [].slice.call(novo.childNodes).forEach(function(n){
      var k=chave(n),x=atual;
      while(x&&chave(x)!==k)x=x.nextSibling;
      if(!x){velho.insertBefore(document.importNode(n,true),atual);return;}
      while(atual!==x){var fora=atual;atual=atual.nextSibling;if(!fixo(fora))fora.remove();}
      atual=x.nextSibling;troca(x,n);
    });
    while(atual){var resto=atual;atual=atual.nextSibling;if(!fixo(resto))resto.remove();}
  };
  var RAIZ="section.bh-lob,section.bh-sala,section.bh-salas";
  var roteiro=function(d){var x=d.querySelector('script[src*="ui/valendo.js"]');return x?x.getAttribute("src"):"";};
  /* Som e estado (dono, 29 Dez 2026): "achou" quando a fila encontra adversário, "comeca" quando a partida é liberada. O
   * último estado fica na aba, então recarregar não toca de novo. Numa partida antiga aberta depois também não. */
  var minha=false;   // a mudança veio de um clique meu (sair do squad) e não de outra pessoa
  var ESTADO="bh-pv-estado",titulo=document.title,estadoDe=function(d){var x=d.querySelector("[data-pv-estado]");return x?x.getAttribute("data-pv-estado"):"";};
  /* Contagem na tela (dono, 30 Dez 2026): 3, 2, 1 e VALENDO junto com os quatro sinos do som "comeca". Os tempos são os
   * do arquivo; sem som (mudo, navegador sem permissão) ela roda igual. Clicar pula. */
  var SINOS=[0,620,1240,1860];
  var contagem=function(){
    document.querySelectorAll("[data-pv-toast]").forEach(function(t){t.remove();});
    var d=document.createElement("div"),s=document.createElement("small"),b=document.createElement("b"),tempos=[];
    d.className="bh-lob-cont";d.setAttribute("role","status");s.textContent="A partida vai começar";b.setAttribute("aria-hidden","true");d.appendChild(s);d.appendChild(b);
    document.body.appendChild(d);
    var sai=function(){tempos.forEach(clearTimeout);d.classList.add("is-out");setTimeout(function(){d.remove();},300);};
    d.addEventListener("click",sai);
    var roda=function(){
      ["3","2","1","Valendo"].forEach(function(v,i){tempos.push(setTimeout(function(){
        b.textContent=v;b.className="";void b.offsetWidth;b.className="is-in";if(i===3){s.textContent="Todos pagaram";b.removeAttribute("aria-hidden");d.classList.add("is-ja");}
      },SINOS[i]));});
      tempos.push(setTimeout(sai,SINOS[3]+1300));
    };
    if(window.BHSom)window.BHSom.toca("comeca",false,roda);else roda();
  };
  var ouve=function(novo){
    var ant="";try{ant=sessionStorage.getItem(ESTADO)||"";sessionStorage.setItem(ESTADO,novo);}catch(e){return "";}
    if(!novo||!ant||novo===ant)return "";
    var fora=document.querySelector("[data-pv-tirado]");   // só o servidor sabe se foi o capitão ou se o squad acabou
    if(novo==="lobby"&&fora&&/^(squad|procurando):/.test(ant)&&!minha)avisoErro("Você saiu do squad",fora.getAttribute("data-pv-tirado")+" tirou você. Dá para montar outro.");
    var a=ant.split(":"),n=novo.split(":"),som=/^(pagando|liberada)$/.test(n[0])&&/^(lobby|squad|procurando)$/.test(a[0])?"achou":n[0]==="liberada"&&a[1]===n[1]&&/^(aberta|pagando)$/.test(a[0])?"comeca":"";
    if(!som)return "";
    if(som==="comeca"&&!document.hidden&&!document.querySelector("dialog[open]"))contagem();
    else if(window.BHSom)window.BHSom.toca(som,document.hidden);
    if(document.hidden)document.title=som==="achou"?"(!) Partida encontrada":"(!) Valendo";
    return som;
  };
  /** Aplica a página nova por cima desta. false = é outra tela (quem chamou decide para onde ir). */
  var aplica=function(doc){
    var velho=document.querySelector(RAIZ),novo=doc.querySelector(RAIZ);
    if(!velho||!novo||velho.classList[0]!==novo.classList[0])return false;
    // O que só este navegador sabe vai para a página nova antes da troca: saldo e código escondidos, relógios, filtro.
    pintaSaldo(doc);pintaRelogios(doc);filtra(doc);
    document.querySelectorAll('[data-pv-reveal][aria-pressed="true"]').forEach(function(b){
      var c=b.parentNode.querySelector("[data-pv-code]");if(!c)return;
      doc.querySelectorAll("[data-pv-code]").forEach(function(n){
        var nb=n.parentNode.querySelector("[data-pv-reveal]");if(!nb||n.getAttribute("data-pv-code")!==c.getAttribute("data-pv-code"))return;
        nb.setAttribute("data-pv-rot",nb.textContent);nb.setAttribute("aria-pressed","true");nb.textContent="Esconder";n.textContent=n.getAttribute("data-pv-code");
      });
    });
    var cena=window.BHCena&&window.BHCena.antes(velho,novo);
    troca(velho,novo);
    if(cena)window.BHCena.depois(velho,cena);
    // Janelas: a lista de amigos se atualiza até aberta; as de preencher (criar, editar, resultado) só fechadas.
    var vistas={};
    doc.querySelectorAll("dialog[id]").forEach(function(n){
      vistas[n.id]=1;n.removeAttribute("data-pv-start-open");
      var d=document.getElementById(n.id);
      if(!d){d=document.importNode(n,true);document.getElementById("conteudo").appendChild(d);ligaJanela(d);return;}
      if(n.querySelector("form[data-pv-resumo]")||(d.open&&n.id!=="pv-amigos"))return;
      // Lista aberta: ninguém muda de lugar (quem fica online não pula para cima bem na hora do clique).
      var lv=d.querySelector(".bh-lob-frs"),ln=n.querySelector(".bh-lob-frs");
      if(d.open&&lv&&ln){
        var ordem=[].map.call(lv.children,function(x){return x.getAttribute("data-pv-k");});
        [].slice.call(ln.children).map(function(x,i){var o=ordem.indexOf(x.getAttribute("data-pv-k"));return [o<0?ordem.length+i:o,x];})
          .sort(function(a,b){return a[0]-b[0];}).forEach(function(x){ln.appendChild(x[1]);});
      }
      var aviso=d.querySelector("[data-pv-toast]");if(aviso)aviso.remove();
      troca(d,n);if(aviso)avisoNaJanela(d,aviso);
    });
    document.querySelectorAll("#conteudo dialog[id]").forEach(function(d){if(!vistas[d.id]){if(d.open)d.close();d.remove();}});
    pintaRelogios(document);
    ouve(estadoDe(document));
    if(window.BHSom)window.BHSom.pinta();
    if(window.BHCena)window.BHCena.pinta();
    return true;
  };
  var limpa=function(url){var u=new URL(url);["ok","erro","abrir"].forEach(function(k){u.searchParams.delete(k);});return u;};
  var enviando=0,vez=0,espera=null;
  /** Busca uma página (GET ou envio de formulário) e aplica no lugar. */
  var busca=function(url,opts){
    var minha=++vez;
    return fetch(url,Object.assign({credentials:"same-origin",cache:"no-store"},opts||{})).then(function(res){
      return res.text().then(function(t){return {ok:res.ok,url:res.url,ultima:minha===vez,doc:new DOMParser().parseFromString(t,"text/html")};});
    });
  };
  var agenda=function(ms){clearTimeout(espera);espera=setTimeout(atualiza,ms!=null?ms:document.hidden?10000:document.querySelector("[data-pv-falta]")?2500:5000);};
  // Em outra aba ou no jogo, só continua olhando quem espera adversário, pagamento ou início: é aí que o som chama de volta.
  var esperando=function(){return /^(procurando|pagando|aberta):/.test(estadoDe(document));};
  function atualiza(){
    if(enviando||(document.hidden&&!esperando())||!document.querySelector("[data-pv-auto]")){agenda();return;}
    document.cookie="bh_auto=1;path=/;max-age=2;samesite=lax"; // atualização automática não conta como uso do painel
    busca(location.href).then(function(r){
      if(!r.ultima||enviando||!r.ok)return;
      var u=new URL(r.url);
      // Virou outra página (a partida começou, a sessão acabou): aí sim vai para ela.
      // A contagem e o som ficam para a página nova: tocados aqui, a troca de página cortava o som no meio.
      if(u.pathname!==location.pathname){location.href=r.url;return;}
      // Saiu versão nova do site: recarrega uma vez, só com a tela livre.
      if(roteiro(r.doc)&&roteiro(r.doc)!==roteiro(document)&&!document.querySelector("dialog[open],details[open],.bh-inv,.bh-wallet:not([hidden])")&&!tutorial){location.reload();return;}
      if(!aplica(r.doc))location.reload();
    }).catch(function(){}).then(function(){agenda();});
  }
  var mostraAviso=function(t){
    var d=document.querySelector("dialog[open]");
    document.querySelectorAll("[data-pv-toast]").forEach(function(x){x.remove();});
    if(d)avisoNaJanela(d,t);else document.getElementById("conteudo").appendChild(t);
    ligaToast(t);
  };
  // O desenho do aviso vem da página (<template data-pv-aviso>): aqui só entram os textos.
  var avisoErro=function(titulo,texto){
    var m=document.querySelector("[data-pv-aviso]");if(!m)return;
    var t=document.importNode(m.content.firstElementChild,true);t.querySelector("b").textContent=titulo;t.querySelector("small").textContent=texto;mostraAviso(t);
  };
  // Ações que não mexem em dinheiro vão em segundo plano. Pagar, Pix, criar sala e desistir seguem o caminho normal.
  var AQUI=/^\/valendo\/(convidar|convite\/cancelar|sala\/convidar|amigo|mudar|squad|squad\/entrar|squad\/sair|squad\/expulsar|procurar|parar|trocar|lider|remover|assistir)$/;
  document.addEventListener("submit",function(e){
    var f=e.target;
    if(e.defaultPrevented||!(f instanceof HTMLFormElement)||!document.querySelector(RAIZ))return;
    var acao=new URL(f.getAttribute("action")||"",location.href).pathname;
    if(String(f.method).toLowerCase()!=="post"||!AQUI.test(acao))return;
    e.preventDefault();
    if(f.getAttribute("aria-busy")==="true")return;
    var corpo=new URLSearchParams(new FormData(f)),botao=e.submitter||f.querySelector("button"),chamar=/convidar$/.test(acao),rot=botao?botao.innerHTML:"";
    f.setAttribute("aria-busy","true");if(botao){botao.disabled=true;if(chamar)botao.textContent="Chamando…";}
    var solta=function(){f.removeAttribute("aria-busy");if(botao){botao.disabled=false;if(chamar)botao.innerHTML=rot;}};
    enviando++;
    busca(acao,{method:"POST",body:corpo}).then(function(r){
      enviando--;
      var u=new URL(r.url),aviso=r.doc.querySelector("[data-pv-toast]"),erro=aviso&&aviso.classList.contains("is-err");
      if(!r.ok){solta();avisoErro("Não deu certo agora","Atualize a página e tente de novo.");return;}
      if(u.pathname!==location.pathname){location.href=r.url;return;}
      caixas(function(d){d.open=false;});
      // Vários "Chamar" seguidos: só a última resposta redesenha (ela já traz as outras); a linha espera "Chamando…".
      if(r.ultima){minha=true;var foi=aplica(r.doc);minha=false;if(!foi){location.href=r.url;return;}solta();}
      else if(erro)solta();
      if(!erro&&f.classList.contains("bh-lob-add"))f.reset();
      var limpo=limpa(r.url);history.replaceState(null,"",limpo.pathname+limpo.search);
      // Chamou: a própria linha mostra a contagem do convite, sem aviso empurrando a lista.
      if(aviso&&!(chamar&&!erro&&document.querySelector("dialog[open]")))mostraAviso(document.importNode(aviso,true));
      var jan=document.querySelector("dialog[open]");
      if(jan&&chamar&&(!document.activeElement||document.activeElement===document.body||document.activeElement===jan)){var prox=jan.querySelector(".bh-lob-fr-call")||jan.querySelector(".bh-lob-dlg-x button,.bh-cs-head button");if(prox)prox.focus({preventScroll:true});}
      agenda(r.ultima||enviando?null:60);
    }).catch(function(){enviando=Math.max(0,enviando-1);solta();avisoErro("Sem conexão","Confira a internet e tente de novo.");agenda();});
  });
  // Trocar modo ou valor antes de ter squad são links do próprio lobby: também sem recarregar.
  document.addEventListener("click",function(e){
    var a=alvoDe(e,".bh-lob-box a[href]");
    if(!a||e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    var u=new URL(a.href);if(u.origin!==location.origin||u.pathname!==location.pathname||u.searchParams.get("modo")==="sala")return;
    e.preventDefault();enviando++;
    busca(a.href).then(function(r){enviando--;caixas(function(d){d.open=false;});if(!r.ok||new URL(r.url).pathname!==location.pathname||!aplica(r.doc)){location.href=a.href;return;}history.replaceState(null,"",u.pathname+u.search);})
      .catch(function(){enviando=Math.max(0,enviando-1);location.href=a.href;});
  });
  pintaRelogios(document);
  setInterval(function(){pintaRelogios(document);if(venceu){venceu=false;agenda(400);}},1000);
  document.addEventListener("visibilitychange",function(){if(!document.hidden){document.title=titulo;agenda(150);}});
  ouve(estadoDe(document));
  agenda();
})();
