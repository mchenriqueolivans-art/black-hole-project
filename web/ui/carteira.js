/*
 * Carteira (dono, 2026-12-03): o saldo no menu do topo vem escondido (R$ •••••); o olhinho mostra.
 * Clicar abre a janela: Depositar (Pix pelo Mercado Pago) / Sacar (pedido para a organização) e o
 * só a última partida e o último saque (sem lista empilhada). Tudo pelo /api/carteira.
 */
(function(){
  "use strict";
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  var pills=[].slice.call(document.querySelectorAll("[data-wallet-open]"));
  if(!csrfMeta||!pills.length)return;
  var csrf=csrfMeta.getAttribute("content");
  var HIDDEN="R$ •••••";
  var state={data:null,show:false,tab:"dep",amount:5000,note:"",noteKind:"",busy:false,confirm:null};
  var box=null,anchor=null;

  function brl(c){var n=Math.abs(Number(c)||0)/100;return "R$ "+n.toFixed(2).replace(".",",").replace(/\B(?=(\d{3})+(?!\d))/g,".");}
  function signed(c){return c>0?"+ "+brl(c):c<0?"− "+brl(c):brl(0);}
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function api(method,url,body){
    var opt={method:method,credentials:"same-origin",headers:{"Accept":"application/json","X-CSRF-Token":csrf}};
    if(body){opt.headers["Content-Type"]="application/json";opt.body=JSON.stringify(body);}
    return fetch(url,opt).then(function(r){return r.json().catch(function(){return {};}).then(function(j){if(!r.ok)throw new Error(j.message||"Não deu certo. Tente de novo.");return j;});});
  }
  function paintPills(){
    pills.forEach(function(p){
      var v=p.querySelector("[data-wallet-pill]");
      if(v)v.textContent=state.show&&state.data?brl(state.data.available):HIDDEN;
      p.classList.toggle("is-shown",state.show);
    });
  }
  function load(){
    return api("GET","/api/carteira").then(function(d){state.data=d;render();paintPills();})
      .catch(function(e){state.note=e.message;state.noteKind="err";render();});
  }

  function render(){
    if(!box)return;
    var d=state.data;
    box.textContent="";
    var head=el("div","bh-wallet-head");
    head.appendChild(el("span","bh-wallet-label","Sua carteira"));
    var x=el("button","bh-wallet-x","×");x.type="button";x.setAttribute("aria-label","Fechar carteira");x.addEventListener("click",close);
    head.appendChild(x);box.appendChild(head);

    var bal=el("div","bh-wallet-balance");
    bal.appendChild(el("b",state.show?"":"is-hidden",state.show&&d?brl(d.available):"R$ •••••"));
    var eye=el("button","bh-wallet-eye"+(state.show?" is-on":""));eye.type="button";
    eye.setAttribute("aria-label",state.show?"Esconder saldo":"Mostrar saldo");eye.setAttribute("aria-pressed",String(state.show));
    eye.addEventListener("click",function(){state.show=!state.show;render();paintPills();});
    bal.appendChild(eye);box.appendChild(bal);

    var seg=el("div","bh-wallet-seg");seg.setAttribute("role","tablist");
    [["dep","Depositar"],["saq","Sacar"]].forEach(function(t){
      var b=el("button",t[0]===state.tab?"is-on is-"+t[0]:"",t[1]);b.type="button";b.setAttribute("role","tab");b.setAttribute("aria-selected",String(t[0]===state.tab));
      b.addEventListener("click",function(){state.tab=t[0];state.note="";state.confirm=null;render();});seg.appendChild(b);
    });
    box.appendChild(seg);

    // Depósito e saque liberados só para quem o servidor permite (dono e ADM L4, 2026-12-03).
    if(d&&!d.canMove){
      var soon=el("div","bh-wallet-pending");
      soon.appendChild(el("b",null,state.tab==="dep"?"Depósito em breve":"Saque em breve"));
      soon.appendChild(el("span",null,"Ainda não está liberado para a sua conta. Seu saldo e o histórico continuam aqui."));
      box.appendChild(soon);
    }
    else if(state.tab==="dep")renderDeposit(d);else renderWithdraw(d);
    if(state.note){var n=el("p","bh-wallet-note"+(state.noteKind?" is-"+state.noteKind:""),state.note);n.setAttribute("role","status");box.appendChild(n);}

    var hh=el("div","bh-wallet-hhead");hh.appendChild(el("span","bh-wallet-label",state.tab==="saq"?"Último saque":"Última partida"));box.appendChild(hh);
    var list=el("div","bh-wallet-hist");list.setAttribute("data-lenis-prevent","");
    if(!d)list.appendChild(el("p","bh-wallet-empty","Carregando…"));
    else if(state.tab==="saq")renderWithdrawals(list,d);
    else if(!d.matches.length)list.appendChild(el("p","bh-wallet-empty","Você ainda não jogou nenhum campeonato."));
    // Só o último ocorrido, sem lista empilhada (dono, 2026-12-03: evita poluição visual).
    else d.matches.slice(0,1).forEach(function(m){
      var row=el("a","bh-wallet-row is-"+m.tone);row.href="/torneio/"+m.tournamentId+"/chave";
      var ic=el("span","bh-wallet-ic",{gold:"🏆",silver:"🥈",bronze:"🥉",lost:"✕",live:"⏳",off:"⊘",wait:"🎮"}[m.tone]||"🎮");ic.setAttribute("aria-hidden","true");
      var mid=el("span","bh-wallet-mid");mid.appendChild(el("b",null,m.title));
      var sub=el("span","bh-wallet-sub");sub.appendChild(el("span","bh-wallet-res",m.result));sub.appendChild(el("span",null," · "+m.game));mid.appendChild(sub);
      var val=el("b","bh-wallet-val "+(m.net>0?"is-plus":m.net<0?"is-minus":"is-zero"),signed(m.net));
      var tip=[];if(m.fee)tip.push("inscrição − "+brl(m.fee));if(m.prize)tip.push((m.paidPrize?"prêmio pago na carteira + ":"prêmio + ")+brl(m.prize));if(tip.length)val.title=tip.join(" · ");
      row.appendChild(ic);row.appendChild(mid);row.appendChild(val);list.appendChild(row);
    });
    box.appendChild(list);
  }

  var WSTATUS={requested:["Em andamento","live"],paid:["Pago","paid"],rejected:["Recusado · voltou ao saldo","lost"],cancelled:["Cancelado · voltou ao saldo","off"]};
  function day(s){var t=Date.parse(String(s||"").replace(" ","T")+"Z");return isFinite(t)?new Date(t).toLocaleDateString("pt-BR",{day:"2-digit",month:"short"}).replace(".",""):"";}
  function cancelBtn(w,cls){
    var c=el("button",cls,state.confirm===w.id?"Confirmar":"Cancelar");c.type="button";
    c.setAttribute("aria-label",state.confirm===w.id?"Confirmar cancelamento do saque":"Cancelar saque de "+brl(w.amount_cents));
    c.addEventListener("click",function(e){
      e.preventDefault();
      if(state.confirm!==w.id){state.confirm=w.id;render();return;}
      state.confirm=null;c.disabled=true;
      api("POST","/api/carteira/saque/"+w.id+"/cancelar",{}).then(function(){state.note="Saque cancelado. O valor voltou para o seu saldo.";state.noteKind="ok";return load();})
        .catch(function(err){state.note=err.message;state.noteKind="err";render();});
    });
    return c;
  }
  function renderWithdrawals(list,d){
    if(!d.withdrawals||!d.withdrawals.length){list.appendChild(el("p","bh-wallet-empty","Você ainda não pediu nenhum saque."));return;}
    d.withdrawals.slice(0,1).forEach(function(w){
      var st=w.status==="requested"&&w.paying?["Em pagamento","live"]:WSTATUS[w.status]||[w.status,"off"];
      var row=el("div","bh-wallet-row is-w-"+st[1]);
      var ic=el("span","bh-wallet-ic","⬆");ic.setAttribute("aria-hidden","true");
      var mid=el("span","bh-wallet-mid");mid.appendChild(el("b",null,"Saque Pix"));
      var sub=el("span","bh-wallet-sub");sub.appendChild(el("span","bh-wallet-res",st[0]));sub.appendChild(el("span",null," · "+day(w.created_at)+(w.pix_key?" · "+w.pix_key:"")));mid.appendChild(sub);
      var right=el("span","bh-wallet-right");
      right.appendChild(el("b","bh-wallet-val "+(w.status==="paid"||w.status==="requested"?"is-minus":"is-zero"),"− "+brl(w.amount_cents)));
      if(Number(w.fee_cents)>0)right.appendChild(el("small","bh-wallet-fee","Pix de "+brl(w.amount_cents-w.fee_cents)+" · taxa "+brl(w.fee_cents)));
      // Depois que a organização começa a pagar (saque travado), não dá mais para cancelar.
      if(w.status==="requested"&&!w.paying)right.appendChild(cancelBtn(w,"bh-wallet-cancel"+(state.confirm===w.id?" is-confirm":"")));
      row.appendChild(ic);row.appendChild(mid);row.appendChild(right);list.appendChild(row);
    });
  }

  function renderDeposit(d){
    var chips=el("div","bh-wallet-chips");
    [1000,2000,5000,10000,20000].forEach(function(v){
      var c=el("button",v===state.amount?"is-on":"",brl(v).replace(",00",""));c.type="button";
      c.addEventListener("click",function(){state.amount=v;render();});chips.appendChild(c);
    });
    box.appendChild(chips);
    var other=el("label","bh-wallet-field");other.appendChild(el("span",null,"Outro valor"));
    var inp=el("input");inp.type="text";inp.inputMode="decimal";inp.placeholder="R$ 0,00";inp.autocomplete="off";
    if([1000,2000,5000,10000,20000].indexOf(state.amount)<0&&state.amount)inp.value=(state.amount/100).toFixed(2).replace(".",",");
    inp.addEventListener("input",function(){var v=Math.round(Number(String(inp.value).replace(/[^\d,]/g,"").replace(",","."))*100);state.amount=v>0?v:0;btn.textContent=label();});
    other.appendChild(inp);box.appendChild(other);
    function label(){return state.amount?"Gerar Pix de "+brl(state.amount):"Gerar Pix";}
    var btn=el("button","bh-wallet-go is-dep",label());btn.type="button";btn.disabled=state.busy;
    btn.addEventListener("click",function(){
      if(!state.amount){state.note="Escolha o valor do depósito.";state.noteKind="err";render();return;}
      state.busy=true;btn.disabled=true;btn.textContent="Abrindo o Pix…";
      api("POST","/api/carteira/deposito",{valor:(state.amount/100).toFixed(2).replace(".",",")}).then(function(r){
        state.busy=false;
        if(r.url){window.location.href=r.url;return;}
        state.note="Depósito de teste confirmado.";state.noteKind="ok";return load();
      }).catch(function(e){state.busy=false;state.note=e.message;state.noteKind="err";render();});
    });
    box.appendChild(btn);
    box.appendChild(el("p","bh-wallet-hint","Pix pelo Mercado Pago · mínimo "+brl(d?d.minDeposit:500)+" · o saldo entra quando o Pix for confirmado"));
  }

  function renderWithdraw(d){
    if(d&&d.pendingWithdrawal){
      var p=el("div","bh-wallet-pending");
      p.appendChild(el("b",null,"Saque de "+brl(d.pendingWithdrawal.amount_cents)+" em andamento"+(Number(d.pendingWithdrawal.fee_cents)>0?" (Pix de "+brl(d.pendingWithdrawal.amount_cents-d.pendingWithdrawal.fee_cents)+")":"")));
      p.appendChild(el("span",null,d.pendingWithdrawal.paying?"A organização já está pagando o seu Pix. Agora não dá mais para cancelar."
        :"A organização paga em até "+(d.payoutDays||"3 dias úteis")+". Mudou de ideia? Cancele logo abaixo e o valor volta para o saldo."));
      box.appendChild(p);return;
    }
    // Saque só por CPF, um CPF por conta (dono, 2026-12-03): depois do primeiro saque o CPF fica travado.
    var k=null;
    if(d&&d.cpf){
      var lock=el("div","bh-wallet-cpf");lock.appendChild(el("span",null,"Pix para o CPF"));lock.appendChild(el("b",null,d.cpf));
      lock.appendChild(el("small",null,"ligado à sua conta"));box.appendChild(lock);
    }else{
      var key=el("label","bh-wallet-field");key.appendChild(el("span",null,"Seu CPF (chave Pix)"));
      k=el("input");k.type="text";k.inputMode="numeric";k.placeholder="000.000.000-00";k.autocomplete="off";k.maxLength=14;
      k.addEventListener("input",function(){var x=k.value.replace(/\D/g,"").slice(0,11);k.value=x.replace(/^(\d{3})(\d)/,"$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/,"$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/,".$1-$2");});
      key.appendChild(k);box.appendChild(key);
    }
    var val=el("label","bh-wallet-field");val.appendChild(el("span",null,"Valor"));
    var row=el("span","bh-wallet-inrow");var v=el("input");v.type="text";v.inputMode="decimal";v.placeholder="R$ 0,00";v.autocomplete="off";
    var all=el("button","bh-wallet-all","Tudo");all.type="button";
    all.addEventListener("click",function(){if(d)v.value=((d.withdrawable!=null?d.withdrawable:d.available)/100).toFixed(2).replace(".",",");});
    row.appendChild(v);row.appendChild(all);val.appendChild(row);box.appendChild(val);
    // Taxa de saque (dono, 15 Dez): mostra antes de pedir quanto cai no Pix.
    var pct=d&&d.withdrawalFeePct!=null?Number(d.withdrawalFeePct):5;
    var fee=el("p","bh-wallet-feeline",pct?"Taxa de saque de "+String(pct).replace(".",",")+"%. Digite o valor para ver quanto cai no seu Pix.":"");
    v.addEventListener("input",function(){
      var raw=String(v.value||"").trim().replace(/^R\$\s*/i,"").replace(/\./g,"").replace(",",".");
      if(!pct)return;
      if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(raw)){fee.textContent="Taxa de saque de "+String(pct).replace(".",",")+"%.";return;}
      var c=Math.round(Number(raw)*100),t=Math.round(c*pct/100);
      fee.textContent="Cai no seu Pix: "+brl(c-t)+" (taxa de "+String(pct).replace(".",",")+"% = "+brl(t)+").";
    });
    if(pct)box.appendChild(fee);
    var btn=el("button","bh-wallet-go is-saq","Pedir saque");btn.type="button";btn.disabled=state.busy;
    btn.addEventListener("click",function(){
      state.busy=true;btn.disabled=true;
      api("POST","/api/carteira/saque",{valor:v.value,chave:k?k.value:""}).then(function(){
        state.busy=false;state.note="Saque pedido. A organização paga por Pix em até "+(d&&d.payoutDays||"3 dias úteis")+".";state.noteKind="ok";return load();
      }).catch(function(e){state.busy=false;state.note=e.message;state.noteKind="err";render();});
    });
    box.appendChild(btn);
    box.appendChild(el("p","bh-wallet-hint",d&&d.cpf?"Mínimo "+brl(d.minWithdrawal)+" · um pedido por vez":"Só CPF, e um por conta: o primeiro saque liga o CPF à sua conta · mínimo "+brl(d?d.minWithdrawal:1000)));
    // Carência do depósito: o valor depositado pode ser usado no site, mas só sai por saque depois de alguns dias.
    if(d&&d.withdrawable!=null&&d.withdrawable<d.available)
      box.appendChild(el("p","bh-wallet-hint","Dá para sacar agora até "+brl(d.withdrawable)+". Depósito só pode ser sacado "+(d.holdDays||7)+" dias depois; até lá, use no site."));
  }

  function place(){
    if(!box||!anchor)return;
    if(window.matchMedia("(max-width:760px)").matches){box.style.removeProperty("top");box.style.removeProperty("right");return;}
    var r=anchor.getBoundingClientRect();
    box.style.top=Math.round(r.bottom+10)+"px";
    box.style.right=Math.max(12,Math.round(window.innerWidth-r.right-120))+"px";
  }
  function open(from){
    anchor=from&&from.offsetParent?from:pills.filter(function(p){return p.offsetParent;})[0]||pills[0];
    if(!box){
      box=el("div","bh-wallet");box.id="bh-wallet";box.setAttribute("role","dialog");box.setAttribute("aria-label","Carteira");
      document.body.appendChild(box);
    }
    box.hidden=false;pills.forEach(function(p){p.setAttribute("aria-expanded","true");p.setAttribute("aria-controls","bh-wallet");});
    // Dentro do menu (celular ou "Meu perfil"): fecha o menu e a janela se alinha ao botão do menu.
    var menu=from&&from.closest&&from.closest("details.bh-menu,details.bh-account");
    if(menu){var sum=menu.querySelector("summary");if(sum&&menu.classList.contains("bh-account"))anchor=sum;menu.open=false;}
    render();place();load();
    var first=box.querySelector("button");if(first)first.focus({preventScroll:true});
  }
  function close(){
    if(!box||box.hidden)return;
    box.hidden=true;pills.forEach(function(p){p.setAttribute("aria-expanded","false");});
    if(anchor)anchor.focus({preventScroll:true});
  }
  pills.forEach(function(p){p.addEventListener("click",function(e){e.preventDefault();if(box&&!box.hidden)close();else open(p);});});
  document.addEventListener("keydown",function(e){if(e.key==="Escape")close();});
  document.addEventListener("click",function(e){
    if(!box||box.hidden||!e.target.isConnected)return; // botão redesenhado dentro da janela
    if(box.contains(e.target)||pills.some(function(p){return p.contains(e.target);}))return;
    close();
  });
  window.addEventListener("resize",place);

  // Volta do Mercado Pago: /?carteira=deposito (pago ou pendente) ou /?carteira=falha.
  var q=new URLSearchParams(location.search).get("carteira");
  // ?carteira=abrir (botão "Adicionar saldo" do Criar campeonato, 19 Dez 2026): só abre a janela.
  if(q==="abrir"){
    if(history.replaceState){var u0=new URL(location.href);u0.searchParams.delete("carteira");history.replaceState(null,"",u0.pathname+u0.search+u0.hash);}
    open(null);
  }else if(q){
    state.note=q==="falha"?"O pagamento não foi concluído. Nenhum valor entrou na carteira.":"Recebemos o seu Pix. O saldo aparece aqui assim que o pagamento for confirmado.";
    state.noteKind=q==="falha"?"err":"ok";
    if(history.replaceState){var u=new URL(location.href);u.searchParams.delete("carteira");history.replaceState(null,"",u.pathname+u.search+u.hash);}
    open(null);
  }
})();
