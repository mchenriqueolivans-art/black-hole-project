"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../web/motion/login-scene.js"),"utf8")
  .replace(/^import \* as THREE from "[^"]+";\r?$/m,"")
  .replace(/export\s*\{\s*mount\s*\};?/,"globalThis.mountForTest=mount;");
const script=new vm.Script(source,{filename:"web/motion/login-scene.js"});

function target(){
  const events=new Map(),classes=new Set();
  return {dataset:{},events,
    classList:{add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name),
      toggle(name,on){if(on===undefined)on=!classes.has(name);if(on)classes.add(name);else classes.delete(name);}},
    addEventListener(name,handler){if(!events.has(name))events.set(name,new Set());events.get(name).add(handler);},
    removeEventListener(name,handler){events.get(name)?.delete(handler);},
    emit(name,event={}){for(const handler of [...(events.get(name)||[])])handler(event);},
    listenerCount(){return [...events.values()].reduce((n,handlers)=>n+handlers.size,0);}
  };
}

function scene({reduced=false,webgl=true,rendererThrows=false,renderThrows=false}={}){
  const root=target(),container=target(),document=target(),window=target();
  const calls={renderers:0,renders:0,rendererDisposals:0,geometryDisposals:0,materialDisposals:0,textureDisposals:0,
    pixelRatios:[],sizes:[],materials:[],textures:[],canvases:[],pending:[]};
  const frames=new Map(),attached=new Set();let nextFrame=0,now=0;
  let width=1440,height=900;
  if(reduced)root.classList.add("is-reduced");
  container.dataset.sceneTexture="/images/void-gateway.png?v=hash";
  container.closest=()=>root;
  container.getBoundingClientRect=()=>({width,height,left:0,top:0});
  container.appendChild=canvas=>{attached.add(canvas);canvas.parentNode=container;};
  document.readyState="loading";document.hidden=false;
  document.querySelector=selector=>selector===".bh-login-page"?root:null;
  document.querySelectorAll=()=>[];
  document.createElement=tag=>{
    assert.equal(tag,"canvas");
    const canvas=target();canvas.setAttribute=()=>{};
    canvas.remove=()=>{attached.delete(canvas);canvas.parentNode=null;};
    calls.canvases.push(canvas);return canvas;
  };
  window.WebGLRenderingContext=webgl?function(){}:undefined;
  window.WebGL2RenderingContext=webgl?function(){}:undefined;
  window.devicePixelRatio=2;window.innerWidth=width;window.innerHeight=height;
  class Vector2{constructor(x=0,y=0){this.x=x;this.y=y;}set(x,y){this.x=x;this.y=y;return this;}}
  const THREE={
    Vector2,Color:class{constructor(value){this.value=value;}},SRGBColorSpace:"srgb",LinearFilter:"linear",NoToneMapping:"none",
    WebGLRenderer:class{
      constructor(){calls.renderers++;if(rendererThrows)throw new Error("GPU indisponível");}
      setClearColor(){}setPixelRatio(ratio){calls.pixelRatios.push(ratio);}
      setSize(w,h){calls.sizes.push([w,h]);}
      render(){calls.renders++;if(renderThrows)throw new Error("shader indisponível");}dispose(){calls.rendererDisposals++;}
    },
    Scene:class{add(){}},OrthographicCamera:class{},
    PlaneGeometry:class{dispose(){calls.geometryDisposals++;}},
    ShaderMaterial:class{constructor(options){Object.assign(this,options);calls.materials.push(this);}dispose(){calls.materialDisposals++;}},
    Mesh:class{constructor(geometry,material){this.geometry=geometry;this.material=material;}},
    TextureLoader:class{load(url,ok,progress,fail){
      assert.equal(url,container.dataset.sceneTexture);
      const texture={image:{width:1145,height:1374},dispose(){calls.textureDisposals++;}};
      calls.textures.push(texture);calls.pending.push({ok,fail,texture});return texture;
    }}
  };
  const sandbox=vm.createContext({THREE,window,document,performance:{now:()=>now},
    requestAnimationFrame(callback){frames.set(++nextFrame,callback);return nextFrame;},
    cancelAnimationFrame(id){frames.delete(id);}});
  script.runInContext(sandbox);
  const controller=sandbox.mountForTest(container);
  return {root,container,document,window,calls,frames,attached,controller,
    mount:()=>sandbox.mountForTest(container),
    ready(){const p=calls.pending[0];assert.ok(p,"a textura foi solicitada");p.ok(p.texture);},
    fail(){calls.pending[0].fail(new Error("imagem indisponível"));},
    motion(value){root.classList.toggle("is-reduced",value);root.emit("bh:login-motion",{detail:{reduced:value}});},
    step(ms=17){now+=ms;const callbacks=[...frames.values()];frames.clear();callbacks.forEach(callback=>callback(now));},
    resize(w,h){width=w;height=h;window.innerWidth=w;window.innerHeight=h;window.emit("resize");}
  };
}

test("cena indisponível mantém fallback e montagem repetida não duplica recursos",()=>{
  const view=scene({webgl:false});
  assert.equal(view.container.dataset.sceneState,"unsupported");
  assert.equal(view.calls.renderers,0);assert.equal(view.frames.size,0);assert.equal(view.attached.size,0);
  assert.equal(view.mount(),view.controller);
  view.controller.dispose();
  assert.equal(view.root.listenerCount(),0);assert.equal(view.window.listenerCount(),0);
});

