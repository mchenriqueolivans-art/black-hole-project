"use strict";
// Criar campeonato (dono, 17 Dez 2026): passos, abas, resumo ao vivo, cronograma com mais dias e rascunho guardado
// no navegador (para o jogador pagar a taxa ou assinar o anti-cheat e voltar). Sem este script a página funciona
// inteira, só que com todos os passos de uma vez; o servidor valida tudo de novo.
(function(){
  document.documentElement.classList.add("js");
  // Rascunho só enquanto a janela está aberta (dono, 19 Dez 2026: "fica com os dados do último campeonato, melhor
  // não ter"). O guardado antigo, que ficava para sempre, é apagado.
  var KEY="bh-criar-rascunho-v2";
  try{window.localStorage.removeItem("bh-criar-rascunho-v1");}catch(e){}
  var q=function(s,r){return (r||document).querySelector(s);};
  var qa=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));};
  function store(){try{return window.sessionStorage;}catch(e){return null;}}

  // Painelzinho no meio da tela com botão de fechar (dono, 18 Dez 2026): o erro do horário fica explicado.
  function painel(titulo,msg,field){
    if(painel.fecha)painel.fecha(true);
    var m=document.createElement("div");m.className="cr-modal";m.setAttribute("role","alertdialog");m.setAttribute("aria-modal","true");
    m.innerHTML='<div class="cr-modal-box"><span class="cr-modal-ico" aria-hidden="true">!</span><b></b><p></p><button type="button" class="cr-btn">Entendi</button><button type="button" class="cr-modal-x" aria-label="Fechar">×</button></div>';
    var uid="cr-modal-"+Date.now();m.setAttribute("aria-labelledby",uid+"-t");m.setAttribute("aria-describedby",uid+"-m");
    m.querySelector("b").id=uid+"-t";m.querySelector("p").id=uid+"-m";
    m.querySelector("b").textContent=titulo;m.querySelector("p").textContent=msg;
    // Abriu outro por cima: fecha este de verdade (tira o Esc dele) sem mexer no foco.
    var volta=document.activeElement;
    var fecha=function(troca){m.remove();document.removeEventListener("keydown",esc);if(painel.fecha===fecha)painel.fecha=null;if(troca)return;
      if(field&&field.focus&&field.type!=="radio"){field.classList.add("is-falta");field.focus({preventScroll:false});}
      else if(volta&&volta.focus&&volta!==document.body)volta.focus();};
    painel.fecha=fecha;
    // Esc fecha; Tab fica dentro do painel (Entendi e ×).
    var esc=function(e){if(e.key==="Escape"){fecha();return;}
      if(e.key==="Tab"){var bs=m.querySelectorAll("button"),a=bs[0],z=bs[bs.length-1];
        if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus();}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus();}
        else if(!m.contains(document.activeElement)){e.preventDefault();a.focus();}}};
    m.addEventListener("click",function(e){if(e.target===m||e.target.closest("button"))fecha();});
    document.addEventListener("keydown",esc);
    document.body.appendChild(m);m.querySelector(".cr-btn").focus();
  }
  // Erro que o servidor devolveu (taxa, anti-cheat, queda...): o mesmo painel, para ninguém ficar sem saber o motivo.
  var flash=q(".cr-flash.is-bad");
  if(flash&&flash.textContent.trim())setTimeout(function(){painel("Não deu certo",flash.textContent.trim(),null);},150);

  // Copiar (vale nas duas telas).
  document.addEventListener("click",function(e){
    var b=e.target.closest&&e.target.closest("[data-copy]");if(!b)return;
    var el=q(b.getAttribute("data-copy"));if(!el)return;
    var text=el.value!==undefined?el.value:el.textContent;
    var st=b.querySelector("[data-copy-st] span");
    var done=st?function(){b.classList.add("is-ok");st.textContent="Copiado!";clearTimeout(b._t);b._t=setTimeout(function(){b.classList.remove("is-ok");st.textContent="Copiar";},2200);}
      :function(){var old=b.innerHTML;b.textContent="Copiado!";setTimeout(function(){b.innerHTML=old;},1500);};
    // Reserva: caixa de texto temporária fora da tela (funciona mesmo com a caixa do prompt escondida).
    var reserva=function(){var tmp=document.createElement("textarea");tmp.value=text;tmp.setAttribute("readonly","");tmp.style.cssText="position:fixed;left:-9999px;top:0;opacity:0";
      document.body.appendChild(tmp);tmp.select();try{document.execCommand("copy");done();}catch(x){}tmp.remove();};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(done,reserva);
    else reserva();
  });

  var form=q("[data-form]");
  if(!form){
    // Tela do campeonato já criado: o rascunho cumpriu o papel.
    if(q(".cr-solo")){var s0=store();if(s0)try{s0.removeItem(KEY);}catch(e){}}
    return;
  }

  // Carrossel (dono, 18 Dez 2026): fila de cartões que anda de lado, um cartão por vez, em volta (o primeiro que sai
  // pela esquerda entra no fim, sem repetir na tela). Setas dos lados e rodinha do mouse. Nos jogos também anda
  // sozinho a cada 5 s, até a pessoa escolher ou usar as setas. Cartões escondidos (filtro do modo) não contam.
  function carrossel(car,autoplay){
    var track=car&&q("[data-gcar-track]",car);if(!track)return null;
    var POR=window.matchMedia&&window.matchMedia("(max-width:860px)").matches?2:4;
    var auto=!!autoplay,hover=false,busy=false;
    car.classList.add("is-js");
    function vis(){return [].filter.call(track.children,function(c){return !c.hidden;});}
    function many(){return vis().length>POR;}
    function step(){var v=vis();return v[0]&&v[1]?v[1].offsetLeft-v[0].offsetLeft:0;}
    function headToEnd(){var n=0;while(track.firstElementChild&&track.firstElementChild.hidden&&n++<99)track.appendChild(track.firstElementChild);}
    function slide(dir){
      if(busy||!many())return;busy=true;headToEnd();
      var s=step();
      if(dir<0){track.style.transition="none";var n=0;while(track.lastElementChild.hidden&&n++<99)track.insertBefore(track.lastElementChild,track.firstElementChild);
        track.insertBefore(track.lastElementChild,track.firstElementChild);track.style.transform="translateX("+(-s)+"px)";void track.offsetWidth;}
      track.style.transition="transform .45s cubic-bezier(.22,.8,.3,1)";
      track.style.transform=dir>0?"translateX("+(-s)+"px)":"translateX(0)";
      setTimeout(function(){
        track.style.transition="none";
        if(dir>0){track.appendChild(track.firstElementChild);headToEnd();}
        track.style.transform="translateX(0)";void track.offsetWidth;busy=false;
      },470);
    }
    function refresh(){var m=many();qa("[data-gcar-dir]",car).forEach(function(b){b.hidden=!m;});headToEnd();}
    function bring(el){if(!el)return;var n=0;while(track.firstElementChild!==el&&n++<99)track.appendChild(track.firstElementChild);}
    qa("[data-gcar-dir]",car).forEach(function(b){
      b.addEventListener("click",function(){auto=false;slide(+b.getAttribute("data-gcar-dir"));});
    });
    car.addEventListener("mouseenter",function(){hover=true;});car.addEventListener("mouseleave",function(){hover=false;});
    // Rodinha do mouse em cima passa os cartões para o lado em vez de descer a página (dono, 18 Dez 2026).
    car.addEventListener("wheel",function(e){
      if(!many()||e.ctrlKey)return;
      var d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;if(!d)return;
      e.preventDefault();auto=false;slide(d>0?1:-1);
    },{passive:false});
    track.addEventListener("change",function(){auto=false;});
    // Teclado (rodada de segurança, 18 Dez 2026): com foco dentro, o carrossel para de andar sozinho (mover o cartão
    // focado tirava o foco) e o cartão focado vem para o começo, sem o navegador rolar a área escondida.
    car.addEventListener("focusin",function(e){
      auto=false;var card=e.target;while(card&&card.parentNode!==track)card=card.parentNode;
      var teclado=false;try{teclado=e.target.matches(":focus-visible");}catch(_){teclado=false;}
      if(card&&!busy&&teclado)bring(card);var view=track.parentNode;if(view&&view.scrollLeft)view.scrollLeft=0;
    });
    refresh();
    if(autoplay)setInterval(function(){if(auto&&!hover&&!document.hidden&&track.offsetParent)slide(1);},5000);
    return {refresh:refresh,bring:bring,stop:function(){auto=false;}};
  }
  var carJogos=carrossel(q("[data-gcar]",form),true),carEstilos=carrossel(q("[data-fcar]",form),false);
  // Rascunho com jogo já escolhido: a fila começa nele e não sai andando (depois do restore() lá embaixo).
  setTimeout(function(){
    var on=q("input[name=game]:checked",form),card=on&&on.closest(".cr-game");
    if(card&&carJogos){carJogos.stop();carJogos.bring(card);}
  },0);

  var steps=qa(".cr-step",form),pills=qa("[data-steps] li"),cur=1;
  var summary=q("[data-summary]"),finalSum=q("[data-final-sum]");
  var gameRadios=qa('input[name="game"]',form),modoRadios=qa('input[name="modo"]',form);
  var capacity=q('input[name="capacity"]',form),rounds=q('input[name="rounds"]',form);
  var daysBox=q("[data-days]",form),MAXD=14;

  // ---- abas ----
  // O botão Criar campeonato só aparece no último passo (e fora da aba Anti-cheat).
  var onAcTab=false;
  function updateFinal(){var fin=q(".cr-final");if(fin)fin.hidden=onAcTab||cur!==steps.length;}
  function tab(name){
    // Na aba Anti-cheat não aparece a taxa nem o botão de criar: só na aba Campeonato.
    var fin=q(".cr-final"),fee=q(".cr-fee");
    onAcTab=name==="anticheat";updateFinal();
    if(fee)fee.hidden=name==="anticheat";
    var pw=q("[data-paywall]");if(pw)pw.hidden=name==="anticheat";
    qa("[data-pane]").forEach(function(p){p.hidden=p.getAttribute("data-pane")!==name;});
    qa("[data-tab]").forEach(function(t){t.classList.toggle("is-on",t.getAttribute("data-tab")===name);});
    try{history.replaceState(null,"",name==="anticheat"?"?aba=anticheat":location.pathname);}catch(e){}
  }
  qa("[data-tab]").forEach(function(t){t.addEventListener("click",function(){tab(t.getAttribute("data-tab"));});});
  qa("[data-goto-tab]").forEach(function(t){t.addEventListener("click",function(){tab(t.getAttribute("data-goto-tab"));window.scrollTo(0,0);});});

  // ---- passos ----
  function show(n){
    cur=Math.max(1,Math.min(steps.length,n));
    steps.forEach(function(s,i){s.classList.toggle("is-on",i+1===cur);});
    pills.forEach(function(p,i){p.classList.toggle("is-on",i+1===cur);p.classList.toggle("is-done",i+1<cur);});
    updateFinal();
    var el=steps[cur-1];if(el&&el.scrollIntoView&&cur>1)el.scrollIntoView({block:"start",behavior:"smooth"});
    // Passo Prêmios já abre com o cursor no valor da inscrição e o número marcado (dono, 18 Dez 2026).
    if(cur===5){var fee=q('input[name="fee"]',form);if(fee)setTimeout(function(){try{fee.focus({preventScroll:true});fee.select();}catch(e){}},60);}
  }
  // Aviso dentro da tela (dono, 17 Dez 2026: nada de janelinha do navegador): faixa vermelha no passo e foco no campo.
  // Todo erro do formulário abre o painel no meio da tela (dono, 18 Dez 2026: "facilita pro cara entender").
  // O campo ou o grupo que falta fica marcado em vermelho e, ao fechar, a tela vai até ele.
  function aviso(step,msg,field){
    var alvo=field&&(field.type==="radio"?(field.closest(".cr-gcar")||field.closest(".cr-mods")||field.closest(".cr-chips")||field.closest(".cr-fmts")||field.closest(".cr-grid")||field.closest("fieldset")):field);
    if(alvo){alvo.classList.remove("is-falta");void alvo.offsetWidth;alvo.classList.add("is-falta");if(alvo.scrollIntoView)alvo.scrollIntoView({block:"center",behavior:"smooth"});
      clearTimeout(alvo._t);alvo._t=setTimeout(function(){alvo.classList.remove("is-falta");},6000);}
    var titulo=/^Você esqueceu/.test(msg)?"Faltou uma informação":"Confira esta informação";
    painel(titulo,msg,field&&field.type!=="radio"?field:null);
  }
  function nomeCampo(f){
    if(f.getAttribute("aria-label"))return f.getAttribute("aria-label");
    var l=f.id&&q('label[for="'+f.id+'"]',form);
    if(!l){l=f.closest("label");if(l&&l.querySelector("b"))l=l.querySelector("b");}
    if(!l){var p=f.previousElementSibling;while(p&&!p.classList.contains("cr-label"))p=p.previousElementSibling;l=p;}
    var txt=l?l.textContent.replace(/\s+/g," ").trim():"";
    return txt||f.getAttribute("aria-label")||f.placeholder||"";
  }
  function stepOk(n,report){
    var s=steps[n-1];if(!s)return true;
    // Relê o cronograma na hora do clique: o relógio andou desde a digitação.
    if(report&&typeof dayRows==="function"&&s.querySelector("[data-days]"))dayRows().forEach(syncRow);
    // Campos escondidos de propósito (quedas, API, URL do banner) e desligados não entram; passo escondido por CSS entra.
    var fields=qa("input,select,textarea",s).filter(function(f){return !f.disabled&&f.type!=="hidden"&&!f.closest("[hidden]")&&!f.hidden;});
    for(var i=0;i<fields.length;i++){
      var f=fields[i];
      if(f.type==="radio"){
        var grp=qa('input[name="'+f.name+'"]',form).filter(function(r){return !r.disabled;});
        if(f.required&&!grp.some(function(r){return r.checked;})){if(report)aviso(s,f.name==="game"?"Você esqueceu de escolher o jogo.":f.name==="formato"?"Você esqueceu de escolher o estilo do campeonato.":f.name==="pontuacao"?"Você esqueceu de escolher a pontuação.":f.name==="modo"?"Você esqueceu de escolher o tamanho dos times.":f.name==="modulo"?"Você esqueceu de escolher Squad vs Squad ou Battle Royale.":"Você esqueceu de escolher uma opção aqui.",f);return false;}
      }else if(!f.checkValidity()){
        // Data ou hora do cronograma com problema: painel no meio da tela, com o motivo.
        if(report&&f.matches("[data-d],[data-t]")&&f.validationMessage&&!(f.validity&&f.validity.valueMissing)){
          var li=f.closest(".cr-day"),i=qa(".cr-day",daysBox).indexOf(li);
          painel("Horário do Dia "+(i+1),f.validationMessage,f);return false;}
        // Aviso no jeito do dono (18 Dez 2026): "Você esqueceu de X", com o nome do campo.
        if(report){var nome=nomeCampo(f),vazio=f.validity&&f.validity.valueMissing;
          aviso(s,vazio?(nome?"Você esqueceu de preencher: "+nome+".":"Você esqueceu de preencher este campo."):(nome?"Confira "+nome+": ":"")+(f.validationMessage||"este campo está incompleto."),f);}
        return false;}
    }
    return true;
  }
  // Igual ao servidor (validar): estilo sem chave própria (Liga) pontua por quedas no Battle Royale fora do FPS.
  function pontuaF(f){
    if(!f)return false;if(f.hasAttribute("data-pontua"))return true;
    if(!f.hasAttribute("data-chave-auto"))return false;
    var g=game(),genero=g?g.getAttribute("data-genero"):"";return genero!=="fps"&&moduloAtual()==="br";
  }
  function quedasOk(n,report){
    if(n!==6||!daysBox||typeof somaQuedas!=="function")return true;
    if(somaQuedas())return true;
    if(report){var s=steps[5],box=q("[data-crono-soma]",form);aviso(s,"Confira as quedas de cada dia: "+(box?box.textContent:"a soma não bate")+".",null);}
    return false;
  }
  qa("[data-next]").forEach(function(b){b.addEventListener("click",function(){if(stepOk(cur,true)&&quedasOk(cur,true))show(cur+1);});});
  qa("[data-prev]").forEach(function(b){b.addEventListener("click",function(){show(cur-1);});});
  // Pular para um passo à frente: todos os passos até ele precisam estar completos; senão para no que falta.
  pills.forEach(function(p,i){p.addEventListener("click",function(){
    if(i+1<=cur){show(i+1);return;}
    for(var k=cur;k<=i;k++){if(!stepOk(k,false)||!quedasOk(k,false)){show(k);if(!stepOk(k,true))return;quedasOk(k,true);return;}}
    show(i+1);
  });});
  // Regra do dono (18 Dez 2026): só no Formato o Continuar some até tudo estar escolhido. Nos outros passos ele fica
  // à vista e não avança sem as informações, mostrando "Você esqueceu de...".
  function gateNext(){var s=q('.cr-step[data-step="2"]',form),b=s&&s.querySelector("[data-next]");if(b)b.hidden=!stepOk(2,false);}

  // ---- jogo, formato, modo ----
  function game(){var r=gameRadios.filter(function(x){return x.checked;})[0];return r?r.closest(".cr-game"):null;}
  function applyGame(){
    var g=game(),genero=g?g.getAttribute("data-genero"):"";
    // Battle Royale não existe em jogo de tiro tático (VALORANT): o cartão fica apagado com o aviso.
    qa('input[name="modulo"]',form).forEach(function(r){
      var off=r.value==="br"&&genero==="fps";r.disabled=off;if(off&&r.checked)r.checked=false;
      var aviso=r.closest(".cr-mod").querySelector("[data-mod-off]");if(aviso)aviso.hidden=!off;
      r.closest(".cr-mod").classList.toggle("is-off",off);
    });
    applyModulo();updatePreview();
  }
  function moduloAtual(){var r=q('input[name="modulo"]:checked',form);return r&&!r.disabled?r.value:"";}
  // Passo 2 (dono, 18 Dez 2026): primeiro Squad vs Squad ou Battle Royale; depois os estilos daquele modo.
  function applyModulo(){
    var g=game(),genero=g?g.getAttribute("data-genero"):"",m=moduloAtual(),est=q("[data-estilos]",form);
    if(est)est.hidden=!m;
    var rec=m==="br"?"pontos":"chave";
    qa(".cr-fmt",form).forEach(function(card){
      var on=!!m&&card.getAttribute("data-mods").split(" ").indexOf(m)>=0&&(!genero||card.getAttribute("data-generos").split(" ").indexOf(genero)>=0);
      card.hidden=!on;var i=card.querySelector("input");i.disabled=!on;if(!on)i.checked=false;
      var r=card.querySelector(".cr-fmt-rec");if(r)r.hidden=!(on&&card.getAttribute("data-formato")===rec);
    });
    // Ao escolher o modo, o estilo recomendado já vem marcado e o painel aberto (dono, 18 Dez 2026).
    if(m&&!formato()){var rc=q('.cr-fmt[data-formato="'+rec+'"]:not([hidden]) input',form)||qa(".cr-fmt",form).filter(function(c){return !c.hidden;}).map(function(c){return c.querySelector("input");})[0];if(rc)rc.checked=true;}
    if(carEstilos){carEstilos.refresh();var fe=formato();if(fe)carEstilos.bring(fe);}
    applyFormato();
  }
  function formato(){var r=qa('input[name="formato"]',form).filter(function(x){return x.checked&&!x.disabled;})[0];return r?r.closest(".cr-fmt"):null;}
  function applyFormato(){
    var f=formato(),box=q("[data-quedas-box]",form);
    var quedas=f&&f.hasAttribute("data-quedas");
    if(box){box.hidden=!quedas;if(rounds){rounds.disabled=!quedas;if(quedas&&!rounds.dataset.touched)rounds.value=f.getAttribute("data-quedas");}}
    // Match Point: no lugar do número de quedas, a meta de pontos (quem chegar primeiro vence).
    if(typeof somaQuedas==="function"&&daysBox){if(!daysBox.dataset.qtouch)distribui();somaQuedas();}
    var mp=f&&f.hasAttribute("data-matchpoint"),meta=q("[data-meta-box]",form);
    if(meta){meta.hidden=!mp;var mi=meta.querySelector("input");if(mi)mi.disabled=!mp;}
    var solo=f&&f.hasAttribute("data-solo");
    modoRadios.forEach(function(r){
      var ok=!solo||r.value==="solo";r.disabled=!ok;
      if(solo&&r.value==="solo"&&!r.checked){r.checked=true;applyModo();}
      else if(!ok&&r.checked)r.checked=false;
    });
    // Painel do estilo escolhido: como funciona + exemplo, sem abrir nada dentro do cartão.
    var info=q("[data-fmt-info]",form);
    if(info){
      info.hidden=!f;
      if(f){
        q("[data-fmt-info-nome]",info).textContent=f.querySelector("b").textContent;
        q("[data-fmt-info-resumo]",info).textContent=f.querySelector("small").textContent;
        var nt=f.querySelector("template[data-fmt-nota]"),ne=q("[data-fmt-info-nota]",info);if(ne){ne.textContent=nt?nt.content.textContent:"";ne.parentNode.hidden=!ne.textContent;}
        q("[data-fmt-info-ico]",info).innerHTML=f.querySelector(".cr-fmt-ico").innerHTML;
        var tp=f.querySelector("template[data-fmt-como]");q("[data-fmt-info-como]",info).innerHTML=tp?tp.innerHTML:"";
      }
    }
    applyTimes();applyPontuacao();
  }
  // Pontuação personalizada: as casinhas de cada posição viram "1:12\n2:9..." no campo escondido que o servidor lê.
  function tabelaPropria(){
    var hid=q('input[name="tabela"]',form);if(!hid)return;
    hid.value=qa("[data-pos]",form).map(function(i){var v=Math.max(0,Math.min(1000,parseInt(i.value,10)||0));return i.getAttribute("data-pos")+":"+v;}).join("\n");
  }
  // Passo Pontuação (dono, 18 Dez 2026): só para estilos por quedas; no mata-mata quem vence o confronto avança.
  function applyPontuacao(){
    var f=formato(),pontua=pontuaF(f);
    var box=q("[data-pontua-box]",form),sem=q("[data-pt-sem]",form);
    if(box)box.hidden=!pontua;if(sem)sem.hidden=pontua||!f;
    qa('input[name="pontuacao"]',form).forEach(function(r){r.disabled=!pontua;});
    var sel=q('input[name="pontuacao"]:checked',form),id=sel?sel.value:"";
    var custom=q("[data-pt-custom]",form),on=pontua&&id==="personalizada";
    if(custom){custom.hidden=!on;qa("input",custom).forEach(function(i){i.disabled=!on;});if(on)tabelaPropria();}
    var ver=q("[data-pt-ver]",form),tp=sel&&sel.closest(".cr-pt").querySelector("template[data-pt-tabela]");
    if(ver){ver.innerHTML=pontua&&tp?tp.innerHTML:"";ver.hidden=!(pontua&&tp);}
  }
  // Tamanho do time no próprio Formato (dono, 18 Dez 2026): Squad vs Squad = 2x2 a 5x5; Battle Royale = Solo a Squad 5.
  // Tamanho, quedas e vagas ficam numa linha só, para não poluir a tela.
  function applyTimes(){
    var m=moduloAtual(),f=formato(),solo=f&&f.hasAttribute("data-solo"),svs=m==="svs";
    var opts=q("[data-opts]",form);if(opts)opts.hidden=!m;
    var ot=q("[data-opts-title]",form);if(ot)ot.hidden=!m;
    var sizes=q("[data-sizes]",form);if(sizes)sizes.hidden=!m||solo;
    var lab=q("[data-sizes-label]",form);if(lab)lab.textContent="Tamanho da equipe";
    modoRadios.forEach(function(r){
      var chip=r.closest(".cr-modo"),sp=chip&&chip.querySelector("span");
      if(sp)sp.textContent=sp.getAttribute(svs?"data-svs":"data-br");
      var fora=svs&&!solo&&r.value==="solo";
      if(chip)chip.hidden=fora;
      if(fora){r.disabled=true;if(r.checked)r.checked=false;}
      else if(!solo)r.disabled=false;
    });
    applyModo();
  }
  function modo(){var r=modoRadios.filter(function(x){return x.checked;})[0];return r?r.closest(".cr-modo"):null;}
  function applyModo(){
    var m=modo(),lab=q("[data-vagas-label]",form),help=q("[data-vagas-help]",form);
    if(!m)return;
    var un=m.getAttribute("data-unidade");
    if(lab)lab.textContent="Vagas";
    var vu=q("[data-vagas-unit]",form);if(vu)vu.textContent=un;
    if(help)help.textContent=m.getAttribute("data-modo")==="solo"?"Solo: cada vaga é um jogador.":"Cada vaga é um time de "+m.getAttribute("data-size")+" jogador(es).";
    if(capacity&&!capacity.dataset.touched)capacity.value=m.getAttribute("data-vagas")||"16";
    totalJogadores();
  }
  // Embaixo do tamanho: quantos jogadores o campeonato recebe (vagas x tamanho da equipe).
  function totalJogadores(){
    var el=q("[data-total]",form),m=modo();if(!el)return;
    var n=(parseInt(capacity&&capacity.value,10)||0)*(m?Number(m.getAttribute("data-size"))||1:0);
    el.hidden=!n;el.textContent=n+" jogadores no total";
  }
  // Botões de menos e mais dos números (quedas e vagas), respeitando mínimo e máximo.
  qa("[data-num]",form).forEach(function(b){b.addEventListener("click",function(){
    var i=b.parentNode.querySelector("input");if(!i||i.disabled)return;
    var v=(parseInt(i.value,10)||0)+Number(b.getAttribute("data-num")),mn=Number(i.min)||0,mx=Number(i.max)||9999;
    i.value=Math.max(mn,Math.min(mx,v));i.dispatchEvent(new Event("input",{bubbles:true}));
  });});
  if(rounds)rounds.addEventListener("input",function(){rounds.dataset.touched="1";});
  if(capacity)capacity.addEventListener("input",function(){capacity.dataset.touched="1";});

  // ---- prévia do card ----
  function updatePreview(){
    var g=game(),title=q('input[name="title"]',form).value.trim(),f=formato();
    var art=q("[data-prev-art]"),pt=q("[data-prev-title]"),pf=q("[data-prev-formato]"),pi=q("[data-prev-info]");
    if(pt)pt.textContent=title||"Nome do campeonato";
    if(pf)pf.textContent=(f?f.querySelector("b").textContent:"Formato").toUpperCase();
    if(pi)pi.textContent=g?g.getAttribute("data-nome"):"Escolha o jogo";
    var meu=q('input[name="banner_modo"]:checked',form),url=q("[data-banner-url]",form);
    if(url)url.hidden=!(meu&&meu.value==="meu");
    var src="";
    if(meu&&meu.value==="meu"&&url&&/^https:\/\//i.test(url.value))src=url.value;
    else if(g){var img=g.querySelector("img");src=img?img.currentSrc||img.src:"";}
    if(art)art.style.backgroundImage=src?'url("'+src.replace(/"/g,"%22")+'")':"";
  }

  // ---- cronograma (dono, 18 Dez 2026): linha do tempo, um dia embaixo do outro, com as quedas de cada dia ----
  function pad(n){return String(n).padStart(2,"0");}
  // Horário de Brasília sempre (igual ao servidor), mesmo com o relógio do PC em outro fuso: as datas aqui são
  // "hora de parede" guardada nos campos UTC do Date (BRT = UTC-3, sem horário de verão desde 2019).
  var BRT=3*3600000;
  function agoraBRT(ms){return new Date((ms==null?Date.now():ms)-BRT);}
  function isoOf(d){return d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate())+"T"+pad(d.getUTCHours())+":"+pad(d.getUTCMinutes());}
  var ROW='<span class="cr-day-dot"></span><div class="cr-day-card"><span class="cr-day-n"></span><div class="cr-when">'
    +'<input class="cr-input cr-d" inputmode="numeric" maxlength="10" placeholder="dd/mm/aaaa" autocomplete="off" data-d required>'
    +'<input class="cr-input cr-t" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" data-t required>'
    +'<input type="hidden" name="dia" data-dia></div>'
    +'<div class="cr-day-q" data-day-q><button type="button" class="cr-num-b" data-dq="-1" aria-label="Menos quedas neste dia">&minus;</button><b data-dq-n>1</b><button type="button" class="cr-num-b" data-dq="1" aria-label="Mais quedas neste dia">+</button><small>quedas</small><input type="hidden" name="dia_quedas" data-dq-v value="1"></div>'
    +'<button type="button" class="cr-x" aria-label="Tirar este dia">×</button></div>';
  function maskDate(v){var s=v.replace(/\D/g,"").slice(0,8);if(s.length>4)return s.slice(0,2)+"/"+s.slice(2,4)+"/"+s.slice(4);if(s.length>2)return s.slice(0,2)+"/"+s.slice(2);return s;}
  function maskTime(v){var s=v.replace(/\D/g,"").slice(0,4);return s.length>2?s.slice(0,2)+":"+s.slice(2):s;}
  function dayRows(){return qa(".cr-day",daysBox);}
  /** Lê os dois campos do dia, valida e preenche o valor que vai para o servidor (AAAA-MM-DDTHH:mm). */
  function syncRow(li){
    var d=li.querySelector("[data-d]"),t=li.querySelector("[data-t]"),h=li.querySelector("[data-dia]");
    var md=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d.value),mt=/^(\d{2}):(\d{2})$/.exec(t.value),msg="";
    h.value="";
    if(!md||!mt)msg="Digite a data (dd/mm/aaaa) e a hora (hh:mm).";
    else{
      var dt=new Date(Date.UTC(Number(md[3]),Number(md[2])-1,Number(md[1]),Number(mt[1]),Number(mt[2])));
      if(dt.getUTCFullYear()!==Number(md[3])||dt.getUTCMonth()!==Number(md[2])-1||dt.getUTCDate()!==Number(md[1])||Number(mt[1])>23||Number(mt[2])>59)msg="Data ou hora inexistente.";
      else if(dt.getTime()+BRT<Date.now()+10*60000){
        var ag=agoraBRT(),mn=agoraBRT(Date.now()+11*60000),hoje=new Date(Date.UTC(ag.getUTCFullYear(),ag.getUTCMonth(),ag.getUTCDate()));
        var lido="Você colocou "+d.value+" às "+t.value+". ",hj=pad(ag.getUTCDate())+"/"+pad(ag.getUTCMonth()+1)+"/"+ag.getUTCFullYear();
        if(dt<hoje)msg=lido+"Essa data já passou: hoje é "+hj+". Escolha hoje ou um dia depois.";
        else msg=lido+"O campeonato precisa começar daqui a pelo menos 10 minutos, para dar tempo dos times se inscreverem. Agora são "+pad(ag.getUTCHours())+":"+pad(ag.getUTCMinutes())+" de "+hj+" (Brasília): escolha "+pad(mn.getUTCHours())+":"+pad(mn.getUTCMinutes())+" ou mais tarde.";}
      else{
        var rows=dayRows(),i=rows.indexOf(li),prev=i>0?rows[i-1].querySelector("[data-dia]").value:"";
        if(prev&&isoOf(dt)<=prev)msg="Cada dia precisa vir depois do anterior.";
        else h.value=isoOf(dt);
      }
    }
    d.setCustomValidity(msg);
  }
  function setRow(li,iso){
    var m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso||"");if(!m)return;
    li.querySelector("[data-d]").value=m[3]+"/"+m[2]+"/"+m[1];li.querySelector("[data-t]").value=m[4]+":"+m[5];syncRow(li);
  }
  // Dia escolhido: é nele que os atalhos (Hoje, Amanhã, 20:00...) caem.
  function selDay(li){
    dayRows().forEach(function(x){x.classList.toggle("is-sel",x===li);});
    var lab=q("[data-atalho-dia]",form),i=dayRows().indexOf(li);if(lab)lab.textContent="· Dia "+(i+1);
  }
  function selected(){return q(".cr-day.is-sel",daysBox)||dayRows()[0];}
  // ---- quedas por dia: a soma precisa bater com o total de quedas do campeonato ----
  function totalQuedas(){
    var f=formato();if(!pontuaF(f))return 0;
    if(f.hasAttribute("data-quedas")&&rounds&&!rounds.disabled)return Math.max(1,parseInt(rounds.value,10)||1);
    return Number(f.getAttribute("data-rounds"))||1;
  }
  function porDia(){var f=formato();return !!(pontuaF(f)&&!f.hasAttribute("data-matchpoint"));}
  function setQ(li,n){li.querySelector("[data-dq-v]").value=n;li.querySelector("[data-dq-n]").textContent=n;}
  function getQ(li){return parseInt(li.querySelector("[data-dq-v]").value,10)||0;}
  function distribui(){
    var rows=dayRows(),tot=totalQuedas(),n=rows.length;if(!n||!tot)return;
    rows.forEach(function(li,i){setQ(li,Math.max(1,Math.floor(tot/n)+(i<tot%n?1:0)));});
  }
  function somaQuedas(){
    var box=q("[data-crono-soma]",form),on=porDia(),rows=dayRows(),tot=totalQuedas();
    daysBox.classList.toggle("is-sem-quedas",!on);
    rows.forEach(function(li){var dq=li.querySelector("[data-day-q]");dq.hidden=!on;qa("[data-dq-v]",dq).forEach(function(i){i.disabled=!on;});
      qa("[data-dq]",dq).forEach(function(b){b.disabled=rows.length<2;});});
    if(!box)return true;
    if(!on){box.hidden=true;return true;}
    if(rows.length<2)setQ(rows[0],tot);
    var soma=rows.reduce(function(a,li){return a+getQ(li);},0),ok=soma===tot;
    box.hidden=false;box.classList.toggle("is-bad",!ok);
    box.textContent=ok?soma+" de "+tot+" quedas nos dias":soma<tot?"Faltam "+(tot-soma)+" de "+tot+" quedas":"Sobram "+(soma-tot)+": o campeonato tem "+tot+" quedas";
    return ok;
  }
  function renumber(){
    dayRows().forEach(function(li,i){
      var dot=li.querySelector(".cr-day-dot");if(dot)dot.textContent=i+1;
      var n=li.querySelector(".cr-day-n");if(n)n.textContent=i===0?"Dia 1 · início":"Dia "+(i+1);
      var d=li.querySelector("[data-d]"),t=li.querySelector("[data-t]");
      if(d)d.setAttribute("aria-label","Data do Dia "+(i+1));if(t)t.setAttribute("aria-label","Hora do Dia "+(i+1));
      var x=li.querySelector(".cr-x");if(x)x.hidden=i===0;
      syncRow(li);
    });
    var add=q("[data-add-day]",form);if(add)add.hidden=dayRows().length>=MAXD;
    if(!q(".cr-day.is-sel",daysBox)&&dayRows()[0])selDay(dayRows()[0]);
    else{var s=selected();if(s)selDay(s);}
  }
  function addDay(value,quedas){
    var li=document.createElement("li");li.className="cr-day";
    li.innerHTML=ROW;
    var prev=qa("[data-dia]",daysBox).pop(),prevLi=dayRows().pop();
    daysBox.appendChild(li);
    if(value)setRow(li,value);
    else if(prev&&prev.value){var d=new Date(prev.value+":00Z");d.setUTCDate(d.getUTCDate()+1);setRow(li,isoOf(d));}
    else if(prevLi){li.querySelector("[data-t]").value=prevLi.querySelector("[data-t]").value;}
    li.querySelector(".cr-x").addEventListener("click",function(){var sel=li.classList.contains("is-sel");li.remove();if(sel&&dayRows()[0])selDay(dayRows()[0]);renumber();if(!daysBox.dataset.qtouch)distribui();somaQuedas();refresh();save();});
    renumber();
    if(quedas)setQ(li,quedas);else if(!daysBox.dataset.qtouch)distribui();
    return li;
  }
  var addBtn=q("[data-add-day]",form);if(addBtn)addBtn.addEventListener("click",function(){var li=addDay();selDay(li);somaQuedas();refresh();save();});
  if(daysBox){
    daysBox.addEventListener("input",function(e){
      var el=e.target;if(el.classList)el.classList.remove("is-falta");
      if(el.matches&&el.matches("[data-d]"))el.value=maskDate(el.value);
      else if(el.matches&&el.matches("[data-t]"))el.value=maskTime(el.value);
      else return;
      dayRows().forEach(syncRow);
    });
    daysBox.addEventListener("focusin",function(e){var li=e.target.closest&&e.target.closest(".cr-day");if(li)selDay(li);});
    daysBox.addEventListener("click",function(e){
      var li=e.target.closest&&e.target.closest(".cr-day");if(li&&!e.target.closest(".cr-x"))selDay(li);
      var b=e.target.closest&&e.target.closest("button[data-dq]");if(!b||b.disabled)return;
      var v=Math.max(1,Math.min(20,getQ(li)+Number(b.getAttribute("data-dq"))));
      setQ(li,v);daysBox.dataset.qtouch="1";somaQuedas();save();
    });
  }
  // Atalhos de um toque: valem para o dia escolhido (o que está com a borda dourada).
  var atalhos=q("[data-atalhos]",form);
  if(atalhos)atalhos.addEventListener("click",function(e){
    var b=e.target.closest&&e.target.closest("button[data-qd],button[data-qt]");if(!b)return;
    var li=selected();if(!li)return;var d=li.querySelector("[data-d]"),t=li.querySelector("[data-t]");
    if(b.hasAttribute("data-qt")){t.value=b.getAttribute("data-qt");}
    else{
      var k=b.getAttribute("data-qd"),dt=agoraBRT();
      if(k==="1")dt.setUTCDate(dt.getUTCDate()+1);
      else if(k==="sab")dt.setUTCDate(dt.getUTCDate()+((6-dt.getUTCDay()+7)%7||7));
      else if(k==="dom")dt.setUTCDate(dt.getUTCDate()+((7-dt.getUTCDay())%7||7));
      d.value=pad(dt.getUTCDate())+"/"+pad(dt.getUTCMonth()+1)+"/"+dt.getUTCFullYear();
      if(!t.value)t.value="20:00";
    }
    dayRows().forEach(syncRow);refresh();save();
  });
  if(rounds)rounds.addEventListener("input",function(){if(!daysBox.dataset.qtouch)distribui();somaQuedas();});

  // Plano do anti-cheat escolhido: o botão único leva a ele e mostra o preço.
  var plans=q("[data-plans]",form),go=q("[data-plan-go]",form);
  function applyPlano(){
    var r=q('input[name="plano_ac"]:checked',form);if(!r||!go)return;
    go.href=r.getAttribute("data-href");var tx=go.querySelector("[data-plan-go-t]");if(tx)tx.textContent="Assinar "+r.getAttribute("data-nome")+" · "+r.getAttribute("data-preco");
  }
  if(plans)plans.addEventListener("change",applyPlano);
  setTimeout(applyPlano,0);
  // ---- resultados e anti-cheat ----
  function applyExtras(){
    var api=q('input[name="resultado"]:checked',form),box=q("[data-api]",form);
    if(box)box.hidden=!(api&&api.value==="api");
    var ac=q('input[name="anticheat"]:checked',form),more=q("[data-ac-more]",form);
    if(more)more.hidden=!(ac&&ac.value==="com");
  }

  // ---- resumo ----
  function line(k,v){return '<li><span>'+k+'</span><b>'+v+'</b></li>';}
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});}
  function when(v){var m=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v||"");if(!m)return "";var M=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];return Number(m[3])+" "+M[Number(m[2])-1]+" · "+m[4]+":"+m[5];}
  function brl(n){return "R$ "+n.toFixed(2).replace(".",",").replace(/\B(?=(\d{3})+(?!\d))/g,".");}
  function calc(){
    var cap=Number(capacity&&capacity.value)||0,fee=Number(String(q('input[name="fee"]',form).value||"0").replace(",","."))||0;
    var pct=Math.max(0,Math.min(100,Number(q('input[name="organizador_pct"]',form).value)||0));
    var m=modo(),un=m?m.getAttribute("data-unidade"):"vagas";
    var total=cap*fee,org=total*pct/100;
    var set=function(s,v){var e=q(s);if(e)e.textContent=v;};
    set("[data-calc-conta]",cap+" "+un+" × "+brl(fee));set("[data-calc-total]",brl(total));
    set("[data-calc-pct]","Você fica com "+pct+"%");set("[data-calc-org]",brl(org));set("[data-calc-premio]",brl(total-org));
    return {total:total,org:org,pct:pct};
  }
  function refresh(){
    gateNext();
    var g=game(),f=formato(),m=modo(),title=q('input[name="title"]',form).value.trim();
    var fee=Number(String(q('input[name="fee"]',form).value||"0").replace(",","."))||0;
    var days=qa("[data-dia]",daysBox).map(function(i){return i.value;}).filter(Boolean);
    var res=q('input[name="resultado"]:checked',form),ac=q('input[name="anticheat"]:checked',form);
    var rows=[];
    if(title)rows.push(line("Nome",esc(title)));
    if(g)rows.push(line("Jogo",esc(g.getAttribute("data-nome"))));
    var md=moduloAtual(),tm=q('input[name="modo"]:checked',form);
    if(md)rows.push(line("Modo",(md==="br"?"Battle Royale":"Squad vs Squad")+(tm?" · "+esc(tm.nextElementSibling.textContent):"")));
    if(f)rows.push(line("Estilo",esc(f.querySelector("b").textContent)));
    var mpi=q('input[name="match_pontos"]',form);if(f&&f.hasAttribute("data-matchpoint")&&mpi)rows.push(line("Meta",esc(mpi.value)+" pontos"));
    var pts=q('input[name="pontuacao"]:checked',form);if(pontuaF(f)&&pts)rows.push(line("Pontuação",esc(pts.closest(".cr-pt").querySelector("b").textContent)));
    if(m&&capacity&&capacity.value)rows.push(line("Vagas",esc(capacity.value+" "+m.getAttribute("data-unidade"))));
    rows.push(line("Inscrição",fee>0?"R$ "+fee.toFixed(2).replace(".",","):"Grátis"));
    var c=calc();if(fee>0)rows.push(line("Organizador",c.pct+"% · "+brl(c.org)));
    if(days[0])rows.push(line("Início",esc(when(days[0]))+(days.length>1?" (+"+(days.length-1)+" dia"+(days.length>2?"s":"")+")":"")));
    rows.push(line("Resultados",res&&res.value==="api"?"Automático (API)":"Manual"));
    rows.push(line("Anti-cheat",ac&&ac.value==="com"?"HIDRA Security":"Sem"));
    if(summary)summary.innerHTML=rows.length>2?rows.join(""):'<li class="is-empty">Preencha os passos ao lado.</li>';
    if(finalSum)finalSum.textContent=(title?title+" · ":"")+(g?g.getAttribute("data-nome"):"Escolha o jogo")+(f?" · "+f.querySelector("b").textContent:"");
    updatePreview();
  }

  // ---- rascunho no navegador ----
  function save(){
    var s=store();if(!s)return;
    var data={};
    qa("input,select,textarea",form).forEach(function(f){
      if(!f.name||f.name==="csrf"||f.name==="dia"||f.name==="dia_quedas")return;
      if(f.type==="radio"){if(f.checked)data[f.name]=f.value;}
      else if(f.type==="checkbox")data[f.name]=f.checked?f.value:"";
      else data[f.name]=f.value;
    });
    data.__dias=qa("[data-dia]",daysBox).map(function(i){return i.value;});
    data.__dq=qa("[data-dq-v]",daysBox).map(function(i){return i.value;});data.__dqt=daysBox.dataset.qtouch||"";
    try{s.setItem(KEY,JSON.stringify(data));}catch(e){}
  }
  function restore(){
    var s=store(),raw=null;if(!s)return;
    try{raw=s.getItem(KEY);}catch(e){return;}
    if(!raw)return;var data;try{data=JSON.parse(raw);}catch(e){return;}
    qa("input,select,textarea",form).forEach(function(f){
      if(!f.name||!(f.name in data))return;
      if(f.type==="radio")f.checked=data[f.name]===f.value;
      else if(f.type==="checkbox")f.checked=data[f.name]===f.value;
      else f.value=data[f.name];
    });
    // Tabela de pontos personalizada: as casinhas não têm name; volta a partir do "tabela" salvo ("1:12\n2:9...").
    if(typeof data.tabela==="string"){
      var tb={};data.tabela.split("\n").forEach(function(l){var m=/^(\d{1,3}):(\d{1,4})$/.exec(l.trim());if(m)tb[m[1]]=m[2];});
      qa("[data-pos]",form).forEach(function(i){var k=i.getAttribute("data-pos");if(k in tb)i.value=tb[k];});
    }
    var dias=data.__dias||[];
    var dq=data.__dq||[];if(data.__dqt)daysBox.dataset.qtouch="1";
    if(dias[0]){var first=qa(".cr-day",daysBox)[0];if(first){setRow(first,dias[0]);if(dq[0])setQ(first,dq[0]);}}
    for(var i=1;i<dias.length&&i<MAXD;i++)addDay(dias[i],dq[i]);
    if(capacity&&data.capacity)capacity.dataset.touched="1";
    if(rounds&&data.rounds)rounds.dataset.touched="1";
  }

  // ---- ligar tudo ----

  // Sem a taxa paga a tela começa limpa; com ela, volta o que foi preenchido nesta janela.
  if(form.getAttribute("data-credito")==="1")restore();
  else{var s1=store();if(s1)try{s1.removeItem(KEY);}catch(e){}}
  gameRadios.forEach(function(r){r.addEventListener("change",function(){applyGame();refresh();save();});});
  if(capacity)capacity.addEventListener("input",totalJogadores);

  form.addEventListener("input",function(e){
    if(e.target.classList)e.target.classList.remove("is-falta");
    if(e.target.hasAttribute&&e.target.hasAttribute("data-pos"))tabelaPropria();});
  form.addEventListener("change",function(e){
    var n=e.target&&e.target.name;
    if(n==="modulo")applyModulo();
    if(n==="formato")applyFormato();
    if(n==="pontuacao")applyPontuacao();
    if(e.target.hasAttribute&&e.target.hasAttribute("data-pos"))tabelaPropria();
    if(n==="modo")applyModo();
    if(n==="resultado"||n==="anticheat")applyExtras();

    refresh();save();
  });
  form.addEventListener("input",function(){refresh();save();});
  form.addEventListener("submit",function(e){
    for(var i=1;i<=steps.length;i++){
      if(!stepOk(i,false)||!quedasOk(i,false)){e.preventDefault();tab("campeonato");show(i);if(stepOk(i,true))quedasOk(i,true);return;}
    }
    // O rascunho só sai quando o campeonato é criado (a tela "meu campeonato" limpa); se o servidor recusar, volta tudo.
  });
  applyGame();applyModo();applyExtras();renumber();refresh();
  tab(form.getAttribute("data-aba")==="anticheat"?"anticheat":"campeonato");
  show(1);
})();
