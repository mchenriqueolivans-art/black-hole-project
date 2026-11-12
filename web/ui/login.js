/* Login autônomo: efeitos opcionais e envio nativo ao OAuth, sem atraso artificial. */
(function(){
  "use strict";
  const root=document.querySelector(".bh-login-page");
  if(!root)return;
  const toggle=root.querySelector("[data-bh-motion-toggle]");
  const discord=root.querySelector("[data-login-discord]");
  const label=root.querySelector("[data-login-label]");
  const status=root.querySelector("[data-login-status]");
  let reduced=false;
  try{reduced=localStorage.getItem("bh-reduce")==="1";}catch(_){}
  function paintMotion(){
    root.classList.toggle("is-reduced",reduced);
    document.documentElement.classList.toggle("bh-reduce",reduced);
    if(toggle){
      toggle.setAttribute("aria-pressed",String(reduced));
      toggle.textContent=reduced?"Ativar animações":"Reduzir animações";
    }
    root.dispatchEvent?.(new CustomEvent("bh:login-motion",{detail:{reduced}}));
  }
  paintMotion();
  root.classList.add("is-ready");
  toggle?.addEventListener("click",()=>{
    reduced=!reduced;
    try{
      if(reduced)localStorage.setItem("bh-reduce","1");
      else localStorage.removeItem("bh-reduce");
    }catch(_){}
    paintMotion();
  });
  discord?.addEventListener("click",event=>{
    if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    root.classList.add("is-connecting");
    discord.setAttribute("aria-busy","true");
    if(label)label.textContent="Abrindo o Discord…";
    if(status)status.textContent="Você será direcionado ao Discord para entrar.";
  });
  window.addEventListener("pageshow",()=>{
    root.classList.remove("is-connecting");
    discord?.removeAttribute("aria-busy");
    if(label)label.textContent="Continuar com Discord";
    if(status)status.textContent="";
  });
})();
