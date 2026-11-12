/*
 * BLACK HOLE — campo de código em células (Plano Mestre, Fase 4)
 *
 * Usado no resgate do Otimizador e em verificações. Progressivo: sem
 * JavaScript, o <input name="code"> comum continua funcionando no <form>.
 *
 * Marcação gerada por web/components (codeInput). Estados em data-state:
 *   idle -> checking -> ok | error
 *
 * Integração (quem usa o componente decide o que é "verificar"):
 *   campo.addEventListener("bh:code-complete", e => { e.detail.value ... })
 *   campo.bhCode.setState("checking" | "ok" | "error" | "idle", "mensagem")
 *   campo.bhCode.clear()
 * A VALIDAÇÃO REAL É SEMPRE NO SERVIDOR; este arquivo só cuida da digitação.
 */
(function(){
  "use strict";
  var ALLOWED=/[A-Z0-9]/;
  function init(field){
    if(field.bhCode)return;
    var cells=Array.prototype.slice.call(field.querySelectorAll(".bh-code-cell"));
    var plain=field.querySelector(".bh-code-plain");
    var message=field.querySelector(".bh-code-message");
    var idleMessage=message?message.textContent:"";
    var numeric=field.dataset.mode==="numeric";
    var allowed=numeric?/[0-9]/:ALLOWED;
    if(!cells.length||!plain)return;
    // Com JS: mostra as células e passa o campo simples a ser só o portador do valor.
    field.querySelector(".bh-code-cells").hidden=false;
    plain.type="hidden";
    var label=field.querySelector("label");
    if(label)label.htmlFor=cells[0].id;

    function value(){return cells.map(function(c){return c.value;}).join("");}
    function sync(){
      var v=value();
      plain.value=v;
      cells.forEach(function(c){c.classList.toggle("is-filled",Boolean(c.value));});
      if(v.length===cells.length)field.dispatchEvent(new CustomEvent("bh:code-complete",{bubbles:true,detail:{value:v}}));
    }
    function focusCell(index){
      var cell=cells[Math.max(0,Math.min(cells.length-1,index))];
      cell.focus();cell.select();
    }
    function fill(text,start){
      var chars=String(text).toUpperCase().split("").filter(function(ch){return allowed.test(ch);});
      var index=start;
      chars.forEach(function(ch){if(index<cells.length)cells[index++].value=ch;});
      sync();
      focusCell(index);
    }
    function setState(state,text){
      field.dataset.state=state;
      var busy=state==="checking"||state==="ok";
      cells.forEach(function(c){c.readOnly=busy;c.setAttribute("aria-invalid",state==="error"?"true":"false");});
      if(message)message.textContent=text||(state==="idle"?idleMessage:"");
    }
    function clear(){
      cells.forEach(function(c){c.value="";});
      sync();setState("idle");focusCell(0);
    }

    cells.forEach(function(cell,index){
      cell.addEventListener("input",function(){
        if(field.dataset.state==="error")setState("idle");
        var typed=cell.value.toUpperCase();
        cell.value="";
        // Colar ou autopreencher pode entregar vários caracteres de uma vez.
        fill(typed,index);
      });
      cell.addEventListener("keydown",function(event){
        if(event.key==="Backspace"&&!cell.value&&index>0){
          event.preventDefault();
          cells[index-1].value="";
          sync();focusCell(index-1);
        }else if(event.key==="ArrowLeft"){event.preventDefault();focusCell(index-1);}
        else if(event.key==="ArrowRight"){event.preventDefault();focusCell(index+1);}
      });
      cell.addEventListener("paste",function(event){
        event.preventDefault();
        var pasted=(event.clipboardData||window.clipboardData).getData("text");
        // Um código inteiro colado em qualquer célula preenche desde o início.
        var clean=pasted.toUpperCase().replace(numeric?/[^0-9]/g:/[^A-Z0-9]/g,"");
        // Prefixo fixo "VOID" não entra nas células (elas são só a parte variável).
        if(!numeric&&clean.length>cells.length&&clean.indexOf("VOID")===0)clean=clean.slice(4);
        fill(clean,clean.length>=cells.length?0:index);
      });
      cell.addEventListener("focus",function(){cell.select();});
    });
    field.dataset.state=field.dataset.state||"idle";
    field.bhCode={setState:setState,clear:clear,value:value};
    if(plain.value)fill(plain.value,0);
  }
  function boot(){document.querySelectorAll("[data-bh-code]").forEach(init);}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
  window.BHCode={init:init};
})();