test("redução inicial não aloca GPU e alternar durante carregamento não inicia animação",()=>{
  const view=scene({reduced:true});
  assert.equal(view.container.dataset.sceneState,"static");assert.equal(view.calls.renderers,0);
  view.motion(false);assert.equal(view.calls.renderers,1);assert.equal(view.frames.size,0);
  view.motion(true);view.ready();
  assert.equal(view.container.dataset.sceneState,"paused");assert.equal(view.frames.size,0);
  view.motion(false);view.motion(false);
  assert.equal(view.container.dataset.sceneState,"running");assert.equal(view.frames.size,1);
  assert.equal(view.calls.renderers,1,"reativação reutiliza a GPU existente");
  view.motion(true);assert.equal(view.frames.size,0);assert.ok(view.attached.size===1,"retém o último quadro estático");
  view.controller.dispose();
});

test("aba oculta pausa o relógio e volta com um único RAF sem salto temporal",()=>{
  const view=scene();view.ready();view.step();view.step();
  const uniform=view.calls.materials[0].uniforms.uTime;
  const before=uniform.value,renders=view.calls.renders;
  view.document.hidden=true;view.document.emit("visibilitychange");
  assert.equal(view.frames.size,0);assert.equal(view.container.dataset.sceneState,"paused");
  view.step(20000);assert.equal(view.calls.renders,renders);
  view.document.hidden=false;view.document.emit("visibilitychange");view.document.emit("visibilitychange");
  assert.equal(view.frames.size,1);view.step();
  assert.ok(uniform.value-before<.2,"tempo oculto não é somado à animação");
  view.controller.dispose();
});

test("bfcache suspende e retoma; saída definitiva remove GPU e eventos",()=>{
  const view=scene();view.ready();
  view.window.emit("pagehide",{persisted:true});assert.equal(view.frames.size,0);
  assert.equal(view.calls.rendererDisposals,0);
  view.window.emit("pageshow",{persisted:true});assert.equal(view.frames.size,1);
  view.window.emit("pagehide",{persisted:false});
  assert.equal(view.frames.size,0);assert.equal(view.attached.size,0);
  assert.equal(view.calls.rendererDisposals,1);assert.equal(view.calls.geometryDisposals,1);
  assert.equal(view.calls.materialDisposals,1);assert.equal(view.calls.textureDisposals,1);
  assert.equal(view.root.listenerCount(),0);assert.equal(view.window.listenerCount(),0);
  assert.equal(view.document.listenerCount(),1,"só o boot DOMContentLoaded do módulo permanece");
  view.controller.dispose();assert.equal(view.calls.rendererDisposals,1,"limpeza é idempotente");
});

test("textura tardia depois de dispose não ressuscita canvas ou RAF",()=>{
  const view=scene();view.controller.dispose();view.ready();
  assert.equal(view.attached.size,0);assert.equal(view.frames.size,0);
  assert.equal(view.calls.rendererDisposals,1);assert.ok(view.calls.textureDisposals>=1);
  assert.equal(view.container.dataset.sceneState,"disposed");
});

test("erros de GPU, textura e perda de contexto deixam a entrada utilizável em fallback",()=>{
  const unsupported=scene({rendererThrows:true});
  assert.equal(unsupported.container.dataset.sceneState,"unsupported");assert.equal(unsupported.frames.size,0);
  unsupported.controller.dispose();
  const failed=scene();failed.fail();
  assert.equal(failed.container.dataset.sceneState,"error");assert.equal(failed.attached.size,0);assert.equal(failed.frames.size,0);
  failed.motion(true);failed.motion(false);assert.equal(failed.calls.renderers,1,"falha não cria loop de retentativa");
  failed.controller.dispose();
  const shader=scene({renderThrows:true});shader.ready();
  assert.equal(shader.container.dataset.sceneState,"error");assert.equal(shader.frames.size,0);
  assert.equal(shader.attached.size,0);shader.controller.dispose();
  const lost=scene();lost.ready();let prevented=false;
  lost.calls.canvases[0].emit("webglcontextlost",{preventDefault(){prevented=true;}});
  assert.equal(prevented,true);assert.equal(lost.container.dataset.sceneState,"error");
  assert.equal(lost.frames.size,0);assert.equal(lost.attached.size,0);lost.controller.dispose();
});

test("redimensionar limita os pixels e mantém o foco da composição no topo móvel",()=>{
  const view=scene();view.ready();
  assert.ok(view.calls.pixelRatios.at(-1)<=1.3);
  view.motion(true);const renders=view.calls.renders;
  view.resize(390,844);
  assert.ok(view.calls.pixelRatios.at(-1)<=1);assert.equal(view.frames.size,0);
  const uniforms=view.calls.materials[0].uniforms;
  assert.equal(uniforms.uCenter.value.x,.5);assert.ok(uniforms.uCenter.value.y>.7);
  assert.ok(view.calls.renders>renders,"atualiza um quadro ao redimensionar a cena pausada");
  view.controller.dispose();
});
