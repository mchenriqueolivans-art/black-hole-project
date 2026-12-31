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

// Criar campeonato em telas (dono, 12 Dez 2026): O básico (jogo, banner, nome, início) → Formato (cartões)
// → Times e regras → Cronograma (a última queda é a Final) → Premiação → Revisar e criar.
// "Continuar" só avança com os campos do passo válidos. Sem script, tudo aparece junto e o servidor valida.
(function(){
  "use strict";
  var form=document.querySelector("form[data-camp-new]");
  if(!form)return;
  var parts=[].slice.call(form.querySelectorAll("[data-camp-step]"));
  if(!parts.length)return;
  var NAMES=["O básico","Formato","Times e regras","Cronograma","Premiação","Revisar e criar"];
  var MONTHS=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
  var total=6,cur=1;
  var q=function(sel){return form.querySelector(sel);};
  var roundsWrap=q("[data-camp-rounds]"),rounds=roundsWrap?roundsWrap.querySelector("input"):null;
  var starts=q('input[name="starts_at"]'),sched=q("[data-camp-sched]"),review=q("[data-camp-review]");
  var game=form.elements.game,catIn=q('input[name="category"]'),fmtIn=q('input[name="format"]');
  var banner=q("[data-camp-banner]"),bannerIn=q('input[name="banner"]');
  var arts={},genres={};
  try{arts=JSON.parse(banner.getAttribute("data-arts")||"{}");genres=JSON.parse(banner.getAttribute("data-genres")||"{}");}catch(e){}
  var chosen=function(){return q('input[name="modalidade"]:checked');};
  var isBracket=function(){return fmtIn&&fmtIn.value==="mata-mata";};
  var isFlash=function(){var c=chosen();return !!c&&c.value==="relampago";};
  var isElim=function(){var c=chosen();return !!c&&c.value==="br-eliminatoria";};
  var isPro=function(){var c=chosen();return !!c&&c.value==="profissional";};
  var advWrap=q("[data-camp-advance]"),proHint=q("[data-camp-pro]");
  var nRounds=function(){if(isFlash())return 1;var n=Number(rounds&&rounds.value)||0;return Math.max(1,Math.min(50,n));};
  form.classList.add("is-steps");

  var nav=document.createElement("ol");nav.className="bh-camp-steps";nav.setAttribute("aria-label","Passos para criar o campeonato");
  NAMES.forEach(function(name,i){var li=document.createElement("li");li.innerHTML='<span aria-hidden="true">'+(i+1)+'</span><b></b>';li.querySelector("b").textContent=name;nav.appendChild(li);});
  form.insertBefore(nav,form.firstElementChild);
  var bar=document.createElement("div");bar.className="bh-camp-stepbar";
  bar.innerHTML='<button type="button" class="bh-btn" data-variant="ghost" data-camp-back>Voltar</button><button type="button" class="bh-btn" data-camp-next>Continuar</button>';
  form.appendChild(bar);
  var back=bar.querySelector("[data-camp-back]"),next=bar.querySelector("[data-camp-next]");

  /* ---- Banner: padrão do jogo ou enviado ---- */
  var img=q("[data-camp-banner-img]"),empty=q("[data-camp-banner-empty]"),up=q("[data-camp-banner-up]"),file=q("[data-camp-banner-file]"),msg=q("[data-camp-banner-msg]");
  var mode=function(){var r=q('input[name="banner_mode"]:checked');return r?r.value:"padrao";};
  function showBanner(src){if(!img||!empty)return;if(src){img.src=src;img.hidden=false;empty.hidden=true;}else{img.hidden=true;empty.hidden=false;}}
  function applyBanner(){
    if(!banner)return;
    var own=mode()==="proprio";up.hidden=!own;
    var c=chosen(),a=game&&arts[game.value]||{};
    if(!own){bannerIn.value="";showBanner(a[c?c.value:"quedas"]||a.quedas||"");}
    else showBanner(bannerIn.value||"");
  }
  if(file)file.addEventListener("change",function(){
    var f=file.files&&file.files[0];if(!f)return;
    if(f.size>8*1024*1024){msg.textContent="Imagem grande demais (máximo 8 MB).";file.value="";return;}
    var fd=new FormData();fd.append("csrf",(form.elements.csrf||{}).value||"");fd.append("banner",f);
    msg.textContent="Enviando…";next.disabled=true;
    fetch("/admin/campeonatos/banner",{method:"POST",body:fd,credentials:"same-origin"}).then(function(r){return r.json();}).then(function(d){
      if(d&&d.ok){bannerIn.value=d.url;showBanner(URL.createObjectURL(f));msg.textContent="Banner enviado.";}
      else{msg.textContent=(d&&d.erro)||"Não deu para enviar.";file.value="";}
    }).catch(function(){msg.textContent="Não deu para enviar. Tente de novo.";file.value="";}).then(function(){next.disabled=false;});
  });

  /* ---- Formato: cartões por estilo do jogo ---- */
  function applyFormat(){
    var g=game&&genres[game.value]||"br";
    var cards=[].slice.call(form.querySelectorAll(".bh-cf-card"));
    cards.forEach(function(c){c.hidden=c.getAttribute("data-genre")!==g;});
    var c=chosen();
    if(!c||c.closest(".bh-cf-card").hidden){
      var first=cards.filter(function(x){return !x.hidden&&!x.querySelector("input").disabled;})[0];
      if(first){first.querySelector("input").checked=true;c=chosen();}
    }
    if(c){catIn.value=c.getAttribute("data-category")||"";fmtIn.value=c.getAttribute("data-format")||"quedas";}
    if(roundsWrap){
      var hide=isBracket()||isFlash();
      if(hide&&rounds&&!rounds.checkValidity())rounds.value="1";
      roundsWrap.hidden=hide;
      if(isElim()&&rounds&&Number(rounds.value)<2)rounds.value="3";
      rounds.min=isElim()?"2":"1";
    }
    if(advWrap)advWrap.hidden=!isElim();
    if(proHint)proHint.hidden=!isPro();
  }

  var pad=function(n){return String(n).padStart(2,"0");};
  function plus(local,min){
    var m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local||"");if(!m)return "";
    var d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]+min));
    return d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate())+"T"+pad(d.getUTCHours())+":"+pad(d.getUTCMinutes());
  }
  function short(local){var m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local||"");return m?(+m[3])+" "+MONTHS[+m[2]-1]+" · "+m[4]+":"+m[5]:"Sem horário";}
  var label=function(k,n){if(isPro())return "Queda "+k;return n>1&&k===n?"Final":n===1?"Queda única":"Queda "+k;};
  function buildSched(){
    if(!sched)return;
    var n=nRounds(),rows=sched.querySelectorAll("[data-q]");
    for(var i=rows.length;i>n;i--)sched.removeChild(rows[i-1]);
    for(var k=rows.length+1;k<=n;k++){
      var row=document.createElement("div");row.className="bh-adm-sched-row";row.setAttribute("data-q",k);
      row.innerHTML='<b></b><label><span>Horário</span><input class="bh-input" type="datetime-local" name="when_'+k+'"></label><label><span>Mapa</span><input class="bh-input" name="map_'+k+'" maxlength="50" placeholder="Livre"></label>';
      var w=row.querySelector("input[type=datetime-local]");w.value=plus(starts&&starts.value,(k-1)*30);
      sched.appendChild(row);
    }
    [].slice.call(sched.querySelectorAll("[data-q]")).forEach(function(r){
      var k=Number(r.getAttribute("data-q"));r.querySelector("b").textContent=label(k,n);r.classList.toggle("is-final",!isPro()&&n>1&&k===n);
    });
  }
  function buildReview(){
    if(!review)return;
    var get=function(n){var el=form.elements[n];return el&&el.value!=null?String(el.value).trim():"";};
    var gameName=game&&game.selectedIndex>=0?game.options[game.selectedIndex].textContent:"";
    var c=chosen(),fname=c?c.closest(".bh-cf-card").querySelector("b").textContent:"";
    var lines=[["Nome",get("title")],["Jogo",gameName],["Início",short(get("starts_at"))],
      ["Banner",bannerIn&&bannerIn.value?"Enviado":"Padrão do site"],
      ["Formato",fname+(isBracket()||isFlash()?"":" · "+nRounds()+(nRounds()===1?" queda":" quedas"))],
      ["Fases",isElim()?(get("advance")?"Passam "+get("advance").split(/[\s,;]+/).filter(Boolean).join(", ")+" até a Final":"Passa a metade a cada queda até a Final"):isPro()?"Quedas por pontos · top 4 na chave (1º x 4º, 2º x 3º) · final":""],
      ["Times",get("capacity")+" vagas · "+get("team_size")+" por equipe"],
      ["Inscrição",Number(get("fee"))>0?"R$ "+Number(get("fee")).toFixed(2).replace(".",","):"Grátis"],
      ["Prêmios","1º "+get("first")+" · 2º "+get("second")+" · 3º "+get("third")+" · MVP "+get("mvp")]];
    if(!isBracket()){var qs=[];for(var i=1;i<=nRounds();i++)qs.push(label(i,nRounds())+" "+short(get("when_"+i))+(get("map_"+i)?" · "+get("map_"+i):""));lines.push(["Cronograma",qs.join("  |  ")]);}
    review.innerHTML="";
    var dl=document.createElement("dl");
    lines.filter(function(l){return l[0]!=="Fases"||l[1];}).forEach(function(l){var dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=l[0];dd.textContent=l[1]||"—";dl.appendChild(dt);dl.appendChild(dd);});
    review.appendChild(dl);
  }
  function valid(n){
    var ok=true;
    if(n===1&&banner&&mode()==="proprio"&&!bannerIn.value){msg.textContent="Envie a imagem ou escolha o banner padrão.";file.focus();return false;}
    parts.filter(function(p){return Number(p.getAttribute("data-camp-step"))===n;}).forEach(function(p){
      [].slice.call(p.querySelectorAll("input,select,textarea")).forEach(function(el){if(ok&&!el.disabled&&el.type!=="file"&&el.offsetParent!==null&&!el.checkValidity()){el.reportValidity();ok=false;}});
    });
    return ok;
  }
  function show(n){
    if(n===4&&isBracket())n=cur<4?5:3;
    cur=n;
    if(n===2)applyFormat();
    if(n===4)buildSched();
    if(n===6)buildReview();
    parts.forEach(function(p){p.hidden=Number(p.getAttribute("data-camp-step"))!==n;});
    [].slice.call(nav.children).forEach(function(li,i){li.setAttribute("data-state",i+1<n?"done":i+1===n?"now":"next");if(i+1===n)li.setAttribute("aria-current","step");else li.removeAttribute("aria-current");});
    back.hidden=n===1;next.hidden=n===total;
    var first=parts.filter(function(p){return !p.hidden;})[0];
    if(first&&first.getBoundingClientRect().top<0)nav.scrollIntoView({block:"start"});
  }
  next.addEventListener("click",function(){if(valid(cur))show(cur+1);});
  back.addEventListener("click",function(){show(cur-1);});
  nav.addEventListener("click",function(e){var li=e.target.closest&&e.target.closest("li");if(!li)return;var n=[].indexOf.call(nav.children,li)+1;if(n<cur||valid(cur)&&n===cur+1)show(n);});
  form.addEventListener("keydown",function(e){if(e.key==="Enter"&&cur<total&&e.target.tagName==="INPUT"){e.preventDefault();if(valid(cur))show(cur+1);}});
  form.addEventListener("change",function(e){
    var t=e.target;
    if(t===game){applyFormat();applyBanner();}
    else if(t.name==="modalidade"){applyFormat();applyBanner();}
    else if(t.name==="banner_mode")applyBanner();
    else if(t===rounds&&sched)buildSched();
  });
  applyFormat();applyBanner();show(1);
})();

