"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");

// Regressões do comportamento já existente, antes do polimento CSS do login.
// Executa o módulo real; só adapta a fronteira ES Module para o sandbox Node.
// DOM, storage e GPU são simulados, sem substituir a lógica de mount/fallback.
const source=fs.readFileSync(path.join(__dirname,"../web/motion/blackhole.js"),"utf8")
  .replace(/^import \* as THREE from "[^"]+";\r?$/m,"")
  .replace(/export\s*\{\s*mount\s*\};?/,"globalThis.mountForTest=mount;");
const script=new vm.Script(source,{filename:"web/motion/blackhole.js"});

function fallback({webgl=true,context="null",saved=false,reducedClass=false,storageThrows=false}={}){
  const calls={canvases:0,contexts:[],appended:0,removed:0,renderers:0,
    listeners:[],observers:0,frames:0,tickers:0};
  const mounted=new Set(),classes=new Set();
  const container={dataset:{bhMode:"login"},classList:{add:value=>classes.add(value)},
    appendChild(canvas){calls.appended++;mounted.add(canvas);}};
  const globals={
    localStorage:{getItem(key){
      assert.equal(key,"bh-reduce");
      if(storageThrows)throw new Error("storage indisponível");
      return saved?"1":null;
    }},
    document:{
      readyState:"loading",
      documentElement:{classList:{contains:value=>value==="bh-reduce"&&reducedClass}},
      addEventListener(name){
        // O registro de boot do módulo é esperado; nenhum listener de cena é.
        if(name!=="DOMContentLoaded")calls.listeners.push("document:"+name);
      },
      createElement(tag){
        assert.equal(tag,"canvas");calls.canvases++;
        const canvas={
          setAttribute(){},
          getContext(name){
            calls.contexts.push(name);
            if(context==="throws")throw new Error("contexto indisponível");
            return context==="available"?{}:null;
          },
          remove(){calls.removed++;mounted.delete(canvas);}
        };
        return canvas;
      }
    },
    window:{
      WebGLRenderingContext:webgl?function WebGLRenderingContext(){}:undefined,
      addEventListener:name=>calls.listeners.push("window:"+name),
      BHMotion:{enabled:true,onFrame(){calls.tickers++;return ()=>{};}}
    },
    THREE:{WebGLRenderer:class{
      constructor(){calls.renderers++;throw new Error("renderer indisponível");}
    }},
    IntersectionObserver:class{
      constructor(){calls.observers++;}
      observe(){}
    },
    requestAnimationFrame(){calls.frames++;return 1;}
  };
  const sandbox=vm.createContext(globals);
  script.runInContext(sandbox);
  function mount(){sandbox.mountForTest(container);}
  mount();
  return {calls,classes,mounted,container,mount};
}

function assertStatic(view){
  assert.ok(view.classes.has("is-static"),"mantém o fundo estático de CSS");
  assert.ok(!view.classes.has("is-live"),"não esconde o fundo como se o 3D estivesse ativo");
  assert.equal(view.mounted.size,0,"nenhum canvas fica anexado ao conteúdo");
  assert.deepEqual(view.calls.listeners,[],"não registra eventos da cena indisponível");
  assert.equal(view.calls.observers,0,"não cria observador de visibilidade");
  assert.equal(view.calls.frames,0,"não inicia requestAnimationFrame");
  assert.equal(view.calls.tickers,0,"não assina o ticker do motor de movimento");
  assert.equal(view.container.dataset.blackholeReady,"1");
  const before=JSON.parse(JSON.stringify(view.calls));
  view.mount();
  assert.deepEqual(view.calls,before,"montar novamente não repete tentativas nem efeitos");
  assert.equal(view.mounted.size,0);
}

test("login sem WebGL usa o fundo estático sem tentar criar renderer",()=>{
  const view=fallback({webgl:false});
  assertStatic(view);
  assert.equal(view.calls.renderers,0);
  assert.deepEqual(view.calls.contexts,[],"a API ausente evita até a consulta de contexto");
});

test("login com contextos WebGL indisponíveis mantém o fallback",()=>{
  const view=fallback();
  assertStatic(view);
  assert.equal(view.calls.renderers,0);
  assert.deepEqual(view.calls.contexts,["webgl2","webgl"]);
});

test("login tolera erro ao consultar contexto WebGL",()=>{
  const view=fallback({context:"throws"});
  assertStatic(view);
  assert.equal(view.calls.renderers,0);
  assert.deepEqual(view.calls.contexts,["webgl2"]);
});

test("redução salva evita criar ou consultar canvas no login",()=>{
  const view=fallback({saved:true,context:"available"});
  assertStatic(view);
  assert.equal(view.calls.canvases,0);
  assert.equal(view.calls.renderers,0);
});

test("classe de redução funciona mesmo quando localStorage está bloqueado",()=>{
  const view=fallback({reducedClass:true,storageThrows:true,context:"available"});
  assertStatic(view);
  assert.equal(view.calls.canvases,0);
  assert.equal(view.calls.renderers,0);
});

test("falha do renderer remove o canvas anexado e preserva o fallback do login",()=>{
  const view=fallback({context:"available"});
  assertStatic(view);
  assert.equal(view.calls.renderers,1);
  assert.equal(view.calls.appended,1,"o canvas da cena chegou a ser anexado");
  assert.equal(view.calls.removed,1,"a falha remove esse canvas");
});
