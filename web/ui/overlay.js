"use strict";
// Overlays para lives (2026-12-05).
// - Cartão de divulgação (OBS): palco transparente; o cartão aparece de tempo em tempo.
// - Telas da live (/overlay/cena): fundo + caixas (marca, canal, título, relógio, cartas e
//   uma por rede social), contagem regressiva e cartas que viram.
// - Gerador (/overlay): prévia como no OBS; clicar seleciona, arrastar move, o canto muda o
//   tamanho e o botão ⚙ abre fonte, brilho, cor e alinhamento de cada caixa.
// Posições e configurações vão no link (lay e cfg) e são aplicadas aqui pelo CSSOM, que a
// CSP do site permite (estilo inline no HTML ela bloqueia).
(()=>{
  const body=document.body;

  /* ---------- Encaixe do palco (1920x1080 ou 1080x1920) no quadro ---------- */
  // Buraco negro VOID (bn 11): o motion/void-hole.js lê container.voidStage a cada quadro.
  // Aqui ele fica no centro da caixa, com a sombra do tamanho do núcleo dos outros modelos.
  document.querySelectorAll("[data-void-hole]").forEach(el=>{el.voidStage={x:.5,y:.5,r:.115,energy:0,tilt:0};});
  const encaixar=frame=>{
    const cena=frame?.querySelector(".bh-sc");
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
  const ro=typeof ResizeObserver==="function"?new ResizeObserver(entries=>entries.forEach(e=>encaixar(e.target))):null;
  frames.forEach(f=>{encaixar(f);ro?.observe(f);});
  if(!ro)addEventListener("resize",()=>frames.forEach(encaixar));

  /* ---------- Posições ----------
   * [x, y, escala %, alinhamento]. "e": x é a borda esquerda; "c": o centro; "d": a borda
   * direita. Layouts prontos A–E (em pé A e B). "redes" é a âncora de onde as redes ligadas
   * saem lado a lado; cada rede arrastada passa a ter posição própria.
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
  // Cartão: sem posição arrastada, o canto (p) dos links antigos decide. Altura por tamanho.
  const ALTURA_CARTAO={p:198,m:258,g:318};
  const cartaoPadrao=(fmt,p,tam,medida)=>{
    const W=fmt==="v"?1080:1920,H=fmt==="v"?1920:1080,m=40,alt=medida||ALTURA_CARTAO[tam]||258;
    const baixo=H-m-alt;
    // Em pé (live no celular): começa no meio, longe dos comentários e da barra de baixo.
    if(fmt==="v")return [W/2,Math.round(H*.3),100,"c"];
    return {id:[W-m,baixo,100,"d"],ie:[m,baixo,100,"e"],sd:[W-m,m,100,"d"],se:[m,m,100,"e"]}[p]||[W-m,baixo,100,"d"];
  };
  const IDS="marca|canal|titulo|relogio|cartas|cartao|rede-ig|rede-tt|rede-yt|rede-tw|rede-kk|rede-dc|rede-xx";
  const ITEM_LAY=new RegExp(`^(${IDS})\\.(-?\\d{1,4})\\.(-?\\d{1,4})\\.(\\d{2,3})\\.([ecd])$`);
  const ITEM_CFG=new RegExp(`^(${IDS})\\.(\\d{1,2})\\.(\\d{1,3})\\.([0-9a-f]{6})$`);
  const lerLay=texto=>{
    const pos={};
    String(texto||"").toLowerCase().split("~").forEach(item=>{
      const m=ITEM_LAY.exec(item);
      if(m)pos[m[1]]=[Number(m[2]),Number(m[3]),Math.min(250,Math.max(30,Number(m[4]))),m[5]];
    });
    return pos;
  };
  const escreverLay=pos=>Object.entries(pos).map(([id,[x,y,s,a]])=>`${id}.${Math.round(x)}.${Math.round(y)}.${Math.round(s)}.${a}`).join("~");
  const lerCfg=texto=>{
    const cfg={};
    String(texto||"").toLowerCase().split("~").forEach(item=>{
      const m=ITEM_CFG.exec(item);
      if(m)cfg[m[1]]=[Math.min(11,Number(m[2])),Math.min(100,Number(m[3])),m[4]];
    });
    return cfg;
  };
  const escreverCfg=cfg=>Object.entries(cfg).filter(([,[f,g]])=>f||g).map(([id,[f,g,c]])=>`${id}.${f}.${g}.${c}`).join("~");

  // Redes ligadas saem da âncora "redes" lado a lado, quebrando a linha quando enchem.
  const posicaoRedes=(cena,ancora)=>{
    const [ax,ay,as,aa]=ancora,esc=as/100;
    const larguraMax=(cena.dataset.fmt==="v"?960:900)*esc,folga=16*esc,alturaLinha=86*esc;
    const redes=[...cena.querySelectorAll('.bh-sc-el[data-el^="rede-"]:not([hidden])')];
    const linhas=[[]];let largura=0;
    redes.forEach(el=>{
      const w=el.offsetWidth*esc;
      if(linhas.at(-1).length&&largura+folga+w>larguraMax){linhas.push([]);largura=0;}
      largura+=(linhas.at(-1).length?folga:0)+w;
      linhas.at(-1).push([el,w]);
    });
    const pos={};
    linhas.forEach((linha,i)=>{
      const total=linha.reduce((t,[,w])=>t+w,0)+folga*Math.max(0,linha.length-1);
      let x=aa==="c"?ax-total/2:aa==="d"?ax-total:ax;
      linha.forEach(([el,w])=>{pos[el.dataset.el]=[x,ay+i*alturaLinha,as,"e"];x+=w+folga;});
    });
    return pos;
  };
  const posicoesDe=cena=>{
    const fmt=cena.dataset.fmt==="v"?"v":"h";
    const custom=lerLay(cena.dataset.lay);
    if(cena.classList.contains("bh-sc--cartao")){
      const card=cena.querySelector(".bh-ov-card");
      // A altura real do cartão muda com o modelo (o vertical é bem mais alto).
      return {cartao:custom.cartao||cartaoPadrao(fmt,cena.dataset.p,card?.dataset.tam,card?.offsetHeight)};
    }
    const base=LAYOUTS[fmt][cena.dataset.layout]||LAYOUTS[fmt].A;
    const pos=Object.fromEntries(Object.entries(base).filter(([k])=>k!=="redes").map(([k,v])=>[k,[...v]]));
    Object.assign(pos,posicaoRedes(cena,base.redes),custom);
    return pos;
  };
  const aplicarPosicao=(el,[x,y,s,a])=>{
    const desloc=a==="c"?-50:a==="d"?-100:0;
    el.style.transform=`translate(${x}px,${y}px) scale(${s/100}) translateX(${desloc}%)`;
    el.dataset.al=a;
  };
  // Fonte e brilho de cada caixa (cfg).
  const aplicarCfg=cena=>{
    const cfg=lerCfg(cena.dataset.cfg);
    cena.querySelectorAll(".bh-sc-el").forEach(el=>{
      const [f,g,c]=cfg[el.dataset.el]||[0,0,"a78bfa"];
      if(f)el.dataset.f=String(f);else delete el.dataset.f;
      el.style.filter=g?`drop-shadow(0 0 ${(g*.1).toFixed(1)}px #${c}) drop-shadow(0 0 ${(g*.32).toFixed(1)}px #${c})`:"";
    });
  };
  const posicionar=cena=>{
    const pos=posicoesDe(cena);
    cena.querySelectorAll(".bh-sc-el").forEach(el=>{const p=pos[el.dataset.el];if(p)aplicarPosicao(el,p);});
    aplicarCfg(cena);
  };

  /* ---------- Cartão de divulgação ---------- */
  // Saída: em todas as versões do buraco negro (menos "simples"), ele abre e puxa o cartão (1,5 s).
  const SAIDA_MS=1500;
  const sairCartao=(card,saida,depois=()=>{})=>{
    const caixa=card.closest(".bh-sc-el");
    const sumir=()=>{card.style.transition="none";card.classList.remove("is-on");void card.offsetWidth;card.style.transition="";};
    if(saida==="simples"||!caixa){card.classList.remove("is-on");setTimeout(depois,700);return;}
    caixa.classList.add("is-saindo");
    setTimeout(()=>{sumir();caixa.classList.remove("is-saindo");depois();},SAIDA_MS);
  };
  // Mostra o cartão por `duracao` ms a cada `intervalo` ms.
  const rodarCartao=(card,{duracao,intervalo,primeiro,saida})=>{
    const msg=card.querySelector(".bh-ov-msg");
    let vez=0,esconder=0;
    card.style.setProperty("--bh-ov-dur",duracao+"ms");
    const mostrar=()=>{
      let mensagens=[];
      try{mensagens=JSON.parse(msg?.dataset.msgs||"[]");}catch{mensagens=[];}
      if(msg&&mensagens.length)msg.textContent=mensagens[vez%mensagens.length];
      vez++;
      card.classList.remove("is-on");
      void card.offsetWidth; // reinicia a barra de tempo
      card.classList.add("is-on");
      clearTimeout(esconder);
      // A saída do buraco negro começa antes, para o cartão sumir no tempo escolhido.
      const antes=saida==="simples"?0:SAIDA_MS;
      esconder=setTimeout(()=>sairCartao(card,saida),Math.max(1000,duracao-antes));
    };
    setTimeout(()=>{mostrar();setInterval(mostrar,intervalo);},primeiro);
  };
  if(body.hasAttribute("data-bh-overlay")){
    const palco=document.querySelector(".bh-sc--cartao"),card=document.querySelector(".bh-ov-card");
    if(!palco||!card)return;
    posicionar(palco);
    const duracao=Math.max(5,Number(body.dataset.duracao)||15)*1000;
    const intervalo=Math.max(duracao+5000,(Number(body.dataset.intervalo)||300)*1000);
    rodarCartao(card,{duracao,intervalo,primeiro:body.hasAttribute("data-teste")?800:3000,saida:palco.dataset.saida});
    return;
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

  /* ---------- Cartas (site, Hermes, Hidra) ----------
   * Uma carta por vez fica ativa; depois de alguns segundos ela vira e mostra o QR.
   * data-anuncio = segundos entre as cartas (0 = só a do site, já virada no QR).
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
      const visiveis=[...cena.querySelectorAll('.bh-sc-el[data-el^="rede-"]:not([hidden]) .bh-sc-rede')];
      if(!visiveis.length)return;
      const atual=visiveis.findIndex(r=>r.classList.contains("is-destaque"));
      visiveis.forEach(r=>r.classList.remove("is-destaque"));
      visiveis[(atual+1)%visiveis.length].classList.add("is-destaque");
    },2800);
  };

  const gerador=document.querySelector("[data-ovs]");
  const cenas=[...document.querySelectorAll(".bh-sc")].filter(c=>!c.classList.contains("bh-sc--cartao"));
  cenas.forEach(cena=>{
    posicionar(cena);
    iniciarContagem(cena);
    iniciarCartas(cena,{rapido:Boolean(gerador)});
    destacarRedes(cena);
  });
  // As redes saem lado a lado medindo a largura de cada uma: mede de novo com as fontes prontas.
  document.fonts?.ready.then(()=>{cenas.forEach(posicionar);document.querySelectorAll(".bh-sc--cartao").forEach(posicionar);});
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
  const nomes={cartao:"Cartão QR",inicio:"Começando em breve",volto:"Já volto",fim:"Encerramento",redes:"Começando em breve · redes"};
  const NOMES_EL={marca:"Marca",canal:"@ do canal",titulo:"Título",relogio:"Relógio",cartas:"Cartas",cartao:"Cartão QR",
    "rede-ig":"Instagram","rede-tt":"TikTok","rede-yt":"YouTube","rede-tw":"Twitch","rede-kk":"Kick","rede-dc":"Discord","rede-xx":"X"};
  const COM_FONTE=id=>id!=="cartas";
  let ativa="cartao";
  const quadroDaAba=()=>quadro(ativa==="redes"?"inicio":ativa);
  const palcoAtivo=()=>quadroDaAba()?.querySelector(".bh-sc");

  // A seção ocupa a altura que sobra abaixo do cabeçalho do site: sem rolar a página.
  const ajustarAltura=()=>gerador.style.setProperty("--ovs-top",Math.max(0,gerador.getBoundingClientRect().top+scrollY)+"px");
  ajustarAltura();addEventListener("resize",ajustarAltura);

  // Fundos e layouts que só existem deitado ou só em pé: esconde os do outro formato e, se o
  // marcado sumiu, marca o primeiro do grupo (fundo 1 / layout A).
  const filtrarFundos=()=>{
    const fmt=form.querySelector("input[name=fmt]:checked")?.value==="v"?"v":"h";
    form.querySelectorAll("label[data-so]").forEach(l=>{
      l.hidden=l.dataset.so!==fmt;
      const i=l.querySelector("input");
      if(l.hidden&&i.checked){const um=form.querySelector(`input[name="${i.name}"]`);if(um)um.checked=true;}
    });
  };
  const ler=()=>{
    filtrarFundos();
    const d=new FormData(form);
    const tempo=String(d.get("tempo")||"pre");
    let min="",ate="";
    if(tempo==="pre")min=String(Number(d.get("min"))||5);
    else if(tempo==="livre")min=String(Math.min(180,Math.max(1,Math.round(Number(d.get("minLivre"))||1))));
    else if(tempo==="hora"&&/^\d{2}:\d{2}$/.test(String(d.get("ate")||"")))ate=String(d.get("ate"));
    const fmt=d.get("fmt")==="v"?"v":"h";
    return {
      aff:Boolean(codigo)&&d.get("afiliado")==="1",
      a:String(d.get("a")||"300"),dur:String(d.get("d")||"15"),
      mod:String(d.get("mod")||"1"),saida:String(d.get("saida")||"horizonte"),celular:d.get("celular")==="1",
      t:String(d.get("t")||"").trim().slice(0,48),
      fmt,min,ate,
      n:String(d.get("n")||"").trim().replace(/^@+/,"").slice(0,30),
      anuncio:String(d.get("anuncio")??"20"),
      fundo:Object.fromEntries(CENAS.map(c=>[c,String(d.get("fundo_"+c)||"1")])),
      layout:String(d.get("layout")||"A"),
      lay:String(d.get("lay_"+fmt)||""),
      clay:String(d.get("clay_"+fmt)||""),
      cfg:String(d.get("cfg")||""),
      estilo:String(d.get("estilo")||"1"),bn:String(d.get("bn")||"11"),
      // Rede ligada pela caixa de marcar; o texto passa pela mesma limpeza do servidor.
      redes:Object.fromEntries(REDES.filter(id=>d.get("on_"+id)==="1").map(id=>{
        let v=String(d.get(id)||"").replace(/[^A-Za-z0-9._\-\/@]/g,"").slice(0,32);
        if(id!=="dc")v=v.replace(/^@+/,"");
        return [id,v];
      }))
    };
  };

  const linkDe=(aba,o)=>{
    const id=aba==="redes"?"inicio":aba;
    const p=new URLSearchParams();
    if(id==="cartao"){
      if(o.aff)p.set("c",codigo);
      p.set("a",o.a);p.set("d",o.dur);p.set("fmt",o.fmt);p.set("mod",o.mod);p.set("saida",o.saida);
      if(o.t)p.set("t",o.t);
      if(o.clay)p.set("lay",o.clay);
      const cfgCartao=escreverCfg(Object.fromEntries(Object.entries(lerCfg(o.cfg)).filter(([k])=>k==="cartao")));
      if(cfgCartao)p.set("cfg",cfgCartao);
      return `${base}/overlay/divulgacao?${p}`;
    }
    p.set("tipo",id);p.set("fmt",o.fmt);
    if(o.min)p.set("min",o.min);
    if(o.ate)p.set("ate",o.ate);
    if(o.n)p.set("n",o.n);
    p.set("fundo",o.fundo[id]);p.set("layout",o.layout);p.set("estilo",o.estilo);p.set("bn",o.bn);
    p.set("anuncio",o.anuncio);
    Object.entries(o.redes).forEach(([k,v])=>p.set(k,v));
    if(o.lay)p.set("lay",o.lay);
    const cfgCena=escreverCfg(Object.fromEntries(Object.entries(lerCfg(o.cfg)).filter(([k])=>k!=="cartao")));
    if(cfgCena)p.set("cfg",cfgCena);
    if(o.aff)p.set("c",codigo);
    return `${base}/overlay/cena?${p}`;
  };

  const rotular=(sel,nomeCampo)=>{
    const marcado=form.querySelector(`input[name="${nomeCampo}"]:checked`);
    const alvo=gerador.querySelector(sel);
    if(alvo&&marcado)alvo.textContent=`${marcado.dataset.rotulo||marcado.value} · ${marcado.dataset.nome||""}`;
  };

  // O VOID (motion/void-hole.js) só refaz o tamanho do canvas no "resize" da janela; a prévia
  // muda de tamanho ao trocar de aba, formato ou buraco negro, então avisamos.
  let avisoVoid=0;
  const avisarVoid=()=>{clearTimeout(avisoVoid);avisoVoid=setTimeout(()=>dispatchEvent(new Event("resize")),40);};
  const aplicar=({reiniciar=true}={})=>{
    avisarVoid();
    const o=ler();
    form.querySelectorAll("[data-show]").forEach(g=>{g.hidden=!g.dataset.show.split(" ").includes(ativa);});
    rotular("[data-ovs-layout-nome]","layout");
    rotular("[data-ovs-estilo-nome]","estilo");
    rotular("[data-ovs-mod-nome]","mod");
    // Prévia no celular: só no formato em pé.
    const noCelular=o.fmt==="v"&&o.celular;
    form.querySelector("[data-so-vertical]").hidden=o.fmt!=="v";
    tela.classList.toggle("is-celular",noCelular);
    const ui=gerador.querySelector("[data-celular]");
    if(ui){ui.hidden=!noCelular;ui.querySelector("[data-celular-canal]").textContent=o.n||"seucanal";}
    CENAS.forEach(c=>rotular(`[data-ovs-fundo-nome="${c}"]`,"fundo_"+c));

    // Cartão.
    const fc=quadro("cartao"),palco=fc?.querySelector(".bh-sc");
    if(palco){
      fc.dataset.fmt=o.fmt;palco.dataset.fmt=o.fmt;palco.dataset.lay=o.clay;palco.dataset.cfg=o.cfg;
      const card=palco.querySelector(".bh-ov-card");
      card.dataset.aff=o.aff?"1":"0";card.dataset.mod=o.mod;palco.dataset.saida=o.saida;
      const msg=card.querySelector(".bh-ov-msg");
      if(msg)msg.textContent=o.t||"Campeonatos valendo prêmio";
      posicionar(palco);encaixar(fc);
    }
    // Telas.
    CENAS.forEach(id=>{
      const f=quadro(id),cena=f?.querySelector(".bh-sc");
      if(!cena)return;
      f.dataset.fmt=o.fmt;cena.dataset.fmt=o.fmt;cena.dataset.aff=o.aff?"1":"0";
      cena.dataset.fundo=o.fundo[id];
      cena.dataset.layout=o.layout;cena.dataset.lay=o.lay;cena.dataset.cfg=o.cfg;
      cena.dataset.estilo=o.estilo;cena.dataset.bn=o.bn;
      if(o.min)cena.dataset.min=o.min;else delete cena.dataset.min;
      if(o.ate)cena.dataset.ate=o.ate;else delete cena.dataset.ate;
      cena.toggleAttribute("data-sem-tempo",!o.min&&!o.ate);
      const canal=cena.querySelector("[data-sc-canal]");
      if(canal){canal.textContent="@"+o.n;canal.closest(".bh-sc-el").hidden=!o.n;}
      cena.toggleAttribute("data-redes",Object.keys(o.redes).length>0);
      REDES.forEach(rid=>{
        const el=cena.querySelector(`.bh-sc-el[data-el="rede-${rid}"]`);
        if(!el)return;
        const ligada=Object.hasOwn(o.redes,rid),v=o.redes[rid]||"";
        const txt=el.querySelector("[data-rede-txt]");
        if(txt)txt.textContent=v?(rid==="dc"?v:"@"+v):"";
        el.hidden=!ligada;
      });
      const mudouAnuncio=cena.dataset.anuncio!==o.anuncio;
      cena.dataset.anuncio=o.anuncio;
      if(mudouAnuncio||reiniciar)iniciarCartas(cena,{rapido:true});
      if(reiniciar)iniciarContagem(cena);
      posicionar(cena);
      encaixar(f);
    });
    marcarSelecao();

    const url=linkDe(ativa,o);
    gerador.querySelector("[data-ovs-link]").value=url;
    gerador.querySelector("[data-ovs-open]").href=ativa==="cartao"?url+"&teste=1":url;
    gerador.querySelector("[data-ovs-tamanho]").textContent=o.fmt==="v"?"· 1080 × 1920":"· 1920 × 1080";
    gerador.querySelector("[data-ovs-cena]").textContent=nomes[ativa];
  };

  /* ---------- Editor de caixas ----------
   * Clicar seleciona; arrastar move; a alça do canto muda o tamanho; ⚙ abre a configuração.
   * Posições: lay_h/lay_v (telas, valem para as três) e clay_h/clay_v (cartão).
   * Configuração: cfg (uma por caixa). Só as caixas mexidas entram no link.
   */
  let selecionado=null;
  const pop=gerador.querySelector("[data-pop]");
  const tela=gerador.querySelector("[data-ovs-screen]");
  const iconeCfg=gerador.querySelector("template[data-icone-cfg]")?.innerHTML||"⚙";
  const fmtAtual=()=>form.querySelector("input[name=fmt]:checked")?.value==="v"?"v":"h";
  const campoLay=()=>form.querySelector(`[name="${ativa==="cartao"?"clay":"lay"}_${fmtAtual()}"]`);
  const campoCfg=()=>form.querySelector("[name=cfg]");
  const caixaSel=()=>selecionado&&palcoAtivo()?.querySelector(`.bh-sc-el[data-el="${selecionado}"]`);

  // Etiqueta, botão ⚙ e alça em cada caixa da prévia.
  gerador.querySelectorAll(".is-editavel .bh-sc-el").forEach(el=>{
    const etiqueta=document.createElement("span");etiqueta.className="bh-sc-etiqueta";etiqueta.textContent=NOMES_EL[el.dataset.el]||"";
    const cfg=document.createElement("button");cfg.type="button";cfg.className="bh-sc-cfg";cfg.innerHTML=iconeCfg;cfg.setAttribute("aria-label","Configurar "+(NOMES_EL[el.dataset.el]||""));
    const alca=document.createElement("i");alca.className="bh-sc-alca";alca.setAttribute("aria-hidden","true");
    el.append(etiqueta,cfg,alca);
  });

  function marcarSelecao(){
    gerador.querySelectorAll(".bh-sc-el.is-sel").forEach(el=>el.classList.remove("is-sel"));
    const el=caixaSel();
    if(el&&!el.hidden)el.classList.add("is-sel");
    else{selecionado=null;fecharPop();}
  }
  // Grava só a caixa mexida (as outras continuam seguindo o layout).
  const gravarPosicao=(id,p)=>{
    const lay=lerLay(campoLay().value);
    if(p)lay[id]=p;else delete lay[id];
    campoLay().value=escreverLay(lay);
    aplicar({reiniciar:false});
  };
  const posAtual=id=>posicoesDe(palcoAtivo())[id];

  /* popover ⚙ */
  function fecharPop(){if(pop)pop.hidden=true;}
  function abrirPop(id){
    const el=caixaSel();if(!el||!pop)return;
    const [f,g,c]=lerCfg(campoCfg().value)[id]||[0,0,"a78bfa"];
    pop.querySelector("[data-pop-nome]").textContent=NOMES_EL[id]||"";
    pop.querySelector("[data-pop-fonte]").hidden=!COM_FONTE(id);
    pop.querySelector('[data-pop-campo="f"]').value=String(f);
    pop.querySelector('[data-pop-campo="g"]').value=String(g);
    pop.querySelector("[data-pop-saida]").textContent=String(g);
    pop.querySelector('[data-pop-campo="c"]').value="#"+c;
    pop.hidden=false;
    // Ao lado da caixa, sem sair da tela da prévia.
    const r=el.getBoundingClientRect(),t=tela.getBoundingClientRect();
    const larg=pop.offsetWidth,alt=pop.offsetHeight;
    let x=r.right-t.left+14;
    if(x+larg>t.width)x=r.left-t.left-larg-14;
    x=Math.max(8,Math.min(t.width-larg-8,x));
    const y=Math.max(8,Math.min(t.height-alt-8,r.top-t.top));
    pop.style.left=x+"px";pop.style.top=y+"px";
  }
  const salvarPop=()=>{
    if(!selecionado)return;
    const cfg=lerCfg(campoCfg().value);
    const f=Number(pop.querySelector('[data-pop-campo="f"]').value)||0;
    const g=Number(pop.querySelector('[data-pop-campo="g"]').value)||0;
    const c=pop.querySelector('[data-pop-campo="c"]').value.replace("#","").toLowerCase();
    pop.querySelector("[data-pop-saida]").textContent=String(g);
    cfg[selecionado]=[f,g,/^[0-9a-f]{6}$/.test(c)?c:"a78bfa"];
    campoCfg().value=escreverCfg(cfg);
    aplicar({reiniciar:false});
  };
  pop?.addEventListener("input",e=>{if(e.target.matches("[data-pop-campo]"))salvarPop();});
  pop?.querySelector("[data-pop-fechar]")?.addEventListener("click",fecharPop);
  pop?.querySelectorAll("[data-pop-alinha]").forEach(b=>b.addEventListener("click",()=>{
    // Troca a âncora sem mover a caixa na tela.
    const el=caixaSel(),p=selecionado&&posAtual(selecionado);if(!el||!p)return;
    const largura=el.offsetWidth*p[2]/100;
    const esquerda=p[3]==="c"?p[0]-largura/2:p[3]==="d"?p[0]-largura:p[0];
    const a=b.dataset.popAlinha;
    gravarPosicao(selecionado,[a==="c"?esquerda+largura/2:a==="d"?esquerda+largura:esquerda,p[1],p[2],a]);
  }));
  pop?.querySelector("[data-pop-restaurar]")?.addEventListener("click",()=>{
    if(!selecionado)return;
    const cfg=lerCfg(campoCfg().value);delete cfg[selecionado];campoCfg().value=escreverCfg(cfg);
    gravarPosicao(selecionado,null);
    abrirPop(selecionado);
  });

  /* arrastar e redimensionar */
  let gesto=null;
  tela.addEventListener("pointerdown",e=>{
    if(e.target.closest("[data-pop]"))return;
    const el=e.target.closest(".is-editavel .bh-sc-el");
    if(!el){selecionado=null;marcarSelecao();fecharPop();return;}
    e.preventDefault();
    const trocou=selecionado!==el.dataset.el;
    selecionado=el.dataset.el;marcarSelecao();
    if(e.target.closest(".bh-sc-cfg")){abrirPop(selecionado);return;}
    if(trocou)fecharPop();
    const cena=el.closest(".bh-sc"),p=posicoesDe(cena)[selecionado];
    if(!p)return;
    gesto={el,cena,p:[...p],inicio:[...p],x0:e.clientX,y0:e.clientY,
      redimensionar:Boolean(e.target.closest(".bh-sc-alca")),largura:el.offsetWidth,mexeu:false};
    el.setPointerCapture(e.pointerId);
    el.classList.add("is-arrastando");
  });
  tela.addEventListener("pointermove",e=>{
    if(!gesto)return;
    const escala=gesto.cena._escala||1;
    const dx=(e.clientX-gesto.x0)/escala,dy=(e.clientY-gesto.y0)/escala;
    if(Math.abs(dx)+Math.abs(dy)>2)gesto.mexeu=true;
    const [x,y,s,a]=gesto.inicio;
    if(gesto.redimensionar){
      // O canto oposto à alça fica parado (conforme o alinhamento).
      const largura=gesto.largura*s/100,fator=a==="d"?-1:a==="c"?2:1;
      gesto.p=[x,y,Math.min(250,Math.max(30,s*(largura+dx*fator)/largura)),a];
    }else{
      // Arrastando: a caixa não sai da tela.
      const W=gesto.cena.dataset.fmt==="v"?1080:1920,H=gesto.cena.dataset.fmt==="v"?1920:1080;
      const w=gesto.el.offsetWidth*s/100,hh=gesto.el.offsetHeight*s/100;
      const recuo=a==="c"?w/2:a==="d"?w:0;
      const esquerda=Math.min(Math.max(0,x+dx-recuo),Math.max(0,W-w));
      gesto.p=[esquerda+recuo,Math.min(Math.max(0,y+dy),Math.max(0,H-hh)),s,a];
    }
    aplicarPosicao(gesto.el,gesto.p);
    if(!pop.hidden)fecharPop();
  });
  const soltar=()=>{
    if(!gesto)return;
    const {el,p,mexeu}=gesto;gesto=null;
    el.classList.remove("is-arrastando");
    if(mexeu)gravarPosicao(el.dataset.el,p);
  };
  tela.addEventListener("pointerup",soltar);
  tela.addEventListener("pointercancel",soltar);
  // Setas do teclado movem a caixa selecionada (Shift = passo maior); Esc fecha o ⚙.
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"){fecharPop();return;}
    if(!selecionado||!/^Arrow/.test(e.key)||e.target.closest("input,select,textarea"))return;
    const p=posAtual(selecionado);if(!p)return;
    e.preventDefault();
    const passo=e.shiftKey?40:6;
    if(e.key==="ArrowLeft")p[0]-=passo;if(e.key==="ArrowRight")p[0]+=passo;
    if(e.key==="ArrowUp")p[1]-=passo;if(e.key==="ArrowDown")p[1]+=passo;
    gravarPosicao(selecionado,p);
  });

  // "Ver a saída": mostra o cartão entrando e saindo uma vez, do jeito que vai ficar no OBS.
  gerador.querySelector("[data-ver-saida]")?.addEventListener("click",()=>{
    const fc=quadro("cartao"),card=fc?.querySelector(".bh-ov-card");
    if(!card||fc.classList.contains("is-demo"))return;
    selecionado=null;marcarSelecao();
    fc.classList.add("is-demo");card.classList.remove("is-on");
    setTimeout(()=>card.classList.add("is-on"),60);
    setTimeout(()=>sairCartao(card,ler().saida,()=>{fc.classList.remove("is-demo");card.classList.remove("is-on");}),1700);
  });

  const trocarAba=id=>{
    ativa=id;selecionado=null;fecharPop();avisarVoid();
    abas.forEach(b=>b.setAttribute("aria-selected",String(b.dataset.ovsTab===id)));
    const visivel=id==="redes"?"inicio":id;
    gerador.querySelectorAll("[data-ovs-frame]").forEach(f=>{f.hidden=f.dataset.ovsFrame!==visivel;});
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
  const soVisual=new Set(["n","t","estilo","bn","layout","mod","saida","celular",...CENAS.map(c=>"fundo_"+c),...REDES,...REDES.map(r=>"on_"+r)]);
  form.addEventListener("input",e=>{
    const nome=e.target.name||"";
    // Escreveu o perfil: a rede liga sozinha.
    if(REDES.includes(nome)&&e.target.value.trim()){const on=form.querySelector(`[name="on_${nome}"]`);if(on)on.checked=true;}
    // Trocar de layout pronto desfaz os arrastes das telas daquele formato.
    if(nome==="layout")form.querySelector(`[name="lay_${fmtAtual()}"]`).value="";
    aplicar({reiniciar:!soVisual.has(nome)});
  });
  form.addEventListener("submit",e=>e.preventDefault());
  // Clicar no campo de um modo de contagem já escolhe esse modo.
  form.querySelectorAll(".bh-ovs-radio select,.bh-ovs-radio input:not([type=radio])").forEach(c=>{
    c.addEventListener("focus",()=>{const r=c.closest(".bh-ovs-radio")?.querySelector("input[type=radio]");if(r&&!r.checked){r.checked=true;aplicar();}});
  });
  // Tutorial do OBS: mostra o tamanho certo e só os passos do formato/aba atuais.
  const tuto=gerador.querySelector("[data-tuto]");
  gerador.querySelector("[data-tuto-abrir]")?.addEventListener("click",()=>{
    if(!tuto)return;
    const fmt=fmtAtual();
    tuto.querySelector("[data-tuto-tam]").textContent=fmt==="v"?"1080 × 1920":"1920 × 1080";
    tuto.querySelectorAll("[data-tuto-so]").forEach(li=>{li.hidden=li.dataset.tutoSo!==(li.dataset.tutoSo==="v"?fmt:ativa);});
    if(typeof tuto.showModal==="function")tuto.showModal();else tuto.setAttribute("open","");
  });
  tuto?.querySelectorAll("[data-tuto-fechar]").forEach(b=>b.addEventListener("click",()=>tuto.close?tuto.close():tuto.removeAttribute("open")));
  tuto?.addEventListener("click",e=>{if(e.target===tuto)tuto.close();});
  // Abre direto numa aba: /overlay#inicio
  const inicial=location.hash.slice(1);
  trocarAba(abas.some(b=>b.dataset.ovsTab===inicial)?inicial:"cartao");
})();
