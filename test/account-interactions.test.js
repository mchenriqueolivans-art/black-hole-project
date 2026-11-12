"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../web/ui/account.js"),"utf8");

// Only browser boundaries are doubled: every navigation action runs account.js.
function account({hash="",lenis=false,reduced=false,mobile=false,scrollHeight=3200}={}){
  const calls={focus:[],scroll:[],history:[]},listeners=new Map(),timers=new Map();
  let timerId=0,now=0;
  function node(tag,attributes={},children=[]){
    const attrs=new Map(Object.entries(attributes));
    const element={tagName:tag.toUpperCase(),children,open:false,rect:{top:100,bottom:500},
      get id(){return attrs.get("id")||"";},
      getAttribute:name=>attrs.get(name)??null,
      setAttribute:(name,value)=>attrs.set(name,String(value)),
      removeAttribute:name=>attrs.delete(name),
      matches(selector){
        if(selector.startsWith("#"))return attrs.get("id")===selector.slice(1);
        if(selector==='a[href^="#"]')return tag==="a"&&attrs.get("href")?.startsWith("#");
        const match=/^(\w+)?\[([\w-]+)(?:=["']?([\w-]+)["']?)?\]$/.exec(selector);
        return !!match&&(!match[1]||tag===match[1])&&attrs.has(match[2])&&
          (match[3]===undefined||attrs.get(match[2])===match[3]);
      },
      querySelectorAll(selector){
        const selectors=selector.split(",").map(value=>value.trim());
        return children.flatMap(child=>[
          ...(selectors.some(value=>child.matches(value))?[child]:[]),
          ...child.querySelectorAll(selector)
        ]);
      },
      querySelector(selector){return this.querySelectorAll(selector)[0]||null;},
      closest(selector){return this.matches(selector)?this:this.parentElement?.closest(selector)||null;},
      contains(target){return target===this||children.some(child=>child.contains(target));},
      focus(options){calls.focus.push({target:this,options});},
      scrollIntoView(options){calls.scroll.push({target:this,options});},
      getBoundingClientRect(){return this.rect;},
      addEventListener(name,callback){listeners.set("root:"+name,callback);}
    };
    for(const child of children)child.parentElement=element;
    return element;
  }
  const game=node("select",{name:"game"}),nickname=node("input",{name:"nickname"});
  const panel=node("details",{id:"novo-perfil"},[game,nickname]);
  const sections=Object.fromEntries(["visao-geral","perfis","inscricoes","guildas"]
    .map(id=>[id,node("section",{id},id==="perfis"?[panel]:[])]));
  const links=Object.fromEntries(Object.keys(sections).map(id=>[id,node("a",{href:"#"+id,"data-account-nav":""},[node("span")])]));
  const add=node("a",{href:"#novo-perfil"});
  const root=node("main",{},[...Object.values(links),add,...Object.values(sections)]);
  const location={hash};
  const window={innerHeight:800,scrollY:0,
    matchMedia:()=>({matches:mobile,addEventListener(){}}),
    addEventListener:(name,callback)=>listeners.set(name,callback)};
  if(lenis)window.BHMotion={lenis:{scrollTo:(target,options)=>calls.scroll.push({target,options})}};
  const context={window,location,
    document:{querySelector:selector=>selector===".bh-console"?root:null,
      getElementById:id=>root.querySelector("#"+id),
      scrollingElement:{scrollHeight},
      documentElement:{classList:{contains:className=>className==="bh-reduce"&&reduced}}},
    history:{pushState(_state,_title,url){calls.history.push(url);location.hash=url;}},
    getComputedStyle:()=>({scrollMarginTop:"96px"}),
    setTimeout(callback,delay){timers.set(++timerId,{callback,at:now+delay});return timerId;},
    clearTimeout:id=>timers.delete(id)};
  vm.runInNewContext(source,context,{filename:"web/ui/account.js"});
  function click(link,modifiers={}){
    const event={target:link.children[0]||link,button:0,ctrlKey:false,metaKey:false,shiftKey:false,altKey:false,
      defaultPrevented:false,stopped:false,
      preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},...modifiers};
    listeners.get("root:click")(event);
    return event;
  }
  return {calls,location,links,sections,panel,game,nickname,add,click,window,
    dispatch(name){listeners.get(name)?.();},
    advance(milliseconds){
      now+=milliseconds;
      for(const [id,timer] of [...timers].sort((a,b)=>a[1].at-b[1].at)){
        if(timer.at<=now){timers.delete(id);timer.callback();}
      }
    },
    hashchange(hash){location.hash=hash;listeners.get("hashchange")();}};
}

test("o deep link de novo perfil abre o formulário, foca o jogo e marca Perfis",()=>{
  const view=account({hash:"#novo-perfil"});
  assert.equal(view.panel.open,true);
  assert.equal(view.calls.focus.at(-1)?.target,view.game,"o primeiro campo é a escolha do jogo");
  assert.equal(view.calls.focus.at(-1)?.options.preventScroll,true);
  assert.equal(view.links.perfis.getAttribute("aria-current"),"location");
  assert.equal(view.links["visao-geral"].getAttribute("aria-current"),null);
  assert.deepEqual(view.calls.history,[],"abrir um deep link não cria outra entrada no histórico");
});

test("clique comum em uma seção preserva rolagem com offset, foco e histórico",()=>{
  const view=account({lenis:true});
  const event=view.click(view.links.inscricoes);
  assert.equal(event.defaultPrevented,true);
  assert.equal(view.calls.scroll.at(-1)?.target,view.sections.inscricoes);
  assert.equal(view.calls.scroll.at(-1)?.options.offset,-96);
  assert.equal(view.calls.focus.at(-1)?.target,view.sections.inscricoes);
  assert.equal(view.calls.focus.at(-1)?.options.preventScroll,true);
  assert.equal(view.sections.inscricoes.getAttribute("tabindex"),"-1");
  assert.equal(view.location.hash,"#inscricoes");
  assert.deepEqual(view.calls.history,["#inscricoes"]);
  assert.equal(view.links.inscricoes.getAttribute("aria-current"),"location");
  assert.equal(view.links["visao-geral"].getAttribute("aria-current"),null);
  view.click(view.links.inscricoes);
  assert.deepEqual(view.calls.history,["#inscricoes"],"a mesma âncora não duplica o histórico");
});

test("a âncora de adicionar perfil abre o formulário e mantém Perfis como destino ativo",()=>{
  const view=account({lenis:true});
  const event=view.click(view.add);
  assert.equal(event.defaultPrevented,true);
  assert.equal(view.panel.open,true);
  assert.equal(view.calls.focus.at(-1)?.target,view.game);
  assert.equal(view.calls.scroll.at(-1)?.target,view.panel);
  assert.equal(view.calls.scroll.at(-1)?.options.offset,-96);
  assert.equal(view.location.hash,"#novo-perfil");
  assert.deepEqual(view.calls.history,["#novo-perfil"]);
  assert.equal(view.links.perfis.getAttribute("aria-current"),"location");
});

for(const modifiers of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{button:1},{button:2}]){
  const label=Object.keys(modifiers)[0]+"="+Object.values(modifiers)[0];
  test("clique modificado ("+label+") mantém o comportamento nativo da âncora",()=>{
    const view=account();
    const event=view.click(view.links.perfis,modifiers);
    assert.equal(event.defaultPrevented,false,"o navegador deve continuar responsável pelo clique");
    assert.equal(event.stopped,false);
    assert.equal(view.location.hash,"");
    assert.deepEqual(view.calls.history,[]);
    assert.deepEqual(view.calls.focus,[]);
    assert.deepEqual(view.calls.scroll,[]);
    assert.equal(view.links["visao-geral"].getAttribute("aria-current"),"location");
    assert.equal(view.links.perfis.getAttribute("aria-current"),null);
  });
}

test("abrir Adicionar perfil com Ctrl mantém o formulário recolhido na página atual",()=>{
  const view=account();
  const event=view.click(view.add,{ctrlKey:true});
  assert.equal(event.defaultPrevented,false);
  assert.equal(view.panel.open,false);
  assert.equal(view.location.hash,"");
  assert.deepEqual(view.calls.history,[]);
  assert.deepEqual(view.calls.focus,[]);
});

test("sem Lenis, a navegação respeita movimento reduzido e reage à mudança de hash",()=>{
  const view=account({reduced:true});
  view.click(view.links.guildas);
  assert.equal(view.calls.scroll.at(-1)?.target,view.sections.guildas);
  assert.equal(view.calls.scroll.at(-1)?.options.behavior,"instant");
  assert.equal(view.calls.scroll.at(-1)?.options.block,"start");
  view.hashchange("#novo-perfil");
  assert.equal(view.panel.open,true);
  assert.equal(view.calls.focus.at(-1)?.target,view.game);
  assert.equal(view.links.perfis.getAttribute("aria-current"),"location");
  assert.equal(view.links.guildas.getAttribute("aria-current"),null);
});

test("a rolagem manual móvel marca a seção lida após o debounce e alcança a última seção",()=>{
  const view=account({mobile:true});
  view.sections.perfis.rect={top:-620,bottom:-20};
  view.sections.inscricoes.rect={top:104,bottom:700};
  view.sections.guildas.rect={top:910,bottom:1400};
  view.window.scrollY=900;
  view.dispatch("scroll");
  view.advance(159);
  assert.equal(view.links["visao-geral"].getAttribute("aria-current"),"location");
  view.dispatch("scroll");
  view.advance(1);
  assert.equal(view.links["visao-geral"].getAttribute("aria-current"),"location",
    "outra rolagem reinicia a espera em vez de reaproveitar o timer anterior");
  view.advance(159);
  assert.equal(view.links.inscricoes.getAttribute("aria-current"),"location");
  assert.equal(view.links["visao-geral"].getAttribute("aria-current"),null);
  assert.equal(view.links.guildas.getAttribute("aria-current"),null);
  view.sections.inscricoes.rect={top:-200,bottom:250};
  view.sections.guildas.rect={top:300,bottom:800};
  view.window.scrollY=2400;
  view.dispatch("scroll");
  view.advance(160);
  assert.equal(view.links.guildas.getAttribute("aria-current"),"location",
    "o fim de um documento rolável revela Guildas mesmo com o título abaixo do offset");
  assert.deepEqual(view.calls.focus,[],"ler a página não move o foco");
  assert.deepEqual(view.calls.scroll,[],"ler a página não inicia outra rolagem");
  assert.deepEqual(view.calls.history,[],"ler a página não cria entradas de navegação");
  assert.equal(view.location.hash,"");
});

test("no desktop, painéis lado a lado preservam a seleção feita pelo clique",()=>{
  const view=account();
  view.click(view.links.inscricoes);
  // The three panels share the same vertical position in the desktop layout.
  view.dispatch("scroll");
  view.dispatch("resize");
  view.advance(160);
  assert.equal(view.links.inscricoes.getAttribute("aria-current"),"location");
  assert.equal(view.links.guildas.getAttribute("aria-current"),null);
  assert.equal(view.location.hash,"#inscricoes");
  assert.deepEqual(view.calls.history,["#inscricoes"]);
});

test("o resize móvel sem área para rolar mantém a primeira seção visível selecionada",()=>{
  const view=account({mobile:true,scrollHeight:800});
  view.sections.perfis.rect={top:96,bottom:280};
  view.sections.inscricoes.rect={top:300,bottom:500};
  view.sections.guildas.rect={top:520,bottom:760};
  view.dispatch("resize");
  view.advance(160);
  assert.equal(view.links.perfis.getAttribute("aria-current"),"location");
  assert.equal(view.links.guildas.getAttribute("aria-current"),null,
    "uma página que cabe na janela não equivale a ter rolado até Guildas");
  assert.equal(view.location.hash,"");
  assert.deepEqual(view.calls.history,[]);
});
