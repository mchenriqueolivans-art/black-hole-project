"use strict";
// Quedas e placar (dono, 2026-12-03): prévia dos pontos de cada time enquanto o ADM digita,
// soma dos kills dos jogadores no campo "Abates" e aviso de colocação repetida.
// P3: colocação repetida nunca vai para o servidor (avisa com os nomes e leva ao campo),
// Enter passa para o próximo campo, contador do que falta e destaque do cartão incompleto.
(function(){
  var form=document.querySelector(".bh-q-form[data-score-form]");
  if(!form)return;
  var rules={};try{rules=JSON.parse(form.getAttribute("data-rules")||"{}");}catch(e){}
  var killPts=Number(form.getAttribute("data-kill-points")||0);
  var warn=form.querySelector("[data-q-warn]");
  var left=form.querySelector("[data-q-left]");
  var num=function(el){var v=el&&el.value!==""?Number(el.value):NaN;return isFinite(v)?v:NaN;};
  var teamName=function(input){var card=input.closest("[data-q-team]");var b=card&&card.querySelector(".bh-q-name b");return b?b.textContent.trim():"um time";};
  var joinNames=function(list){return list.length<2?list.join(""):list.slice(0,-1).join(", ")+" e "+list[list.length-1];};
  /** Frase da primeira colocação repetida ("3º lugar está repetido em A e B..."), ou "" se não houver. */
  function dupMessage(){
    var first=form.querySelector("[data-q-place].is-dup");
    if(!first)return "";
    var v=num(first),names=[];
    form.querySelectorAll("[data-q-place]").forEach(function(i){if(num(i)===v)names.push(teamName(i));});
    return v+"º lugar está repetido em "+joinNames(names)+". Cada colocação só pode aparecer uma vez. Ajuste antes de salvar.";
  }
  function refresh(){
    var seen={},dup=false,filled=0,total=0;
    var max=0;
    form.querySelectorAll("[data-q-team]").forEach(function(card){
      total++;
      var place=card.querySelector("[data-q-place]"),kills=card.querySelector("[data-q-kills]"),out=card.querySelector("[data-q-pts]");
      if(place&&Number(place.max)>max)max=Number(place.max);
      var pks=card.querySelectorAll("[data-q-pk]"),sum=0,any=false;
      pks.forEach(function(i){var v=num(i);if(!isNaN(v)){sum+=v;any=true;}});
      if(pks.length&&kills)kills.placeholder=any?String(sum):"soma";
      var k=num(kills);if(isNaN(k))k=any?sum:0;
      var p=num(place);
      if(!isNaN(p)){filled++;if(seen[p])dup=true;seen[p]=true;}
      var pts=(isNaN(p)?0:(rules[p]||0))+k*killPts;
      if(out&&out.textContent!==String(pts)){out.textContent=String(pts);out.classList.remove("is-bump");void out.offsetWidth;out.classList.add("is-bump");}
      card.classList.toggle("is-filled",!isNaN(p));
      // O destaque de "faltou preencher" sai quando o cartão fica completo.
      if(card.classList.contains("is-missing")){
        var ok=true;card.querySelectorAll("input").forEach(function(i){if(!i.validity.valid)ok=false;});
        if(ok)card.classList.remove("is-missing");
      }
    });
    form.querySelectorAll("[data-q-place]").forEach(function(i){var v=num(i);var n=0;form.querySelectorAll("[data-q-place]").forEach(function(j){if(num(j)===v)n++;});i.classList.toggle("is-dup",!isNaN(v)&&n>1);});
    if(warn){
      var msg=dup?dupMessage():"";
      if(msg&&warn.textContent!==msg)warn.textContent=msg;
      warn.hidden=!msg;
    }
    if(left){
      if(!max)max=total;
      var free=[];for(var n=1;n<=max;n++)if(!seen[n])free.push(n);
      var text=filled>=total&&!free.length?(total===1?"O time está com colocação ✓":"Todos os "+total+" times com colocação ✓")
        :"Preenchidos "+filled+" de "+total+(free.length?(free.length===1?" · falta a colocação ":" · faltam as colocações ")+free.slice(0,6).join(", ")+(free.length>6?"…":""):"");
      if(left.textContent!==text)left.textContent=text;
    }
  }
  form.addEventListener("input",refresh);

  // Colocação repetida: o servidor recusa, então nem envia. Mostra quem está repetido e leva ao campo.
  form.addEventListener("submit",function(ev){
    refresh();
    var first=form.querySelector("[data-q-place].is-dup");
    if(!first)return;
    ev.preventDefault();
    var msg=dupMessage();
    if(window.BHUI&&window.BHUI.toast)window.BHUI.toast(msg,{tone:"error"});else window.alert(msg);
    try{first.scrollIntoView({block:"center"});}catch(e){first.scrollIntoView();}
    first.focus({preventScroll:true});
    if(first.select)first.select();
  });

  // Campo obrigatório vazio: marca o cartão e centraliza o primeiro (a barra de salvar fica por cima do fim da tela).
  var scrolled=false;
  form.addEventListener("invalid",function(ev){
    var card=ev.target&&ev.target.closest&&ev.target.closest("[data-q-team]");
    if(card)card.classList.add("is-missing");
    if(!scrolled){
      scrolled=true;
      setTimeout(function(){scrolled=false;},0);
      try{ev.target.scrollIntoView({block:"center"});}catch(e){}
    }
  },true);

  // Enter passa para o próximo campo (nunca envia); no último, vai para o botão Salvar.
  var FIELDS="[data-q-place],[data-q-kills],[data-q-pk]";
  form.addEventListener("keydown",function(ev){
    if(ev.key!=="Enter"||ev.shiftKey||ev.ctrlKey||ev.altKey||ev.metaKey||ev.isComposing)return;
    var target=ev.target;
    if(!target||!target.matches||!target.matches(FIELDS))return;
    ev.preventDefault();
    var list=[].slice.call(form.querySelectorAll(FIELDS));
    var next=list[list.indexOf(target)+1];
    if(next){next.focus();if(next.select)next.select();}
    else{var btn=form.querySelector('button[type="submit"],input[type="submit"]');if(btn)btn.focus();}
  });

  // Roda do mouse em cima de um campo numérico focado mudaria o número sem querer (e a primeira
  // colocação já começa focada): solta o foco e a roda só rola a página.
  form.addEventListener("wheel",function(ev){
    var target=ev.target;
    if(target&&target.matches&&target.matches(FIELDS)&&document.activeElement===target)target.blur();
  },{passive:true});

  refresh();
  // Com mouse (computador) e sem âncora na URL, já começa na primeira colocação vazia.
  if(window.matchMedia&&window.matchMedia("(pointer:fine)").matches&&!location.hash){
    var empty=[].filter.call(form.querySelectorAll("[data-q-place]"),function(i){return i.value==="";})[0];
    if(empty)empty.focus({preventScroll:true});
  }
})();

