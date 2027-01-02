"use strict";
/*
 * Meu perfil › Aparência: abas, prévia ao vivo e limite de 3 medalhas.
 * Sem este arquivo o formulário funciona igual (todas as categorias abertas e o servidor confere o limite).
 */
// Barras de progresso (Missões): a largura vem de data-p, pelo CSSOM (a CSP não deixa style no HTML).
document.querySelectorAll(".bh-ms-bar i[data-p],.bh-ms-xpbar i[data-p]").forEach(i=>{
  const p=Math.max(0,Math.min(100,Number(i.dataset.p)||0));i.style.width=p+"%";
});
(()=>{
  const form=document.querySelector("[data-ap]");
  if(!form)return;
  const tabs=form.querySelector("[data-ap-tabs]");
  const paineis=[...form.querySelectorAll("[data-ap-painel]")];
  const botoes=[...form.querySelectorAll("[data-ap-tab]")];

  // Abas: só aparecem com JavaScript; sem ele as categorias ficam abertas uma embaixo da outra.
  const abrir=id=>{
    botoes.forEach(b=>{const on=b.dataset.apTab===id;b.setAttribute("aria-selected",on?"true":"false");b.tabIndex=on?0:-1;});
    paineis.forEach(p=>{p.hidden=p.dataset.apPainel!==id;});
  };
  if(tabs&&botoes.length){
    tabs.hidden=false;
    form.classList.add("is-abas");
    botoes.forEach((b,i)=>{
      b.addEventListener("click",()=>abrir(b.dataset.apTab));
      b.addEventListener("keydown",e=>{
        const passo=e.key==="ArrowDown"||e.key==="ArrowRight"?1:e.key==="ArrowUp"||e.key==="ArrowLeft"?-1:0;
        if(!passo)return;
        e.preventDefault();
        const prox=botoes[(i+passo+botoes.length)%botoes.length];
        abrir(prox.dataset.apTab);prox.focus();
      });
    });
    abrir(botoes[0].dataset.apTab);
  }

  const prev=k=>form.querySelector(`[data-ap-prev="${k}"]`);
  const nomeResumo=k=>form.querySelector(`[data-ap-nome="${k}"]`);
  const aviso=form.querySelector("[data-ap-aviso]");
  const conta=form.querySelector("[data-ap-conta]");
  const vagas=form.querySelector("[data-ap-vagas]");

  const vagaVazia=()=>{
    const li=document.createElement("li");li.className="bh-ap-vaga is-vazia";
    const mais=document.createElement("span");mais.className="bh-ap-vaga-plus";mais.setAttribute("aria-hidden","true");mais.textContent="+";
    const b=document.createElement("b");b.textContent="Vaga livre";
    li.append(mais,b);return li;
  };
  const medalhas=()=>{
    const marcadas=[...form.querySelectorAll('input[name="medalha"]:checked')];
    if(conta)conta.textContent=`${marcadas.length}/3`;
    const linha=prev("medalhas");
    if(linha){
      linha.replaceChildren(...marcadas.map(i=>{
        const m=i.closest("label").querySelector(".bh-ph-medal").cloneNode(true);
        m.dataset.size="sm";return m;
      }));
    }
    if(vagas){
      const itens=marcadas.map(i=>{
        const label=i.closest("label");
        const li=document.createElement("li");li.className="bh-ap-vaga";
        const m=label.querySelector(".bh-ph-medal").cloneNode(true);
        const b=document.createElement("b");b.textContent=label.querySelector(".bh-ap-mt b").textContent;
        li.append(m,b);return li;
      });
      while(itens.length<3)itens.push(vagaVazia());
      vagas.replaceChildren(...itens);
    }
  };

  form.addEventListener("change",e=>{
    const i=e.target;
    if(!(i instanceof HTMLInputElement))return;
    if(i.name==="fundo"){prev("fundo").dataset.fundo=i.value;nomeResumo("fundo").textContent=i.dataset.nome||"";}
    else if(i.name==="moldura"){prev("moldura").dataset.moldura=i.value;nomeResumo("moldura").textContent=i.dataset.nome||"";}
    else if(i.name==="efeito"){prev("efeito").dataset.efeito=i.value;nomeResumo("efeito").textContent=i.dataset.nome||"";}
    else if(i.name==="titulo"){const t=prev("titulo");t.dataset.titulo=i.value;t.textContent=i.value==="nenhum"?"":i.dataset.nome||"";nomeResumo("titulo").textContent=i.dataset.nome||"";}
    else if(i.name==="medalha"){
      const total=form.querySelectorAll('input[name="medalha"]:checked').length;
      if(total>3){i.checked=false;if(aviso)aviso.textContent="Máximo de 3. Tire uma antes de pôr outra.";return;}
      if(aviso)aviso.textContent="";
      medalhas();
    }
  });
})();
