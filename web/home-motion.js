"use strict";
// Lightweight scroll-reveal, no third-party scripts and no forced reflows.
(() => {
  const targets=[...document.querySelectorAll(".bh-reveal")];
  if(!targets.length)return;
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(reduced||!("IntersectionObserver" in window)){
    for(const el of targets)el.classList.add("bh-is-visible");
    return;
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      entry.target.classList.add("bh-is-visible");
      observer.unobserve(entry.target);
    }
  },{rootMargin:"0px 0px -35px 0px",threshold:.09});
  document.documentElement.classList.add("bh-motion-ready");
  for(const el of targets)observer.observe(el);
})();