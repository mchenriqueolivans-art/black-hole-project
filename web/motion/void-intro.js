/*
 * VOID — abertura da tela de login (~3 s, só no login).
 *
 * Tela de identidade (inspirada na abertura do SIED): o pequeno buraco negro
 * fica dentro de anéis orbitais ([data-intro-anchor]) e, ao lado, a marca
 * BLACK HOLE com uma barra "Entrando no VOID". Enquanto a barra enche, ele
 * suga a poeira e as estrelas da tela inteira em espiral (elas aceleram,
 * viram riscos de luz e achatam num disco antes de sumir). Com a barra
 * cheia, texto e anéis somem, ele implode num clarão com onda de choque e a
 * câmera mergulha nele: cresce até engolir a tela. Aí a abertura some e o
 * login entra. Texto e anéis são HTML/CSS; este canvas desenha o resto.
 *
 * Quem manda no TEMPO é o CSS (web/auth.css, .bh-intro): mesmo se este script
 * falhar, a abertura some sozinha em ~3,3 s e o login aparece. Este arquivo só:
 *  - desenha a animação num canvas;
 *  - segura a entrada do cartão (classe body.intro-pending) até o fim;
 *  - deixa pular com clique, toque ou qualquer tecla;
 *  - marca .is-done na abertura (o buraco negro grande espera isso para surgir).
 * Arquivo local (CSP: nada inline, nada de CDN).
 */
const TAU=Math.PI*2;
// Linha do tempo em segundos — a mesma do CSS (.bh-intro em web/auth.css).
const T_COLLAPSE=2.2;   // implosão: clarão e onda de choque
const T_ZOOM=2.45;      // mergulho: o buraco cresce até engolir a tela
const T_END=2.8;        // fim: a abertura começa a sumir

const intro=document.querySelector("[data-void-intro]");
if(intro)run(intro);

