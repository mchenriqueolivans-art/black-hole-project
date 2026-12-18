"use strict";
// Criar campeonato (dono, 17 Dez 2026): passos, abas, resumo ao vivo, cronograma com mais dias e rascunho guardado
// no navegador (para o jogador pagar a taxa ou assinar o anti-cheat e voltar). Sem este script a página funciona
// inteira, só que com todos os passos de uma vez; o servidor valida tudo de novo.
(function(){
  document.documentElement.classList.add("js");
  var KEY="bh-criar-rascunho-v1";
  var q=function(s,r){return (r||document).querySelector(s);};
  var qa=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));};
  function store(){try{return window.localStorage;}catch(e){return null;}}

  // Copiar (vale nas duas telas).
  document.addEventListener("click",function(e){
    var b=e.target.closest&&e.target.closest("[data-copy]");if(!b)return;
    var el=q(b.getAttribute("data-copy"));if(!el)return;
    var text=el.value!==undefined?el.value:el.textContent;
    var done=function(){var old=b.innerHTML;b.textContent="Copiado!";setTimeout(function(){b.innerHTML=old;},1500);};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(done,function(){el.select();document.execCommand("copy");done();});
    else{el.select();try{document.execCommand("copy");done();}catch(x){}}
  });

  var form=q("[data-form]");
  if(!form){
    // Tela do campeonato já criado: o rascunho cumpriu o papel.
    if(q(".cr-solo")){var s0=store();if(s0)try{s0.removeItem(KEY);}catch(e){}}
    return;
  }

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
  }
  // Aviso dentro da tela (dono, 17 Dez 2026: nada de janelinha do navegador): faixa vermelha no passo e foco no campo.
  function aviso(step,msg,field){
    var box=step.querySelector(".cr-aviso");
    if(!box){box=document.createElement("p");box.className="cr-aviso";box.setAttribute("role","alert");var nav=step.querySelector(".cr-nav")||step.lastElementChild;step.insertBefore(box,nav);}
    box.textContent=msg;box.classList.remove("is-on");void box.offsetWidth;box.classList.add("is-on");
    var alvo=field&&(field.type==="radio"?(field.closest(".cr-grid")||field.closest("fieldset")):field);
    if(alvo){alvo.classList.remove("is-falta");void alvo.offsetWidth;alvo.classList.add("is-falta");if(alvo.scrollIntoView)alvo.scrollIntoView({block:"center",behavior:"smooth"});}
    if(field&&field.type!=="radio"&&field.focus)setTimeout(function(){field.focus({preventScroll:true});},250);
    clearTimeout(box._t);box._t=setTimeout(function(){box.classList.remove("is-on");if(alvo)alvo.classList.remove("is-falta");},5000);
  }
  function stepOk(n,report){
    var s=steps[n-1];if(!s)return true;
    // Campos escondidos de propósito (quedas, API, URL do banner) e desligados não entram; passo escondido por CSS entra.
    var fields=qa("input,select,textarea",s).filter(function(f){return !f.disabled&&f.type!=="hidden"&&!f.closest("[hidden]")&&!f.hidden;});
    for(var i=0;i<fields.length;i++){
      var f=fields[i];
      if(f.type==="radio"){
        var grp=qa('input[name="'+f.name+'"]',form).filter(function(r){return !r.disabled;});
        if(f.required&&!grp.some(function(r){return r.checked;})){if(report)aviso(s,f.name==="game"?"Escolha o jogo para continuar.":f.name==="formato"?"Escolha o formato do campeonato para continuar.":f.name==="modo"?"Escolha como os times jogam para continuar.":"Escolha uma opção para continuar.",f);return false;}
      }else if(!f.checkValidity()){if(report)aviso(s,f.validationMessage||"Confira este campo.",f);return false;}
    }
    return true;
  }
  qa("[data-next]").forEach(function(b){b.addEventListener("click",function(){if(stepOk(cur,true))show(cur+1);});});
  qa("[data-prev]").forEach(function(b){b.addEventListener("click",function(){show(cur-1);});});
  pills.forEach(function(p,i){p.addEventListener("click",function(){if(i+1<cur||stepOk(cur,true))show(i+1);});});

  // ---- jogo, formato, modo ----
  function game(){var r=gameRadios.filter(function(x){return x.checked;})[0];return r?r.closest(".cr-game"):null;}
  function applyGame(){
    var g=game(),genero=g?g.getAttribute("data-genero"):"";
    qa(".cr-fmts",form).forEach(function(box){
      var on=!genero||box.getAttribute("data-genero")===genero;
      box.hidden=!on;
      qa("input",box).forEach(function(i){i.disabled=!on;if(!on)i.checked=false;});
    });
    applyFormato();updatePreview();
  }
  function formato(){var r=qa('input[name="formato"]',form).filter(function(x){return x.checked&&!x.disabled;})[0];return r?r.closest(".cr-fmt"):null;}
  function applyFormato(){
    var f=formato(),box=q("[data-quedas-box]",form);
    var quedas=f&&f.hasAttribute("data-quedas");
    if(box){box.hidden=!quedas;if(rounds){rounds.disabled=!quedas;if(quedas&&!rounds.dataset.touched)rounds.value=f.getAttribute("data-quedas");}}
    var solo=f&&f.hasAttribute("data-solo");
    modoRadios.forEach(function(r){
      var ok=!solo||r.value==="solo";r.disabled=!ok;
      if(solo&&r.value==="solo"&&!r.checked){r.checked=true;applyModo();}
      else if(!ok&&r.checked)r.checked=false;
    });
  }
  function modo(){var r=modoRadios.filter(function(x){return x.checked;})[0];return r?r.closest(".cr-modo"):null;}
  function applyModo(){
    var m=modo(),lab=q("[data-vagas-label]",form),help=q("[data-vagas-help]",form);
    if(!m)return;
    var un=m.getAttribute("data-unidade");
    if(lab)lab.textContent="Vagas ("+un+")";
    if(help)help.textContent=m.getAttribute("data-modo")==="solo"?"Solo: cada vaga é um jogador.":"Cada vaga é um time de "+m.getAttribute("data-size")+" jogador(es).";
    if(capacity&&!capacity.dataset.touched)capacity.value=m.getAttribute("data-vagas")||"16";
  }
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

  // ---- cronograma: data e hora digitadas com máscara (dd/mm/aaaa e hh:mm), mais atalhos de um toque ----
  function pad(n){return String(n).padStart(2,"0");}
  function isoOf(d){return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+"T"+pad(d.getHours())+":"+pad(d.getMinutes());}
  var ROW='<span class="cr-day-n"></span><div class="cr-when">'
    +'<input class="cr-input cr-d" inputmode="numeric" maxlength="10" placeholder="dd/mm/aaaa" autocomplete="off" data-d required>'
    +'<input class="cr-input cr-t" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" data-t required>'
    +'<input type="hidden" name="dia" data-dia></div>'
    +'<div class="cr-chips"><button type="button" data-qd="0">Hoje</button><button type="button" data-qd="1">Amanhã</button><button type="button" data-qd="sab">Sábado</button><button type="button" data-qd="dom">Domingo</button>'
    +'<i></i><button type="button" data-qt="18:00">18:00</button><button type="button" data-qt="19:00">19:00</button><button type="button" data-qt="20:00">20:00</button><button type="button" data-qt="21:00">21:00</button><button type="button" data-qt="22:00">22:00</button></div>';
  function maskDate(v){var s=v.replace(/\D/g,"").slice(0,8);if(s.length>4)return s.slice(0,2)+"/"+s.slice(2,4)+"/"+s.slice(4);if(s.length>2)return s.slice(0,2)+"/"+s.slice(2);return s;}
  function maskTime(v){var s=v.replace(/\D/g,"").slice(0,4);return s.length>2?s.slice(0,2)+":"+s.slice(2):s;}
  /** Lê os dois campos do dia, valida e preenche o valor que vai para o servidor (AAAA-MM-DDTHH:mm). */
  function syncRow(li){
    var d=li.querySelector("[data-d]"),t=li.querySelector("[data-t]"),h=li.querySelector("[data-dia]");
    var md=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d.value),mt=/^(\d{2}):(\d{2})$/.exec(t.value),msg="";
    h.value="";
    if(!md||!mt)msg="Digite a data (dd/mm/aaaa) e a hora (hh:mm).";
    else{
      var dt=new Date(Number(md[3]),Number(md[2])-1,Number(md[1]),Number(mt[1]),Number(mt[2]));
      if(dt.getFullYear()!==Number(md[3])||dt.getMonth()!==Number(md[2])-1||dt.getDate()!==Number(md[1])||Number(mt[1])>23||Number(mt[2])>59)msg="Data ou hora inexistente.";
      else if(dt.getTime()<Date.now()+10*60000)msg="O início precisa ser daqui a pelo menos 10 minutos.";
      else{
        var rows=qa(".cr-day",daysBox),i=rows.indexOf(li),prev=i>0?rows[i-1].querySelector("[data-dia]").value:"";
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
  function renumber(){
    qa(".cr-day",daysBox).forEach(function(li,i){
      var n=li.querySelector(".cr-day-n");if(n)n.textContent=i===0?"Dia 1 · início":"Dia "+(i+1);
      var x=li.querySelector(".cr-x");if(x)x.hidden=i===0;
      syncRow(li);
    });
    var add=q("[data-add-day]",form);if(add)add.hidden=qa(".cr-day",daysBox).length>=MAXD;
  }
  function addDay(value){
    var li=document.createElement("li");li.className="cr-day";
    li.innerHTML=ROW+'<button type="button" class="cr-x" aria-label="Tirar este dia">×</button>';
    var prev=qa("[data-dia]",daysBox).pop();
    daysBox.appendChild(li);
    if(value)setRow(li,value);
    else if(prev&&prev.value){var d=new Date(prev.value);d.setDate(d.getDate()+1);setRow(li,isoOf(d));}
    li.querySelector(".cr-x").addEventListener("click",function(){li.remove();renumber();refresh();save();});
    renumber();
  }
  var addBtn=q("[data-add-day]",form);if(addBtn)addBtn.addEventListener("click",function(){addDay();refresh();save();});
  if(daysBox){
    daysBox.addEventListener("input",function(e){
      var el=e.target;
      if(el.matches&&el.matches("[data-d]"))el.value=maskDate(el.value);
      else if(el.matches&&el.matches("[data-t]"))el.value=maskTime(el.value);
      else return;
      qa(".cr-day",daysBox).forEach(syncRow);
    });
    daysBox.addEventListener("click",function(e){
      var b=e.target.closest&&e.target.closest("button[data-qd],button[data-qt]");if(!b)return;
      var li=b.closest(".cr-day"),d=li.querySelector("[data-d]"),t=li.querySelector("[data-t]");
      if(b.hasAttribute("data-qt")){t.value=b.getAttribute("data-qt");}
      else{
        var k=b.getAttribute("data-qd"),dt=new Date();
        if(k==="1")dt.setDate(dt.getDate()+1);
        else if(k==="sab")dt.setDate(dt.getDate()+((6-dt.getDay()+7)%7||7));
        else if(k==="dom")dt.setDate(dt.getDate()+((7-dt.getDay())%7||7));
        d.value=pad(dt.getDate())+"/"+pad(dt.getMonth()+1)+"/"+dt.getFullYear();
        if(!t.value)t.value="20:00";
      }
      qa(".cr-day",daysBox).forEach(syncRow);refresh();save();
    });
  }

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
    var g=game(),f=formato(),m=modo(),title=q('input[name="title"]',form).value.trim();
    var fee=Number(String(q('input[name="fee"]',form).value||"0").replace(",","."))||0;
    var days=qa("[data-dia]",daysBox).map(function(i){return i.value;}).filter(Boolean);
    var res=q('input[name="resultado"]:checked',form),ac=q('input[name="anticheat"]:checked',form);
    var rows=[];
    if(title)rows.push(line("Nome",esc(title)));
    if(g)rows.push(line("Jogo",esc(g.getAttribute("data-nome"))));
    if(f)rows.push(line("Formato",esc(f.querySelector("b").textContent)));
    if(m&&capacity&&capacity.value)rows.push(line("Vagas",esc(capacity.value+" "+m.getAttribute("data-unidade"))));
    else if(m)rows.push(line("Jogam",esc(m.querySelector("b").textContent)));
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
      if(!f.name||f.name==="csrf"||f.name==="dia")return;
      if(f.type==="radio"){if(f.checked)data[f.name]=f.value;}
      else if(f.type==="checkbox")data[f.name]=f.checked?f.value:"";
      else data[f.name]=f.value;
    });
    data.__dias=qa("[data-dia]",daysBox).map(function(i){return i.value;});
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
    var dias=data.__dias||[];
    if(dias[0]){var first=qa(".cr-day",daysBox)[0];if(first)setRow(first,dias[0]);}
    for(var i=1;i<dias.length&&i<MAXD;i++)addDay(dias[i]);
    if(capacity&&data.capacity)capacity.dataset.touched="1";
    if(rounds&&data.rounds)rounds.dataset.touched="1";
  }

  // ---- ligar tudo ----

  restore();
  gameRadios.forEach(function(r){r.addEventListener("change",function(){applyGame();refresh();save();});});
  form.addEventListener("change",function(e){
    var n=e.target&&e.target.name;
    if(n==="formato")applyFormato();
    if(n==="modo")applyModo();
    if(n==="resultado"||n==="anticheat")applyExtras();

    refresh();save();
  });
  form.addEventListener("input",function(){refresh();save();});
  form.addEventListener("submit",function(e){
    for(var i=1;i<=steps.length;i++){
      if(!stepOk(i,false)){e.preventDefault();tab("campeonato");show(i);stepOk(i,true);return;}
    }
    // O rascunho só sai quando o campeonato é criado (a tela "meu campeonato" limpa); se o servidor recusar, volta tudo.
  });
  applyGame();applyModo();applyExtras();renumber();refresh();
  tab(form.getAttribute("data-aba")==="anticheat"?"anticheat":"campeonato");
  show(1);
})();
