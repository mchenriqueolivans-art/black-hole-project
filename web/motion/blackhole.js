/*
 * BLACK HOLE — a cena 3D central (Plano Mestre, Fase 5)
 *
 * Módulo ES: importa Three.js (web/vendor/three.module.min.js). Monta um
 * buraco negro — horizonte de eventos (esfera preta), anel de fótons e disco
 * de acreção em prata/dourado — dentro de todo elemento [data-blackhole].
 *
 * Princípios do Plano Mestre:
 *  - Reage ao scroll e, de leve, ao ponteiro. A coreografia do scroll é POR
 *    TELA ("modo"): data-bh-mode="home|login|dashboard" no [data-blackhole];
 *    sem o atributo, é a home. (Ver PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md.)
 *  - Orçamento: limita o pixel ratio, cai de qualidade em telas fracas e
 *    PARA quando sai da tela ou a aba fica oculta.
 *  - Degrada com elegância: sem WebGL, deixa o fundo estático de CSS
 *    (classe .bh-bh-fallback) e não faz nada. Com WebGL anima SEMPRE
 *    (decisão do dono, 2026-11-19: não há opção de reduzir animações).
 *
 * A página NÃO depende desta cena para nada de conteúdo; é decoração.
 */
import * as THREE from "../vendor/three.module.min.js";

function supportsWebGL(){
  try{
    const canvas=document.createElement("canvas");
    return Boolean(window.WebGLRenderingContext&&(canvas.getContext("webgl2")||canvas.getContext("webgl")));
  }catch(_){return false;}
}

// Disco de acreção: swirl de ruído em coordenadas polares, do interior quente
// (branco/dourado) para a borda fria (prata), com um corte limpo no horizonte.
const DISK_VERT=`
  varying vec2 vUv;
  void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
`;
const DISK_FRAG=`
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform vec3 uHot;      // interior
  uniform vec3 uCool;     // borda
  uniform float uIntensity;
  // Ruído de valor simples (barato) + fbm.
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float noise(vec2 p){
    vec2 i=floor(p),f=fract(p);
    vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
  }
  float fbm(vec2 p){
    float v=0.0,a=0.5;
    for(int i=0;i<5;i++){v+=a*noise(p);p*=2.02;a*=0.5;}
    return v;
  }
  void main(){
    // uv do RingGeometry: converte para raio (0 interno -> 1 externo) e ângulo.
    vec2 c=vUv*2.0-1.0;
    float r=length(c);
    float ang=atan(c.y,c.x);
    // Coordenadas periódicas no ângulo (sem costura/corte): 3 braços em espiral.
    // O interior gira mais rápido (rotação diferencial, como matéria caindo).
    float rot=uTime*(1.8-0.9*r);
    vec2 q=vec2(cos(3.0*ang),sin(3.0*ang))*(2.0+4.0*r);
    q=vec2(q.x*cos(rot)-q.y*sin(rot), q.x*sin(rot)+q.y*cos(rot));
    float dens=fbm(q+vec2(0.0,-uTime*0.6));
    dens=pow(dens,1.6);
    // Efeito Doppler: o lado que se aproxima fica mais dourado e brilhante; o outro, mais prateado.
    float doppler=0.55+0.45*cos(ang-0.9);
    // Brilho cai com o raio; borda interna incandescente.
    float glow=smoothstep(1.0,0.25,r);
    float inner=smoothstep(0.30,0.12,r);
    vec3 col=mix(uCool,uHot,glow*0.8+inner*0.6);
    float alpha=dens*glow*uIntensity*doppler;
    alpha+=inner*0.9*uIntensity;              // anel quente interno
    // Halo suave ao redor da borda interna (um "bloom" barato, sem pós-processamento).
    alpha+=exp(-pow((r-0.36)*6.0,2.0))*0.22*uIntensity;
    alpha*=smoothstep(0.08,0.16,r);           // recorte limpo no horizonte
    if(alpha<0.01) discard;
    gl_FragColor=vec4(col*(0.6+dens)*(0.8+0.4*doppler),alpha);
  }
`;

