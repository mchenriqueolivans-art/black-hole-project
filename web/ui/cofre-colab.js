/*
 * Hidra AC — cofre colaborativo (/hidra/cofre). Manda os arquivos um por vez (corpo cru, sem formulário multipart)
 * e mostra o veredito de cada um. Também o botão "Copiar" da chave da API.
 */
(function(){
  "use strict";
  var LABEL={cheat_confirmado:"Hacker confirmado",cheat:"Cheat",driver_malicioso:"Driver malicioso",driver_vulneravel:"Driver vulnerável",
    suspeito:"Suspeito",em_analise:"Em análise",sem_deteccao:"Sem detecção",desconhecido:"Desconhecido"};
  var MAX=25*1024*1024;
  var form=document.getElementById("bh-colab-send");
  var input=document.getElementById("bh-colab-file");
  var note=document.getElementById("bh-colab-nota");
  var out=document.getElementById("bh-colab-progress");
  var meta=document.querySelector('meta[name="bh-csrf"]');
  var drop=form&&form.querySelector(".bh-colab-drop");
  var faltaBox=document.getElementById("bh-colab-falta");
  var faltaList=document.getElementById("bh-colab-falta-list");
  var busy=false,sent=0,names={},missing=[];

  function key(name){return String(name||"").normalize("NFC").trim().toLowerCase();}
  // Painel no meio da tela com o .dll que ficou para trás (o que veio no mesmo envio não conta).
  function showMissing(){
    var seen={},list=missing.filter(function(m){var k=key(m.falta);if(names[k]||seen[k])return false;seen[k]=true;return true;});
    if(!list.length||!faltaBox||!faltaBox.showModal)return list;
    faltaList.textContent="";
    list.forEach(function(m){
      var li=document.createElement("li"),b=document.createElement("b"),s=document.createElement("small");
      b.textContent=m.falta;s.textContent="usado por "+m.exe;
      li.appendChild(b);li.appendChild(s);faltaList.appendChild(li);
    });
    if(!faltaBox.open)faltaBox.showModal();
    return list;
  }

  function line(name,text,cls){
    var li=document.createElement("li");
    var b=document.createElement("b");b.textContent=name;
    var s=document.createElement("small");s.textContent=text;
    li.appendChild(b);li.appendChild(s);if(cls)li.className=cls;
    out.appendChild(li);return s;
  }
  function send(file){
    var status=line(file.name,"Enviando…","is-wait");
    if(file.size>MAX){status.textContent="Maior que 25 MB: não dá para mandar.";status.parentNode.className="is-bad";return Promise.resolve();}
    if(!file.size){status.textContent="Arquivo vazio.";status.parentNode.className="is-bad";return Promise.resolve();}
    return fetch("/hidra/cofre/enviar",{method:"POST",credentials:"same-origin",body:file,headers:{
      "Content-Type":"application/octet-stream","X-CSRF-Token":meta?meta.content:"",
      "X-Nome":encodeURIComponent(file.name).slice(0,600),"X-Nota":encodeURIComponent(note?note.value:"").slice(0,1200)}})
      .then(function(r){return r.json().catch(function(){return {ok:false,mensagem:"Resposta estranha do site ("+r.status+")."};});})
      .then(function(d){
        if(!d||!d.ok){status.textContent=(d&&d.mensagem)||"Não deu para mandar.";status.parentNode.className="is-bad";return;}
        sent++;names[key(file.name)]=true;
        if(d.falta)missing.push({falta:d.falta,exe:file.name});
        status.textContent=(d.ja_tinha?"Já estava no cofre · ":"Guardado · ")+(LABEL[d.veredito]||d.veredito)+" · "+(d.texto||"");
        status.parentNode.className=/cheat|malicioso/.test(d.veredito)?"is-bad":"is-ok";
      })
      .catch(function(){status.textContent="Sem conexão. Tente de novo.";status.parentNode.className="is-bad";});
  }
  function run(files){
    if(busy||!files||!files.length)return;
    busy=true;out.textContent="";sent=0;names={};missing=[];
    var list=Array.prototype.slice.call(files,0,20),i=0;
    (function next(){
      if(i>=list.length){busy=false;
        showMissing().forEach(function(m){line("Falta: "+m.falta,"Envie também: é a parte com o código do "+m.exe+".","is-warn");});
        if(sent)line("Pronto","Recarregue a página para ver na lista de envios.","is-ok");return;}
      send(list[i++]).then(next);
    })();
  }
  if(form&&input&&out&&window.fetch){
    form.addEventListener("submit",function(e){e.preventDefault();run(input.files);});
    if(drop){
      ["dragenter","dragover"].forEach(function(t){drop.addEventListener(t,function(e){e.preventDefault();drop.classList.add("is-over");});});
      ["dragleave","drop"].forEach(function(t){drop.addEventListener(t,function(e){e.preventDefault();drop.classList.remove("is-over");});});
      drop.addEventListener("drop",function(e){if(e.dataTransfer&&e.dataTransfer.files)run(e.dataTransfer.files);});
    }
  }
  if(faltaBox){
    Array.prototype.forEach.call(faltaBox.querySelectorAll("[data-falta-close]"),function(b){b.addEventListener("click",function(){faltaBox.close();});});
    faltaBox.addEventListener("click",function(e){if(e.target===faltaBox)faltaBox.close();});
    faltaBox.addEventListener("close",function(){if(input)input.focus();});
  }
  var dialog=document.getElementById("bh-colab-api");
  var open=document.querySelector("[data-api-open]");
  var close=dialog&&dialog.querySelector("[data-api-close]");
  function openApi(){if(dialog&&!dialog.open){dialog.showModal();}}
  if(open)open.addEventListener("click",openApi);
  if(close)close.addEventListener("click",function(){dialog.close();});
  if(dialog){
    dialog.addEventListener("click",function(e){if(e.target===dialog)dialog.close();});
    dialog.addEventListener("close",function(){if(open)open.focus();});
    if(dialog.hasAttribute("data-auto-open"))openApi();
  }
  var copy=document.querySelector("[data-copy]");
  if(copy)copy.addEventListener("click",function(){
    var el=document.getElementById(copy.getAttribute("data-copy"));
    if(!el)return;
    function copied(){copy.textContent="Chave copiada";}
    function fallback(){
      var field=document.createElement("textarea");field.value=el.textContent;
      field.style.position="fixed";field.style.opacity="0";dialog.appendChild(field);field.select();
      var ok=document.execCommand("copy");field.remove();
      if(ok)copied();else copy.textContent="Selecione a chave para copiar";
    }
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(el.textContent).then(copied,fallback);
    else fallback();
  });
})();