// Cronograma (P4): "Preencher os horários seguintes" pega o primeiro horário preenchido e põe nas
// quedas seguintes vazias o intervalo escolhido. Só preenche; quem salva é o botão do formulário.
(function(){
  var form=document.querySelector("form.bh-cron");
  if(!form)return;
  var pad=function(n){return (n<10?"0":"")+n;};
  var say=function(msg,tone){if(window.BHUI&&window.BHUI.toast)window.BHUI.toast(msg,tone?{tone:tone}:undefined);};
  form.addEventListener("click",function(ev){
    var btn=ev.target&&ev.target.closest&&ev.target.closest("[data-cron-fill]");
    if(!btn)return;
    ev.preventDefault();
    var inputs=[].slice.call(form.querySelectorAll("[data-cron-row] [data-cron-when]"));
    var start=-1;
    for(var i=0;i<inputs.length;i++){if(inputs[i].value){start=i;break;}}
    if(start<0){say("Coloque o horário da primeira queda e clique de novo.","error");if(inputs[0])inputs[0].focus();return;}
    var m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(inputs[start].value);
    if(!m){say("Horário inválido na primeira queda.","error");return;}
    var gapInput=form.querySelector("[data-cron-gap]");
    var gap=Number(gapInput&&gapInput.value);if(!isFinite(gap)||gap<1)gap=20;
    // Intervalo de no máximo 1 semana (10080 min): número gigante daria data inválida.
    if(gap>10080){say("Intervalo muito grande: use até 10080 minutos (1 semana).","error");if(gapInput)gapInput.focus();return;}
    // Conta em UTC só para somar minutos: a data montada à mão volta igual ao que foi digitado.
    var baseMs=Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]),Number(m[4]),Number(m[5]));
    var filled=0;
    for(var j=start+1;j<inputs.length;j++){
      if(inputs[j].value)continue;
      var d=new Date(baseMs+(j-start)*gap*60000);
      if(!isFinite(d.getTime())||d.getUTCFullYear()>9999)break;
      inputs[j].value=d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate())+"T"+pad(d.getUTCHours())+":"+pad(d.getUTCMinutes());
      filled++;
    }
    say(filled?(filled===1?"1 horário preenchido. Confira e salve.":filled+" horários preenchidos. Confira e salve."):"Nenhuma queda seguinte está vazia.");
  });
  // Enter no "Intervalo (min)" preenche os horários (como o botão) em vez de salvar o cronograma.
  form.addEventListener("keydown",function(ev){
    if(ev.key!=="Enter"||ev.isComposing)return;
    var target=ev.target;
    if(!target||!target.matches||!target.matches("[data-cron-gap]"))return;
    ev.preventDefault();
    var fill=form.querySelector("[data-cron-fill]");
    if(fill)fill.click();
  });
})();

// Regras (P4): modelos prontos preenchem o formulário e os chips "1º · 12 pts" acompanham o que é digitado.
(function(){
  var area=document.querySelector('textarea[name="placements"]');
  var preview=document.querySelector("[data-places-preview]");
  if(!area)return;
  var form=area.form;
  var LINE=/^(\d{1,3})\s*[:=]\s*(\d{1,4})$/;
  function render(){
    if(!preview)return;
    var lines=area.value.split(/[\r\n;,]+/).map(function(x){return x.trim();}).filter(Boolean);
    var items=lines.map(function(line){
      var li=document.createElement("li");
      var m=LINE.exec(line);
      if(m){var pts=Number(m[2]);li.textContent=Number(m[1])+"º · "+pts+(pts===1?" pt":" pts");}
      else{li.className="is-bad";li.textContent="Linha inválida: "+line.slice(0,30);}
      return li;
    });
    preview.replaceChildren.apply(preview,items);
  }
  area.addEventListener("input",render);
  if(form)form.addEventListener("click",function(ev){
    var btn=ev.target&&ev.target.closest&&ev.target.closest("[data-score-preset]");
    if(!btn||btn.disabled)return;
    ev.preventDefault();
    area.value=String(btn.getAttribute("data-placements")||"").split(",").join("\n");
    var kills=form.querySelector('[name="kill_points"]'),deaths=form.querySelector('[name="death_penalty"]');
    if(kills)kills.value=btn.getAttribute("data-kills")||"0";
    if(deaths)deaths.value=btn.getAttribute("data-deaths")||"0";
    render();
    if(window.BHUI&&window.BHUI.toast)window.BHUI.toast("Modelo aplicado. Clique em \"Atualizar regras e recalcular\" para salvar.");
  });
})();
