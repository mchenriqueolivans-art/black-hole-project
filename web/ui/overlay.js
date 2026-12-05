"use strict";
// Overlays para lives (2026-12-05).
// - Cartão de divulgação (OBS): aparece de tempo em tempo e alterna as frases.
// - Telas da live (/overlay/cena e prévias): encaixa a tela no quadro, roda a contagem e,
//   no "Começando", vira as cartas do site, do Hermes Optimizer e do Hidra AC.
// - Gerador (/overlay): abas, prévia como no OBS e link pronto para copiar.
(()=>{
  const body=document.body;

  /* ---------- Cartão de divulgação ---------- */
  // Mostra o cartão por `duracao` ms a cada `intervalo` ms. Devolve uma função que para.
  const rodarCartao=(card,{duracao,intervalo,primeiro})=>{
    const msg=card.querySelector(".bh-ov-msg");
    let vez=0,esconder=0,ciclo=0;
    card.style.setProperty("--bh-ov-dur",duracao+"ms");
    const mostrar=()=>{
      // Lê as frases a cada vez: na prévia do gerador elas mudam enquanto a pessoa digita.
      let mensagens=[];
      try{mensagens=JSON.parse(msg?.dataset.msgs||"[]");}catch{mensagens=[];}
      if(msg&&mensagens.length)msg.textContent=mensagens[vez%mensagens.length];
      vez++;
      card.classList.remove("is-on");
      void card.offsetWidth; // reinicia a barra de tempo
      card.classList.add("is-on");
      clearTimeout(esconder);
      esconder=setTimeout(()=>card.classList.remove("is-on"),duracao);
    };
    const inicio=setTimeout(()=>{mostrar();ciclo=setInterval(mostrar,intervalo);},primeiro);
    return ()=>{clearTimeout(inicio);clearTimeout(esconder);clearInterval(ciclo);card.classList.remove("is-on");};
  };

  if(body.hasAttribute("data-bh-overlay")){
    const card=document.querySelector(".bh-ov-card");
    if(!card)return;
    const duracao=Math.max(5,Number(body.dataset.duracao)||15)*1000;
    const intervalo=Math.max(duracao+5000,(Number(body.dataset.intervalo)||300)*1000);
    rodarCartao(card,{duracao,intervalo,primeiro:body.hasAttribute("data-teste")?800:3000});
    return;
  }

  /* ---------- Encaixe das telas (1920x1080 ou 1080x1920) no quadro ---------- */
  const encaixar=frame=>{
    const cena=frame.querySelector(".bh-sc");
    if(!cena)return;
    const vertical=cena.dataset.fmt==="v";
    const W=vertical?1080:1920,H=vertical?1920:1080;
    const fw=frame.clientWidth,fh=frame.clientHeight;
    if(!fw||!fh)return;
    const s=Math.min(fw/W,fh/H);
    cena.style.transform=`translate(${(fw-W*s)/2}px,${(fh-H*s)/2}px) scale(${s})`;
  };
  const frames=[...document.querySelectorAll(".bh-sc-frame")];
  if(frames.length){
    const ro=typeof ResizeObserver==="function"?new ResizeObserver(entries=>entries.forEach(e=>encaixar(e.target))):null;
    frames.forEach(f=>{encaixar(f);ro?.observe(f);});
    if(!ro)addEventListener("resize",()=>frames.forEach(encaixar));
  }

  /* ---------- Contagem regressiva ---------- */
  const alvoDe=cena=>{
    const ate=cena.dataset.ate;
    if(ate&&/^\d{2}:\d{2}$/.test(ate)){
      const [hh,mm]=ate.split(":").map(Number);
      const alvo=new Date();alvo.setHours(hh,mm,0,0);
      // Horário que já passou há mais de 1 hora é o de amanhã (ex.: 00:30 escolhido às 23:50).
      if(alvo.getTime()<Date.now()-3600000)alvo.setDate(alvo.getDate()+1);
      return alvo.getTime();
    }
    const min=Number(cena.dataset.min)||0;
    return min>0?Date.now()+min*60000:0;
  };
  const dois=n=>String(n).padStart(2,"0");
  const relogio=new Set();
  const atualizar=cena=>{
    const timer=cena.querySelector("[data-sc-timer]");
    if(!timer||!cena._alvo)return;
    const resta=Math.max(0,Math.ceil((cena._alvo-Date.now())/1000));
    const h=Math.floor(resta/3600),m=Math.floor(resta%3600/60),s=resta%60;
    timer.textContent=h?`${h}:${dois(m)}:${dois(s)}`:`${dois(m)}:${dois(s)}`;
    timer.classList.toggle("is-longo",h>0);
    cena.classList.toggle("is-done",resta===0);
  };
  const iniciarContagem=cena=>{
    cena._alvo=alvoDe(cena);
    cena.classList.remove("is-done");
    if(cena._alvo){relogio.add(cena);atualizar(cena);}else relogio.delete(cena);
  };

  /* ---------- Cartas do "Começando" (site, Hermes, Hidra) ----------
   * Uma carta por vez fica ativa; depois de alguns segundos ela vira e mostra o QR.
   * data-anuncio = segundos entre as cartas (0 = só a do site, já virada no QR).
   * rapido (prévia): troca a cada 8 s para dar para ver todas.
   */
  const iniciarCartas=(cena,{rapido=false}={})=>{
    (cena._pararCartas||(()=>{}))();
    const cartas=[...cena.querySelectorAll(".bh-ad")];
    if(!cartas.length)return;
    const timers=[];
    const segundos=Number(cena.dataset.anuncio);
    const lista=segundos>0?cartas:cartas.filter(c=>c.dataset.ad==="site");
    const intervalo=(rapido?8:Math.max(8,segundos||20))*1000;
    let vez=0;
    const proxima=()=>{
      const carta=lista[vez%lista.length];vez++;
      cartas.forEach(c=>{if(c!==carta)c.classList.remove("is-active","is-flipped");});
      carta.classList.remove("is-flipped");
      carta.classList.add("is-active");
      cena.dataset.ativo=carta.dataset.ad; // a arte do modelo Split acompanha a carta
      timers.push(setTimeout(()=>carta.classList.add("is-flipped"),lista.length>1?2800:1400));
    };
    timers.push(setTimeout(()=>{
      proxima();
      if(lista.length>1)timers.push(setInterval(proxima,intervalo));
    },600));
    cena._pararCartas=()=>{timers.forEach(t=>{clearTimeout(t);clearInterval(t);});cartas.forEach(c=>c.classList.remove("is-active","is-flipped"));};
  };

  const gerador=document.querySelector("[data-ovs]");
  document.querySelectorAll(".bh-sc").forEach(cena=>{
    if(cena.classList.contains("bh-sc--jogo"))return;
    iniciarContagem(cena);
    if(cena.dataset.modelo)iniciarCartas(cena,{rapido:Boolean(gerador)});
  });
  if(relogio.size||gerador)setInterval(()=>relogio.forEach(atualizar),250);

  /* ---------- Copiar ---------- */
  document.querySelectorAll("[data-ov-copy]").forEach(botao=>{
    const campo=botao.closest(".bh-ovg-copy")?.querySelector("input");
    if(!campo)return;
    botao.addEventListener("click",async()=>{
      try{await navigator.clipboard.writeText(campo.value);}
      catch{campo.select();document.execCommand("copy");}
      const antes=botao.textContent;
      botao.textContent="Copiado!";
      setTimeout(()=>{botao.textContent=antes;},1800);
    });
    campo.addEventListener("focus",()=>campo.select());
  });

  /* ---------- Gerador em abas ---------- */
  if(!gerador)return;
  const form=gerador.querySelector("[data-ovs-form]");
  const base=gerador.dataset.base||"";
  const codigo=gerador.dataset.codigo||"";
  const abas=[...gerador.querySelectorAll("[data-ovs-tab]")];
  const quadro=id=>gerador.querySelector(`[data-ovs-frame="${id}"]`);
  const nomes={cartao:"Cartão QR",inicio:"Começando em breve",volto:"Já volto",fim:"Encerramento",personagem:"Começando em breve · personagem"};
  const PG=window.BHPersonagem||null;
  // A aba Personagem mostra a tela do "Começando" com o personagem.
  const quadroDaAba=id=>quadro(id==="personagem"?"inicio":id);
  let ativa="cartao";
  let pararPrevia=()=>{};

  // A seção ocupa a altura que sobra abaixo do cabeçalho do site: sem rolar a página.
  const ajustarAltura=()=>gerador.style.setProperty("--ovs-top",Math.max(0,gerador.getBoundingClientRect().top+scrollY)+"px");
  ajustarAltura();addEventListener("resize",ajustarAltura);

  const ler=()=>{
    const d=new FormData(form);
    const tempo=String(d.get("tempo")||"pre");
    let min="",ate="";
    if(tempo==="pre")min=String(Number(d.get("min"))||5);
    else if(tempo==="livre")min=String(Math.min(180,Math.max(1,Math.round(Number(d.get("minLivre"))||1))));
    else if(tempo==="hora"&&/^\d{2}:\d{2}$/.test(String(d.get("ate")||"")))ate=String(d.get("ate"));
    return {
      aff:Boolean(codigo)&&d.get("afiliado")==="1",
      a:String(d.get("a")||"300"),dur:String(d.get("d")||"15"),p:String(d.get("p")||"id"),tam:String(d.get("tam")||"m"),
      t:String(d.get("t")||"").trim().slice(0,48),
      fmt:d.get("fmt")==="v"?"v":"h",min,ate,
      n:String(d.get("n")||"").trim().replace(/^@+/,"").slice(0,30),
      modelo:String(d.get("modelo")||"5"),anuncio:String(d.get("anuncio")??"20"),
      av:d.get("av")==="1",
      pg:PG?PG.normalizar(k=>{
        const v=d.get("pg_"+k);
        if(k==="bo")return v==="1"?"1":"0";
        return v==null?null:String(v).replace(/^#/,"");
      }):null
    };
  };

  const linkDe=(aba,o)=>{
    const id=aba==="personagem"?"inicio":aba;
    const p=new URLSearchParams();
    if(id==="cartao"){
      if(o.aff)p.set("c",codigo);
      p.set("a",o.a);p.set("d",o.dur);p.set("p",o.p);p.set("tam",o.tam);
      if(o.t)p.set("t",o.t);
      return `${base}/overlay/divulgacao?${p}`;
    }
    p.set("tipo",id);p.set("fmt",o.fmt);
    if(o.min)p.set("min",o.min);
    if(o.ate)p.set("ate",o.ate);
    if(o.n)p.set("n",o.n);
    if(id==="inicio"){p.set("modelo",o.modelo);p.set("anuncio",o.anuncio);}
    if(o.av&&o.pg){p.set("av","1");PG.params(o.pg).forEach(([k,v])=>p.set(k,v));}
    if(o.aff)p.set("c",codigo);
    return `${base}/overlay/cena?${p}`;
  };

  const aplicar=({reiniciar=true}={})=>{
    const o=ler();
    // Grupos de campos da aba ativa.
    form.querySelectorAll("[data-show]").forEach(g=>{g.hidden=!g.dataset.show.split(" ").includes(ativa);});
    const nomeModelo=form.querySelector(`input[name=modelo][value="${o.modelo}"]`)?.dataset.nome||"";
    const rotulo=gerador.querySelector("[data-ovs-modelo-nome]");
    if(rotulo)rotulo.textContent=`${o.modelo} · ${nomeModelo}`;

    // Prévia do cartão por cima do jogo (troca rápido para dar para ver).
    const card=quadro("cartao")?.querySelector(".bh-ov-card");
    if(card){
      card.dataset.pos=o.p;card.dataset.tam=o.tam;card.dataset.aff=o.aff?"1":"0";
      const msg=card.querySelector(".bh-ov-msg");
      const padrao=["Campeonatos valendo prêmio","Monte seu time e se inscreva","Otimizador Hermes e anti-cheat Hidra"];
      if(msg){msg.dataset.msgs=JSON.stringify(o.t?[o.t]:padrao);}
    }
    // Telas.
    ["inicio","volto","fim"].forEach(id=>{
      const f=quadro(id),cena=f?.querySelector(".bh-sc");
      if(!cena)return;
      f.dataset.fmt=o.fmt;cena.dataset.fmt=o.fmt;cena.dataset.aff=o.aff?"1":"0";
      if(o.min)cena.dataset.min=o.min;else delete cena.dataset.min;
      if(o.ate)cena.dataset.ate=o.ate;else delete cena.dataset.ate;
      cena.toggleAttribute("data-sem-tempo",!o.min&&!o.ate);
      const etiqueta=cena.querySelector("[data-sc-canal]");
      if(etiqueta){etiqueta.textContent="@"+o.n;etiqueta.hidden=!o.n;}
      // Personagem: aparece se estiver ligado (ou enquanto a pessoa edita na aba Personagem).
      const slot=cena.querySelector(".bh-sc-pg");
      if(slot&&PG&&o.pg){
        const mostrar=o.av||ativa==="personagem";
        const desenho=JSON.stringify(o.pg);
        if(mostrar&&slot.dataset.desenho!==desenho){slot.innerHTML=PG.svg(o.pg);slot.dataset.desenho=desenho;}
        slot.dataset.pos=o.pg.pos;slot.hidden=!mostrar;
      }
      if(id==="inicio"){
        const mudou=cena.dataset.modelo!==o.modelo||cena.dataset.anuncio!==o.anuncio;
        cena.dataset.modelo=o.modelo;cena.dataset.anuncio=o.anuncio;
        if(mudou||reiniciar)iniciarCartas(cena,{rapido:true});
      }
      if(reiniciar)iniciarContagem(cena);
      encaixar(f);
    });

    // Link da aba ativa.
    const url=linkDe(ativa,o);
    gerador.querySelector("[data-ovs-link]").value=url;
    gerador.querySelector("[data-ovs-open]").href=ativa==="cartao"?url+"&teste=1":url;
    gerador.querySelector("[data-ovs-tamanho]").textContent=ativa!=="cartao"&&o.fmt==="v"?"· 1080 × 1920":"· 1920 × 1080";
    gerador.querySelector("[data-ovs-cena]").textContent=nomes[ativa];
    guardar();
  };

  // Lembra as escolhas neste navegador (personagem, modelo, tempos). Sem conta, sem servidor.
  const CHAVE="bh-overlays-v1";
  function guardar(){
    try{localStorage.setItem(CHAVE,JSON.stringify([...new FormData(form).entries()]));}catch{/* sem armazenamento: tudo bem */}
  }
  function restaurar(){
    let salvo=null;
    try{salvo=JSON.parse(localStorage.getItem(CHAVE)||"null");}catch{salvo=null;}
    if(!Array.isArray(salvo))return;
    const valores=new Map(salvo.filter(e=>Array.isArray(e)&&e.length===2).map(([k,v])=>[String(k),String(v)]));
    form.querySelectorAll("input,select").forEach(el=>{
      if(!el.name||el.type==="button")return;
      if(el.type==="checkbox")el.checked=valores.has(el.name)&&valores.get(el.name)===el.value;
      else if(el.type==="radio"){if(valores.has(el.name))el.checked=valores.get(el.name)===el.value;}
      else if(valores.has(el.name))el.value=valores.get(el.name);
    });
  }

  const trocarAba=id=>{
    ativa=id;
    abas.forEach(b=>b.setAttribute("aria-selected",String(b.dataset.ovsTab===id)));
    const visivel=id==="personagem"?"inicio":id;
    gerador.querySelectorAll("[data-ovs-frame]").forEach(f=>{f.hidden=f.dataset.ovsFrame!==visivel;});
    pararPrevia();pararPrevia=()=>{};
    if(id==="cartao"){
      const card=quadro("cartao")?.querySelector(".bh-ov-card");
      if(card)pararPrevia=rodarCartao(card,{duracao:5000,intervalo:7500,primeiro:500});
    }
    aplicar();
    encaixar(quadroDaAba(id));
  };
  abas.forEach((b,i)=>{
    b.addEventListener("click",()=>trocarAba(b.dataset.ovsTab));
    b.addEventListener("keydown",e=>{
      if(e.key!=="ArrowRight"&&e.key!=="ArrowLeft")return;
      const prox=abas[(i+(e.key==="ArrowRight"?1:abas.length-1))%abas.length];
      prox.focus();trocarAba(prox.dataset.ovsTab);
    });
  });
  form.addEventListener("input",e=>{
    const nome=e.target.name||"";
    // Mexeu no personagem: liga a opção de mostrar na live.
    if(nome.startsWith("pg_")){const av=form.querySelector("input[name=av]");if(av)av.checked=true;}
    aplicar({reiniciar:!(nome==="n"||nome==="t"||nome.startsWith("pg_")||nome==="av")});
  });
  // Personagem aleatório.
  gerador.querySelector("[data-pg-sorte]")?.addEventListener("click",()=>{
    const sorte=n=>Math.floor(Math.random()*n);
    const corSorte=()=>"#"+Array.from({length:3},()=>(40+sorte(200)).toString(16).padStart(2,"0")).join("");
    ["pele","rosto","olhos","boca","cabelo","ace","roupa"].forEach(k=>{
      const campos=[...form.querySelectorAll(`[name=pg_${k}]`)];
      if(campos[0]?.type==="radio")campos[sorte(campos.length)].checked=true;
      else if(campos[0])campos[0].selectedIndex=sorte(campos[0].options.length);
    });
    ["cc","cr","co"].forEach(k=>{const c=form.querySelector(`[name=pg_${k}]`);if(c)c.value=corSorte();});
    const av=form.querySelector("input[name=av]");if(av)av.checked=true;
    aplicar({reiniciar:false});
  });
  form.addEventListener("submit",e=>e.preventDefault());
  // Clicar no campo de um modo de contagem já escolhe esse modo.
  form.querySelectorAll(".bh-ovs-radio select,.bh-ovs-radio input:not([type=radio])").forEach(c=>{
    c.addEventListener("focus",()=>{const r=c.closest(".bh-ovs-radio")?.querySelector("input[type=radio]");if(r&&!r.checked){r.checked=true;aplicar();}});
  });
  // Abre direto numa aba: /overlay#inicio
  restaurar();
  const inicial=location.hash.slice(1);
  trocarAba(abas.some(b=>b.dataset.ovsTab===inicial)?inicial:"cartao");
})();
