"use strict";
// Dragão 3D do /otimizador (13 Dez). A página rola normal; o dragão sai de frente do círculo e desce junto com ela
// ondulando (trecho A, a parte 60–89 se repete a cada onda). Ao chegar nos planos ele vem pra frente, vai reto pra
// esquerda (B), fica um instante e vai pro fundo até sumir (C). Depois disso não volta: só recarregando a página.
// Só em tela grande; no celular fica a logo parada de sempre.
// Quadros (14 Dez): não baixa os 195 de uma vez. Os primeiros chegam na hora, o resto do trecho A vem em fila depois
// do "load" (mais rápido assim que a pessoa rola) e o B/C logo depois; quadro que ainda não chegou é trocado pelo
// pronto mais próximo para trás, então o dragão nunca some.
(()=>{
  const raiz=document.querySelector(".bh-hx"),camada=raiz&&raiz.querySelector(".bh-dg");
  if(!camada||innerWidth<900)return;   // só anda quando a pessoa rola: vale mesmo com "reduzir movimento"
  // medidas da cena (cobra.py): 1 unidade = largura da logo / 2,4; quadro 9,6 x 6,4 unidades
  const LOGO_U=2.4,QW=9.6,QH=6.4,QX=-2.2,DELTA=.1,HEAD=1.3,A_N=90,LOOP=60,P=30,B_N=45,C_N=60,FPS=30,PAUSA=1200;
  const ARTE_W=1500;   // largura em px de cada quadro: o canvas não precisa ser mais denso que isso
  const cv=camada.querySelector("canvas"),ctx=cv.getContext("2d");
  const arte=raiz.querySelector(".bh-hx-art img"),planos=raiz.querySelector(".bh-hx-plans")||raiz.querySelector("#planos");
  raiz.classList.add("has-dragao");
  const nomes=[...Array.from({length:A_N},(_,i)=>"a"+String(i).padStart(3,"0")),
    ...Array.from({length:B_N},(_,i)=>"b"+String(i).padStart(3,"0")),...Array.from({length:C_N},(_,i)=>"c"+String(i).padStart(3,"0"))];
  const versoes=(camada.dataset.v||"").split(","),img={},pos0={};
  nomes.forEach((n,k)=>{pos0[n]=k;});   // nome -> posição em data-v (o ?v= de cada quadro)
  const nomesA=nomes.filter(n=>n[0]==="a"),nomesBC=nomes.filter(n=>n[0]!=="a");
  // pede um quadro (uma vez só); "baixa" = prioridade baixa, para não disputar com o resto da página
  function carrega(n,baixa){
    if(img[n])return img[n];
    const k=pos0[n],im=new Image();im.decoding="async";if(baixa)im.fetchPriority="low";
    if(k===0)im.onload=()=>desenhar();
    im.src="/images/dragao2/"+n+".webp"+(versoes[k]?"?v="+versoes[k]:"");
    img[n]=im;return im;
  }
  const pronto=n=>img[n]&&img[n].complete&&img[n].naturalWidth>0;
  // fila: lotes de 10 (30 depois que a pessoa rola); cada lote só começa quando o anterior terminou
  const fila=[];let ativos=0,lote=10,acelerou=false;
  const ocioso=f=>window.requestIdleCallback?requestIdleCallback(f,{timeout:1500}):setTimeout(f,200);
  function anda(){
    if(ativos>0)return;
    const bloco=[];while(fila.length&&bloco.length<lote){const n=fila.shift();if(!img[n])bloco.push(n);}
    if(!bloco.length)return;
    ativos=bloco.length;
    const feito=()=>{if(--ativos===0){if(acelerou)anda();else ocioso(anda);}};
    bloco.forEach(n=>{const im=carrega(n,true);
      if(im.complete)feito();else{im.addEventListener("load",feito,{once:true});im.addEventListener("error",feito,{once:true});}});
  }
  function acelera(){if(acelerou)return;acelerou=true;lote=30;anda();}
  let cenaPedida=false;
  function pedeCena(){if(cenaPedida)return;cenaPedida=true;nomesBC.forEach(n=>carrega(n,true));}
  // quadros logo à frente da posição atual: pede na hora e já decodifica (só essa janela, não os 195)
  function janela(n){
    for(let k=n;k<=n+10;k++){const nome=nomeA(k),im=carrega(nome,false);
      if(!im.__dec&&im.decode){im.__dec=1;im.decode().catch(()=>{});}}
  }
  nomesA.slice(0,20).forEach((n,k)=>carrega(n,k>0));
  fila.push(...nomesA.slice(20),...nomesBC);
  if(document.readyState==="complete")anda();else addEventListener("load",anda,{once:true});

  let m=null,alvo=0,pos=0,rodando=false,fase="a",nAncora=0,sumiu=false,esperaCena=0;
  function medir(){
    const r=arte.getBoundingClientRect(),ppu=r.width/LOGO_U;
    // DPR limitado à resolução da arte: mais pixels que isso só esticaria a mesma imagem
    const dpr=Math.max(1,Math.min(devicePixelRatio||1,2,ARTE_W/(QW*ppu)));
    cv.width=innerWidth*dpr;cv.height=innerHeight*dpr;
    const cx=r.left+r.width/2,cy=r.top+scrollY+r.height/2;       // centro do círculo na página
    const pb=planos.getBoundingClientRect().bottom+scrollY;
    // quadro em que a cabeça passa dos planos; a virada começa num quadro que bate com a fase da onda (60, 90, 120…)
    const nT=((pb+30-cy)/ppu-HEAD)/DELTA;
    const nVira=LOOP+Math.max(0,Math.ceil((nT-LOOP)/P))*P;
    m={dpr,ppu,cx,cy,nVira,w:QW*ppu,h:QH*ppu,x:cx+(QX-QW/2)*ppu};
    desenhar(true);
  }
  // quadro da descida: depois do 89 repete a última onda
  const nomeA=n=>"a"+String(n<A_N?n:LOOP+((n-LOOP)%P)).padStart(3,"0");
  // quadro que ainda não chegou: usa o pronto mais próximo para trás (no B/C, para trás na lista da cena e depois o
  // último quadro do A), desenhado na posição atual
  function substituto(nome,n,k){
    if(pronto(nome))return nome;
    if(fase!=="a"&&cenaLista){for(let j=k-1;j>=0;j--)if(pronto(cenaLista[j]))return cenaLista[j];}
    for(let j=(fase==="a"?n-1:n);j>=0;j--){const a=nomeA(j);if(pronto(a))return a;}
    return null;
  }
  function pinta(nome,n,k){
    if(!m)return;const {dpr}=m;
    ctx.clearRect(0,0,cv.width,cv.height);
    const usa=substituto(nome,n,k);if(!usa)return;
    const topo=m.cy-QH/2*m.ppu+n*DELTA*m.ppu-scrollY;       // preso na página: rola junto com ela
    ctx.drawImage(img[usa],m.x*dpr,topo*dpr,m.w*dpr,m.h*dpr);
  }
  function desenhar(forca){
    if(!m||sumiu)return;
    if(fase!=="a"){if(forca||true)pinta(cenaNome,nAncora,cenaK);return;}
    alvo=Math.max(0,scrollY/(DELTA*m.ppu));
    // logo do círculo apaga um pouco enquanto ele sai
    arte.style.opacity=String(1-.75*Math.min(1,alvo/30));
    if(!rodando){rodando=true;requestAnimationFrame(passo);}
  }
  // B/C só começam com os primeiros quadros do B já resolvidos (chegaram ou falharam)
  const cenaPronta=()=>nomesBC.slice(0,11).every(n=>img[n]&&img[n].complete);
  function passo(){
    if(fase!=="a"){rodando=false;return;}
    const d=alvo-pos;pos=Math.abs(d)<.05?alvo:pos+d*.18;
    let n=Math.round(pos);
    if(n>0&&n>=.7*m.nVira)pedeCena();   // cabeça perto dos planos: B/C passam na frente da fila
    if(n>=m.nVira){
      n=m.nVira;
      if(cenaPronta()){comecaCena();return;}
      // segura no último quadro do A: pinta uma vez e para o loop; confere de novo em 100 ms (rolar repinta na hora)
      pedeCena();pinta(nomeA(n),n);rodando=false;
      if(!esperaCena)esperaCena=setTimeout(()=>{esperaCena=0;if(!rodando&&fase==="a"&&!sumiu){rodando=true;requestAnimationFrame(passo);}},100);
      return;
    }
    janela(n);
    pinta(nomeA(n),n);
    if(pos!==alvo)requestAnimationFrame(passo);else rodando=false;
  }
  // B e C tocam sozinhos (não dependem mais da rolagem) e acontecem uma vez só
  let cenaNome="b000",cenaK=0,cenaLista=null;
  function comecaCena(){
    fase="b";nAncora=m.nVira;rodando=false;
    const lista=[...nomes.filter(n=>n[0]==="b"),...Array(Math.round(PAUSA/1000*FPS)).fill("b044"),...nomes.filter(n=>n[0]==="c")];
    cenaLista=lista;
    let k=0,t0=performance.now();
    const tick=t=>{
      k=Math.floor((t-t0)/(1000/FPS));
      if(k>=lista.length){fim();return;}
      cenaNome=lista[k];cenaK=k;
      const resta=lista.length-k;cv.style.opacity=String(Math.min(1,resta/12));   // some de vez no finzinho
      pinta(cenaNome,nAncora,k);requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  function fim(){
    sumiu=true;ctx.clearRect(0,0,cv.width,cv.height);camada.style.display="none";arte.style.opacity="";
    removeEventListener("scroll",aoRolar);removeEventListener("resize",medir);
  }
  let pedido=false;
  const aoRolar=()=>{acelera();if(!pedido){pedido=true;requestAnimationFrame(()=>{pedido=false;desenhar();});}};
  addEventListener("scroll",aoRolar,{passive:true});
  addEventListener("resize",medir);
  if(arte.complete)medir();else arte.addEventListener("load",medir,{once:true});
})();
