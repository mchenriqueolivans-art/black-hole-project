/*
 * Cena contínua do portal. A arte é uma textura luminosa em um shader que
 * ocupa o viewport inteiro: nenhuma caixa de imagem entra na composição.
 * UVs reais, matte por emissão e bordas suaves integram a textura ao espaço.
 * O horizonte tem sua própria oclusão; estrelas não atravessam o núcleo.
 */
import * as THREE from "../vendor/three.module.min.js";

const VERTEX=`
  varying vec2 vUv;
  void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}
`;
const FRAGMENT=`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uTexture;
  uniform vec2 uViewport;
  uniform vec2 uCenter;
  uniform vec2 uPointer;
  uniform vec3 uBackground;
  uniform float uTime;
  uniform float uArtScale;
  uniform float uArtAspect;
  uniform float uMobile;

  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  vec2 rotate(vec2 p,float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c)*p;}
  float stars(vec2 uv,float cells,float threshold){
    vec2 grid=uv*cells,id=floor(grid),local=fract(grid);
    float seed=hash(id);
    vec2 point=vec2(hash(id+17.0),hash(id+41.0))*.7+.15;
    float radius=mix(.027,.075,seed);
    float disk=1.0-smoothstep(radius*.2,radius,length(local-point));
    float pulse=.72+.28*sin(uTime*.45+seed*45.0);
    return disk*step(threshold,seed)*pulse;
  }
  void main(){
    float aspect=uViewport.x/uViewport.y;
    vec2 center=uCenter+uPointer*vec2(.006,.004);
    vec2 p=(vUv-center)*vec2(aspect,1.0);
    float r=length(p),horizon=uArtScale*.215;
    // O desvio de estrelas ao redor da singularidade é separado da foto.
    vec2 bend=p/max(r,.025)*(.0038/(r+.13));
    vec2 sky=vUv*vec2(aspect,1.0)+bend+uPointer*.007;
    float distant=stars(sky+vec2(uTime*.00045,0.0),86.0,.985);
    float near=stars(sky+vec2(-uTime*.0008,uTime*.0002),43.0,.996);
    float occlusion=smoothstep(horizon*.96,horizon*1.07,r);
    vec3 color=uBackground+vec3(.34,.36,.40)*(distant*.32+near*.50)*occlusion;
    // Deriva tangencial local: filamentos fluem sem girar a imagem inteira.
    float angle=atan(p.y,p.x);
    float moving=smoothstep(horizon*.92,horizon*1.65,r);
    vec2 tangent=vec2(-p.y,p.x)/max(r,.02);
    float drift=sin(r*24.0-angle*2.0-uTime*.48)*.0032;
    vec2 flow=p+tangent*drift*moving-uPointer*.003;
    vec2 texUv=flow/vec2(uArtScale*uArtAspect,uArtScale)+vec2(.5,.51);
    if(texUv.x>0.0&&texUv.y>0.0&&texUv.x<1.0&&texUv.y<1.0){
      vec3 art=texture2D(uTexture,texUv).rgb;
      float luminance=max(art.r,max(art.g,art.b));
      // Fade nas quatro bordas da TEXTURA, sem depender de object-fit.
      vec2 edge=smoothstep(vec2(.018),vec2(.135),texUv)*
        (1.0-smoothstep(vec2(.865),vec2(.982),texUv));
      float matte=smoothstep(.0002,.008,luminance)*edge.x*edge.y;
      float ripple=sin(angle*5.0+r*34.0-uTime*.58)*.065;
      float sweep=pow(max(0.0,sin(angle*2.0+r*17.0-uTime*.31)),7.0)*.11;
      art*=1.0+(ripple+sweep)*moving;
      color+=art*matte*1.05;
    }
    // Poeira em órbitas elípticas, com perfil radial suave (sem sprites quadrados).
    if(r<uArtScale*.78&&r>horizon*.9){
      for(int i=0;i<16;i++){
        float index=float(i),seed=hash(vec2(index,19.7));
        float orbit=mix(.30,.67,seed)*uArtScale;
        float phase=seed*6.28318+uTime*mix(.012,.035,seed);
        vec2 dust=rotate(vec2(cos(phase)*orbit,sin(phase)*orbit*.37),-.19);
        float distanceToDust=length(p-dust);
        float size=mix(.00065,.00135,seed)*(1.0+uMobile*.4);
        float glow=exp(-pow(distanceToDust/size,2.0));
        float halo=exp(-pow(distanceToDust/(size*4.0),2.0))*.13;
        color+=vec3(.70,.52,.26)*(glow+halo)*.65*occlusion;
      }
    }
    // Um pequeno halo geral não tem borda de quad ou recorte retangular.
    color+=vec3(.020,.012,.004)*exp(-pow(r/(uArtScale*.56),2.0))*occlusion;
    gl_FragColor=vec4(color,1.0);
    #include <colorspace_fragment>
  }
`;