// ---- modos de cena (coreografia de scroll POR TELA) --------------------------
// O modo vem de data-bh-mode no elemento [data-blackhole]; sem atributo (ou com
// um nome desconhecido) é "home". Cada curva recebe a cena (s), o tempo (t), o
// progresso do scroll já suavizado (e, 0..1) e o ponteiro (-1..1), e posiciona
// grupo, câmera e estrelas. O que é comum a todos os modos (parallax do
// ponteiro, giro das estrelas, lookAt) fica no render.
const MODES={
  // HOME: no topo, grande e centralizado (atrás do "Boas-Vindas"); ao rolar, ele
  // ANCORA no canto DIREITO mostrando ~metade (parte pra fora), girando ali
  // enquanto a pessoa lê o resto da página (cena fixa, ver data-bh-dock).
  home(s,t,e,pointer){
    s.group.rotation.z=t*0.08;           // gira sempre (independe do scroll)
    s.group.rotation.x=-0.95+e*0.2;
    s.group.position.x=2.6+e*2.0;            // ancora na borda direita (metade pra fora)
    s.group.scale.setScalar(0.86-e*0.24);   // encolhe de leve
    s.camera.position.z=6.2+e*0.15;      // a câmera quase não mexe
    s.camera.position.y=0.9-e*0.05;
    s.stars.position.x=-e*1.2;           // estrelas puxam de leve para o lado oposto
  },
  // LOGIN (Passo 3 do PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md): rolar "puxa" a
  // pessoa para DENTRO do buraco negro — a câmera mergulha, o disco e o giro
  // aceleram, o anel de fótons e o disco brilham mais e as estrelas vêm ao
  // encontro. O texto da tela fica preso por cima (.bh-void-stage[data-bh-overlay]).
  login(s,t,e,pointer){
    // Relógio próprio do disco: avança mais rápido conforme a pessoa rola. Somar
    // dt (em vez de usar t*fator) evita o "pulo" de fase quando o fator muda.
    const last=(s.lastT===undefined)?t:s.lastT;
    const dt=Math.min(0.1,Math.max(0,t-last));
    s.lastT=t;
    s.clock=(s.clock||0)+dt*(1+e*1.6);
    s.diskUniforms.uTime.value=s.clock;
    s.group.rotation.z=s.clock*0.08;
    s.group.rotation.x=-0.95+e*0.12;
    s.group.position.x=e*0.7;              // leve deriva para a direita (texto à esquerda)
    s.group.scale.setScalar(1);
    s.diskUniforms.uIntensity.value=1+e*0.25;   // disco mais intenso
    s.photon.material.opacity=0.8+e*0.2;        // anel de fótons brilha mais
    s.camera.position.z=6.2-e*2.3;        // mergulho: de 6.2 para 3.9
    s.camera.position.y=0.9-e*0.45;       // câmera baixa, visão mais rasante
    s.stars.position.x=-e*0.4;
    s.stars.position.z=e*4;               // estrelas vêm ao encontro
  },
  // DASHBOARD: por enquanto clona a home. Ganha curva própria no Passo 6.
  dashboard(s,t,e,pointer){MODES.home(s,t,e,pointer);},
  // RESGATE (/resgatar): buraco menor, parado na metade direita do hero, sem o efeito de rolagem.
  redeem(s,t,e,pointer){
    s.group.rotation.z=t*0.08;
    s.group.rotation.x=-0.95;
    s.group.position.set(REDEEM_X,REDEEM_Y,0);
    s.group.scale.setScalar(REDEEM_SCALE);
    s.camera.position.set(0,0.9,6.2);
    s.stars.position.x=0;
  }
};
// Tamanho e posição da cena de resgate (ajustáveis sem mexer nas outras telas).
const REDEEM_SCALE=0.44, REDEEM_X=2.7, REDEEM_Y=0.95;
function resolveMode(name){
  const key=String(name||"").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(MODES,key)?key:"home";
}

