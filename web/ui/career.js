/* Painel de Carreira: troca de origem da foto e prévia local, sem URL ou
 * HTML injetado. A validação definitiva continua no servidor. */
(function(){
  "use strict";
  var maxUploadBytes=10*1024*1024;
  var forms=document.querySelectorAll("[data-career-form]");
  // Reduz a foto no navegador (menor lado = shortSide, sem ampliar). Lê por data URL
  // (a CSP não libera blob:), mantém o alfa e devolve o original se não ficar menor.
  function bhShrink(file,shortSide){
    return new Promise(function(resolve){
      function done(out){resolve(out||file);}
      try{
        if(!file||!/^image\/(?:png|jpeg|webp)$/.test(file.type||"")||!window.FileReader||!document.createElement("canvas").toBlob){done();return;}
        var reader=new FileReader();
        reader.onerror=function(){done();};
        reader.onload=function(){
          var img=new Image();
          img.onerror=function(){done();};
          img.onload=function(){
            try{
              var w=img.naturalWidth,h=img.naturalHeight;
              if(!w||!h||(file.size<300*1024&&Math.max(w,h)<=1024)){done();return;}
              var scale=Math.min(1,shortSide/Math.min(w,h)),cw=Math.max(1,Math.round(w*scale)),ch=Math.max(1,Math.round(h*scale));
              var canvas=document.createElement("canvas");canvas.width=cw;canvas.height=ch;
              var ctx=canvas.getContext("2d");if(!ctx){done();return;}
              ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";ctx.drawImage(img,0,0,cw,ch);
              canvas.toBlob(function(blob){
                if(!blob||!/^image\/(?:webp|png)$/.test(blob.type)||blob.size>=file.size){done();return;}
                var base=String(file.name||"foto").replace(/\.[^.]*$/,"")||"foto";
                try{done(new File([blob],base+(blob.type==="image/webp"?".webp":".png"),{type:blob.type,lastModified:Date.now()}));}catch(_){done();}
              },"image/webp",0.9);
            }catch(_){done();}
          };
          img.src=reader.result;
        };
        reader.readAsDataURL(file);
      }catch(_){done();}
    });
  }
  function setPreview(form,src){
    var slot=form.querySelector("[data-career-photo-preview]");if(!slot)return;
    slot.replaceChildren();
    if(src){var image=document.createElement("img");image.alt="Prévia da foto do jogador";image.referrerPolicy="no-referrer";image.src=src;slot.appendChild(image);}
    else {var empty=document.createElement("span");empty.setAttribute("aria-hidden","true");empty.textContent="+";slot.appendChild(empty);}
  }
  function mode(form,next){
    var panels=form.querySelectorAll("[data-career-photo-panel]"),buttons=form.querySelectorAll("[data-career-photo-mode]");
    for(var i=0;i<panels.length;i++)panels[i].hidden=panels[i].getAttribute("data-career-photo-panel")!==next;
    for(var j=0;j<buttons.length;j++)buttons[j].setAttribute("aria-pressed",String(buttons[j].getAttribute("data-career-photo-mode")===next));
  }
  function photoMessage(form,message){
    var target=form.querySelector("[data-career-photo-msg]");if(!target)return;
    target.textContent=message||"";target.hidden=!message;
  }
  for(var i=0;i<forms.length;i++)(function(form){
    mode(form,form.getAttribute("data-photo-default")==="link"?"link":"upload");
    form.addEventListener("click",function(event){var button=event.target.closest("[data-career-photo-mode]");if(button&&form.contains(button))mode(form,button.getAttribute("data-career-photo-mode"));});
    var file=form.querySelector('input[name="photo"]'),link=form.querySelector('input[name="photo_url"]'),remove=form.querySelector('input[name="remove_photo"]');
    if(file)file.addEventListener("change",function(){var chosen=file.files&&file.files[0];
      photoMessage(form,"");
      if(!chosen){form._bhPhoto=null;delete form.dataset.shrinking;return;}
      var job=bhShrink(chosen,512).then(function(out){
        if(!(file.files&&file.files[0]===chosen))return;
        if(out!==chosen&&window.DataTransfer){try{var dt=new DataTransfer();dt.items.add(out);file.files=dt.files;}catch(_){out=chosen;}}else out=chosen;
        var current=(file.files&&file.files[0])||out;
        if(current.size>maxUploadBytes){file.value="";photoMessage(form,"A imagem deve ter no máximo 10 MB. Escolha outra foto.");return;}
        var reader=new FileReader();reader.addEventListener("load",function(){if(file.files&&file.files[0]===current)setPreview(form,reader.result);});reader.readAsDataURL(current);
      }).catch(function(){}).then(function(){if(form._bhPhoto===job){form._bhPhoto=null;delete form.dataset.shrinking;}});
      form._bhPhoto=job;form.dataset.shrinking="1";
    });
    if(link)link.addEventListener("input",function(){var value=link.value.trim();if(/^https:\/\//i.test(value))setPreview(form,value);});
    if(remove)remove.addEventListener("change",function(){if(remove.checked)setPreview(form,"");});
    form.addEventListener("submit",function(event){
      if(form.dataset.shrinking==="1"&&form._bhPhoto){
        event.preventDefault();if(form._bhQueued)return;form._bhQueued=true;var submitter=event.submitter;
        form._bhPhoto.then(function(){form._bhQueued=false;if(form.requestSubmit)form.requestSubmit(submitter||undefined);else form.submit();});
        return;
      }
      var chosen=file&&file.files&&file.files[0];if(chosen&&chosen.size>maxUploadBytes){event.preventDefault();file.value="";photoMessage(form,"A imagem deve ter no máximo 10 MB. Escolha outra foto.");}});
    form.addEventListener("reset",function(){setTimeout(function(){mode(form,form.getAttribute("data-photo-default")==="link"?"link":"upload");},0);});
  })(forms[i]);
  var serverError=document.querySelector("[data-career-server-error]"),modal=document.getElementById("carreira-perfil");
  if(serverError&&modal&&typeof modal.showModal==="function"&&!modal.open)modal.showModal();
})();
