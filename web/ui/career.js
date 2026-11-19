/* Painel de Carreira: troca de origem da foto e prévia local, sem URL ou
 * HTML injetado. A validação definitiva continua no servidor. */
(function(){
  "use strict";
  var maxUploadBytes=10*1024*1024;
  var forms=document.querySelectorAll("[data-career-form]");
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
      if(chosen&&chosen.size>maxUploadBytes){file.value="";photoMessage(form,"A imagem deve ter no máximo 10 MB. Escolha outra foto.");return;}
      photoMessage(form,"");if(chosen)setPreview(form,URL.createObjectURL(chosen));
    });
    if(link)link.addEventListener("input",function(){var value=link.value.trim();if(/^https:\/\//i.test(value))setPreview(form,value);});
    if(remove)remove.addEventListener("change",function(){if(remove.checked)setPreview(form,"");});
    form.addEventListener("submit",function(event){var chosen=file&&file.files&&file.files[0];if(chosen&&chosen.size>maxUploadBytes){event.preventDefault();file.value="";photoMessage(form,"A imagem deve ter no máximo 10 MB. Escolha outra foto.");}});
    form.addEventListener("reset",function(){setTimeout(function(){mode(form,form.getAttribute("data-photo-default")==="link"?"link":"upload");},0);});
  })(forms[i]);
  var serverError=document.querySelector("[data-career-server-error]"),modal=document.getElementById("carreira-perfil");
  if(serverError&&modal&&typeof modal.showModal==="function"&&!modal.open)modal.showModal();
})();