function createScene(container,canvas,mode,dockArg){
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:"low-power"});
  // Cena fixa da home (data-bh-dock): lido depois do renderer existir.
  const dock=dockArg===undefined?container.hasAttribute("data-bh-dock"):Boolean(dockArg);
  renderer.setClearColor(0x000000,0);
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(42,1,0.1,100);
  camera.position.set(0,0.9,6.2);
  camera.lookAt(0,0,0);

  const group=new THREE.Group();
  // Leve inclinação: vemos o disco quase de lado, como nas referências.
  group.rotation.x=-0.95;
  scene.add(group);

  // Horizonte de eventos: esfera preta fosca. Some com o fundo, mas ocupa o volume.
  const horizon=new THREE.Mesh(new THREE.SphereGeometry(1.0,48,48),new THREE.MeshBasicMaterial({color:0x000000}));
  group.add(horizon);

  // Anel de fótons: um aro fino e brilhante bem rente ao horizonte.
  const photon=new THREE.Mesh(new THREE.TorusGeometry(1.05,0.012,16,120),
    new THREE.MeshBasicMaterial({color:0xf4ecd8,transparent:true,opacity:0.8,blending:THREE.AdditiveBlending}));
  group.add(photon);
  // Halo do anel de fótons: uma faixa larga e quase transparente em volta do aro.
  const photonHaloMat=new THREE.MeshBasicMaterial({color:0xfff3d6,transparent:true,opacity:0.14,blending:THREE.AdditiveBlending,depthWrite:false});
  const photonHalo=new THREE.Mesh(new THREE.TorusGeometry(1.05,0.07,16,120),photonHaloMat);
  group.add(photonHalo);

  const diskUniforms={
    uTime:{value:0},
    uHot:{value:new THREE.Color(0xfff3d6)},
    uCool:{value:new THREE.Color(0x9aa0aa)},
    uIntensity:{value:1.0}
  };
  const diskMat=new THREE.ShaderMaterial({
    vertexShader:DISK_VERT,fragmentShader:DISK_FRAG,uniforms:diskUniforms,
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide
  });
  const disk=new THREE.Mesh(new THREE.RingGeometry(1.08,3.4,128,1),diskMat);
  group.add(disk);

  // Poeira estelar discreta ao fundo (não concorre com o disco).
  const starCount=320;
  const positions=new Float32Array(starCount*3);
  for(let i=0;i<starCount;i++){
    const rad=14+Math.random()*26;
    const a=Math.random()*Math.PI*2,b=Math.acos(2*Math.random()-1);
    positions[i*3]=rad*Math.sin(b)*Math.cos(a);
    positions[i*3+1]=rad*Math.sin(b)*Math.sin(a);
    positions[i*3+2]=rad*Math.cos(b)-10;
  }
  const starGeo=new THREE.BufferGeometry();
  starGeo.setAttribute("position",new THREE.BufferAttribute(positions,3));
  const stars=new THREE.Points(starGeo,new THREE.PointsMaterial({color:0xbfc3c9,size:0.05,transparent:true,opacity:0.6,sizeAttenuation:true}));
  scene.add(stars);

  const state={mode:resolveMode(mode),renderer,scene,camera,group,disk,diskUniforms,stars,horizon,photon,
    geometries:[horizon.geometry,photon.geometry,photonHalo.geometry,disk.geometry,starGeo],
    materials:[horizon.material,photon.material,photonHaloMat,diskMat,stars.material]};

  // Qualidade adaptativa (1 = cheia, mínimo 0.6): reduz o pixel ratio se os quadros ficarem lentos.
  state.quality=1;
  let lastW=0,lastH=0,lastRatio=0;
  state.resize=function(){
    const rect=container.getBoundingClientRect();
    const w=Math.max(1,rect.width),h=Math.max(1,rect.height);
    // Telas pequenas/fracas: menos pixels para manter 60fps. A cena fixa da home
    // (dock) cobre a página inteira, então também fica um pouco abaixo.
    const weak=window.innerWidth<720||(navigator.hardwareConcurrency||8)<=4||document.documentElement.classList.contains("bh-lite");
    const base=Math.min(window.devicePixelRatio||1,weak?1.25:document.documentElement.classList.contains("bh-max")?2:dock?1.5:1.75);
    const ratio=Math.max(Math.min(base,1),base*state.quality);
    const rw=Math.round(w),rh=Math.round(h);
    if(rw===lastW&&rh===lastH&&ratio===lastRatio)return;
    lastW=rw;lastH=rh;lastRatio=ratio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
  };
  const curve=MODES[state.mode];
  state.render=function(t,scroll,pointer){
    diskUniforms.uTime.value=t;
    // Ease suave (smoothstep) para a transição do scroll.
    const e=scroll*scroll*(3-2*scroll);
    // A coreografia do scroll é a do modo desta tela (ver MODES acima).
    curve(state,t,e,pointer);
    // Comum a todos os modos: parallax leve do ponteiro e giro das estrelas.
    camera.position.x+= (pointer.x*0.4 - camera.position.x)*0.05;
    stars.rotation.y=t*0.01;
    camera.lookAt(0,0,0);
    renderer.render(scene,camera);
  };
  state.dispose=function(){
    state.geometries.forEach(g=>g.dispose());
    state.materials.forEach(m=>m.dispose());
    renderer.dispose();
  };
  return state;
}

