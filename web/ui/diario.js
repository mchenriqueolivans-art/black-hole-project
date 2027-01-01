/* Diário (dono, 30 Dez 2026): relógios, marcar horários, copiar e a tela que muda sozinha. */
(function(){
  "use strict";
  var el=document.querySelector("[data-di]");if(!el)return;
  var todos=function(s){return Array.prototype.slice.call(el.querySelectorAll(s));};
  // Avisos e escolhas do endereço: o aviso não volta quando a página atualiza.
  try{var u=new URL(location.href);if(u.searchParams.has("ok")||u.searchParams.has("erro")||u.searchParams.has("puxar")){u.searchParams.delete("puxar");u.searchParams.delete("ok");u.searchParams.delete("erro");history.replaceState(null,"",u.pathname+u.search);}}catch(e){}
  todos("[data-di-aviso]").forEach(function(a){setTimeout(function(){a.remove();},a.classList.contains("err")?8000:4000);});
  // A entrada animada só aparece quando a tela muda, não a cada clique.
  try{var chave=el.className;if(sessionStorage.getItem("di-tela")!==chave)el.classList.add("nova");sessionStorage.setItem("di-tela",chave);}catch(e){}

  var dif=Number(el.getAttribute("data-di-agora"))-Date.now(),d2=function(n){return(n<10?"0":"")+n;};
  var conta=function(ms){var s=Math.max(0,Math.floor(ms/1000)),hr=Math.floor(s/3600);if(hr>=48)return Math.floor(hr/24)+"d "+hr%24+"h";return(hr?hr+":":"")+d2(Math.floor(s/60)%60)+":"+d2(s%60);};
  var bate=function(){var n=Date.now()+dif;
    todos("[data-di-ate]").forEach(function(e){e.textContent=conta(Number(e.getAttribute("data-di-ate"))-n);});
    todos("[data-di-desde]").forEach(function(e){e.textContent=conta(n-Number(e.getAttribute("data-di-desde")));});};
  bate();setInterval(bate,1000);

  todos("[data-di-copia]").forEach(function(b){b.addEventListener("click",function(){
    var alvo=b.querySelector("u")||b;
    navigator.clipboard.writeText(b.getAttribute("data-di-copia")).then(function(){alvo.textContent="Copiado";},function(){alvo.textContent="Não copiou";});
    setTimeout(function(){alvo.textContent="Copiar";},2000);});});
  todos("[data-di-confirma]").forEach(function(f){f.addEventListener("submit",function(e){if(!confirm(f.getAttribute("data-di-confirma")))e.preventDefault();});});

  // Tela de espera: nome do time e a lista da guilda.
  var nome=el.querySelector("#di-nome");
  if(nome){nome.addEventListener("invalid",function(e){e.preventDefault();nome.focus();var t=el.querySelector(".conf span");if(t)t.textContent=nome.value?"O nome precisa ter pelo menos 2 letras":"Primeiro escreva o nome do time lá em cima";});
    var era=nome.value,salva=nome.form.querySelector(".salva");nome.addEventListener("input",function(){nome.size=Math.max(4,nome.value.length||12);if(era)salva.hidden=nome.value.trim()===era;});}
  var dlg=el.querySelector("[data-di-dlg]");
  if(dlg){todos("[data-di-abre]").forEach(function(b){b.addEventListener("click",function(){dlg.showModal();});});
    dlg.addEventListener("click",function(e){if(e.target===dlg)dlg.close();});if(dlg.hasAttribute("data-di-ja"))dlg.showModal();
    var bu=dlg.querySelector("[data-di-busca]");if(bu)bu.addEventListener("input",function(){var t=bu.value.trim().toLowerCase();dlg.querySelectorAll("li").forEach(function(l){l.hidden=l.getAttribute("data-n").indexOf(t)<0;});});}

  var caixas=todos('input[type=checkbox][name="id"]:not(:disabled)'),go=el.querySelector("[data-di-go]"),tudo=el.querySelector("[data-di-todos]");
  var marcadas=function(){return caixas.filter(function(x){return x.checked;}).length;};
  if(go&&caixas.length){
    var sub=go.querySelector("span"),texto=sub.textContent;
    var pinta=function(){var n=marcadas();go.disabled=!n;sub.textContent=n?n+(n===1?" partida, grátis":" partidas, grátis"):texto;if(tudo)tudo.textContent=n===caixas.length?"Desmarcar todos":"Marcar todos";};
    caixas.forEach(function(x){x.addEventListener("change",pinta);});
    if(tudo)tudo.addEventListener("click",function(){var v=marcadas()!==caixas.length;caixas.forEach(function(x){x.checked=v;});pinta();});
    pinta();
  }
  // Fim da partida: a próxima sala abre sozinha (conta só com a tela à vista).
  todos("[data-di-auto]").forEach(function(f){var s=Number(f.getAttribute("data-di-auto")),t=f.querySelector(".go span"),d=t.textContent;
    var i=setInterval(function(){if(document.hidden||el.dataset.foi)return;s--;t.textContent=d+". Abrindo em "+Math.max(0,s)+"s";if(s<=0){clearInterval(i);f.requestSubmit();}},1000);});
  // Um clique só por envio.
  document.addEventListener("submit",function(e){if(e.defaultPrevented)return;if(el.dataset.foi){e.preventDefault();return;}el.dataset.foi="1";setTimeout(function(){delete el.dataset.foi;},6000);});

  // Mudou algo: recarrega. A sala abriu ou saiu o resultado: vai para a tela do momento, onde quer que a pessoa esteja no Diário.
  var sozinha=function(){document.cookie="bh_auto=1;path=/;max-age=2;samesite=lax";}; // recarga automática não conta como uso do painel
  var v=el.getAttribute("data-di-v"),tela=el.getAttribute("data-di-tela"),base=location.pathname;
  setInterval(function(){
    if(document.hidden||el.dataset.foi)return;
    fetch(el.getAttribute("data-di-estado"),{credentials:"same-origin",cache:"no-store"}).then(function(r){if(r.status===403&&!sujo){sozinha();location.reload();}return r.ok?r.json():null;}).then(function(j){
      if(!j||j.v===v||el.dataset.foi)return;
      if(j.tela&&j.tela!==tela){sozinha();location.replace(base);return;}
      if(el.querySelector("[data-di-auto]"))return; // resultado: a contagem não recomeça
      if(sujo||el.dataset.abertura)return;var a=document.activeElement;
      if(marcadas()||(a&&/^(INPUT|TEXTAREA)$/.test(a.tagName)&&a.type!=="checkbox"&&a.value!==a.defaultValue)||(dlg&&dlg.open))return; // não perde o que a pessoa está fazendo
      sozinha();location.reload();
    }).catch(function(){});
  },5000);

  // Painel do mediador: soma dos dias marcados, pódio sem time repetido e a confirmação com os nomes.
  var sujo=false;if(el.hasAttribute("data-di-med"))el.addEventListener("input",function(){sujo=true;});
  var cal=el.querySelector("[data-di-dias]");
  if(cal){var ds=Array.prototype.slice.call(cal.querySelectorAll("input[name=dia]")),sv=cal.querySelector(".go"),st=sv.querySelector("span"),poe=function(k,t){cal.querySelector("[data-soma="+k+"]").textContent=t;};
    cal.addEventListener("change",function(){var n=ds.filter(function(x){return x.checked;}).length,mudou=ds.some(function(x){return x.checked!==x.defaultChecked;});
      poe("dias",n);poe("partidas",n*6);poe("premio","R$ "+n*Number(cal.getAttribute("data-di-dias")));sv.disabled=!mudou;st.textContent=!mudou?"Mude a marcação para salvar":n?"Abre as inscrições na hora":"O Diário fica fechado";});
    cal.addEventListener("submit",function(e){var p=ds.filter(function(x){return x.defaultChecked&&!x.checked&&Number(x.getAttribute("data-n"));});
      if(p.length&&!confirm("Tem time inscrito em dia que você desmarcou. As inscrições desse dia serão apagadas. Continuar?"))e.preventDefault();});}
  var pod=el.querySelector("[data-di-podio]");
  if(pod){var la=pod.querySelector(".go"),lt=la.querySelector("span"),quem=function(k){var r=pod.querySelector("input[name="+k+"]:checked");return r?r.closest("li").getAttribute("data-nome"):"";};
    pod.addEventListener("click",function(e){var r=e.target;if(r.type!=="radio")return;if(r.dataset.on==="1"){r.checked=false;}
      if(r.checked)r.closest("li").querySelectorAll("input").forEach(function(x){if(x!==r)x.checked=false;});
      pod.querySelectorAll("input[type=radio]").forEach(function(x){x.dataset.on=x.checked?"1":"";});
      pod.querySelectorAll("li").forEach(function(li){var s=li.querySelector("input:checked"),p=li.querySelector("[data-pts]");p.textContent=!s?p.getAttribute("data-pts-de"):s.name==="campeao"?p.getAttribute("data-pts-de").replace("-","+"):"0";p.dataset.on=!s?"":s.name==="campeao"?"1":"0";});
      var a=quem("campeao"),b=quem("segundo"),c3=quem("terceiro");la.disabled=!a||(c3&&!b);lt.textContent=!a?"Escolha o campeão":c3&&!b?"Falta o 2º lugar":a+" ganha "+pod.getAttribute("data-di-podio");});
    pod.addEventListener("submit",function(e){var b=quem("segundo"),c3=quem("terceiro"),n=pod.querySelectorAll("li").length;
      if(!confirm("Campeão: "+quem("campeao")+", "+pod.getAttribute("data-di-podio")+" na carteira.\n"+(b?"2º lugar: "+b+"\n":"")+(c3?"3º lugar: "+c3+"\n":"")+(n>1&&!b||n>2&&!c3?"Você não marcou "+(b?"o 3º":"o 2º e o 3º")+": esses times vão perder pontos.\n":"")+"\nLançar?"))e.preventDefault();});}

  // Vitória: o prêmio sobe até o valor.
  todos("[data-di-soma]").forEach(function(e){if(!el.classList.contains("nova"))return;var ate=Number(e.getAttribute("data-di-soma")),fim=e.textContent,t0=performance.now()+1100;
    var sobe=function(t){var k=Math.min(1,Math.max(0,(t-t0)/900));if(k>=1){e.textContent=fim;return;}e.textContent="R$ "+Math.floor(ate*(1-Math.pow(1-k,3)));requestAnimationFrame(sobe);};requestAnimationFrame(sobe);});

  // Confete dourado na vitória e no resultado final. Brasas leves no fundo; na partida iniciada, faíscas quadradas douradas. Fora de foco (a pessoa foi para o jogo) tudo para, para não pesar.
  var c=el.querySelector("[data-di-brasas]"),x=c.getContext("2d"),B=[],lobby=el.classList.contains("di-lobby"),ouro=el.classList.contains("di-ouro"),vivo=lobby||ouro,cai=ouro||el.classList.contains("di-derrota");
  // O filme da entrada: só em tela de computador; sem som; se não carregar, a foto continua lá.
  var filme=el.querySelector("[data-di-filme]");
  if(filme&&matchMedia("(min-width:821px)").matches){
    var roda=function(){if(el.dataset.abertura)return;var p=filme.play();if(p&&p.catch)p.catch(function(){});};
    filme.muted=true;filme.addEventListener("playing",function(){filme.classList.add("anda");},{once:true});
    filme.src=filme.getAttribute("data-di-filme");roda();
    addEventListener("blur",function(){filme.pause();});addEventListener("focus",roda);el.addEventListener("di-abertura-fim",roda);
  }
  if(el.classList.contains("di-modos")){addEventListener("blur",function(){el.classList.add("para");});addEventListener("focus",function(){el.classList.remove("para");});}
  var calmo=matchMedia("(prefers-reduced-motion:reduce)").matches;if(calmo&&!vivo)return;
  var OURO=["#ffe27a","#facc15","#d99a06","#fff6d0"];
  var tam=function(){c.width=c.clientWidth;c.height=c.clientHeight;};addEventListener("resize",tam);tam();
  for(var i=0;i<(ouro?70:lobby?46:34);i++)B.push({x:Math.random(),y:Math.random(),r:lobby?1.5+Math.pow(Math.random(),3)*8:.8+Math.random()*1.9,v:(lobby?.0008:.0004)+Math.random()*(lobby?.0018:.0009),f:Math.random()*6});
  var anda=true,q=function(t){if(!anda)return;x.clearRect(0,0,c.width,c.height);x.fillStyle="#ffc53d";B.forEach(function(b){b.y+=(cai?1:-1)*(calmo?b.v*.5:b.v);if(b.y<-.02||b.y>1.02){b.y=cai?-.02:1.02;b.x=Math.random();}
    var px=(b.x+Math.sin(t/2600+b.f)*.008)*c.width,py=b.y*c.height;
    if(ouro){var g=t/(calmo?1500:500)+b.f*3,l=4+b.r*2.4;x.globalAlpha=.85;x.fillStyle=OURO[Math.floor(b.f*10)%OURO.length];x.save();x.translate(px,py);x.rotate(b.f+t/(calmo?6000:2200));x.scale(1,Math.cos(g));x.fillRect(-l/2,-l/4,l,l/2);x.restore();return;}
    x.globalAlpha=.25+(lobby?.5:.35)*Math.pow(Math.sin(t/(calmo?2400:700)+b.f),2);if(lobby){x.fillRect(px,py,b.r,b.r);return;}x.beginPath();x.arc(px,py,b.r,0,7);x.fill();});requestAnimationFrame(q);};
  requestAnimationFrame(q);
  if(vivo){var liga=function(v){el.classList.toggle("para",!v);if(v&&!anda){anda=true;requestAnimationFrame(q);}else if(!v)anda=false;};
    addEventListener("blur",function(){liga(false);});addEventListener("focus",function(){liga(true);});}
})();
