"use strict";
// Dragão 3D do /otimizador (13 Dez). A página rola normal; o dragão sai de frente do círculo e desce junto com ela
// ondulando (trecho A, a parte 60–89 se repete a cada onda). Ao chegar nos planos ele vem pra frente, vai reto pra
// esquerda (B), fica um instante e vai pro fundo até sumir (C). Depois disso não volta: só recarregando a página.
// Só em tela grande; no celular fica a logo parada de sempre.
(()=>{
  const raiz=document.querySelector(".bh-hx"),camada=raiz&&raiz.querySelector(".bh-dg");
  if(!camada||innerWidth<900)return;   // só anda quando a pessoa rola: vale mesmo com "reduzir movimento"
  // medidas da cena (cobra.py): 1 unidade = largura da logo / 2,4; quadro 9,6 x 6,4 unidades
  const LOGO_U=2.4,QW=9.6,QH=6.4,QX=-2.2,DELTA=.1,HEAD=1.3,A_N=90,LOOP=60,P=30,B_N=45,C_N=60,FPS=30,PAUSA=1200;
  const cv=camada.querySelector("canvas"),ctx=cv.getContext("2d");
  const arte=raiz.querySelector(".bh-hx-art img"),planos=raiz.querySelector(".bh-hx-plans")||raiz.querySelector("#planos");
  raiz.classList.add("has-dragao");
  const nomes=[...Array.from({length:A_N},(_,i)=>"a"+String(i).padStart(3,"0")),
    ...Array.from({length:B_N},(_,i)=>"b"+String(i).padStart(3,"0")),...Array.from({length:C_N},(_,i)=>"c"+String(i).padStart(3,"0"))];
  const versoes=(camada.dataset.v||"").split(","),img={};
  nomes.forEach((n,k)=>{const im=new Image();im.decoding="async";im.src="/images/dragao2/"+n+".webp"+(versoes[k]?"?v="+versoes[k]:"");
    if(k===0)im.onload=()=>desenhar();img[n]=im;});
  const pronto=n=>img[n]&&img[n].complete&&img[n].naturalWidth>0;

  let m=null,alvo=0,pos=0,rodando=false,fase="a",nAncora=0,sumiu=false;
  function medir(){
    const dpr=Math.min(devicePixelRatio||1,2);cv.width=innerWidth*dpr;cv.height=innerHeight*dpr;
    const r=arte.getBoundingClientRect(),ppu=r.width/LOGO_U;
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
  function pinta(nome,n){
    if(!m)return;const {dpr}=m;
    ctx.clearRect(0,0,cv.width,cv.height);
    if(!pronto(nome))return;
    const topo=m.cy-QH/2*m.ppu+n*DELTA*m.ppu-scrollY;       // preso na página: rola junto com ela
    ctx.drawImage(img[nome],m.x*dpr,topo*dpr,m.w*dpr,m.h*dpr);
  }
  function desenhar(forca){
    if(!m||sumiu)return;
    if(fase!=="a"){if(forca||true)pinta(cenaNome,nAncora);return;}
    alvo=Math.max(0,scrollY/(DELTA*m.ppu));
    // logo do círculo apaga um pouco enquanto ele sai
    arte.style.opacity=String(1-.75*Math.min(1,alvo/30));
    if(!rodando){rodando=true;requestAnimationFrame(passo);}
  }
  function passo(){
    if(fase!=="a"){rodando=false;return;}
    const d=alvo-pos;pos=Math.abs(d)<.05?alvo:pos+d*.18;
    let n=Math.round(pos);
    if(n>=m.nVira){n=m.nVira;comecaCena();return;}
    pinta(nomeA(n),n);
    if(pos!==alvo)requestAnimationFrame(passo);else rodando=false;
  }
  // B e C tocam sozinhos (não dependem mais da rolagem) e acontecem uma vez só
  let cenaNome="b000";
  function comecaCena(){
    fase="b";nAncora=m.nVira;rodando=false;
    const lista=[...nomes.filter(n=>n[0]==="b"),...Array(Math.round(PAUSA/1000*FPS)).fill("b044"),...nomes.filter(n=>n[0]==="c")];
    let k=0,t0=performance.now();
    const tick=t=>{
      k=Math.floor((t-t0)/(1000/FPS));
      if(k>=lista.length){fim();return;}
      cenaNome=lista[k];
      const resta=lista.length-k;cv.style.opacity=String(Math.min(1,resta/12));   // some de vez no finzinho
      pinta(cenaNome,nAncora);requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  function fim(){
    sumiu=true;ctx.clearRect(0,0,cv.width,cv.height);camada.style.display="none";arte.style.opacity="";
    removeEventListener("scroll",aoRolar);removeEventListener("resize",medir);
  }
  let pedido=false;
  const aoRolar=()=>{if(!pedido){pedido=true;requestAnimationFrame(()=>{pedido=false;desenhar();});}};
  addEventListener("scroll",aoRolar,{passive:true});
  addEventListener("resize",medir);
  if(arte.complete)medir();else arte.addEventListener("load",medir,{once:true});
})();
