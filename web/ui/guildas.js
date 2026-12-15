/* Guildas: modais compartilhados (BHUI), AJAX same-origin e DOM sem scripts inline. */
(function(){
 "use strict";
 var doc=document,previewSequence=0;
 // Reduz a imagem no navegador (menor lado = shortSide, sem ampliar). Lê por data URL
 // (a CSP não libera blob:), mantém o alfa e devolve o original se não ficar menor.
 function bhShrink(file,shortSide){
  return new Promise(function(resolve){
   function done(out){resolve(out||file);}
   try{
    if(!file||!/^image\/(?:png|jpeg|webp)$/.test(file.type||"")||!window.FileReader||!doc.createElement("canvas").toBlob){done();return;}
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
       var canvas=doc.createElement("canvas");canvas.width=cw;canvas.height=ch;
       var ctx=canvas.getContext("2d");if(!ctx){done();return;}
       ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";ctx.drawImage(img,0,0,cw,ch);
       canvas.toBlob(function(blob){
        if(!blob||!/^image\/(?:webp|png)$/.test(blob.type)||blob.size>=file.size){done();return;}
        var base=String(file.name||"imagem").replace(/\.[^.]*$/,"")||"imagem";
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
 var pending=new WeakMap();
 function toast(text,tone){if(window.BHUI)window.BHUI.toast(text,{tone:tone||"ok"});}
 function message(form,text,ok){var el=form.querySelector("[data-guild-message]");if(el){el.textContent=text;el.dataset.state=ok?"ok":"error";el.hidden=!text;}}
 function codeOf(value){var text=String(value||"").trim();try{var u=new URL(text,location.origin);if(u.searchParams.has("c"))return u.searchParams.get("c")||"";}catch(_){}return text;}
 function closeDialogs(){doc.querySelectorAll(".bh-gu-dialog[open]").forEach(function(d){d.close();});}
 function safeImage(value){return /^(\/uploads\/guildas\/|data:image\/(?:png|jpeg|webp);)/i.test(String(value||""));}
 async function jsonFetch(url,options){
  var response=await fetch(url,Object.assign({credentials:"same-origin",cache:"no-store"},options||{}));
  var type=response.headers.get("content-type")||"";
  if(!type.includes("application/json"))throw new Error("Sua sessão pode ter expirado. Entre novamente e tente salvar.");
  var result=await response.json();
  if(!response.ok||!result.ok)throw new Error(result.error||"Não foi possível concluir. Tente novamente.");
  return result;
 }
 function appendImage(host,src,alt){host.replaceChildren();if(src&&safeImage(src)){var img=doc.createElement("img");img.src=src;img.alt=alt;img.referrerPolicy="no-referrer";host.appendChild(img);return true;}return false;}
 async function peek(form){
  var input=form.querySelector("[data-guild-invite-code]"),panel=form.querySelector("[data-guild-preview]"),btn=form.querySelector("[data-guild-peek]");
  var code=codeOf(input.value),sequence=++previewSequence;panel.hidden=true;form.dataset.confirmedCode="";
  if(!/^[A-Za-z0-9_-]{32}$/.test(code)){message(form,"Cole um código ou link de convite válido.");return;}
  input.value=code;btn.disabled=true;message(form,"");
  try{
   var result=await jsonFetch("/guildas/preview?c="+encodeURIComponent(code));
   if(sequence!==previewSequence||code!==codeOf(input.value))return;
   var g=result.guild;form.querySelector("[data-guild-preview-name]").textContent=g.name;
   form.querySelector("[data-guild-preview-tag]").textContent=g.tag;
   var game=typeof g.game==="object"?g.game.name:g.game;
   form.querySelector("[data-guild-preview-meta]").textContent=(game||"Jogo não definido")+" · "+Number(g.memberCount||0)+(Number(g.memberCount)===1?" membro":" membros");
   var host=form.querySelector("[data-guild-preview-logo]");if(!appendImage(host,g.logo,"Logo da guilda "+g.name))host.textContent=g.tag||"BH";
   form.dataset.confirmedCode=code;panel.hidden=false;form.querySelector("[data-guild-confirm]").focus();
  }catch(error){if(sequence===previewSequence)message(form,error.message);}
  finally{btn.disabled=false;}
 }
 // Entrada confirmada: selo verde animado por cima da janela e, em seguida, a tela da guilda.
 function celebrateJoin(form){
  var dialog=form.closest("dialog"),host=dialog&&dialog.querySelector(".bh-gu-window");
  if(!host)return Promise.resolve();
  var name=(form.querySelector("[data-guild-preview-name]")||{}).textContent||"";
  var NS="http://www.w3.org/2000/svg",layer=doc.createElement("div"),svg=doc.createElementNS(NS,"svg");
  layer.className="bh-gu-joined";layer.setAttribute("role","status");
  svg.setAttribute("viewBox","0 0 120 120");svg.setAttribute("aria-hidden","true");svg.setAttribute("class","bh-gu-joined-seal");
  var ring=doc.createElementNS(NS,"circle");ring.setAttribute("cx","60");ring.setAttribute("cy","60");ring.setAttribute("r","50");ring.setAttribute("class","bh-gu-joined-ring");
  var tick=doc.createElementNS(NS,"path");tick.setAttribute("d","M38 62 L54 78 L84 44");tick.setAttribute("class","bh-gu-joined-tick");
  svg.appendChild(ring);svg.appendChild(tick);
  var burst=doc.createElement("div");burst.className="bh-gu-joined-burst";burst.setAttribute("aria-hidden","true");
  for(var i=0;i<10;i++)burst.appendChild(doc.createElement("i"));
  var title=doc.createElement("strong");title.textContent="Entrada confirmada";
  var text=doc.createElement("p");text.textContent=name?"Bem-vindo à "+name+". Abrindo a guilda…":"Abrindo a guilda…";
  layer.appendChild(burst);layer.appendChild(svg);layer.appendChild(title);layer.appendChild(text);
  host.classList.add("has-joined");host.appendChild(layer);
  return new Promise(function(resolve){setTimeout(resolve,2100);});
 }
 // Abas da janela de configuração: mostra só a parte escolhida.
 function showTab(dialog,name){
  var found=false;
  dialog.querySelectorAll("[data-guild-panel]").forEach(function(p){var on=p.getAttribute("data-guild-panel")===name;p.hidden=!on;if(on)found=true;});
  if(!found)return showTab(dialog,"identity");
  dialog.querySelectorAll("[data-guild-tab]").forEach(function(t){t.setAttribute("aria-selected",t.getAttribute("data-guild-tab")===name?"true":"false");});
  dialog.dataset.tab=name;dialog.scrollTop=0;
 }
 async function refresh(){
  // Se a configuração estava aberta, ela reabre na mesma aba depois de salvar.
  var openConfig=doc.querySelector("#guild-config[open]"),keepTab=openConfig&&(openConfig.dataset.tab||"identity");
  var keepGames=Boolean(doc.querySelector("#guild-games-manage[open]"));
  var response=await fetch(location.pathname+location.search,{credentials:"same-origin",cache:"no-store",headers:{"X-Requested-With":"fetch"}});
  if(!response.ok||!(response.headers.get("content-type")||"").includes("text/html"))throw new Error("Os dados foram salvos. Atualize a página para vê-los.");
  var parsed=new DOMParser().parseFromString(await response.text(),"text/html"),fresh=parsed.querySelector("[data-guild-root]"),current=doc.querySelector("[data-guild-root]");
  if(!fresh||!current)throw new Error("Os dados foram salvos. Atualize a página para vê-los.");
  closeDialogs();current.replaceWith(doc.importNode(fresh,true));
  if(parsed.title)doc.title=parsed.title;
  if(keepTab){var again=doc.getElementById("guild-config");if(again&&typeof again.showModal==="function"){again.showModal();showTab(again,keepTab);}}
  if(keepGames){var gamesAgain=doc.getElementById("guild-games-manage");if(gamesAgain&&typeof gamesAgain.showModal==="function")gamesAgain.showModal();}
 }
 async function submit(form){
  if(form.dataset.busy==="1")return;
  var mode=form.dataset.guildForm;
  if(mode==="join"&&form.dataset.confirmedCode!==codeOf(form.elements.invite.value)){await peek(form);return;}
  var waits=[];Array.from(form.elements).forEach(function(el){if(el instanceof HTMLInputElement&&el.matches("[data-guild-photo-input]")&&pending.has(el))waits.push(pending.get(el));});
  if(waits.length){form.dataset.busy="1";try{await Promise.all(waits);}finally{form.dataset.busy="0";}}
  var buttons=Array.from(form.querySelectorAll('[type="submit"]')),data=new FormData(form),body;
  if(form.enctype==="multipart/form-data")body=data;
  else{body=new URLSearchParams();data.forEach(function(value,key){if(typeof value==="string")body.append(key,value);});}
  form.dataset.busy="1";buttons.forEach(function(b){b.disabled=true;});message(form,"");
  try{
   var result=await jsonFetch(form.action,{method:"POST",headers:{"X-Requested-With":"fetch"},body:body});
   if(mode==="invite"){
    var panel=form.closest("dialog").querySelector("[data-guild-invite-output]"),output=panel.querySelector("[data-guild-invite-link]"),link=result.link||result.code;
    if(!link)throw new Error("O convite foi criado. Abra a configuração para conferir seus convites.");
    output.value=result.link?new URL(result.link,location.origin).href:link;panel.hidden=false;
    panel.querySelector("[data-guild-invite-expiry]").textContent=(result.expires_at?"Vence em "+new Date(result.expires_at).toLocaleString("pt-BR")+".":"Este convite não tem prazo de expiração.")+(result.max_uses===1?" Apenas 1 jogador pode usá-lo.":"")+" Copie agora: o código não será exibido novamente.";
    output.focus();output.select();toast("Convite criado.");
    // Atualiza só a lista administrativa: o código recém-criado permanece visível.
    try{
     var listResponse=await fetch(location.pathname,{credentials:"same-origin",cache:"no-store"});
     if(listResponse.ok){var freshPage=new DOMParser().parseFromString(await listResponse.text(),"text/html"),freshList=freshPage.querySelector("[data-guild-invite-list]"),oldList=doc.querySelector("[data-guild-invite-list]");if(freshList&&oldList)oldList.replaceWith(doc.importNode(freshList,true));}
    }catch(_){}
   }else if(mode==="navigate"||mode==="join"){
    var target=result.redirect||result.url||(result.guild&&"/guilda/"+Number(result.guild.id))||location.pathname;
    var destination=new URL(target,location.origin);if(destination.origin!==location.origin)throw new Error("Destino inválido.");
    if(mode==="join")await celebrateJoin(form);
    else{closeDialogs();toast("Salvo ✓");}
    location.assign(destination.pathname+destination.search);
   }else if(mode==="pix"){
    // Pix do Pro (15 Dez): só segue para o checkout do Mercado Pago; teste local já cai pago.
    var u=null;try{u=result.url?new URL(result.url):null;}catch(_){}
    if(u&&u.protocol==="https:"&&/(^|\.)mercadopago\.com(\.br)?$/.test(u.hostname)){location.href=u.href;return;}
    await refresh();toast("Pago ✓");
   }else{await refresh();toast("Salvo ✓");}
  }catch(error){message(form,error.message);toast(error.message,"error");}
  finally{form.dataset.busy="0";buttons.forEach(function(b){b.disabled=false;});}
 }
 doc.addEventListener("submit",function(event){var form=event.target;if(!(form instanceof HTMLFormElement)||!form.matches("[data-guild-form]"))return;if(!window.fetch||!window.FormData||!window.URLSearchParams)return;event.preventDefault();submit(form);});
 doc.addEventListener("click",function(event){
  var tab=event.target.closest&&event.target.closest("[data-guild-tab]");
  if(tab){var owner=tab.closest("dialog");if(owner)showTab(owner,tab.getAttribute("data-guild-tab"));return;}
  var target=event.target;if(!(target instanceof Element))return;
  var peekButton=target.closest("[data-guild-peek]");if(peekButton){peek(peekButton.closest("form"));return;}
  var decline=target.closest("[data-guild-decline]");if(decline){var f=decline.closest("form");f.dataset.confirmedCode="";f.querySelector("[data-guild-preview]").hidden=true;f.closest("dialog").close();return;}
  var photo=target.closest("[data-guild-photo-mode]");
  if(photo){
   var owner=photo.closest("dialog"),mode=photo.dataset.guildPhotoMode;
   owner.querySelectorAll("[data-guild-photo-panel]").forEach(function(p){p.hidden=p.dataset.guildPhotoPanel!==mode;});
   owner.querySelectorAll("[data-guild-photo-mode]").forEach(function(b){b.setAttribute("aria-pressed",b===photo?"true":"false");});
   var file=owner.querySelector("[data-guild-photo-input]"),link=owner.querySelector("[data-guild-photo-link]");if(file)file.disabled=mode!=="upload";
   if(link){link.disabled=mode!=="link";if(mode==="link")link.focus();}
   return;
  }
  var copy=target.closest("[data-guild-copy]");if(copy){copyInvite(copy);}
 });
 async function copyInvite(button){var input=button.closest("[data-guild-invite-output]").querySelector("[data-guild-invite-link]");try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(input.value);else{input.focus();input.select();if(!doc.execCommand("copy"))throw new Error("manual");}toast("Convite copiado!");}catch(_){input.focus();input.select();toast("Selecione e copie o convite com Ctrl+C ou pelo menu do celular.");}}
 doc.addEventListener("input",function(event){
  var input=event.target;if(!(input instanceof Element))return;
  if(input.matches("[data-guild-invite-code]")){previewSequence++;var form=input.closest("form");form.dataset.confirmedCode="";form.querySelector("[data-guild-preview]").hidden=true;}
  if(input.matches("[data-guild-tag-input]")){var tag=doc.querySelector("[data-guild-create-tag]");if(tag)tag.textContent=input.value.toUpperCase().slice(0,6)||"BH";}
 });
 doc.addEventListener("change",function(event){
  var input=event.target;if(!(input instanceof HTMLInputElement)||!input.matches("[data-guild-photo-input]"))return;
  var file=input.files&&input.files[0],scope=input.dataset.guildPhotoInput,preview=doc.querySelector('[data-guild-photo-preview="'+scope+'"]');
  if(!file){pending.delete(input);preview.hidden=true;return;}
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)){pending.delete(input);input.value="";preview.hidden=true;toast("Escolha uma imagem PNG, JPG ou WebP de até 2 MB.","error");return;}
  pending.set(input,bhShrink(file,512).then(function(out){
   if(!(input.files&&input.files[0]===file))return;
   if(out!==file&&window.DataTransfer){try{var dt=new DataTransfer();dt.items.add(out);input.files=dt.files;}catch(_){out=file;}}else out=file;
   var current=(input.files&&input.files[0])||out;
   if(current.size>2*1024*1024){input.value="";preview.hidden=true;toast("Escolha uma imagem PNG, JPG ou WebP de até 2 MB.","error");return;}
   var reader=new FileReader();reader.addEventListener("load",function(){if(input.files&&input.files[0]===current){preview.src=reader.result;preview.hidden=false;}});reader.readAsDataURL(current);
  }).catch(function(){}));
 });
 // Convites compartilhados já abrem o painel, sem consumir o convite no preview.
 var initialCode=new URLSearchParams(location.search).get("c"),join=doc.getElementById("guild-join");
 if(initialCode&&join){var inviteInput=join.querySelector("[data-guild-invite-code]");inviteInput.value=codeOf(initialCode);join.showModal();peek(inviteInput.closest("form"));}
 var ready=doc.querySelector("[data-guild-invite-output]:not([hidden])");if(ready){var inviteDialog=ready.closest("dialog");if(inviteDialog&&!inviteDialog.open)inviteDialog.showModal();}
})();
/* Alugar membro (15 Dez): mostra na hora quanto vai para o jogador e para o líder. */
(function(){
 "use strict";
 function brl(c){return (c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});}
 document.addEventListener("input",function(e){
  var input=e.target;if(!input||!input.matches||!input.matches("[data-rent-price]"))return;
  var out=input.closest("form").querySelector("[data-rent-split]");if(!out)return;
  var raw=String(input.value||"").trim().replace(/^R\$\s*/i,"").replace(/\./g,"").replace(",",".");
  var pct=Number(input.getAttribute("data-pct"))||88,lpct=Number(input.getAttribute("data-lpct"))||10;
  if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(raw)){out.textContent="Digite o valor em reais, por exemplo 50 ou 49,90.";return;}
  var total=Math.round(Number(raw)*100),player=Math.floor(total*pct/100),leader=Math.floor(total*lpct/100);
  out.textContent="Aceitando: jogador recebe "+brl(player)+", o líder "+brl(leader)+" e a taxa da BLACK HOLE é "+brl(total-player-leader)+".";
 });
})();
/* Montar time (15 Dez): trocar o jogo ajusta as vagas e quem pode entrar. O servidor confere de novo ao salvar. */
(function(){
 "use strict";
 function busyIn(o,game){var parts=String(o.getAttribute("data-busy")||"").split("|");for(var i=0;i<parts.length;i++){var k=parts[i].indexOf(":");if(k>0&&parts[i].slice(0,k)===game)return parts[i].slice(k+1);}return "";}
 function apply(sel){
  var form=sel.closest("form"),opt=sel.options[sel.selectedIndex];if(!form||!opt)return;
  var game=sel.value,ns=Number(opt.getAttribute("data-starters"))||0,nr=Number(opt.getAttribute("data-reserves"))||0;
  var label=form.querySelector("[data-team-format]");if(label)label.textContent=opt.getAttribute("data-label")||"";
  form.querySelectorAll("[data-team-slot]").forEach(function(slot){
   var s=slot.querySelector("select");if(!s)return;
   var m=/^(starter|reserve)_(\d+)$/.exec(s.name||"");if(!m)return;
   var show=Number(m[2])<=(m[1]==="starter"?ns:nr);
   slot.hidden=!show;
   if(!show)s.value="";
   Array.prototype.forEach.call(s.options,function(o){
    if(!o.value)return;
    var plays=(" "+(o.getAttribute("data-games")||"")+" ").indexOf(" "+game+" ")>=0,other=busyIn(o,game),name=o.getAttribute("data-name")||o.textContent;
    o.disabled=!plays||Boolean(other);
    o.textContent=name+(other?" · no "+other:!plays?" · não joga esse jogo":"");
    if(o.disabled&&o.selected)s.value="";
   });
  });
 }
 document.addEventListener("change",function(e){var t=e.target;if(t&&t.matches&&t.matches("[data-team-game]"))apply(t);});
})();
