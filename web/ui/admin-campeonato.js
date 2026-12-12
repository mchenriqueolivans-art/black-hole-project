"use strict";
// Criar e Editar campeonato (P6): os campos combinam entre si e um resumo ao vivo mostra o que vai ser criado.
//  (a) Modo: Solo põe 1 jogador, Dupla põe 2 (travados); Equipe libera o campo.
//  (b) Jogo: o Tipo mostra só os tipos do estilo do jogo (o Safari ignora hidden em <option>, então o select é refeito).
//  (c) Tipo com chave fixa esconde o Formato da chave; jogo FPS sem Liga/Treino vai para Mata-mata.
//  (d) Mata-mata esconde as Quedas (o valor fica, o servidor exige 1 a 50).
//  (e) Resumo: "Free Fire · Equipe de 4 · 16 vagas · 3 quedas · Grátis · 10 Dez · 20:00".
// Sem o script tudo continua visível e o servidor valida do mesmo jeito.
(function(){
  var form=document.querySelector("form[data-camp-form]");
  if(!form)return;
  // Campeonato travado (cancelado, final publicada ou queda confirmada): nada a ajustar.
  if(form.querySelector("fieldset[disabled]"))return;
  var MONTHS=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
  var q=function(sel){return form.querySelector(sel);};
  var game=q("[data-camp-game]"),mode=q("[data-camp-mode]"),size=q("[data-camp-size]");
  var type=q('select[name="category"]');
  var formatWrap=q("[data-camp-format]"),format=formatWrap?formatWrap.querySelector("select"):null;
  var roundsWrap=q("[data-camp-rounds]"),rounds=roundsWrap?roundsWrap.querySelector("input"):null;
  var capacity=q('input[name="capacity"]'),fee=q('input[name="fee"]'),starts=q('input[name="starts_at"]');
  var summary=q("[data-camp-summary]");
  // Cópia do Tipo com todos os grupos, feita no carregamento, para refazer o select a cada troca de jogo.
  var typeClone=type&&type.querySelector("optgroup")?type.cloneNode(true):null;

  var genre=function(){var o=game&&game.selectedIndex>=0?game.options[game.selectedIndex]:null;return o&&o.value?o.getAttribute("data-genre")||"":"";};
  var lockedByServer=function(el){return !el||el.disabled||el.hasAttribute("data-camp-locked");};

  function applyMode(changed){
    if(!mode||!size||lockedByServer(size))return;
    var m=mode.value;
    if(m==="solo"){size.value="1";size.readOnly=true;}
    else if(m==="duo"){size.value="2";size.readOnly=true;}
    else{
      size.readOnly=false;
      if(changed&&!(Number(size.value)>=3))size.value=genre()==="fps"?"5":"4";
    }
  }
  function rebuildTypes(){
    if(!type||!typeClone||!game||game.disabled)return;
    var g=genre();if(!g)return;
    var group=typeClone.querySelector('optgroup[data-genre="'+g+'"]');
    if(!group)return;
    var current=type.value;
    while(type.firstChild)type.removeChild(type.firstChild);
    type.appendChild(group.cloneNode(true));
    var found=false;
    for(var i=0;i<type.options.length;i++){if(type.options[i].value===current){type.selectedIndex=i;found=true;break;}}
    if(!found)type.selectedIndex=0;
  }
  function applyType(){
    if(!type||!format||!formatWrap)return;
    var o=type.selectedIndex>=0?type.options[type.selectedIndex]:null;
    var fixed=o?o.getAttribute("data-format")||"":"";
    if(!fixed&&genre()==="fps"&&type.value!=="liga"&&type.value!=="treino")fixed="mata-mata";
    if(fixed){format.value=fixed;formatWrap.hidden=true;}
    else formatWrap.hidden=false;
  }
  function applyFormat(){
    if(!roundsWrap||!format||!rounds)return;
    var bracket=format.value==="mata-mata";
    // Campo escondido continua obrigatório: garante um valor válido para o navegador não travar o envio.
    if(bracket&&!rounds.checkValidity())rounds.value=String(Math.max(1,Number(rounds.min)||1));
    roundsWrap.hidden=bracket;
  }
  function when(s){
    var m=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(s||"");
    if(!m)return "";
    return Number(m[3])+" "+MONTHS[Number(m[2])-1]+(Number(m[1])!==new Date().getFullYear()?" "+m[1]:"")+" · "+m[4]+":"+m[5];
  }
  function money(v){
    var n=Number(String(v||"0").replace(",","."));
    if(!isFinite(n)||n<=0)return "Grátis";
    try{return n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});}catch(e){return "R$ "+n.toFixed(2).replace(".",",");}
  }
  function render(){
    if(!summary)return;
    var parts=[];
    var g=game&&game.selectedIndex>=0?game.options[game.selectedIndex]:null;
    if(g&&g.value)parts.push(g.textContent.trim());
    var n=size?Number(size.value):NaN;
    var m=mode?mode.value:"";
    if(m==="solo")parts.push("Solo");
    else if(m==="duo")parts.push("Dupla");
    else if(m==="squad")parts.push(n>0?"Equipe de "+n:"Equipe");
    var cap=capacity?Number(capacity.value):NaN;
    if(cap>0)parts.push(cap+(cap===1?" vaga":" vagas"));
    if(format&&format.value==="mata-mata")parts.push("Mata-mata");
    else{var r=rounds?Number(rounds.value):NaN;if(r>0)parts.push(r+(r===1?" queda":" quedas"));}
    if(fee)parts.push(money(fee.value));
    var w=starts?when(starts.value):"";
    if(w)parts.push(w);
    // Só regrava quando muda: o resumo é aria-live e leitores de tela releriam a cada tecla.
    var txt=parts.join(" · ");
    if(summary.textContent!==txt)summary.textContent=txt;
  }

  form.addEventListener("change",function(e){
    var t=e.target;
    if(t===game){rebuildTypes();applyType();applyFormat();}
    else if(t===mode)applyMode(true);
    else if(t===type){applyType();applyFormat();}
    else if(t===format)applyFormat();
    render();
  });
  form.addEventListener("input",render);
  // "Publicar em todos os jogos (teste)": o jogo e o tipo deixam de valer (o servidor usa o padrão de cada jogo).
  var allGames=q('input[name="todos_jogos"]');
  function applyAll(){
    if(!allGames||!game)return;
    var on=allGames.checked;
    game.required=!on;game.disabled=on;if(type)type.disabled=on;
    var btn=form.querySelector('button[type="submit"]');
    if(btn){if(!btn.getAttribute("data-label"))btn.setAttribute("data-label",btn.textContent);btn.textContent=on?"Publicar em todos os jogos":btn.getAttribute("data-label");}
  }
  if(allGames){allGames.addEventListener("change",applyAll);applyAll();}

  rebuildTypes();applyType();applyFormat();applyMode(false);render();
})();

