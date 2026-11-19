/* Owner shortcuts select the real game radio and open its existing editor.
 * Radio keyboard behavior and POST forms remain native, with no inline code. */
(function(){
  "use strict";
  const root=document.querySelector(".bh-cp");
  if(!root)return;
  const automaticLegend=root.querySelector('[data-auto-award="lenda-do-void"]');
  function syncAutomaticLegend(){
    if(!automaticLegend)return;
    const choices=[...root.querySelectorAll(".game-in")];
    const selected=choices.findIndex(choice=>choice.checked);
    const states=String(automaticLegend.dataset.gameStates||"").split(",");
    const unlocked=selected>=0&&states[selected]==="1";
    automaticLegend.classList.toggle("is-unlocked",unlocked);
    automaticLegend.classList.toggle("is-locked",!unlocked);
    const lock=automaticLegend.querySelector("[data-auto-award-lock]");
    const status=automaticLegend.querySelector("[data-auto-award-status]");
    if(lock)lock.hidden=unlocked;
    if(status)status.textContent=unlocked?"Conquistado":"Não obtido";
  }
  function openRequestedProfile(){
    const id=location.hash.slice(1);
    if(!/^perfil-[a-z0-9-]+$/.test(id))return;
    const panel=document.getElementById(id);
    if(!panel||!root.contains(panel))return;
    const choice=root.querySelector('.game-in[aria-controls="'+id+'"]');
    if(!choice)return;
    choice.checked=true;
    const editor=panel.querySelector(".bh-dash-edit");
    if(editor)editor.open=true;
    panel.scrollIntoView({block:"start",behavior:"instant"});
    editor?.querySelector("summary")?.focus({preventScroll:true});
  }
  window.addEventListener("hashchange",openRequestedProfile);
  root.addEventListener("change",function(event){
    if(event.target.matches(".game-in"))syncAutomaticLegend();
  });
  root.addEventListener("click",function(event){
    const cancel=event.target.closest("[data-account-cancel]");
    if(!cancel||!root.contains(cancel))return;
    const details=cancel.closest(".bh-dash-edit,.bh-dash-add-wrap");
    if(!details)return;
    const nested=details.querySelector("details");
    if(nested)nested.open=false;
    details.open=false;
    details.querySelector("summary")?.focus({preventScroll:true});
  });
  syncAutomaticLegend();
  openRequestedProfile();
})();
