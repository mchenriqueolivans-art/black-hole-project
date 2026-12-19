"use strict";
// Painel do campeonato no Hidra Controle (dono, 18 Dez 2026): erro explicado num painel no meio da tela,
// pontos de cada time calculados enquanto digita e conferência das colocações antes de lançar.
(function(){
  function painel(texto,campo){
    var d=document.querySelector("dialog[data-pc-erro]");
    if(!d){
      d=document.createElement("dialog");d.className="pc-dlg";d.setAttribute("data-pc-erro","");
      d.innerHTML='<b>Não deu certo</b><p></p><form method="dialog"><button class="hc-btn is-gold">Entendi</button></form>';
      document.body.appendChild(d);
    }
    if(texto)d.querySelector("p").textContent=texto;
    if(d.open)d.close();
    if(d.showModal)d.showModal();else d.setAttribute("open","");
    if(campo)d.addEventListener("close",function fim(){d.removeEventListener("close",fim);campo.classList.add("is-bad");campo.focus();});
  }
  // Painel de recusar time (19 Dez 2026): "Fechar", Esc ou clique fora fecham sem recusar.
  document.addEventListener("click",function(e){
    var f=e.target.closest&&e.target.closest("[data-pc-fechar]");
    if(f){var d0=f.closest("details");if(d0)d0.open=false;return;}
    var aberto=document.querySelector(".pc-times details.hc-ban[open]");
    if(aberto&&!aberto.contains(e.target))aberto.open=false;
  });
  document.addEventListener("keydown",function(e){
    if(e.key!=="Escape")return;
    var aberto=document.querySelector(".pc-times details.hc-ban[open]");if(aberto)aberto.open=false;
  });
  // Erro que veio do servidor: o painel já está na página; abre com o fundo escuro.
  if(document.querySelector("dialog[data-pc-erro][open]"))painel("",null);
  // A mensagem não volta a cada recarga (Ao vivo recarrega sozinho): tira ok/erro do endereço.
  try{
    var u=new URL(location.href);
    if(u.searchParams.has("ok")||u.searchParams.has("erro")){["ok","erro","s"].forEach(function(k){u.searchParams.delete(k);});history.replaceState(null,"",u.pathname+u.search+u.hash);}
  }catch(e){}

  [].forEach.call(document.querySelectorAll("form[data-pc-pontos]"),function(f){
    var p={};try{p=JSON.parse(f.getAttribute("data-p")||"{}");}catch(e){p={};}
    var k=Number(f.getAttribute("data-k"))||0,total=Number(f.getAttribute("data-total"))||0;
    var rows=[].slice.call(f.querySelectorAll("[data-pc-row]"));
    var num=function(el){var v=el.value.trim();return v===""?0:(Number(v)||0);};
    // W.O.: o time sem jogo não tem colocação; as colocações vão de 1 até os que jogaram.
    var ehWo=function(r){var w=r.querySelector("[data-pc-wo]");return !!(w&&w.checked);};
    var jogaram=function(){return rows.filter(function(r){return !ehWo(r);}).length;};
    function calc(){
      rows.forEach(function(r){
        var w=ehWo(r);r.classList.toggle("is-wo",w);
        [].forEach.call(r.querySelectorAll("[data-pc-pos],[data-pc-kills],[data-pc-bonus],[data-pc-manual]"),function(el){el.disabled=w;});
      });
      var vistos={};
      rows.forEach(function(r){if(ehWo(r))return;var v=r.querySelector("[data-pc-pos]").value.trim();if(v!=="")vistos[v]=(vistos[v]||0)+1;});
      rows.forEach(function(r){
        var pos=r.querySelector("[data-pc-pos]"),m=r.querySelector("[data-pc-manual]"),v=pos.value.trim();
        pos.classList.toggle("is-bad",v!==""&&vistos[v]>1);
        m.placeholder=v===""?"auto":String((Number(p[v])||0)+num(r.querySelector("[data-pc-kills]"))*k+num(r.querySelector("[data-pc-bonus]")));
        m.classList.toggle("is-manual",m.value.trim()!=="");
      });
    }
    f.addEventListener("input",function(e){if(e.target&&e.target.classList)e.target.classList.remove("is-bad");calc();});
    calc();
    f.addEventListener("submit",function(e){
      var vistos={};
      var jog=jogaram();
      if(!jog){e.preventDefault();painel("Pelo menos um time precisa ter jogado a queda.",null);return;}
      for(var i=0;i<rows.length;i++){
        if(ehWo(rows[i]))continue;
        var pos=rows[i].querySelector("[data-pc-pos]"),v=pos.value.trim(),nome=pos.getAttribute("data-nome")||"um time",n=Number(v);
        var erro=v===""?"Falta a colocação de "+nome+"."
          :!(Math.floor(n)===n&&n>=1&&n<=jog)?"Colocação de "+nome+": use um número de 1 a "+jog+(jog<total?" (os times com W.O. ficam depois)":"")+"."
          :vistos[v]?vistos[v]+" e "+nome+" ficaram em "+v+"º. Cada colocação só aparece uma vez.":"";
        if(erro){e.preventDefault();painel(erro,pos);return;}
        vistos[v]=nome;
        // Abates, ajuste e pontos: confere aqui para não perder o que foi digitado num erro do servidor.
        var campos=[["[data-pc-kills]","Abates",0,999],["[data-pc-bonus]","Ajuste",-1000,1000],["[data-pc-manual]","Pontos",-10000,100000]];
        for(var j=0;j<campos.length;j++){
          var el=rows[i].querySelector(campos[j][0]),t=el.value.trim(),x=Number(t);
          if((el.validity&&el.validity.badInput)||(t!==""&&!(Math.floor(x)===x&&x>=campos[j][2]&&x<=campos[j][3]))){
            e.preventDefault();painel(campos[j][1]+" de "+nome+": use um número inteiro de "+campos[j][2]+" a "+campos[j][3]+".",el);return;
          }
        }
      }
    });
  });
})();

// Forma de pagar ainda não escolhida (dono, 18 Dez 2026): 10 s depois de abrir o painel, vai sozinho para
// Pagamentos e mostra o aviso no meio da tela. Uma vez por campeonato; não interrompe quem está digitando.
(function(){
  var raiz=document.querySelector("[data-pc-forma]");if(!raiz)return;
  var chave="pc-forma-aviso-"+raiz.getAttribute("data-pc-forma"),visto=false;
  try{visto=localStorage.getItem(chave)==="1";}catch(e){}
  function marca(){try{localStorage.setItem(chave,"1");}catch(e){}}
  var aviso=document.querySelector("dialog[data-pc-aviso]");
  if(aviso){
    var u=null;try{u=new URL(location.href);}catch(e){}
    var pedido=u&&u.searchParams.get("escolher")==="1";
    if(pedido){u.searchParams.delete("escolher");history.replaceState(null,"",u.pathname+u.search+u.hash);}
    if(pedido||!visto){marca();if(aviso.showModal)aviso.showModal();else aviso.setAttribute("open","");}
    return;
  }
  if(visto)return;
  function ocupado(){
    var a=document.activeElement;
    return (a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))||document.querySelector("dialog[open]");
  }
  function vai(){
    if(ocupado()){setTimeout(vai,5000);return;}
    marca();location.href="/hidra/controle?aba=pagamentos&escolher=1";
  }
  setTimeout(vai,10000);
})();