// Aviso de prejuízo ao vivo (dono, 22 Dez 2026): "se o prêmio passar do que as inscrições pagam, aparece 'este
// campeonato pode dar prejuízo de R$ X'". Soma os prêmios em reais pela mesma regra do pagamento pela carteira
// (o primeiro valor do texto: "R$ 1.000,50", "100"; "A definir" não conta) e compara com inscrição × vagas.
(function(){
  "use strict";
  var form=document.querySelector("form[data-camp-form]");
  if(!form)return;
  var boxes=[].slice.call(form.querySelectorAll("[data-camp-loss]"));
  if(!boxes.length)return;
  var el=function(n){return form.elements[n]||null;};
  function cents(text){
    var s=String(text||"").trim();
    if(!s||s==="-"||/^a definir$/i.test(s))return 0;
    var m=/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/.exec(s);
    if(!m)return 0;
    return Number(m[1].replace(/\./g,""))*100+Number(((m[2]||"0")+"0").slice(0,2));
  }
  function money(c){
    var v=(Number(c)||0)/100;
    try{return v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});}catch(e){return "R$ "+v.toFixed(2).replace(".",",");}
  }
  function feeCents(){
    var f=el("fee");if(!f)return 0;
    var n=Number(String(f.value||"0").replace(",","."));
    return isFinite(n)&&n>0?Math.round(n*100):0;
  }
  function render(){
    var premio=["first","second","third","mvp"].reduce(function(s,n){var i=el(n);return s+(i?cents(i.value):0);},0);
    var fee=feeCents(),cap=el("capacity")?Math.max(0,Math.floor(Number(el("capacity").value)||0)):0,max=fee*cap;
    boxes.forEach(function(b){
      var entrou=Number(b.getAttribute("data-entrou"))||0,txt="",warn=false;
      if(premio>0&&premio>max){
        warn=true;
        txt=fee>0
          ?"Este campeonato pode dar prejuízo de "+money(premio-max)+": os prêmios somam "+money(premio)+" e, com as "+cap+" vagas pagas, as inscrições dão "+money(max)+"."
          :"Este campeonato pode dar prejuízo de "+money(premio)+": a inscrição é grátis e os prêmios em dinheiro somam "+money(premio)+".";
      }else if(premio>0&&fee>0){
        var min=Math.ceil(premio/fee);
        txt="Prêmios "+money(premio)+" · com as "+cap+" vagas pagas entram "+money(max)+"."+(min>1?" Precisa de pelo menos "+min+" inscrições pagas para não dar prejuízo.":"");
        if(entrou>0)txt+=" Até agora entraram "+money(entrou)+".";
      }
      b.hidden=!txt;
      b.classList.toggle("bh-adm-note--info",!!txt&&!warn);
      // Só regrava quando muda (role=status: leitores de tela releriam a cada tecla).
      var out=(warn?"⚠ ":"")+txt;
      if(b.textContent!==out)b.textContent=out;
    });
  }
  form.addEventListener("input",render);
  form.addEventListener("change",render);
  render();
})();