function createScene(container,canvas){
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:false,depth:false,stencil:false,powerPreference:"low-power"});
  renderer.setClearColor(0x050607,1);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.NoToneMapping;
  if(renderer.debug)renderer.debug.onShaderError=()=>{throw new Error("Shader da cena indisponível.");};
  const uniforms={
    uTexture:{value:null},uViewport:{value:new THREE.Vector2(1,1)},uCenter:{value:new THREE.Vector2(.32,.54)},
    uPointer:{value:new THREE.Vector2()},uBackground:{value:new THREE.Color(0x050607)},uTime:{value:0},
    uArtScale:{value:1.22},uArtAspect:{value:1145/1374},uMobile:{value:0}
  };
  const geometry=new THREE.PlaneGeometry(2,2);
  const material=new THREE.ShaderMaterial({vertexShader:VERTEX,fragmentShader:FRAGMENT,uniforms,
    depthTest:false,depthWrite:false,transparent:false});
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  scene.add(new THREE.Mesh(geometry,material));
  let texture=null,freed=false;
  return {uniforms,ready:false,mobile:false,
    resize(){
      const rect=container.getBoundingClientRect();
      const width=Math.max(1,rect.width),height=Math.max(1,rect.height),mobile=width<=740;
      this.mobile=mobile;
      const pixels=mobile?500000:1600000;
      const ratio=Math.min(window.devicePixelRatio||1,mobile?1:1.3,Math.sqrt(pixels/(width*height)));
      renderer.setPixelRatio(Math.max(.4,ratio));renderer.setSize(width,height,false);
      uniforms.uViewport.value.set(width,height);
      uniforms.uCenter.value.set(mobile?.5:.32,mobile?.83:.54);
      uniforms.uArtScale.value=mobile?.46:1.22;uniforms.uMobile.value=mobile?1:0;
    },
    load(ok,fail){
      texture=new THREE.TextureLoader().load(container.dataset.sceneTexture,loaded=>{
        if(freed){loaded.dispose();return;}
        loaded.colorSpace=THREE.SRGBColorSpace;
        loaded.minFilter=THREE.LinearFilter;loaded.magFilter=THREE.LinearFilter;
        loaded.generateMipmaps=false;
        const image=loaded.image;
        if(image?.width&&image?.height)uniforms.uArtAspect.value=image.width/image.height;
        uniforms.uTexture.value=loaded;this.ready=true;ok();
      },undefined,fail);
    },
    draw(time,pointer){uniforms.uTime.value=time;uniforms.uPointer.value.set(pointer.x,pointer.y);renderer.render(scene,camera);},
    dispose(){
      if(freed)return;freed=true;
      texture?.dispose();geometry.dispose();material.dispose();renderer.dispose();
    }
  };
}

