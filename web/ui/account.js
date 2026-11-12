/* Terminal VOID: âncoras acessíveis e abertura do formulário contextual.
   Os formulários continuam sendo POSTs normais com CSRF, inclusive sem JS. */
(function(){
  "use strict";
  const root=document.querySelector(".bh-console");
  if(!root)return;
  const links=[...root.querySelectorAll('[data-account-nav]')];
  function mark(id){
    if(id==="novo-perfil")id="perfis";
    links.forEach(link=>{
      if(link.getAttribute("href")==="#"+id)link.setAttribute("aria-current","location");
      else link.removeAttribute("aria-current");
    });
  }
  function openProfile(focus){
    const panel=root.querySelector("#novo-perfil");
    if(!panel)return;
    panel.open=true;
    if(focus){
      scrollTo(panel);
      panel.querySelector("[name=game]")?.focus({preventScroll:true});
    }
  }
  function scrollTo(target){
    const reduced=document.documentElement.classList.contains("bh-reduce");
    const margin=parseFloat(getComputedStyle(target).scrollMarginTop)||0;
    if(window.BHMotion?.lenis)window.BHMotion.lenis.scrollTo(target,{offset:-margin,immediate:reduced});
    else target.scrollIntoView({behavior:reduced?"instant":"smooth",block:"start"});
  }
  root.addEventListener("click",event=>{
    if(event.defaultPrevented)return;
    const cancel=event.target.closest("[data-account-cancel]")||event.target.closest("[data-account-cancel-remove]");
    if(cancel){
      event.preventDefault();
      const panel=cancel.closest("details");
      if(cancel.matches("[data-account-cancel]")){
        cancel.form?.reset();
        panel?.querySelectorAll("details.bh-console-remove").forEach(confirmation=>{confirmation.open=false;});
      }
      if(panel){
        panel.open=false;
        panel.querySelector(":scope > summary")?.focus();
      }
      return;
    }
    // Preserva os comandos nativos de abrir em outra aba/janela.
    if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    const link=event.target.closest('a[href^="#"]');
    if(!link)return;
    const id=link.getAttribute("href").slice(1);
    const target=document.getElementById(id);
    if(!target||!root.contains(target))return;
    event.preventDefault();event.stopPropagation();
    if(id==="novo-perfil")openProfile(true);
    else{
      scrollTo(target);
      target.setAttribute("tabindex","-1");
      target.focus({preventScroll:true});
    }
    if(location.hash!=="#"+id)history.pushState(null,"","#"+id);
    mark(id);
  },true);
  function readHash(){
    if(location.hash==="#novo-perfil")openProfile(true);
    mark(location.hash.slice(1)||"visao-geral");
  }
  window.addEventListener("hashchange",readHash);
  // No celular as seções formam uma leitura vertical. No desktop elas podem
  // estar lado a lado: ali a seleção continua guiada pela intenção do clique.
  let readingTimer;
  function syncReading(){
    if(!window.matchMedia("(max-width:760px)").matches)return;
    const sections=["perfis","inscricoes","guildas"].map(id=>root.querySelector("#"+id)).filter(Boolean);
    if(!sections.length)return;
    const margin=parseFloat(getComputedStyle(sections[0]).scrollMarginTop)||152;
    let current="visao-geral";
    sections.forEach(section=>{if(section.getBoundingClientRect().top<=margin+24)current=section.id;});
    const scroller=document.scrollingElement;
    if(scroller&&scroller.scrollHeight>window.innerHeight+1&&window.scrollY+window.innerHeight>=scroller.scrollHeight-4)
      current=sections[sections.length-1].id;
    mark(current);
  }
  function scheduleReading(){
    clearTimeout(readingTimer);
    readingTimer=setTimeout(syncReading,160);
  }
  window.addEventListener("scroll",scheduleReading,{passive:true});
  window.addEventListener("resize",scheduleReading);
  window.addEventListener("pagehide",()=>clearTimeout(readingTimer));
  readHash();
})();