function mount(container){
  if(container.dataset.blackholeReady)return;
  container.dataset.blackholeReady="1";
  // Sem WebGL: mantém o fundo estático de CSS.
  if(!supportsWebGL()){container.classList.add("is-static");return;}

  const canvas=document.createElement("canvas");
  canvas.className="bh-bh-canvas";
  canvas.setAttribute("aria-hidden","true");
  container.appendChild(canvas);

  let scene;
  try{scene=createScene(container,canvas,container.dataset.bhMode);}
  catch(_){container.classList.add("is-static");canvas.remove();return;}
  container.classList.add("is-live");
  container.dataset.bhModeResolved=scene.mode;   // para conferir no navegador
  scene.resize();
  scene.render(0,0,{x:0,y:0});   // um quadro imediato, para nunca ficar preto antes do play()

  // Progresso do scroll. Num "palco fixo" (data-bh-stage), o canvas fica preso
  // (sticky) e o progresso é medido pelo palco alto que rola por baixo — assim o
  // buraco negro persiste e desliza enquanto a pessoa rola. Fora do palco, usa a
  // própria seção.
  // data-bh-dock (home): a cena é FIXA e cobre a página inteira; o progresso vem
  // da rolagem da página. Ao rolar ~uma tela, o buraco negro "ancora" no canto
  // direito (metade pra fora) e fica girando ali enquanto a pessoa lê o resto.
  const dock=container.hasAttribute("data-bh-dock");
  const stage=container.closest("[data-bh-stage]");
  let scroll=0;const pointer={x:0,y:0};
  function readScroll(){
    if(dock){
      scroll=Math.min(1,Math.max(0,window.scrollY/(window.innerHeight*0.9)));
    }else if(stage){
      const rect=stage.getBoundingClientRect();
      const scrollable=Math.max(1,rect.height-window.innerHeight);
      scroll=Math.min(1,Math.max(0,-rect.top/scrollable));
    }else{
      const rect=container.getBoundingClientRect();
      const span=rect.height+window.innerHeight;
      scroll=Math.min(1,Math.max(0,(window.innerHeight-rect.top)/span));
    }
  }
  readScroll();

  const start=performance.now();
  // Medição de quadros: a cada 45, se a média passar de 28 ms, baixa a qualidade
  // (pixel ratio) em 15%, até 0.6. Quadros muito espaçados (>0.3 s) ou com a aba
  // oculta são do navegador segurando o desenho, não de máquina lenta: descarta.
  let mFrames=0,mAcc=0,mLast=0;
  function measure(now){
    const dt=mLast?(now-mLast)/1000:0;
    mLast=now;
    if(dt<=0)return;
    if(dt>0.3||document.hidden){mFrames=0;mAcc=0;return;}
    mFrames++;mAcc+=dt;
    if(mFrames<45)return;
    const avg=mAcc/mFrames;mFrames=0;mAcc=0;
    if(avg>0.028&&scene.quality>0.6){scene.quality=Math.max(0.6,scene.quality*0.85);scene.resize();}
  }
  const draw=()=>{
    const now=performance.now();
    scene.render((now-start)/1000,scroll,pointer);
    measure(now);
  };
  // Usa o ticker do GSAP só quando ele está REALMENTE ativo; senão, rAF próprio.
  // (BHMotion.onFrame existe como stub mesmo com o motor desligado — não serve.)
  const useGsap=()=>Boolean(window.BHMotion&&window.BHMotion.enabled&&window.BHMotion.onFrame);
  let running=false,stopFrame=null,rafId=0;
  function frame(){rafId=0;draw();if(running) rafId=requestAnimationFrame(frame);}
  function play(){
    if(running)return;running=true;
    mFrames=0;mAcc=0;mLast=0;
    if(useGsap())stopFrame=window.BHMotion.onFrame(draw);
    else rafId=requestAnimationFrame(frame);
  }
  function pause(){
    running=false;
    if(stopFrame){stopFrame();stopFrame=null;}
    if(rafId){cancelAnimationFrame(rafId);rafId=0;}
  }

  // Só anima enquanto está visível na tela.
  const io=new IntersectionObserver(entries=>{entries[0].isIntersecting?play():pause();},{threshold:0.01});
  io.observe(container);
  const onScroll=()=>readScroll();
  const onPointer=e=>{pointer.x=(e.clientX/window.innerWidth)*2-1;pointer.y=(e.clientY/window.innerHeight)*2-1;};
  // A rolagem é relida na hora; o redimensionamento do renderer espera 120 ms
  // (no celular a barra de endereço dispara vários resize seguidos).
  let resizeTimer=0;
  const onResize=()=>{
    readScroll();
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>{resizeTimer=0;scene.resize();readScroll();},120);
  };
  const onVisibility=()=>{document.hidden?pause():play();};
  window.addEventListener("scroll",onScroll,{passive:true});
  window.addEventListener("pointermove",onPointer,{passive:true});
  window.addEventListener("resize",onResize);
  document.addEventListener("visibilitychange",onVisibility);

  container.bhBlackhole={
    mode:scene.mode,
    destroy(){
      pause();io.disconnect();
      clearTimeout(resizeTimer);resizeTimer=0;
      window.removeEventListener("scroll",onScroll);
      window.removeEventListener("pointermove",onPointer);
      window.removeEventListener("resize",onResize);
      document.removeEventListener("visibilitychange",onVisibility);
      scene.dispose();canvas.remove();
      delete container.dataset.blackholeReady;
    }
  };
}

function boot(){document.querySelectorAll("[data-blackhole]").forEach(mount);}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
export {mount};
