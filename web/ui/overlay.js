"use strict";
// Overlays para lives (2026-12-05).
// - Cartão de divulgação (OBS): aparece de tempo em tempo e alterna as frases.
// - Telas da live (/overlay/cena e prévias): encaixa a tela no quadro, posiciona cada
//   elemento (marca, canal, título, relógio, redes, cartas), roda a contagem e vira as cartas
//   do site, do Hermes Optimizer e do Hidra AC.
// - Gerador (/overlay): abas, prévia como no OBS com caixas para arrastar e redimensionar,
//   e o link pronto para copiar.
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
    cena._escala=s;
    cena.style.transform=`translate(${(fw-W*s)/2}px,${(fh-H*s)/2}px) scale(${s})`;
  };
  const frames=[...document.querySelectorAll(".bh-sc-frame")];
  if(frames.length){
    const ro=typeof ResizeObserver==="function"?new ResizeObserver(entries=>entries.forEach(e=>encaixar(e.target))):null;
    frames.forEach(f=>{encaixar(f);ro?.observe(f);});
    if(!ro)addEventListener("resize",()=>frames.forEach(encaixar));
  }

  /* ---------- Posição dos elementos ----------
   * Cada elemento tem [x, y, escala %, alinhamento]. Alinhamento "e": x é a borda esquerda;
   * "c": x é o centro; "d": x é a borda direita (assim um texto centralizado continua no
   * meio mesmo mudando de tamanho). Layouts prontos A–E; em pé há A e B.
   */
  const LAYOUTS={
    h:{
      A:{marca:[96,64,100,"e"],canal:[1824,64,100,"d"],titulo:[120,250,100,"e"],relogio:[120,560,100,"e"],redes:[120,800,100,"e"],cartas:[1250,220,100,"e"]},
      B:{marca:[960,56,100,"c"],canal:[960,132,100,"c"],titulo:[960,220,90,"c"],relogio:[960,470,125,"c"],redes:[960,820,100,"c"],cartas:[1830,600,62,"d"]},
      C:{marca:[96,64,100,"e"],canal:[1824,64,100,"d"],cartas:[110,220,100,"e"],titulo:[1800,250,100,"d"],relogio:[1800,560,100,"d"],redes:[1800,800,100,"d"]},
      D:{marca:[96,64,100,"e"],canal:[1824,64,100,"d"],titulo:[120,190,100,"e"],relogio:[120,500,118,"e"],cartas:[1300,130,88,"e"],redes:[960,860,100,"c"]},
      E:{marca:[96,64,100,"e"],canal:[1824,64,100,"d"],titulo:[960,140,72,"c"],cartas:[960,370,84,"c"],relogio:[400,520,105,"c"],redes:[1570,560,72,"c"]}
    },
    v:{
      A:{marca:[540,80,100,"c"],canal:[540,160,100,"c"],cartas:[540,250,100,"c"],titulo:[540,930,100,"c"],relogio:[540,1200,110,"c"],redes:[540,1500,100,"c"]},
      B:{marca:[540,80,100,"c"],canal:[540,160,100,"c"],titulo:[540,270,100,"c"],relogio:[540,600,120,"c"],cartas:[540,880,100,"c"],redes:[540,1560,100,"c"]}
    }
  };
  const ITEM_LAY=/^(marca|canal|titulo|relogio|redes|cartas)\.(-?\d{1,4})\.(-?\d{1,4})\.(\d{2,3})\.([ecd])$/;
  const lerLay=texto=>{
    const pos={};
    String(texto||"").split("~").forEach(item=>{
      const m=ITEM_LAY.exec(item);
      if(m)pos[m[1]]=[Number(m[2]),Number(m[3]),Math.min(250,Math.max(30,Number(m[4]))),m[5]];
    });
    return pos;
  };
  const escreverLay=pos=>Object.entries(pos).map(([id,[x,y,s,a]])=>`${id}.${Math.round(x)}.${Math.round(y)}.${Math.round(s)}.${a}`).join("~");
  const posicoesDe=cena=>{
    const fmt=cena.dataset.fmt==="v"?"v":"h";
    const base=LAYOUTS[fmt][cena.dataset.layout]||LAYOUTS[fmt].A;
    return {...Object.fromEntries(Object.entries(base).map(([k,v])=>[k,[...v]])),...lerLay(cena.dataset.lay)};
  };
  const aplicarPosicao=(el,[x,y,s,a])=>{
    const desloc=a==="c"?-50:a==="d"?-100:0;
    el.style.transform=`translate(${x}px,${y}px) scale(${s/100}) translateX(${desloc}%)`;
    el.dataset.al=a;
  };
  const posicionar=cena=>{
    const pos=posicoesDe(cena);
    cena._pos=pos;
    cena.querySelectorAll(".bh-sc-el").forEach(el=>{const p=pos[el.dataset.el];if(p)aplicarPosicao(el,p);});
  };

  /* ---------- Brilho por parte (t título, r relógio, s redes) ----------
   * Vem em data-g?/data-gc na tela e é aplicado pelo CSSOM (a CSP bloqueia estilo inline). */
  const PARTES_AJ={t:".bh-sc-titulo",r:".bh-sc-tempo",s:".bh-sc-redes"};
  const aplicarAjustes=cena=>{
    const cor=/^[0-9a-f]{6}$/i.test(cena.dataset.gc||"")?"#"+cena.dataset.gc:"#a78bfa";
    Object.entries(PARTES_AJ).forEach(([p,sel])=>{
      const el=cena.querySelector(sel);
      if(!el)return;
      const g=Math.min(100,Math.max(0,Number(cena.dataset["g"+p])||0));
      el.style.filter=g?`drop-shadow(0 0 ${(g*.1).toFixed(1)}px ${cor}) drop-shadow(0 0 ${(g*.32).toFixed(1)}px ${cor})`:"";
    });
  };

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

  /* ---------- Cartas (site, Hermes, Hidra) ----------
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
      cena.dataset.ativo=carta.dataset.ad; // a arte do fundo Split acompanha a carta
      timers.push(setTimeout(()=>carta.classList.add("is-flipped"),lista.length>1?2800:1400));
    };
    timers.push(setTimeout(()=>{
      proxima();
      if(lista.length>1)timers.push(setInterval(proxima,intervalo));
    },600));
    cena._pararCartas=()=>{timers.forEach(t=>{clearTimeout(t);clearInterval(t);});cartas.forEach(c=>c.classList.remove("is-active","is-flipped"));};
  };

  /* ---------- Redes sociais: uma de cada vez ganha destaque ---------- */
  const destacarRedes=cena=>{
    if(cena._redes)return;
    cena._redes=setInterval(()=>{
      const visiveis=[...cena.querySelectorAll(".bh-sc-rede:not([hidden])")];
      if(!visiveis.length)return;
      const atual=visiveis.findIndex(r=>r.classList.contains("is-destaque"));
      visiveis.forEach(r=>r.classList.remove("is-destaque"));
      visiveis[(atual+1)%visiveis.length].classList.add("is-destaque");
    },2800);
  };

  const gerador=document.querySelector("[data-ovs]");
  document.querySelectorAll(".bh-sc").forEach(cena=>{
    if(cena.classList.contains("bh-sc--jogo"))return;
    posicionar(cena);
    iniciarContagem(cena);
    aplicarAjustes(cena);
    iniciarCartas(cena,{rapido:Boolean(gerador)});
    if(cena.querySelector(".bh-sc-redes"))destacarRedes(cena);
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
  const CENAS=["inicio","volto","fim"];
  const REDES=["ig","tt","yt","tw","kk","dc","xx"];
  const nomes={cartao:"Cartão QR",inicio:"Começando em breve",volto:"Já volto",fim:"Encerramento"};
  const NOMES_EL={marca:"Marca",canal:"@ do canal",titulo:"Título",relogio:"Relógio",redes:"Redes",cartas:"Cartas"};
  let ativa="cartao";
  // Redes e Letras mostram a tela do "Começando".
  const semQuadro=new Set(["redes","letras"]);
  const cenaDaAba=()=>semQuadro.has(ativa)?"inicio":ativa;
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
    const fmt=d.get("fmt")==="v"?"v":"h";
    return {
      aff:Boolean(codigo)&&d.get("afiliado")==="1",
      a:String(d.get("a")||"300"),dur:String(d.get("d")||"15"),p:String(d.get("p")||"id"),tam:String(d.get("tam")||"m"),
      t:String(d.get("t")||"").trim().slice(0,48),
      fmt,min,ate,
      n:String(d.get("n")||"").trim().replace(/^@+/,"").slice(0,30),
      anuncio:String(d.get("anuncio")??"20"),
      fundo:Object.fromEntries(CENAS.map(c=>[c,String(d.get("fundo_"+c)||"1")])),
      layout:String(d.get("layout")||"A"),
      lay:String(d.get("lay_"+fmt)||""),
      estilo:String(d.get("estilo")||"1"),
      aj:Object.fromEntries([
        ...["t","r","s"].flatMap(p=>[["f"+p,String(d.get("f"+p)||"0")],["g"+p,String(d.get("g"+p)||"0")]]),
        ["gc",String(d.get("gc")||"#a78bfa").replace("#","")],
        ["ordem",String(d.get("ordem")||REDES.join(","))],
        ["rl",String(d.get("rl")||"")]
      ]),
      // Mesma limpeza do servidor: letras, números e . _ - / @ (até 32).
      redes:Object.fromEntries(REDES.map(id=>{
        let v=String(d.get(id)||"").replace(/[^A-Za-z0-9._\-\/@]/g,"").slice(0,32);
        if(id!=="dc")v=v.replace(/^@+/,"");
        return [id,v];
      }).filter(([,v])=>v))
    };
  };

  const linkDe=(aba,o)=>{
    const id=semQuadro.has(aba)?"inicio":aba;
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
    p.set("fundo",o.fundo[id]);p.set("layout",o.layout);
    if(o.lay)p.set("lay",o.lay);
    p.set("anuncio",o.anuncio);
    p.set("estilo",o.estilo);
    Object.entries(o.redes).forEach(([k,v])=>p.set(k,v));
    // Só os ajustes que mudam algo vão no link.
    const padraoAj={ft:"0",fr:"0",fs:"0",gt:"0",gr:"0",gs:"0",gc:"a78bfa",ordem:REDES.join(","),rl:""};
    Object.entries(o.aj).forEach(([k,v])=>{if(v!==padraoAj[k])p.set(k,v);});
    if(o.aff)p.set("c",codigo);
    return `${base}/overlay/cena?${p}`;
  };

  const rotular=(sel,nomeCampo)=>{
    const marcado=form.querySelector(`input[name="${nomeCampo}"]:checked`);
    const alvo=gerador.querySelector(sel);
    if(alvo&&marcado)alvo.textContent=`${marcado.value} · ${marcado.dataset.nome||""}`;
  };

  const aplicar=({reiniciar=true}={})=>{
    const o=ler();
    // Grupos de campos da aba ativa.
    form.querySelectorAll("[data-show]").forEach(g=>{g.hidden=!g.dataset.show.split(" ").includes(ativa);});
    rotular("[data-ovs-layout-nome]","layout");
    rotular("[data-ovs-estilo-nome]","estilo");
    CENAS.forEach(c=>rotular(`[data-ovs-fundo-nome="${c}"]`,"fundo_"+c));

    // Prévia do cartão por cima do jogo.
    const card=quadro("cartao")?.querySelector(".bh-ov-card");
    if(card){
      card.dataset.pos=o.p;card.dataset.tam=o.tam;card.dataset.aff=o.aff?"1":"0";
      const msg=card.querySelector(".bh-ov-msg");
      const padrao=["Campeonatos valendo prêmio","Monte seu time e se inscreva","Otimizador Hermes e anti-cheat Hidra"];
      if(msg)msg.dataset.msgs=JSON.stringify(o.t?[o.t]:padrao);
    }
    // Telas.
    CENAS.forEach(id=>{
      const f=quadro(id),cena=f?.querySelector(".bh-sc");
      if(!cena)return;
      f.dataset.fmt=o.fmt;cena.dataset.fmt=o.fmt;cena.dataset.aff=o.aff?"1":"0";
      cena.dataset.fundo=o.fundo[id];
      cena.dataset.layout=o.layout;cena.dataset.lay=o.lay;
      if(o.min)cena.dataset.min=o.min;else delete cena.dataset.min;
      if(o.ate)cena.dataset.ate=o.ate;else delete cena.dataset.ate;
      cena.toggleAttribute("data-sem-tempo",!o.min&&!o.ate);
      const canal=cena.querySelector("[data-sc-canal]");
      if(canal){canal.textContent="@"+o.n;canal.closest(".bh-sc-el").hidden=!o.n;}
      cena.dataset.estilo=o.estilo;
      ["t","r","s"].forEach(p=>{
        if(o.aj["f"+p]!=="0")cena.dataset["f"+p]=o.aj["f"+p];else delete cena.dataset["f"+p];
        cena.dataset["g"+p]=o.aj["g"+p];
      });
      cena.dataset.gc=o.aj.gc;
      const temRedes=Object.keys(o.redes).length>0;
      cena.toggleAttribute("data-redes",temRedes);
      const ul=cena.querySelector(".bh-sc-redes");
      if(ul){
        if(o.aj.rl)ul.dataset.rl=o.aj.rl;else delete ul.dataset.rl;
        o.aj.ordem.split(",").forEach(rid=>{const li=ul.querySelector(`[data-rede="${rid}"]`);if(li)ul.appendChild(li);});
        cena.querySelectorAll(".bh-sc-rede").forEach(li=>{
          const v=o.redes[li.dataset.rede]||"";
          const txt=li.querySelector("[data-rede-txt]");
          if(txt)txt.textContent=v?(li.dataset.rede==="dc"?v:"@"+v):"";
          li.hidden=!v;
        });
        ul.closest(".bh-sc-el").hidden=!temRedes;
      }
      const mudouAnuncio=cena.dataset.anuncio!==o.anuncio;
      cena.dataset.anuncio=o.anuncio;
      if(mudouAnuncio||reiniciar)iniciarCartas(cena,{rapido:true});
      if(reiniciar)iniciarContagem(cena);
      posicionar(cena);
      aplicarAjustes(cena);
      encaixar(f);
    });
    marcarSelecao();

    form.querySelectorAll("output[data-saida]").forEach(out=>{
      const c=form.querySelector(`[name="${out.dataset.saida}"]`);
      if(c)out.textContent=c.value;
    });
    // Link da aba ativa.
    const url=linkDe(ativa,o);
    gerador.querySelector("[data-ovs-link]").value=url;
    gerador.querySelector("[data-ovs-open]").href=ativa==="cartao"?url+"&teste=1":url;
    gerador.querySelector("[data-ovs-tamanho]").textContent=ativa!=="cartao"&&o.fmt==="v"?"· 1080 × 1920":"· 1920 × 1080";
    gerador.querySelector("[data-ovs-cena]").textContent=semQuadro.has(ativa)?`${nomes.inicio} · ${ativa==="redes"?"redes":"letras"}`:nomes[ativa];
  };

  /* ---------- Editor de caixas ----------
   * Na prévia das telas: clicar seleciona, arrastar move, puxar o canto muda o tamanho.
   * As posições ficam no campo escondido lay_h / lay_v (um por formato) e valem para as
   * três telas; o link do OBS leva junto.
   */
  let selecionado=null; // id do elemento ("titulo", "cartas"...)
  const editorSel=gerador.querySelector("[data-editor-sel]");
  const fmtAtual=()=>form.querySelector("input[name=fmt]:checked")?.value==="v"?"v":"h";
  const campoLay=()=>form.querySelector(`[name="lay_${fmtAtual()}"]`);
  const cenaAtual=()=>quadro(cenaDaAba())?.querySelector(".bh-sc");
  function marcarSelecao(){
    gerador.querySelectorAll(".bh-sc-el.is-sel").forEach(el=>el.classList.remove("is-sel"));
    const el=selecionado&&cenaAtual()?.querySelector(`.bh-sc-el[data-el="${selecionado}"]`);
    if(el&&!el.hidden){
      el.classList.add("is-sel");
      if(editorSel){editorSel.hidden=false;editorSel.querySelector("[data-editor-nome]").textContent=NOMES_EL[selecionado]||"";}
    }else if(editorSel)editorSel.hidden=true;
  }
  // Etiqueta com o nome e a alça de tamanho em cada caixa (só na prévia).
  gerador.querySelectorAll(".is-editavel .bh-sc-el").forEach(el=>{
    const etiqueta=document.createElement("span");etiqueta.className="bh-sc-etiqueta";etiqueta.textContent=NOMES_EL[el.dataset.el]||"";
    const alca=document.createElement("i");alca.className="bh-sc-alca";alca.setAttribute("aria-hidden","true");
    el.append(etiqueta,alca);
  });
  // Grava as posições atuais (todas) no campo do formato.
  const gravarPosicoes=pos=>{campoLay().value=escreverLay(pos);aplicar({reiniciar:false});};

  let gesto=null;
  gerador.querySelector(".bh-ovs-screen").addEventListener("pointerdown",e=>{
    const el=e.target.closest(".is-editavel .bh-sc-el");
    if(!el){selecionado=null;marcarSelecao();return;}
    const cena=el.closest(".bh-sc");
    e.preventDefault();
    selecionado=el.dataset.el;marcarSelecao();
    const pos=posicoesDe(cena);
    const p=pos[selecionado];
    if(!p)return;
    gesto={el,cena,pos,inicio:[...p],x0:e.clientX,y0:e.clientY,
      redimensionar:Boolean(e.target.closest(".bh-sc-alca")),largura:el.offsetWidth};
    el.setPointerCapture(e.pointerId);
    el.classList.add("is-arrastando");
  });
  gerador.addEventListener("pointermove",e=>{
    if(!gesto)return;
    const escala=gesto.cena._escala||1;
    const dx=(e.clientX-gesto.x0)/escala,dy=(e.clientY-gesto.y0)/escala;
    const [x,y,s,a]=gesto.inicio;
    let novo;
    if(gesto.redimensionar){
      // Puxar para a direita/baixo aumenta; o canto oposto fica parado (no alinhamento escolhido).
      const largura=gesto.largura*s/100;
      const fator=a==="d"?-1:a==="c"?2:1;
      const ns=Math.min(250,Math.max(30,s*(largura+dx*fator)/largura));
      novo=[x,y,ns,a];
    }else novo=[x+dx,y+dy,s,a];
    gesto.pos[selecionado]=novo;
    aplicarPosicao(gesto.el,novo);
  });
  const soltar=()=>{
    if(!gesto)return;
    gesto.el.classList.remove("is-arrastando");
    const pos=gesto.pos;gesto=null;
    gravarPosicoes(pos);
  };
  gerador.addEventListener("pointerup",soltar);
  gerador.addEventListener("pointercancel",soltar);
  // Setas do teclado movem o selecionado (Shift = passo maior).
  document.addEventListener("keydown",e=>{
    if(!selecionado||!/^Arrow/.test(e.key)||e.target.closest("input,select,textarea"))return;
    const cena=cenaAtual();if(!cena)return;
    e.preventDefault();
    const passo=e.shiftKey?40:6;
    const pos=posicoesDe(cena),p=pos[selecionado];if(!p)return;
    if(e.key==="ArrowLeft")p[0]-=passo;if(e.key==="ArrowRight")p[0]+=passo;
    if(e.key==="ArrowUp")p[1]-=passo;if(e.key==="ArrowDown")p[1]+=passo;
    gravarPosicoes(pos);
  });
  // Alinhamento: troca a âncora sem mover a caixa na tela.
  gerador.querySelectorAll("[data-alinha]").forEach(b=>b.addEventListener("click",()=>{
    const cena=cenaAtual();if(!cena||!selecionado)return;
    const el=cena.querySelector(`.bh-sc-el[data-el="${selecionado}"]`);
    const pos=posicoesDe(cena),p=pos[selecionado];if(!p||!el)return;
    const largura=el.offsetWidth*p[2]/100;
    const esquerda=p[3]==="c"?p[0]-largura/2:p[3]==="d"?p[0]-largura:p[0];
    const a=b.dataset.alinha;
    p[0]=a==="c"?esquerda+largura/2:a==="d"?esquerda+largura:esquerda;p[3]=a;
    gravarPosicoes(pos);
  }));
  // Levar para o meio da tela (horizontal).
  gerador.querySelector("[data-centraliza]")?.addEventListener("click",()=>{
    const cena=cenaAtual();if(!cena||!selecionado)return;
    const pos=posicoesDe(cena),p=pos[selecionado];if(!p)return;
    p[0]=(cena.dataset.fmt==="v"?1080:1920)/2;p[3]="c";
    gravarPosicoes(pos);
  });
  // Desfazer os arrastes: volta ao layout escolhido.
  gerador.querySelector("[data-layout-zerar]")?.addEventListener("click",()=>{campoLay().value="";aplicar({reiniciar:false});});

  const trocarAba=id=>{
    ativa=id;
    abas.forEach(b=>b.setAttribute("aria-selected",String(b.dataset.ovsTab===id)));
    const visivel=semQuadro.has(id)?"inicio":id;
    gerador.querySelectorAll("[data-ovs-frame]").forEach(f=>{f.hidden=f.dataset.ovsFrame!==visivel;});
    pararPrevia();pararPrevia=()=>{};
    if(id==="cartao"){
      const card=quadro("cartao")?.querySelector(".bh-ov-card");
      if(card)pararPrevia=rodarCartao(card,{duracao:5000,intervalo:7500,primeiro:500});
    }
    aplicar();
    encaixar(quadro(visivel));
  };
  abas.forEach((b,i)=>{
    b.addEventListener("click",()=>trocarAba(b.dataset.ovsTab));
    b.addEventListener("keydown",e=>{
      if(e.key!=="ArrowRight"&&e.key!=="ArrowLeft")return;
      const prox=abas[(i+(e.key==="ArrowRight"?1:abas.length-1))%abas.length];
      prox.focus();trocarAba(prox.dataset.ovsTab);
    });
  });
  // Texto, redes, estilo, fundo e layout só mudam a aparência: não reiniciam contagem nem cartas.
  const soVisual=new Set(["n","t","estilo","gc","rl","ordem","layout",...CENAS.map(c=>"fundo_"+c),...REDES,...["t","r","s"].flatMap(p=>["f"+p,"g"+p])]);
  form.addEventListener("input",e=>{
    // Trocar de layout pronto desfaz os arrastes daquele formato.
    if(e.target.name==="layout")campoLay().value="";
    aplicar({reiniciar:!soVisual.has(e.target.name)});
  });
  form.addEventListener("submit",e=>e.preventDefault());
  // Ordem das redes: setas sobem e descem a linha; o campo escondido guarda a ordem.
  const listaRedes=form.querySelector("[data-redes-lista]");
  listaRedes?.addEventListener("click",e=>{
    const botao=e.target.closest("[data-rede-sobe],[data-rede-desce]");
    if(!botao)return;
    const linha=botao.closest("[data-rede-linha]");
    if(botao.hasAttribute("data-rede-sobe")&&linha.previousElementSibling)linha.previousElementSibling.before(linha);
    if(botao.hasAttribute("data-rede-desce")&&linha.nextElementSibling)linha.nextElementSibling.after(linha);
    form.querySelector("[name=ordem]").value=[...listaRedes.querySelectorAll("[data-rede-linha]")].map(l=>l.dataset.redeLinha).join(",");
    botao.focus();
    aplicar({reiniciar:false});
  });
  // Voltar ao estilo: zera fonte e brilho de cada parte.
  gerador.querySelector("[data-ajustes-zerar]")?.addEventListener("click",()=>{
    ["t","r","s"].forEach(p=>{form["f"+p].value="0";form["g"+p].value="0";});
    form.gc.value="#a78bfa";
    aplicar({reiniciar:false});
  });
  // Clicar no campo de um modo de contagem já escolhe esse modo.
  form.querySelectorAll(".bh-ovs-radio select,.bh-ovs-radio input:not([type=radio])").forEach(c=>{
    c.addEventListener("focus",()=>{const r=c.closest(".bh-ovs-radio")?.querySelector("input[type=radio]");if(r&&!r.checked){r.checked=true;aplicar();}});
  });
  // Abre direto numa aba: /overlay#inicio
  const inicial=location.hash.slice(1);
  trocarAba(abas.some(b=>b.dataset.ovsTab===inicial)?inicial:"cartao");
})();