function mount(container){
  if(container.bhLoginScene)return container.bhLoginScene;
  const root=container.closest(".bh-login-page")||document.querySelector(".bh-login-page");
  let reduced=Boolean(root?.classList.contains("is-reduced"));
  let disposed=false,blocked=false,loading=false,suspended=false,manuallyPaused=false;
  let scene=null,canvas=null,raf=0,clock=0,lastTick=0,lastDraw=-Infinity,frameCount=0;
  const pointer={x:0,y:0},target={x:0,y:0};
  const removers=[];
  function state(value){
    container.dataset.sceneState=value;
    container.classList.toggle("is-live",Boolean(scene?.ready)&&!["error","unsupported","disposed"].includes(value));
  }
  function listen(node,event,handler,options){
    node?.addEventListener(event,handler,options);
    removers.push(()=>node?.removeEventListener(event,handler,options));
  }
  function stop(){
    if(raf){cancelAnimationFrame(raf);raf=0;}
    lastTick=0;lastDraw=-Infinity;
  }
  function draw(){
    if(!scene?.ready)return;
    scene.draw(clock,pointer);frameCount++;
    if(frameCount===1||frameCount%30===0){
      container.dataset.sceneFrame=String(frameCount);
      container.dataset.sceneTime=String(Math.round(clock*100)/100);
    }
  }
  function release(){
    stop();scene?.dispose();scene=null;
    canvas?.remove();canvas=null;loading=false;
  }
  function fail(){
    if(disposed)return;
    blocked=true;release();state("error");
  }
  function frame(timestamp){
    raf=0;
    if(disposed||reduced||document.hidden||suspended||manuallyPaused){sync();return;}
    const interval=1000/(scene.mobile?30:60);
    if(timestamp-lastDraw>=interval-.5){
      if(lastTick)clock+=Math.min(.1,Math.max(0,(timestamp-lastTick)/1000));
      lastTick=timestamp;lastDraw=timestamp;
      pointer.x+=(target.x-pointer.x)*.045;pointer.y+=(target.y-pointer.y)*.045;
      try{draw();}catch(_){fail();return;}
    }
    raf=requestAnimationFrame(frame);
  }
  function initialize(){
    if(scene||loading||blocked||disposed)return;
    if(!window.WebGLRenderingContext&&!window.WebGL2RenderingContext){blocked=true;state("unsupported");return;}
    canvas=document.createElement("canvas");canvas.className="bh-login-scene-canvas";canvas.setAttribute("aria-hidden","true");
    try{scene=createScene(container,canvas);scene.resize();}
    catch(_){blocked=true;release();state("unsupported");return;}
    container.appendChild(canvas);
    listen(canvas,"webglcontextlost",event=>{event.preventDefault();fail();});
    loading=true;state("loading");
    try{
      scene.load(()=>{
        if(disposed)return;
        loading=false;
        try{draw();}catch(_){fail();return;}
        sync();
      },fail);
    }catch(_){fail();}
  }
  function sync(){
    stop();if(disposed)return;
    if(blocked){state(container.dataset.sceneState==="unsupported"?"unsupported":"error");return;}
    if(reduced||document.hidden||suspended||manuallyPaused){state(scene?.ready?"paused":"static");return;}
    if(!scene&&!loading)initialize();
    if(scene?.ready){state("running");raf=requestAnimationFrame(frame);}
  }
  function setReduced(value){reduced=Boolean(value);sync();}
  function dispose(){
    if(disposed)return;disposed=true;release();
    removers.splice(0).forEach(remove=>remove());state("disposed");
    delete container.bhLoginScene;
  }
  const controller={setReduced,dispose,pause(){manuallyPaused=true;sync();},play(){manuallyPaused=false;sync();}};
  container.bhLoginScene=controller;
  listen(root,"bh:login-motion",event=>setReduced(event.detail?.reduced));
  listen(window,"pointermove",event=>{
    if(reduced||scene?.mobile)return;
    target.x=Math.max(-1,Math.min(1,event.clientX/Math.max(1,window.innerWidth)*2-1));
    target.y=Math.max(-1,Math.min(1,event.clientY/Math.max(1,window.innerHeight)*2-1));
  },{passive:true});
  listen(window,"resize",()=>{
    if(!scene)return;
    try{scene.resize();if(!document.hidden&&!suspended)draw();}catch(_){fail();}
  },{passive:true});
  listen(document,"visibilitychange",sync);
  listen(window,"pagehide",event=>{if(event.persisted){suspended=true;sync();}else dispose();});
  listen(window,"pageshow",()=>{suspended=false;sync();});
  sync();return controller;
}

function boot(){document.querySelectorAll("[data-login-scene]").forEach(mount);}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});else boot();
export {mount};
