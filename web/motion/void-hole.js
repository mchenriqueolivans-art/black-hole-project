/*
 * VOID — buraco negro animado. Roxo e preto. Fixo por padrão; a home o conduz
 * pela rolagem escrevendo container.voidStage (ver ui/home-scroll.js).
 *
 * Versão principal (WebGL): para cada pixel, a luz é seguida de trás para a
 * frente em volta do buraco negro (aproximação de Schwarzschild). A curvatura
 * da luz desenha sozinha:
 *  - o lado de trás do disco curvado por cima e por baixo da sombra;
 *  - o anel de fótons na borda da sombra (mais forte do lado que se aproxima);
 *  - as estrelas distorcidas perto do buraco, como uma lente.
 * O disco tem turbulência girando em órbita de Kepler (o de dentro é mais
 * rápido), brilho Doppler e desvio gravitacional para o vermelho.
 * Pós-processamento: bloom (os pontos mais brilhantes vazam luz) e grão de
 * filme só onde há luz — o fundo continua 100% preto.
 *
 * Interação (opcional, data-void-link="<seletor do link>"):
 *  - mouse/foco no link: o disco acelera e acende;
 *  - clique comum: a câmera mergulha no buraco negro (~1 s) e então segue o
 *    link. Clique com modificador, aba oculta ou versão 2D seguem o link na
 *    hora; um cronômetro garante a ida se algo travar.
 *
 * Reserva (canvas 2D, partículas): entra sozinha sem WebGL, com renderizador
 * de software, se o shader falhar ou se a máquina não aguentar nem na menor
 * resolução. Qualidade adaptativa: a resolução interna cai se os quadros
 * ficarem lentos.
 *
 * Arquivo local (CSP: nada inline, nada de CDN, sem Three.js).
 * Uso: <div data-void-hole></div> + <script type="module" src="/motion/void-hole.js">.
 * Opcional: data-void-clear="<seletor>" = bloco de texto que o buraco negro
 * não deve cobrir no celular (ele se encaixa no espaço acima desse bloco);
 * [data-void-status] = região aria-live que avisa "Abrindo o Discord…".
 * Começa sozinha e anima SEMPRE: decisão do dono (2026-11-19), o site não
 * tem modo de animação reduzida. Só pausa com a aba oculta (economia).
 */
const TAU=Math.PI*2;

/* Na tela com abertura (login), o buraco negro grande só começa a surgir quando
   ela termina (motion/void-intro.js marca .is-done). Limite de 4 s, para nunca
   ficar escondido se a abertura não terminar por algum motivo. */
const introEl=document.querySelector("[data-void-intro]");
const introUntil=performance.now()+4000;
function introHolding(){
  return !!introEl&&introEl.isConnected&&!introEl.classList.contains("is-done")&&performance.now()<introUntil;
}

/** Onde fica o buraco negro (em px CSS): centro e raio da sombra.
 *  tight=true na versão WebGL: os arcos de lente passam bem além da sombra
 *  (≈1,8R acima e 1,4R abaixo), então ela precisa de um raio menor no celular. */
function place(container,rect,tight=false){
  const W=rect.width,H=rect.height;
  if(W>=760) return {cx:W*.64,cy:H*.5,R:Math.min(W,H)*.135};
  // Celular: encaixa no espaço livre entre a marca e o começo do texto.
  let top=H*.42;
  const sel=container.dataset.voidClear;
  const block=sel&&document.querySelector(sel);
  if(block)top=block.getBoundingClientRect().top-rect.top;
  const HEADER=56,space=Math.max(110,top-HEADER);
  return tight
    ?{cx:W*.5,cy:HEADER+space*.54,R:Math.min(W*.13,space*.25)}
    :{cx:W*.5,cy:HEADER+space*.5,R:Math.min(W*.17,space*.31)};
}

/* ======================================================================= */
/*  Versão principal: WebGL com lente gravitacional                         */
/* ======================================================================= */

/* Dentro do launcher BLACK HOLE (dono, 2 Jan 2027): parado, o buraco negro só gira como um vídeo; a animação
   completa volta enquanto a pessoa rola a página. */
const LH=/\bBlackHoleLauncher\/\d/.test(navigator.userAgent);
let rolou=0;
if(LH)for(const ev of ["scroll","wheel","touchmove","keydown"])window.addEventListener(ev,()=>{rolou=performance.now();},{passive:true});

const PRECISION=`#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const VERT=`attribute vec2 a_pos;
varying vec2 v_uv;
void main(){v_uv=a_pos*0.5+0.5;gl_Position=vec4(a_pos,0.0,1.0);}`;

const FRAG=PRECISION+`
uniform vec2 u_center;
uniform float u_R;
uniform float u_time;
uniform float u_fade;
uniform vec3 u_cam;
uniform vec3 u_right;
uniform vec3 u_up;
uniform vec3 u_fwd;
uniform float u_k;
uniform float u_energy;   /* 0 parado; 1 mouse no botão; >1 mergulhando */
uniform float u_ring;     /* raio da sombra em unidades de R (cresce no mergulho) */
uniform float u_dist;     /* distância da câmera, em raios de Schwarzschild */

const float RIN=3.0;
const float ROUT=11.0;
const float SPIN=5.5;   /* borda de dentro ≈ 6 s por volta */
const float TAU=6.2831853;