// Criar campeonato em passos (dono, 12 Dez 2026 — reforma do painel): Básico → Times e formato →
// Cronograma (horário e mapa de cada queda) → Premiação → Revisar e criar. Um passo por vez; "Continuar"
// só avança com os campos do passo válidos. Sem script, todos os passos aparecem juntos e o servidor valida.
(function(){
  "use strict";
  var form=document.querySelector("form[data-camp-new]");
  if(!form)return;
  var parts=[].slice.call(form.querySelectorAll("[data-camp-step]"));
  if(!parts.length)return;
  var NAMES=["O básico","Times e formato","Cronograma","Premiação","Revisar e criar"];
  var MONTHS=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
  var total=5,cur=1;
  var q=function(sel){return form.querySelector(sel);};
  var roundsWrap=q("[data-camp-rounds]"),rounds=roundsWrap?roundsWrap.querySelector("input"):null;
  var starts=q('input[name="starts_at"]'),sched=q("[data-camp-sched]"),review=q("[data-camp-review]");
  var isBracket=function(){return !!(roundsWrap&&roundsWrap.hidden);};
  var nRounds=function(){var n=Number(rounds&&rounds.value)||0;return Math.max(1,Math.min(50,n));};
  form.classList.add("is-steps");

  var nav=document.createElement("ol");nav.className="bh-camp-steps";nav.setAttribute("aria-label","Passos para criar o campeonato");
  NAMES.forEach(function(name,i){var li=document.createElement("li");li.innerHTML='<span aria-hidden="true">'+(i+1)+'</span><b></b>';li.querySelector("b").textContent=name;nav.appendChild(li);});
  form.insertBefore(nav,form.firstElementChild);
  var bar=document.createElement("div");bar.className="bh-camp-stepbar";
  bar.innerHTML='<button type="button" class="bh-btn" data-variant="ghost" data-camp-back>Voltar</button><button type="button" class="bh-btn" data-camp-next>Continuar</button>';
  form.appendChild(bar);
  var back=bar.querySelector("[data-camp-back]"),next=bar.querySelector("[data-camp-next]");

  var pad=function(n){return String(n).padStart(2,"0");};
  function plus(local,min){
    var m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local||"");if(!m)return "";
    var d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]+min));
    return d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate())+"T"+pad(d.getUTCHours())+":"+pad(d.getUTCMinutes());
  }
  function short(local){var m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local||"");return m?(+m[3])+" "+MONTHS[+m[2]-1]+" · "+m[4]+":"+m[5]:"Sem horário";}
  function buildSched(){
    if(!sched)return;
    var n=nRounds(),rows=sched.querySelectorAll("[data-q]");
    for(var i=rows.length;i>n;i--)sched.removeChild(rows[i-1]);
    for(var k=rows.length+1;k<=n;k++){
      var row=document.createElement("div");row.className="bh-adm-sched-row";row.setAttribute("data-q",k);
      row.innerHTML='<b>Queda '+k+'</b><label><span>Horário</span><input class="bh-input" type="datetime-local" name="when_'+k+'"></label><label><span>Mapa</span><input class="bh-input" name="map_'+k+'" maxlength="50" placeholder="Livre"></label>';
      var w=row.querySelector("input[type=datetime-local]");w.value=plus(starts&&starts.value,(k-1)*30);
      sched.appendChild(row);
    }
  }
  function buildReview(){
    if(!review)return;
    var get=function(n){var el=form.elements[n];return el?String(el.value||"").trim():"";};
    var game=form.elements.game,gameName=game&&game.selectedIndex>=0?game.options[game.selectedIndex].textContent:"";
    var lines=[["Nome",get("title")],["Jogo",gameName],["Início",short(get("starts_at"))],
      ["Formato",isBracket()?"Mata-mata":"Por quedas · "+nRounds()+(nRounds()===1?" queda":" quedas")],
      ["Times",get("capacity")+" vagas · "+get("team_size")+" por equipe"],
      ["Inscrição",Number(get("fee"))>0?"R$ "+Number(get("fee")).toFixed(2).replace(".",","):"Grátis"],
      ["Prêmios","1º "+get("first")+" · 2º "+get("second")+" · 3º "+get("third")+" · MVP "+get("mvp")]];
    if(!isBracket()){var qs=[];for(var i=1;i<=nRounds();i++)qs.push("Q"+i+" "+short(get("when_"+i))+(get("map_"+i)?" · "+get("map_"+i):""));lines.push(["Cronograma",qs.join("  |  ")]);}
    review.innerHTML="";
    var dl=document.createElement("dl");
    lines.forEach(function(l){var dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=l[0];dd.textContent=l[1]||"—";dl.appendChild(dt);dl.appendChild(dd);});
    review.appendChild(dl);
  }
  function valid(n){
    var ok=true;
    parts.filter(function(p){return Number(p.getAttribute("data-camp-step"))===n;}).forEach(function(p){
      [].slice.call(p.querySelectorAll("input,select,textarea")).forEach(function(el){if(ok&&!el.disabled&&el.offsetParent!==null&&!el.checkValidity()){el.reportValidity();ok=false;}});
    });
    return ok;
  }
  function show(n){
    if(n===3&&isBracket())n=cur<3?4:2;
    cur=n;
    if(n===3)buildSched();
    if(n===5)buildReview();
    parts.forEach(function(p){p.hidden=Number(p.getAttribute("data-camp-step"))!==n;});
    [].slice.call(nav.children).forEach(function(li,i){li.setAttribute("data-state",i+1<n?"done":i+1===n?"now":"next");if(i+1===n)li.setAttribute("aria-current","step");else li.removeAttribute("aria-current");});
    back.hidden=n===1;next.hidden=n===total;
    var first=parts.filter(function(p){return !p.hidden;})[0];
    if(first&&first.getBoundingClientRect().top<0)nav.scrollIntoView({block:"start"});
  }
  next.addEventListener("click",function(){if(valid(cur))show(cur+1);});
  back.addEventListener("click",function(){show(cur-1);});
  nav.addEventListener("click",function(e){var li=e.target.closest&&e.target.closest("li");if(!li)return;var n=[].indexOf.call(nav.children,li)+1;if(n<cur||valid(cur)&&n===cur+1)show(n);});
  // Enter num campo avança em vez de criar antes da hora.
  form.addEventListener("keydown",function(e){if(e.key==="Enter"&&cur<total&&e.target.tagName==="INPUT"){e.preventDefault();if(valid(cur))show(cur+1);}});
  // O cronograma acompanha a troca do início e do número de quedas.
  if(rounds)rounds.addEventListener("change",function(){if(sched)buildSched();});
  show(1);
})();