function run(intro){
  const body=document.body;
  body.classList.add("intro-pending");
  let finished=false,raf=0;

  function finish(skip){
    if(finished)return;
    finished=true;
    intro.classList.add("is-done");
    if(skip)intro.classList.add("is-skip");
    body.classList.remove("intro-pending");   // o cartão começa a entrar agora
    intro.removeEventListener("pointerdown",skipNow);
    removeEventListener("keydown",skipNow);
    setTimeout(()=>{
      if(raf)cancelAnimationFrame(raf);
      raf=0;
      intro.remove();
    },skip?400:650);
  }
  const skipNow=()=>finish(true);
  intro.addEventListener("pointerdown",skipNow);
  addEventListener("keydown",skipNow);
  // O relógio manda: termina no tempo mesmo se os quadros de animação travarem.
  setTimeout(()=>finish(false),T_END*1000);

  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d");
  if(!ctx)return;   // sem canvas: fica o símbolo parado do CSS
  canvas.className="bh-intro-canvas";
  canvas.setAttribute("aria-hidden","true");
  intro.appendChild(canvas);
  intro.classList.add("has-canvas");

  let W=1,H=1,dpr=1,cx=0,cy=0,h=24,maxR=500;
  const anchor=intro.querySelector("[data-intro-anchor]");
  function size(){
    W=innerWidth;H=innerHeight;dpr=Math.min(devicePixelRatio||1,document.documentElement.classList.contains("bh-lite")?1.25:2);
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);
    locate();
  }
  // Onde está o símbolo. Medido A CADA QUADRO: quando a fonte da marca carrega,
  // o texto alarga e a composição se reacomoda; o buraco precisa acompanhar.
  function locate(){
    if(anchor){
      // Centro do símbolo (a escala da entrada não mexe no centro) e tamanho
      // sem transformação (offsetWidth), para o buraco caber dentro dos anéis.
      const r=anchor.getBoundingClientRect();
      cx=r.left+r.width/2;cy=r.top+r.height/2;
      h=Math.max(16,anchor.offsetWidth*.2);
    }else{
      cx=W/2;cy=H/2;h=Math.max(20,Math.min(W,H)*.045);
    }
    // Do buraco até o canto mais distante: a poeira vem da tela inteira e o mergulho a cobre toda.
    maxR=Math.max(Math.hypot(cx,cy),Math.hypot(W-cx,cy),Math.hypot(cx,H-cy),Math.hypot(W-cx,H-cy));
  }
  size();
  addEventListener("resize",size);

  // Poeira e estrelas espalhadas pela tela inteira.
  const parts=[];
  function spawn(fromEdge){
    const r=fromEdge?maxR*(.85+Math.random()*.3):h*1.8+Math.pow(Math.random(),.65)*(maxR-h*1.8);
    return {r,a:Math.random()*TAU,z:Math.random(),dr:0,da:0,dead:false};
  }
  const N=Math.round(Math.min(900,Math.max(380,W*H/2400)));
  for(let i=0;i<N;i++)parts.push(spawn(false));

  let t0=0,last=0,heat=0,spin=0;

  function frame(now){
    raf=0;
    if(!t0){t0=now;last=now;}
    const t=(now-t0)/1000;
    const dt=Math.min(.05,(now-last)/1000);
    last=now;
    const appear=Math.min(1,t/.35);
    const k=Math.min(1,t/T_COLLAPSE);
    locate();

    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.globalCompositeOperation="source-over";
    ctx.globalAlpha=1;
    ctx.fillStyle="#000";
    ctx.fillRect(0,0,W,H);

    // Sucção: cresce com o tempo e dispara no colapso (engole o que sobrou).
    const pull=(.05+.55*k*k)*(t>T_COLLAPSE?6:1);
    ctx.globalCompositeOperation="lighter";
    ctx.lineCap="round";
    let eaten=0;
    for(const p of parts){
      if(p.dead)continue;
      const near=Math.max(0,Math.min(1,1-(p.r-h)/(h*7)));   // 0 longe … 1 colado no buraco
      p.dr=maxR*pull*(.45+.55*p.z)*(1+2.2*near)*dt;
      p.da=dt*(.35+4.2*Math.pow(near,1.5)+.5*k)*(.7+.6*p.z);   // gira mais rápido perto
      p.r-=p.dr;p.a+=p.da;
      if(p.r<=h*1.04){
        eaten++;
        if(t<1.6)Object.assign(p,spawn(true));   // no começo, chega mais poeira das bordas
        else p.dead=true;
        continue;
      }
      // Perto do buraco a poeira achata num disco; o rastro é o caminho dos últimos quadros.
      const flat=1-.62*near;
      const hx=cx+Math.cos(p.a)*p.r,hy=cy+Math.sin(p.a)*p.r*flat;
      const ta=p.a-p.da*3.5,tr=p.r+p.dr*3.5;
      const tx=cx+Math.cos(ta)*tr,ty=cy+Math.sin(ta)*tr*flat;
      const hot=near*near;
      const r=Math.round(210-60*near+45*hot),g=Math.round(205-110*near+70*hot);
      ctx.strokeStyle=`rgba(${r},${g},255,${Math.min(1,(.22+.5*p.z+.6*near)*appear)})`;
      ctx.lineWidth=(.5+1.3*p.z)*(1+1.2*near);
      ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(hx,hy);ctx.stroke();
    }

    // Quanto mais engole, mais o anel esquenta.
    heat=Math.min(1.6,heat*Math.exp(-dt*2.2)+eaten*.04);
    spin+=dt*(2+3*k);

    // Raio do buraco: contrai na implosão, depois cresce até engolir a tela.
    let R=h*(.75+.25*appear);
    if(t>T_COLLAPSE&&t<T_ZOOM){const c=(t-T_COLLAPSE)/(T_ZOOM-T_COLLAPSE);R*=1-.22*Math.sin(Math.PI*c);}
    if(t>=T_ZOOM){const z=Math.min(1,(t-T_ZOOM)/(T_END-T_ZOOM));R*=1+Math.pow(z,2.6)*(maxR/h)*1.15;}

    // Disco de luz em volta.
    const glow=(.55+.45*k+.35*heat)*appear;
    const gr=ctx.createRadialGradient(cx,cy,R*.9,cx,cy,R*2.6);
    gr.addColorStop(0,`rgba(235,225,255,${Math.min(1,.55*glow)})`);
    gr.addColorStop(.25,`rgba(167,125,252,${Math.min(1,.35*glow)})`);
    gr.addColorStop(1,"rgba(76,29,149,0)");
    ctx.fillStyle=gr;
    ctx.beginPath();ctx.arc(cx,cy,R*2.6,0,TAU);ctx.fill();
    // Arcos quentes girando em volta.
    ctx.lineWidth=Math.max(1.5,R*.22);
    ctx.strokeStyle=`rgba(225,210,255,${Math.min(1,.28*glow)})`;
    for(let i=0;i<3;i++){
      const a0=spin+i*TAU/3;
      ctx.beginPath();ctx.arc(cx,cy,R*1.28,a0,a0+1.1);ctx.stroke();
    }
    // Anel de fótons.
    ctx.lineWidth=Math.max(1,R*.06);
    ctx.strokeStyle=`rgba(250,245,255,${.9*appear})`;
    ctx.shadowColor="rgba(167,139,250,.95)";
    ctx.shadowBlur=R*.5*dpr;
    ctx.beginPath();ctx.arc(cx,cy,R*1.03,0,TAU);ctx.stroke();
    ctx.shadowBlur=0;

    // Implosão: clarão rápido e onda de choque correndo até as bordas.
    if(t>T_COLLAPSE){
      const s=Math.min(1,(t-T_COLLAPSE)/.7);
      ctx.lineWidth=2+7*(1-s);
      ctx.strokeStyle=`rgba(225,210,255,${.75*(1-s)})`;
      ctx.beginPath();ctx.arc(cx,cy,h+maxR*1.05*(1-Math.pow(1-s,3)),0,TAU);ctx.stroke();
      const flash=Math.max(0,1-(t-T_COLLAPSE)/.35);
      if(flash>0){ctx.fillStyle=`rgba(200,180,255,${.22*flash})`;ctx.fillRect(0,0,W,H);}
    }

    // Horizonte de eventos (preto).
    ctx.globalCompositeOperation="source-over";
    ctx.fillStyle="#000";
    ctx.beginPath();ctx.arc(cx,cy,R,0,TAU);ctx.fill();

    if(intro.isConnected)raf=requestAnimationFrame(frame);
  }
  raf=requestAnimationFrame(frame);
}