/* aleatório sem sin(): estável na GPU */
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*0.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float h31(vec3 p){vec3 q=fract(p*0.1031);q+=dot(q,q.zyx+31.32);return fract((q.x+q.y)*q.z);}

/* ruído periódico no ângulo: o disco fecha a volta sem emenda */
float pnoise(vec2 p,float per){
  vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);
  float x0=mod(i.x,per);float x1=mod(i.x+1.0,per);
  float a=h21(vec2(x0,i.y));float b=h21(vec2(x1,i.y));
  float c=h21(vec2(x0,i.y+1.0));float d=h21(vec2(x1,i.y+1.0));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float pfbm(vec2 p,float per){
  float v=0.0;float a=0.5;
  for(int i=0;i<4;i++){v+=a*pnoise(p,per);p*=2.0;per*=2.0;a*=0.5;}
  return v/0.9375;
}
/* faixas ao longo da órbita, curtas o bastante (24 por volta) para o giro ser visível */
float diskNoise(float r,float phi,float seed){
  return pfbm(vec2(fract(phi/TAU)*24.0,r*1.7+seed),24.0);
}
/* giro diferencial sem "enrolar" para sempre: duas camadas que se revezam */
float flowTex(float r,float phi){
  float w=SPIN/pow(r,1.5);
  float T=16.0;
  float p1=fract(u_time/T);float p2=fract(u_time/T+0.5);
  float n1=diskNoise(r,phi-w*p1*T,0.0);
  float n2=diskNoise(r,phi-w*p2*T,37.0);
  float w1=1.0-abs(2.0*p1-1.0);float w2=1.0-w1;
  return clamp((n1*w1+n2*w2-0.5)/sqrt(w1*w1+w2*w2)+0.5,0.0,1.0);
}

vec3 palette(float x){
  vec3 deep=vec3(0.16,0.04,0.40);
  vec3 vio=vec3(0.50,0.20,1.00);
  vec3 lil=vec3(0.78,0.62,1.00);
  vec3 wht=vec3(1.00,0.97,1.00);
  vec3 c=mix(deep,vio,smoothstep(0.0,0.45,x));
  c=mix(c,lil,smoothstep(0.45,0.8,x));
  return mix(c,wht,smoothstep(0.8,1.15,x));
}

/* cor e opacidade do disco no ponto p, para a luz que chega pela direção dir */
vec4 disk(vec3 p,vec3 dir){
  float r=length(p.xz);
  if(r<RIN-0.2||r>ROUT)return vec4(0.0);
  float t=clamp((r-RIN)/(ROUT-RIN),0.0,1.0);
  float prof=smoothstep(RIN-0.2,RIN+0.45,r)*pow(1.0-t,1.4)*(0.45+1.3*exp(-(r-RIN)*0.7));
  float tex=flowTex(r,atan(p.z,p.x));
  float dens=prof*(0.32+1.3*tex*tex);   /* contraste das manchas: dá para ver o giro */
  vec3 vdir=normalize(vec3(-p.z,0.0,p.x));
  float v=min(0.62,sqrt(0.5/max(r-1.0,0.5)));
  float gam=1.0/sqrt(1.0-v*v);
  float D=1.0/(gam*(1.0-v*dot(vdir,-dir)));   /* Doppler */
  float g=D*sqrt(max(0.0,1.0-1.0/r));          /* + desvio gravitacional */
  float I=dens*pow(g,2.4)*1.9*(1.0+0.35*u_energy);
  float temp=(0.18+0.72*(1.0-t))*mix(0.75,1.2,clamp(g-0.5,0.0,1.0));
  return vec4(palette(temp)*I,clamp(dens*1.2,0.0,1.0));
}

/* céu 100% preto; só as estrelas acendem. sfade apaga as estrelas onde a
   gravidade as estica demais (perto do buraco elas viram risquinhos). */
vec3 sky(vec3 d,float sfade){
  vec3 c=vec3(0.0);
  vec3 q=d*220.0;
  float h=h31(floor(q));
  if(h>0.982){
    vec3 fq=fract(q)-0.5;
    float tw=0.65+0.35*sin(u_time*(1.0+h*3.0)+h*50.0);
    c+=vec3(0.85,0.80,1.0)*smoothstep(0.26,0.0,length(fq))*(h-0.982)*80.0*tw*sfade;
  }
  return c;
}

