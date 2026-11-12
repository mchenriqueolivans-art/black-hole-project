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
      panel.querySelector("[name=nickname]")?.focus({preventScroll:true});
    }
  }
  function scrollTo(target){
    const reduced=document.documentElement.classList.contains("bh-reduce");
    const margin=parseFloat(getComputedStyle(target).scrollMarginTop)||0;
    if(window.BHMotion?.lenis)window.BHMotion.lenis.scrollTo(target,{offset:-margin,immediate:reduced});
    else target.scrollIntoView({behavior:reduced?"instant":"smooth",block:"start"});
  }
  root.addEventListener("click",event=>{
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
  readHash();
})();
