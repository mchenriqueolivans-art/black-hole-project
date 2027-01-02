// Busca da tela de guildas (2 Jan 2027): filtra os cartões pelo nome ou tag, sem recarregar.
(()=>{const i=document.querySelector("[data-gl-busca]");if(!i)return;const nada=document.querySelector("[data-gl-nada]");
i.addEventListener("input",()=>{const q=i.value.trim().toLowerCase();let vis=0;
document.querySelectorAll(".bh-gl-card").forEach(c=>{const ok=!q||c.dataset.glNome.includes(q);c.hidden=!ok;if(ok)vis++;});
document.querySelectorAll(".bh-gl-sec").forEach(s=>{s.hidden=!!q&&!s.querySelector(".bh-gl-card:not([hidden])");});
if(nada)nada.hidden=!q||vis>0;});})();
