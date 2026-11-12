"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const script=new vm.Script(fs.readFileSync(path.join(__dirname,"../web/ui/login.js"),"utf8"),
  {filename:"web/ui/login.js"});

// Só as fronteiras do navegador são simuladas: cada evento executa login.js real.
function login({saved=null,storageBlocked=false}={}){
  const calls={reloads:0,navigation:[],storage:[],motionEvents:[]};
  const storage=new Map(saved===null?[]:[["bh-reduce",saved]]);
  function node(text="",attributes={}){
    const attrs=new Map(Object.entries(attributes)),classes=new Set(),events=new Map();
    return {textContent:text,
      classList:{
        add:value=>classes.add(value),remove:value=>classes.delete(value),
        contains:value=>classes.has(value),
        toggle(value,force){
          const enabled=force===undefined?!classes.has(value):Boolean(force);
          if(enabled)classes.add(value);else classes.delete(value);
          return enabled;
        }
      },
      setAttribute:(name,value)=>attrs.set(name,String(value)),
      getAttribute:name=>attrs.get(name)??null,
      removeAttribute:name=>attrs.delete(name),
      addEventListener:(name,callback)=>events.set(name,callback),
      emit(name,event={}){
        assert.ok(events.has(name),"o script registrou o evento "+name);
        return events.get(name)(event);
      }
    };
  }
  const root=node(),html=node(),toggle=node("Reduzir animações",{"aria-pressed":"false"});
  root.dispatchEvent=event=>calls.motionEvents.push([event.type,event.detail.reduced]);
  const discord=node("",{href:"/entrar/discord?next=%2Floja"});
  const label=node("Continuar com Discord"),status=node();
  const elements={"[data-bh-motion-toggle]":toggle,"[data-login-discord]":discord,
    "[data-login-label]":label,"[data-login-status]":status};
  root.querySelector=selector=>elements[selector]||null;
  const window=node();
  const location={href:"/entrar?next=%2Floja",reload(){calls.reloads++;},
    assign:url=>calls.navigation.push(url),replace:url=>calls.navigation.push(url)};
  window.location=location;
  const localStorage={
    getItem(key){
      calls.storage.push(["get",key]);
      if(storageBlocked)throw new Error("storage bloqueado");
      return storage.get(key)??null;
    },
    setItem(key,value){
      calls.storage.push(["set",key,value]);
      if(storageBlocked)throw new Error("storage bloqueado");
      storage.set(key,String(value));
    },
    removeItem(key){
      calls.storage.push(["remove",key]);
      if(storageBlocked)throw new Error("storage bloqueado");
      storage.delete(key);
    }
  };
  class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail;}}
  script.runInContext(vm.createContext({window,location,localStorage,CustomEvent,
    document:{querySelector:selector=>selector===".bh-login-page"?root:null,documentElement:html}}));
  function clickDiscord(overrides={}){
    const event={button:0,defaultPrevented:false,ctrlKey:false,metaKey:false,shiftKey:false,altKey:false,
      prevented:0,stopped:0,preventDefault(){this.prevented++;this.defaultPrevented=true;},
      stopPropagation(){this.stopped++;},...overrides};
    discord.emit("click",event);
    return event;
  }
  return {root,html,toggle,discord,label,status,storage,calls,window,location,clickDiscord};
}

function assertMotion(view,reduced){
  assert.equal(view.root.classList.contains("is-reduced"),reduced);
  assert.equal(view.html.classList.contains("bh-reduce"),reduced);
  assert.equal(view.toggle.getAttribute("aria-pressed"),String(reduced));
  assert.equal(view.toggle.textContent,reduced?"Ativar animações":"Reduzir animações");
  assert.equal(view.calls.reloads,0,"a preferência não exige recarregar a página");
}

test("o login aplica a preferência salva e mantém animações disponíveis por padrão",()=>{
  for(const saved of [null,"1"]){
    const view=login({saved});
    assertMotion(view,saved==="1");
    assert.ok(view.root.classList.contains("is-ready"));
    assert.deepEqual(view.calls.storage,[["get","bh-reduce"]],"carregar só lê a preferência");
  }
});

test("o controle de movimento alterna, persiste e restaura sem recarregar",()=>{
  const view=login();
  view.toggle.emit("click");
  assertMotion(view,true);
  assert.equal(view.storage.get("bh-reduce"),"1");
  view.toggle.emit("click");
  assertMotion(view,false);
  assert.equal(view.storage.has("bh-reduce"),false);
  assert.deepEqual(view.calls.storage,[["get","bh-reduce"],["set","bh-reduce","1"],["remove","bh-reduce"]]);
});

test("reduzir movimento continua funcionando com leitura e escrita de storage bloqueadas",()=>{
  const view=login({storageBlocked:true});
  assertMotion(view,false);
  assert.doesNotThrow(()=>view.toggle.emit("click"));
  assertMotion(view,true);
  assert.doesNotThrow(()=>view.toggle.emit("click"));
  assertMotion(view,false);
});

test("o controle avisa a cena contínua ao carregar e alternar a preferência",()=>{
  const view=login({saved:"1"});
  view.toggle.emit("click");
  view.toggle.emit("click");
  assert.deepEqual(view.calls.motionEvents,[["bh:login-motion",true],["bh:login-motion",false],["bh:login-motion",true]]);
  assert.equal(view.calls.reloads,0,"a cena pode responder sem recarregar o login");
});

test("clique comum informa conexão e preserva o envio nativo ao OAuth",()=>{
  const view=login();
  const event=view.clickDiscord();
  assert.ok(view.root.classList.contains("is-connecting"));
  assert.equal(view.discord.getAttribute("aria-busy"),"true");
  assert.equal(view.label.textContent,"Abrindo o Discord…");
  assert.match(view.status.textContent,/direcionado ao Discord/);
  assert.equal(event.defaultPrevented,false);
  assert.equal(event.prevented,0);
  assert.equal(event.stopped,0);
  assert.equal(view.discord.getAttribute("href"),"/entrar/discord?next=%2Floja");
  assert.deepEqual(view.calls.navigation,[],"o script não substitui a navegação do link");
  assert.equal(view.calls.reloads,0);
});

test("cliques modificados ou já tratados preservam a tela e o comportamento nativo",()=>{
  for(const overrides of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},
    {button:1},{button:2},{defaultPrevented:true}]){
    const view=login();
    const event=view.clickDiscord(overrides);
    assert.equal(view.root.classList.contains("is-connecting"),false,JSON.stringify(overrides));
    assert.equal(view.discord.getAttribute("aria-busy"),null);
    assert.equal(view.label.textContent,"Continuar com Discord");
    assert.equal(view.status.textContent,"");
    assert.equal(event.defaultPrevented,Boolean(overrides.defaultPrevented));
    assert.equal(event.prevented,0);
    assert.equal(event.stopped,0);
    assert.deepEqual(view.calls.navigation,[]);
  }
});

test("voltar pelo cache do navegador remove o estado de conexão sem perder a preferência",()=>{
  const view=login({saved:"1"});
  view.clickDiscord();
  view.window.emit("pageshow",{persisted:true});
  assert.equal(view.root.classList.contains("is-connecting"),false);
  assert.equal(view.discord.getAttribute("aria-busy"),null);
  assert.equal(view.label.textContent,"Continuar com Discord");
  assert.equal(view.status.textContent,"");
  assertMotion(view,true);
  view.window.emit("pageshow",{persisted:true});
  assert.equal(view.discord.getAttribute("href"),"/entrar/discord?next=%2Floja");
  assert.deepEqual(view.calls.navigation,[]);
});