void main(){
  vec2 uv=(gl_FragCoord.xy-u_center)/u_R;
  vec3 dir=normalize(u_fwd+(uv.x*u_right+uv.y*u_up)*u_k);
  vec3 rd=dir;
  vec3 pos=u_cam;
  vec3 hv=cross(pos,dir);
  float h2=dot(hv,hv);
  vec3 col=vec3(0.0);float alpha=0.0;
  float rmin=1e5;
  float haze=0.0;
  float crossings=0.0;
  bool captured=false;
  if(h2>256.0){
    /* longe do buraco: a luz passa quase reta (nunca cruza o disco, r>16>ROUT) */
    float b=sqrt(h2);
    rmin=b;
    vec3 p0=pos-dot(pos,dir)*dir;
    dir=normalize(dir-normalize(p0)*(2.0/b));
  }else{
    for(int i=0;i<170;i++){
      float r=length(pos);
      float dt=clamp(0.07*r,0.03,1.5);
      dir+=-1.5*h2*pos/(r*r*r*r*r)*dt;
      vec3 np=pos+dir*dt;
      if(pos.y*np.y<0.0){
        /* só a imagem direta e a curvada; as de ordem maior viram o anel de fótons */
        if(crossings<1.5){
          vec4 dk=disk(mix(pos,np,pos.y/(pos.y-np.y)),normalize(dir));
          col+=(1.0-alpha)*dk.rgb;
          alpha+=(1.0-alpha)*dk.a;
        }
        crossings+=1.0;
      }
      pos=np;
      float nr=length(pos);
      rmin=min(rmin,nr);
      /* gás luminoso em volta do disco: dá volume em vez de uma folha fina */
      float rr=length(pos.xz);
      haze+=dt*exp(-abs(pos.y)*2.2)*smoothstep(ROUT+3.0,RIN,rr)*smoothstep(RIN-0.8,RIN+0.6,rr)*(1.0-alpha);
      if(nr<1.0){captured=true;break;}
      if(nr>40.0&&dot(pos,dir)>0.0)break;
      if(alpha>0.995)break;
    }
    /* raio que ficou girando perto da borda sem escapar: conta como engolido */
    if(!captured&&length(pos)<12.0)captured=true;
  }
  /* esticão da lente fraca ≈ (θE/θ)²; θE²/θsombra² = 2D/2,598² ≈ 0,296·D */
  float stretch=0.296*u_dist*u_ring*u_ring/max(dot(uv,uv),0.01);
  vec3 bg=captured?vec3(0.0):sky(normalize(dir),1.0/(1.0+3.0*stretch*stretch));
  /* anel de fótons: na borda da sombra (|uv|=u_ring), ~2,4 px, liso em qualquer
     resolução; mais forte do lado que gira em nossa direção (Doppler);
     o disco da frente passa por cima dele (1-alpha) */
  vec3 off=rd-u_fwd*dot(rd,u_fwd);
  float side=dot(normalize(off+vec3(1e-6)),vec3(-1.0,0.0,0.0));
  float ring=exp(-pow((length(uv)-u_ring)*u_R/2.4,2.0))*(1.0-alpha)*(0.35+1.05*smoothstep(-1.0,1.0,side));
  /* raio engolido não soma brilho: a sombra fica preta de verdade */
  float lit=captured?0.0:1.0;
  float boost=1.0+0.5*u_energy;
  vec3 glow=vec3(0.42,0.20,0.95)*0.09*exp(-max(rmin-1.5,0.0)*0.9)*lit*boost
           +vec3(0.86,0.76,1.00)*ring*0.5
           +vec3(0.38,0.16,0.90)*haze*0.035*lit*boost;
  vec3 c=col*u_fade+(1.0-alpha*u_fade)*bg+glow*u_fade;
  c=vec3(1.0)-exp(-c*1.5);
  gl_FragColor=vec4(c,1.0);
}`;

/* bloom 1/3: extrai o que brilha (e já reduz para 1/4 da resolução) */
const BRIGHT=PRECISION+`
varying vec2 v_uv;uniform sampler2D u_tex;uniform vec2 u_texel;
void main(){
  vec3 c=(texture2D(u_tex,v_uv+u_texel*vec2(-1.0,-1.0)).rgb+texture2D(u_tex,v_uv+u_texel*vec2(1.0,-1.0)).rgb
         +texture2D(u_tex,v_uv+u_texel*vec2(-1.0,1.0)).rgb+texture2D(u_tex,v_uv+u_texel*vec2(1.0,1.0)).rgb)*0.25;
  float l=max(c.r,max(c.g,c.b));
  gl_FragColor=vec4(c*smoothstep(0.42,0.95,l),1.0);
}`;

/* bloom 2/3: desfoque gaussiano separável (9 amostras em 5 leituras) */
const BLUR=PRECISION+`
varying vec2 v_uv;uniform sampler2D u_tex;uniform vec2 u_dir;
void main(){
  vec3 c=texture2D(u_tex,v_uv).rgb*0.227027;
  c+=(texture2D(u_tex,v_uv+u_dir*1.3846).rgb+texture2D(u_tex,v_uv-u_dir*1.3846).rgb)*0.316216;
  c+=(texture2D(u_tex,v_uv+u_dir*3.2308).rgb+texture2D(u_tex,v_uv-u_dir*3.2308).rgb)*0.070270;
  gl_FragColor=vec4(c,1.0);
}`;

/* bloom 3/3 + grão: soma o brilho vazado; o grão é proporcional à luz,
   então o preto continua 0,0,0 */
const COMPOSITE=PRECISION+`
varying vec2 v_uv;uniform sampler2D u_scene;uniform sampler2D u_bloom;
uniform float u_bloomK;uniform float u_seed;
float hh(vec2 p){vec3 q=fract(vec3(p.xyx)*0.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){
  vec3 c=texture2D(u_scene,v_uv).rgb+texture2D(u_bloom,v_uv).rgb*u_bloomK;
  float l=max(c.r,max(c.g,c.b));
  c+=(hh(gl_FragCoord.xy+u_seed)-0.5)*0.07*sqrt(min(l,1.0));
  gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);
}`;

function compile(gl,type,src){
  const s=gl.createShader(type);
  gl.shaderSource(s,src);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);return null;}
  return s;
}
function program(gl,fragment){
  const v=compile(gl,gl.VERTEX_SHADER,VERT),f=compile(gl,gl.FRAGMENT_SHADER,fragment);
  if(!v||!f)return null;
  const p=gl.createProgram();
  gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))return null;
  return {prog:p,aPos:gl.getAttribLocation(p,"a_pos"),loc:{}};
}
function softwareRenderer(gl){
  try{
    const ext=gl.getExtension("WEBGL_debug_renderer_info");
    const name=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):"";
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  }catch(e){return false;}
}

const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l];};

function mountGL(container){
  const canvas=document.createElement("canvas");
  canvas.className="bh-void-canvas";
  canvas.setAttribute("aria-hidden","true");
  let gl=null;
  try{
    gl=canvas.getContext("webgl",{alpha:false,antialias:false,depth:false,stencil:false,
      premultipliedAlpha:false,powerPreference:"high-performance"});
  }catch(e){gl=null;}
  if(!gl||softwareRenderer(gl))return false;
  const scene=program(gl,FRAG);
  if(!scene)return false;
  // Pós-processamento é um extra: se algum shader dele falhar, a cena sai sem bloom.
  const bright=program(gl,BRIGHT),blur=program(gl,BLUR),comp=program(gl,COMPOSITE);
  container.appendChild(canvas);

  const buf=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const loc=(p,n)=>(n in p.loc)?p.loc[n]:(p.loc[n]=gl.getUniformLocation(p.prog,n));
  function use(p,fb,w,h){
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.viewport(0,0,w,h);
    gl.useProgram(p.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.enableVertexAttribArray(p.aPos);
    gl.vertexAttribPointer(p.aPos,2,gl.FLOAT,false,0,0);
  }
  function texture(unit,t,p,name){
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,t);
    gl.uniform1i(loc(p,name),unit);
  }
  function target(w,h){
    const tex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    const fb=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
    const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    if(ok)return {tex,fb};
    gl.deleteFramebuffer(fb);gl.deleteTexture(tex);
    return null;
  }
  const drop=t=>{if(t){gl.deleteFramebuffer(t.fb);gl.deleteTexture(t.tex);}};
  let post=null;   // {scene,a,b,sw,sh} quando o bloom está ativo

  const DIST=24;                    // distância da câmera (em raios de Schwarzschild)
  const ELEV=.1;                    // câmera um pouco acima do plano do disco
  const ROLL=.13;                   // disco levemente inclinado na tela
  const K=Math.tan(Math.asin(2.598/DIST)); // campo de visão fixo: borda da sombra = R na tela
  const DIVE_MS=1000;               // duração do mergulho ao entrar
  const MIN_SCALE=.32;
  const pointer={x:0,y:0,tx:0,ty:0};
  // Resolução interna (fração dos px CSS). Medido numa Intel Iris Xe integrada:
  // 1920×977 a .8 ≈ 7 ms/quadro; a qualidade adaptativa baixa se a máquina sofrer.
  // Resolução interna em px do APARELHO (até 1,5x): em telas com escala 125–150% o
  // desenho sai nítido em vez de esticado. A qualidade adaptativa baixa se precisar.
  let W=1,H=1,spot={cx:0,cy:0,R:1},scale=Math.min(window.devicePixelRatio||1,1);   // modo economia sempre (dono, 20 Dez 2026)
  let running=false,raf=0,last=0,clock=0,fade=0,frames=0,acc=0,dead=false;
  let boost=0,boostTarget=0,dive=null;

  let lastW=0,lastH=0;   // último tamanho interno aplicado (evita recriar à toa)
  function size(){
    canvas.width=lastW=Math.max(2,Math.round(W*scale));
    canvas.height=lastH=Math.max(2,Math.round(H*scale));
    if(post){drop(post.scene);drop(post.a);drop(post.b);post=null;}
    if(bright&&blur&&comp){
      const w=canvas.width,h=canvas.height;
      const sw=Math.max(2,Math.round(w/4)),sh=Math.max(2,Math.round(h/4));
      const s=target(w,h),a=target(sw,sh),b=target(sw,sh);
      if(s&&a&&b)post={scene:s,a,b,sw,sh};
      else{drop(s);drop(a);drop(b);}
    }
  }
  function layout(){
    const rect=container.getBoundingClientRect();
    W=Math.max(1,rect.width);H=Math.max(1,rect.height);
    spot=place(container,rect,true);
    if(W<760)scale=Math.min(scale,1);
    const rw=Math.max(2,Math.round(W*scale)),rh=Math.max(2,Math.round(H*scale));
    if(rw===lastW&&rh===lastH&&canvas.width>2)return;   // mesmo tamanho: mantém texturas
    size();
  }

  function go(){
    if(!dive||dive.gone)return;
    dive.gone=true;
    location.assign(dive.href);
  }

  function draw(dt){
    const ease=Math.min(1,dt*2.5);
    pointer.x+=(pointer.tx-pointer.x)*ease;
    pointer.y+=(pointer.ty-pointer.y)*ease;
    boost+=(boostTarget-boost)*Math.min(1,dt*3);
    // Palco conduzido por fora (home): container.voidStage={x,y,r,energy,tilt},
    // com x,y em fração da área e r em fração do menor lado. Sem ele, fica fixo.
    const st=container.voidStage;
    if(st)spot={cx:st.x*W,cy:st.y*H,R:st.r*Math.min(W,H)};
    let dist=DIST,energy=boost+(st?st.energy||0:0);
    if(dive){
      const p=Math.min(1,(performance.now()-dive.t0)/DIVE_MS);
      dist=DIST-(DIST-1.3)*Math.pow(p,2.4);   // acelera para dentro
      energy=Math.max(boost,1)+1.2*p;
      if(p>=1)go();
    }
    clock+=Math.min(dt,.05)*(1+1.3*energy);   // o disco gira mais rápido com energia
    const az=pointer.x*.06,el=ELEV+pointer.y*.035+(st?st.tilt||0:0);
    const cam=[dist*Math.sin(az)*Math.cos(el),dist*Math.sin(el),-dist*Math.cos(az)*Math.cos(el)];
    const f=norm(sub([0,0,0],cam));
    const r=norm(cross(f,[0,1,0])),u=cross(r,f);
    const c=Math.cos(ROLL),s=Math.sin(ROLL);
    const right=[c*r[0]+s*u[0],c*r[1]+s*u[1],c*r[2]+s*u[2]];
    const up=[-s*r[0]+c*u[0],-s*r[1]+c*u[1],-s*r[2]+c*u[2]];
    // com a câmera dentro da esfera de fótons a sombra cobre tudo: sem anel
    const ring=dist>2.7?Math.tan(Math.asin(Math.min(.999,2.598/dist)))/K:99;
    const w=canvas.width,h=canvas.height,k=w/W;

    use(scene,post?post.scene.fb:null,w,h);
    gl.uniform2f(loc(scene,"u_center"),spot.cx*k,(H-spot.cy)*k);
    gl.uniform1f(loc(scene,"u_R"),spot.R*k);
    gl.uniform1f(loc(scene,"u_time"),clock);
    gl.uniform1f(loc(scene,"u_fade"),fade);
    gl.uniform3f(loc(scene,"u_cam"),cam[0],cam[1],cam[2]);
    gl.uniform3f(loc(scene,"u_right"),right[0],right[1],right[2]);
    gl.uniform3f(loc(scene,"u_up"),up[0],up[1],up[2]);
    gl.uniform3f(loc(scene,"u_fwd"),f[0],f[1],f[2]);
    gl.uniform1f(loc(scene,"u_k"),K);
    gl.uniform1f(loc(scene,"u_energy"),energy);
    gl.uniform1f(loc(scene,"u_ring"),ring);
    gl.uniform1f(loc(scene,"u_dist"),dist);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(!post)return;

    const {sw,sh}=post;
    use(bright,post.a.fb,sw,sh);
    texture(0,post.scene.tex,bright,"u_tex");
    gl.uniform2f(loc(bright,"u_texel"),1/w,1/h);
    gl.drawArrays(gl.TRIANGLES,0,3);
    for(const spread of [1,2.2]){
      use(blur,post.b.fb,sw,sh);
      texture(0,post.a.tex,blur,"u_tex");
      gl.uniform2f(loc(blur,"u_dir"),spread/sw,0);
      gl.drawArrays(gl.TRIANGLES,0,3);
      use(blur,post.a.fb,sw,sh);
      texture(0,post.b.tex,blur,"u_tex");
      gl.uniform2f(loc(blur,"u_dir"),0,spread/sh);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    use(comp,null,w,h);
    texture(0,post.scene.tex,comp,"u_scene");
    texture(1,post.a.tex,comp,"u_bloom");
    gl.uniform1f(loc(comp,"u_bloomK"),.85+.45*energy);
    gl.uniform1f(loc(comp,"u_seed"),Math.floor(Math.random()*997));
    gl.drawArrays(gl.TRIANGLES,0,3);
    // solta as texturas: nenhuma fica presa como entrada e saída ao mesmo tempo
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,null);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,null);
  }

  // Se os quadros ficam lentos, baixa a resolução interna; no limite, troca pela versão 2D.
  function measure(dt){
    // Quadro muito espaçado = aba/painel em segundo plano (o navegador segura os
    // quadros), não máquina lenta: descarta a amostra em vez de baixar a qualidade.
    if(dt<=0)return;
    if(dt>.3||document.hidden){frames=0;acc=0;return;}
    frames++;acc+=dt;
    if(frames<45)return;
    const avg=acc/frames;frames=0;acc=0;
    if(avg>.028&&scale>MIN_SCALE){scale=Math.max(MIN_SCALE,scale*.8);size();}
    else if(avg>.05)fallback();
  }
  function fallback(){
    if(dead)return;
    dead=true;stop();
    if(post){drop(post.scene);drop(post.a);drop(post.b);post=null;}
    canvas.remove();
    mount2D(container);
  }

  // Durante a abertura (coberta por .bh-intro, opaca) desenha um quadro só para
  // aquecer os shaders e depois espera sem gastar GPU; ao sair, mede do zero.
  let warmed=false,wasHolding=false;
  function loop(now){
    raf=0;
    if(!running)return;
    // Launcher parado: gira como um vídeo (24 quadros/s); rolando, volta a animação inteira.
    if(LH&&!dive&&container.voidCalmo&&warmed){last=0;raf=requestAnimationFrame(loop);return;}   // o vídeo está no lugar
    if(LH&&!dive&&now-rolou>1500&&last&&now-last<1000/24-2){raf=requestAnimationFrame(loop);return;}
    if(introHolding()&&!dive&&warmed){wasHolding=true;last=now;raf=requestAnimationFrame(loop);return;}
    if(wasHolding){wasHolding=false;frames=0;acc=0;last=now;}
    const raw=last?(now-last)/1000:0,dt=Math.min(.1,raw);
    last=now;
    if(!introHolding())fade=Math.min(1,fade+dt/1.6);
    draw(dt);
    if(!warmed){warmed=true;last=0;}
    else if(!dive&&!(LH&&now-rolou>1500))measure(raw);
    if(running)raf=requestAnimationFrame(loop);
  }
  function start(){
    if(running||dead)return;
    running=true;last=0;frames=0;acc=0;
    raf=requestAnimationFrame(loop);
  }
  function stop(){
    running=false;
    if(raf)cancelAnimationFrame(raf);
    raf=0;
  }
  function sync(){
    if(dead)return;
    if(document.hidden){stop();return;}
    start();
  }

  // Interação com o link de entrada (o botão do Discord, no login).
  const linkSel=container.dataset.voidLink;
  const link=linkSel?document.querySelector(linkSel):null;
  const status=document.querySelector("[data-void-status]");
  if(link){
    const on=()=>{boostTarget=1;},off=()=>{boostTarget=0;};
    link.addEventListener("pointerenter",on);
    link.addEventListener("pointerleave",off);
    link.addEventListener("focus",on);
    link.addEventListener("blur",off);
    link.addEventListener("click",e=>{
      // Só o clique comum mergulha; o resto segue o comportamento normal do link.
      if(dead||dive||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      if(document.hidden)return;
      e.preventDefault();
      dive={t0:performance.now(),href:link.href,gone:false};
      document.body.classList.add("is-diving");
      link.setAttribute("aria-busy","true");
      if(status)status.textContent="Abrindo o Discord…";
      start();
      setTimeout(go,DIVE_MS+450);   // garante a ida mesmo se a animação travar
    });
    // Voltar pelo cache do navegador: desfaz o mergulho.
    window.addEventListener("pageshow",e=>{
      if(!e.persisted)return;
      dive=null;boost=boostTarget=0;
      document.body.classList.remove("is-diving");
      link.removeAttribute("aria-busy");
      if(status)status.textContent="";
      sync();
    });
  }

  canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();fallback();});
  // No launcher o buraco negro não segue o mouse (economia, dono 2 Jan 2027).
  if(!LH)window.addEventListener("pointermove",e=>{
    pointer.tx=(e.clientX/window.innerWidth-.5)*2;
    pointer.ty=(e.clientY/window.innerHeight-.5)*2;
  },{passive:true});
  let resizeTimer=0;
  window.addEventListener("resize",()=>{
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>{if(!dead)layout();},120);
  });
  document.addEventListener("visibilitychange",sync);

  layout();
  container.dataset.voidReady=post?"webgl":"webgl-sem-bloom";
  sync();
  return true;
}

/* ======================================================================= */
/*  Reserva: canvas 2D com partículas                                       */
/* ======================================================================= */

// Paleta do disco: da borda interna (branco-lilás, mais quente) ao índigo profundo.
const PALETTE=[
  [250,244,255],
  [226,210,255],
  [196,166,255],
  [167,124,250],
  [139,92,246],
  [112,64,222],
  [84,42,178]
];

// Um "ponto de luz" pré-desenhado por cor: desenhar imagem é bem mais barato que gradiente.
function glowDot(rgb){
  const s=64,c=document.createElement("canvas");
  c.width=c.height=s;
  const g=c.getContext("2d"),gr=g.createRadialGradient(s/2,s/2,0,s/2,s/2,s/2);
  const [r,gg,b]=rgb;
  gr.addColorStop(0,`rgba(${r},${gg},${b},1)`);
  gr.addColorStop(.22,`rgba(${r},${gg},${b},.6)`);
  gr.addColorStop(1,`rgba(${r},${gg},${b},0)`);
  g.fillStyle=gr;g.fillRect(0,0,s,s);
  return c;
}

const rnd=(a,b)=>a+Math.random()*(b-a);

function mount2D(container){
  const canvas=document.createElement("canvas");
  canvas.className="bh-void-canvas";
  canvas.setAttribute("aria-hidden","true");
  const ctx=canvas.getContext("2d");
  if(!ctx){container.classList.add("is-static");return;}
  container.appendChild(canvas);

  const sprites=PALETTE.map(glowDot);
  const TILT=-0.16;   // inclinação do plano do disco
  const FLAT=0.2;     // achatamento: vemos o disco quase de lado
  const SPIN=1.3;     // velocidade geral do giro
  const pointer={x:0,y:0,tx:0,ty:0};
  let W=1,H=1,dpr=1,R=1,cx=0,cy=0;
  let disk=[],halo=[],stars=[];
  let running=false,raf=0,last=0,clock=0,fade=0,lastW=0,lastH=0;

  function seed(){
    const area=W*H;
    // densidade pelo tamanho do disco (não da tela): o anel fica contínuo em qualquer escala
    const q=.6;   // modo economia sempre (dono, 20 Dez 2026)
    const nDisk=Math.round(Math.min(3400,Math.max(1500,R*R*.5))*q);
    const nHalo=Math.round(nDisk*.5);
    const nStars=Math.round(Math.min(380,Math.max(120,area/5200)));
    disk=[];halo=[];stars=[];
    for(let i=0;i<nDisk;i++){
      const u=Math.pow(Math.random(),1.7);      // mais denso perto da borda interna
      const r=1.32+u*2.5;                        // raio em unidades da sombra
      disk.push({r,a:Math.random()*TAU,w:.9/Math.pow(r,1.5),
        s:rnd(.5,1.4)*(1.25-u*.5),b:rnd(.35,1)*(1-u*.55),
        c:Math.min(PALETTE.length-1,Math.floor(u*PALETTE.length+Math.random()*1.4)),
        j:rnd(-.035,.035)});                     // espessura do disco
    }
    for(let i=0;i<nHalo;i++){
      const u=Math.pow(Math.random(),2.2);
      halo.push({r:1.04+u*.5,a:Math.random()*TAU,w:.9/Math.pow(1.32+u*2.5,1.5),
        s:rnd(.45,1.1),b:rnd(.3,.9)*(1-u*.6),
        c:Math.min(PALETTE.length-1,Math.floor(u*4+Math.random()*1.2))});
    }
    for(let i=0;i<nStars;i++){
      stars.push({x:Math.random()*W,y:Math.random()*H,s:rnd(.3,1.25),
        p:Math.random()*TAU,f:rnd(.4,1.6),b:rnd(.25,.85)});
    }
  }

  function layout(){
    const rect=container.getBoundingClientRect();
    W=Math.max(1,rect.width);H=Math.max(1,rect.height);
    dpr=Math.min(window.devicePixelRatio||1,1.25);   // modo economia sempre
    const rw=Math.round(W*dpr),rh=Math.round(H*dpr);
    ({cx,cy,R}=place(container,rect));
    if(rw===lastW&&rh===lastH)return;   // mesmo tamanho: mantém canvas e partículas
    lastW=rw;lastH=rh;
    canvas.width=rw;canvas.height=rh;
    seed();
  }

  function dot(p,x,y,size,alpha){
    if(alpha<=.004)return;
    const d=size*R*.09;
    ctx.globalAlpha=alpha>1?1:alpha;
    ctx.drawImage(sprites[p.c],x-d/2,y-d/2,d,d);
  }

  // Faixa contínua do disco (para não parecer pontilhado), só a metade pedida.
  function band(ox,oy,tl,front){
    ctx.save();
    ctx.translate(ox,oy);ctx.rotate(tl);ctx.scale(1,FLAT);
    ctx.beginPath();
    if(front)ctx.rect(-R*5,0,R*10,R*5);else ctx.rect(-R*5,-R*5,R*10,R*5);
    ctx.clip();
    const g=ctx.createRadialGradient(0,0,R*1.2,0,0,R*3.9);
    g.addColorStop(0,"rgba(240,228,255,0)");
    g.addColorStop(.05,"rgba(244,236,255,.8)");
    g.addColorStop(.2,"rgba(186,146,255,.5)");
    g.addColorStop(.5,"rgba(124,58,237,.2)");
    g.addColorStop(1,"rgba(76,29,149,0)");
    ctx.fillStyle=g;
    ctx.globalAlpha=fade*(front?1:.7);
    ctx.beginPath();ctx.arc(0,0,R*3.9,0,TAU);ctx.fill();
    ctx.restore();
  }

  function diskPass(ox,oy,ct,st,front){
    for(const p of disk){
      const sa=Math.sin(p.a);
      if((sa>0)!==front)continue;
      const ca=Math.cos(p.a),rr=p.r*R;
      const dx=rr*ca,dy=rr*sa*FLAT+p.j*R;
      const beam=1+.5*ca;                   // Doppler: o lado que se aproxima brilha mais
      dot(p,ox+dx*ct-dy*st,oy+dx*st+dy*ct,p.s*(.8+.25*beam),p.b*beam*.9*fade);
    }
  }

  // Arco de lente: a imagem do lado de trás do disco contornando a sombra.
  function haloPass(ox,oy,tl,ct,st){
    ctx.save();
    ctx.translate(ox,oy);ctx.rotate(tl);
    // dois anéis: um centrado (fino em volta toda) e um puxado para cima (o arco grosso de cima)
    for(const [offset,alpha] of [[0,.6],[-.16,.85]]){
      const g=ctx.createRadialGradient(0,R*offset,R,0,R*offset,R*1.62);
      g.addColorStop(0,"rgba(245,236,255,0)");
      g.addColorStop(.05,"rgba(246,240,255,.85)");
      g.addColorStop(.24,"rgba(186,146,255,.38)");
      g.addColorStop(1,"rgba(91,33,182,0)");
      ctx.fillStyle=g;ctx.globalAlpha=fade*alpha;
      ctx.beginPath();ctx.arc(0,R*offset,R*1.62,0,TAU);ctx.fill();
    }
    ctx.restore();
    for(const p of halo){
      const sa=Math.sin(p.a),ca=Math.cos(p.a),rr=p.r*R;
      const top=sa<0?-sa:0,bottom=sa>0?sa:0;
      const weight=.25+1.1*Math.pow(top,1.2)+.5*bottom*bottom; // arco de cima mais forte
      const dx=rr*ca,dy=rr*sa;
      dot(p,ox+dx*ct-dy*st,oy+dx*st+dy*ct,p.s,p.b*weight*(1+.4*ca)*fade);
    }
  }

  function draw(dt){
    const t=clock;
    const stg=container.voidStage;   // palco conduzido por fora (home)
    if(stg){cx=stg.x*W;cy=stg.y*H;R=stg.r*Math.min(W,H);}
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.globalCompositeOperation="source-over";
    ctx.globalAlpha=1;
    // limpa em pixels do canvas (a última coluna podia ficar sem apagar na escala 125%)
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);   // o fundo preto vem do CSS por baixo; o canvas só acrescenta luz
    ctx.setTransform(dpr,0,0,dpr,0,0);

    const ease=Math.min(1,dt*2.5);
    pointer.x+=(pointer.tx-pointer.x)*ease;
    pointer.y+=(pointer.ty-pointer.y)*ease;
    const ox=cx+pointer.x*14,oy=cy+pointer.y*10;
    const tl=TILT+pointer.y*.03;
    const ct=Math.cos(tl),st=Math.sin(tl);

    ctx.globalCompositeOperation="lighter";
    // estrelas (piscam devagar e se deslocam de leve com o mouse)
    ctx.fillStyle="#dacfff";
    for(const s of stars){
      ctx.globalAlpha=s.b*(.55+.45*Math.sin(t*s.f+s.p))*fade;
      ctx.fillRect(s.x-pointer.x*4,s.y-pointer.y*3,s.s,s.s);
    }
    // atmosfera roxa em volta
    ctx.globalAlpha=fade;
    const g=ctx.createRadialGradient(ox,oy,R*.8,ox,oy,R*5.2);
    g.addColorStop(0,"rgba(124,58,237,.3)");
    g.addColorStop(.35,"rgba(91,33,182,.12)");
    g.addColorStop(1,"rgba(40,10,80,0)");
    ctx.fillStyle=g;ctx.fillRect(0,0,W,H);

    band(ox,oy,tl,false);
    diskPass(ox,oy,ct,st,false);
    haloPass(ox,oy,tl,ct,st);

    // sombra (horizonte de eventos)
    ctx.globalCompositeOperation="source-over";
    ctx.globalAlpha=1;
    ctx.fillStyle="#000";
    ctx.beginPath();ctx.arc(ox,oy,R,0,TAU);ctx.fill();

    // anel de fótons
    ctx.globalCompositeOperation="lighter";
    ctx.globalAlpha=fade;
    ctx.lineWidth=Math.max(1,R*.012);
    ctx.strokeStyle="rgba(240,230,255,.85)";
    ctx.shadowColor="rgba(167,139,250,.9)";
    ctx.shadowBlur=R*.12*dpr;
    ctx.beginPath();ctx.arc(ox,oy,R*1.015,0,TAU);ctx.stroke();
    ctx.shadowBlur=0;

    band(ox,oy,tl,true);
    diskPass(ox,oy,ct,st,true);
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation="source-over";
  }

  function advance(dt){
    for(const p of disk)p.a+=p.w*SPIN*dt;
    for(const p of halo)p.a+=p.w*SPIN*dt;
  }

  function loop(now){
    raf=0;
    if(!running)return;
    const dt=Math.min(.05,last?(now-last)/1000:0);
    last=now;
    clock+=dt;
    if(!introHolding())fade=Math.min(1,fade+dt/1.4);
    advance(dt);
    draw(dt);
    raf=requestAnimationFrame(loop);
  }
  function start(){
    if(running)return;
    running=true;last=0;
    raf=requestAnimationFrame(loop);
  }
  function stop(){
    running=false;
    if(raf)cancelAnimationFrame(raf);
    raf=0;
  }
  function sync(){
    if(document.hidden){stop();return;}
    start();
  }

  window.addEventListener("pointermove",e=>{
    pointer.tx=(e.clientX/window.innerWidth-.5)*2;
    pointer.ty=(e.clientY/window.innerHeight-.5)*2;
  },{passive:true});
  let resizeTimer=0;
  window.addEventListener("resize",()=>{
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(layout,120);
  });
  document.addEventListener("visibilitychange",sync);

  layout();
  container.dataset.voidReady="2d";
  sync();
}

for(const el of document.querySelectorAll("[data-void-hole]")){
  // Página do buraco negro no celular: a mesma cena já vem gravada em vídeo (ui/home-scroll.js, .is-leve).
  if(el.querySelector("[data-home-void]")&&window.matchMedia("(max-width:899px),(hover:none) and (pointer:coarse)").matches){el.dataset.voidReady="video";continue;}
  if(!mountGL(el))mount2D(el);
}
