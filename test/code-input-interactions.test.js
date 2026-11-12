"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const script=new vm.Script(fs.readFileSync(path.join(__dirname,"../web/ui/code-input.js"),"utf8"),
  {filename:"web/ui/code-input.js"});

function element(){
  const events=new Map(),attrs=new Map(),classes=new Set();
  return {value:"",textContent:"",readOnly:false,dataset:{},hidden:true,
    classList:{toggle(name,force){if(force)classes.add(name);else classes.delete(name);return Boolean(force);},contains:name=>classes.has(name)},
    setAttribute:(name,value)=>attrs.set(name,String(value)),getAttribute:name=>attrs.get(name)??null,
    addEventListener:(name,callback)=>events.set(name,callback),emit(name,event={}){return events.get(name)?.(event);},
    focus(){},select(){}};
}

function numericField(){
  const cells=Array.from({length:8},element),plain=element(),message=element(),label=element(),group=element();
  const dispatched=[];
  const field=element();
  field.dataset.mode="numeric";
  field.querySelectorAll=selector=>selector===".bh-code-cell"?cells:[];
  field.querySelector=selector=>({".bh-code-plain":plain,".bh-code-message":message,
    ".bh-code-cells":group,"label":label}[selector]||null);
  field.dispatchEvent=event=>dispatched.push(event);
  class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail;}}
  script.runInContext(vm.createContext({window:{},CustomEvent,
    document:{readyState:"complete",querySelectorAll:selector=>selector==="[data-bh-code]"?[field]:[]}}));
  return {field,cells,plain,dispatched};
}

test("modo numérico ignora letras e símbolos e completa somente com oito dígitos",()=>{
  const view=numericField();
  view.cells[0].value="A1-2";
  view.cells[0].emit("input");
  assert.equal(view.plain.value,"12");
  assert.equal(view.dispatched.length,0);

  view.cells[2].value="34x5678";
  view.cells[2].emit("input");
  assert.equal(view.plain.value,"12345678");
  assert.equal(view.dispatched.length,1);
  assert.equal(view.dispatched[0].type,"bh:code-complete");
  assert.equal(view.dispatched[0].detail.value,"12345678");
});

test("colar oito números preenche uma vez e mantém o valor numérico",()=>{
  const view=numericField();
  view.cells[4].emit("paste",{preventDefault(){},clipboardData:{getData:()=>"98 76-5432"}});
  assert.equal(view.plain.value,"98765432");
  assert.equal(view.dispatched.length,1);
});
