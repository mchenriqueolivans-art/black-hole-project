/*
 * Carteira (dono, 2026-12-03): o saldo no menu do topo vem escondido (R$ •••••); o olhinho mostra.
 * Clicar abre a janela: Depositar (Pix pelo Mercado Pago) / Sacar (pedido para a organização) e o
 * só a última partida e o último saque (sem lista empilhada). Tudo pelo /api/carteira.
 */
(function(){
  "use strict";
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  var pills=[].slice.call(document.querySelectorAll("[data-wallet-open]"));
  if(!csrfMeta)return;
  // A Partida Valendo troca de tela sem recarregar: os botões de carteira são procurados de novo (31 Dez 2026).
  var procura=function(){pills=[].slice.call(document.querySelectorAll("[data-wallet-open]"));return pills;};
  document.addEventListener("bh:tela",function(){if(box&&!box.hidden)box.hidden=true;anchor=null;procura();});
  var csrf=csrfMeta.getAttribute("content");
  var HIDDEN="R$ •••••";
  // O olho vale para o site todo (dono, 2 Jan 2027: "se eu deixar visível, fica visível até eu apertar de novo"): a escolha
  // fica neste aparelho (bh-saldo) e a mesma chave serve à Carteira, à aba Afiliados e à Partida Valendo.
  // O último saldo fica só nesta aba (sessionStorage), para aparecer na hora ao trocar de página.
  var dono=document.querySelector('meta[name="bh-me"]'),OLHO="bh-saldo",ULTIMO="bh-saldo-valor-"+(dono?dono.getAttribute("content"):"");
  function lembrado(){try{return localStorage.getItem(OLHO)==="1";}catch(e){return false;}}
  var state={data:null,show:lembrado(),tab:"dep",amount:5000,note:"",noteKind:"",busy:false,confirm:null,pix:null,saq:novoSaque()};
  var box=null,anchor=null,topo=0,fora=false,janela=null,centro=false;
  var TICKET="https://discord.com/channels/1543646911444291637/1581526389050576937";

  function brl(c){var n=Math.abs(Number(c)||0)/100;return "R$ "+n.toFixed(2).replace(".",",").replace(/\B(?=(\d{3})+(?!\d))/g,".");}
  function signed(c){return c>0?"+ "+brl(c):c<0?"− "+brl(c):brl(0);}
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function novoSaque(){return {valor:"",erroValor:false};}
  function reais(c){return (c/100).toFixed(2).replace(".",",");}
  /** "25", "25,50", "25.50", "R$ 1.000,00" -> centavos. Vazio = 0; texto que não é valor = NaN. */
  function centavos(t){
    var x=String(t||"").replace(/R\$|\s/gi,"");if(!x)return 0;
    if(x.indexOf(",")>=0)x=x.replace(/\./g,"").replace(",",".");else if(/^\d{1,3}(\.\d{3})+$/.test(x))x=x.replace(/\./g,"");
    return /^\d{1,6}(\.\d{0,2})?$/.test(x)?Math.round(Number(x)*100):NaN;
  }
  function cpfFmt(t){return String(t||"").replace(/\D/g,"").slice(0,11).replace(/^(\d{3})(\d)/,"$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/,"$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/,".$1-$2");}
  // CPF escondido por padrão, para não vazar em live (dono, 29 Dez 2026): só os 2 últimos números, e o olhinho mostra.
  function cpfOculto(t){var d=String(t||"").replace(/[^\d*]/g,"");return "•••.•••.•••-"+(/^\d\d$/.test(d.slice(-2))?d.slice(-2):"••");}
  function olho(ver,troca){
    var b=el("button","bh-wallet-olho"+(ver?" is-on":""));b.type="button";b.setAttribute("aria-label",ver?"Esconder CPF":"Mostrar CPF");b.setAttribute("aria-pressed",String(ver));b.title=ver?"Esconder CPF":"Mostrar CPF";
    b.addEventListener("click",function(e){e.preventDefault();troca();});return b;
  }
  function cpfOk(t){
    var d=String(t||"").replace(/\D/g,"");if(d.length!==11||/^(\d)\1{10}$/.test(d))return false;
    function dv(n){var s=0;for(var i=0;i<n;i++)s+=Number(d[i])*(n+1-i);var r=s*10%11;return r===10?0:r;}
    return dv(9)===Number(d[9])&&dv(10)===Number(d[10]);
  }
  function api(method,url,body){
    var opt={method:method,credentials:"same-origin",headers:{"Accept":"application/json","X-CSRF-Token":csrf}};
    if(body){opt.headers["Content-Type"]="application/json";opt.body=JSON.stringify(body);}
    return fetch(url,opt).then(function(r){return r.json().catch(function(){return {};}).then(function(j){if(!r.ok)throw new Error(j.message||"Não deu certo. Tente de novo.");return j;});});
  }
  function saldoTxt(){if(state.data)return brl(state.data.available);try{return sessionStorage.getItem(ULTIMO)||"";}catch(e){return "";}}
  /** Mostra ou esconde em todo lugar. grava=false: só repete o que outro olho (ou outra aba do navegador) já gravou. */
  function mostra(v,grava){
    state.show=v;
    if(grava){try{localStorage.setItem(OLHO,v?"1":"0");if(!v)sessionStorage.removeItem(ULTIMO);}catch(e){}document.dispatchEvent(new CustomEvent("bh:olho",{detail:{ver:v}}));}
    paintPills();if(v&&!state.data)load();else render();
  }
  document.addEventListener("bh:olho",function(e){if(e.detail&&e.detail.ver!==state.show)mostra(e.detail.ver,false);});
  window.addEventListener("storage",function(e){if(e.key===OLHO)document.dispatchEvent(new CustomEvent("bh:olho",{detail:{ver:e.newValue==="1"}}));});
  function paintPills(){
    pills.forEach(function(p){
      var v=p.querySelector("[data-wallet-pill]");
      if(v)v.textContent=state.show&&saldoTxt()?saldoTxt():HIDDEN;
      p.classList.toggle("is-shown",state.show);
    });
  }
  function load(){
    return api("GET","/api/carteira").then(function(d){state.data=d;render();paintPills();
        try{if(state.show)sessionStorage.setItem(ULTIMO,brl(d.available));else sessionStorage.removeItem(ULTIMO);}catch(e){}
        document.dispatchEvent(new CustomEvent("bh:saldo",{detail:{texto:brl(d.available)}}));})
      .catch(function(e){state.note=e.message;state.noteKind="err";render();});
  }

  function render(){
    if(!box)return;
    // A janela é redesenhada quando o saldo chega: quem está digitando continua no mesmo campo, no mesmo lugar.
    var f=document.activeElement,campo=f&&box.contains(f)?f.getAttribute("data-campo"):null,de=campo?f.selectionStart:0,ate=campo?f.selectionEnd:0;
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
    eye.title=state.show?"Esconder saldo":"Mostrar saldo";
    eye.addEventListener("click",function(){mostra(!state.show,true);});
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
    var de2=campo&&box.querySelector('[data-campo="'+campo+'"]');
    if(de2){de2.focus({preventScroll:true});try{de2.setSelectionRange(de,ate);}catch(e){}}
    cabe();
  }

  var WSTATUS={requested:["Em andamento","live"],paid:["Pago","paid"],rejected:["Recusado · voltou ao saldo","lost"],cancelled:["Cancelado · voltou ao saldo","off"]};
  function day(s){var t=Date.parse(String(s||"").replace(" ","T")+"Z");return isFinite(t)?new Date(t).toLocaleDateString("pt-BR",{day:"2-digit",month:"short"}).replace(".",""):"";}
  // Cancelar (dono, 27 Dez 2026): dois toques. Se a equipe já travou o pagamento, vira um pedido e ela responde.
  function cancelBtn(w,pedir){
    var on=state.confirm===w.id,txt=pedir?"Pedir para cancelar":"Cancelar saque";
    var c=el("button","bh-wallet-cancel"+(on?" is-confirm":""),on?"Toque de novo para confirmar":txt);c.type="button";
    c.setAttribute("aria-label",on?"Confirmar: "+txt.toLowerCase():txt+" de "+brl(w.amount_cents));
    c.addEventListener("click",function(e){
      e.preventDefault();
      if(state.confirm!==w.id){state.confirm=w.id;render();return;}
      state.confirm=null;c.disabled=true;
      api("POST","/api/carteira/saque/"+w.id+"/cancelar",{}).then(function(r){
        state.note=r&&r.pedido?"Pedido de cancelamento enviado para a equipe.":"Saque cancelado. O valor voltou para o seu saldo.";state.noteKind="ok";return load();
      }).catch(function(err){state.note=err.message;state.noteKind="err";load();});
    });
    return c;
  }
  function renderWithdrawals(list,d){
    if(!d.withdrawals||!d.withdrawals.length){list.appendChild(el("p","bh-wallet-empty","Você ainda não pediu nenhum saque."));return;}
    d.withdrawals.slice(0,1).forEach(function(w){
      var st=w.status==="requested"&&w.cancelar?["Cancelamento pedido","live"]:w.status==="requested"&&w.paying?["Em pagamento","live"]:WSTATUS[w.status]||[w.status,"off"];
      var row=el("div","bh-wallet-row is-w-"+st[1]);
      var ic=el("span","bh-wallet-ic","⬆");ic.setAttribute("aria-hidden","true");
      var mid=el("span","bh-wallet-mid");mid.appendChild(el("b",null,"Saque Pix"));
      var sub=el("span","bh-wallet-sub");sub.appendChild(el("span","bh-wallet-res",st[0]));sub.appendChild(el("span",null," · "+day(w.created_at)+(w.pix_key?" · "+(/\*/.test(w.pix_key)?"CPF •••-"+String(w.pix_key).slice(-2):w.pix_key):"")));mid.appendChild(sub);
      var right=el("span","bh-wallet-right");
      right.appendChild(el("b","bh-wallet-val "+(w.status==="paid"||w.status==="requested"?"is-minus":"is-zero"),"− "+brl(w.amount_cents)));
      if(Number(w.fee_cents)>0)right.appendChild(el("small","bh-wallet-fee","Pix de "+brl(w.amount_cents-w.fee_cents)+" · taxa "+brl(w.fee_cents)));
      row.appendChild(ic);row.appendChild(mid);row.appendChild(right);list.appendChild(row);
    });
  }

  // QR do Pix aqui mesmo (dono, 29 Dez 2026): copia, conta o tempo e confirma sozinho.
  function renderPix(){
    var p=state.pix,w=el("div","bh-wallet-pix");
    w.appendChild(el("b",null,"Pix de "+brl(p.cents)));
    var img=el("img");img.src="data:image/png;base64,"+p.img;img.alt="QR Code do Pix";img.width=200;img.height=200;w.appendChild(img);
    var copy=el("button","bh-wallet-go is-dep","Copiar código Pix");copy.type="button";
    var area=el("textarea");area.readOnly=true;area.rows=2;area.value=p.copia;area.setAttribute("aria-label","Pix copia e cola");
    copy.addEventListener("click",function(){
      var ok=function(){copy.textContent="Código copiado";setTimeout(function(){copy.textContent="Copiar código Pix";},2500);};
      var manual=function(){area.focus();area.select();try{if(document.execCommand("copy"))ok();}catch(e){}};
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(p.copia).then(ok,manual);else manual();
    });
    w.appendChild(copy);w.appendChild(area);
    var t=el("p","bh-wallet-hint","Esperando o pagamento. O saldo entra sozinho. Vale até "+new Date(p.ate).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})+".");t.setAttribute("role","status");w.appendChild(t);
    var b=el("button","bh-wallet-all bh-wallet-pix-x","Trocar valor");b.type="button";b.addEventListener("click",function(){state.pix=null;render();});w.appendChild(b);
    box.appendChild(w);
  }
  function vigiaPix(p){
    setTimeout(function(){
      if(Date.now()>p.ate+600000){if(state.pix===p){state.pix=null;render();}return;}
      api("GET","/carteira/pix/"+p.id+"/status").then(function(j){
        if(j.estado==="pago"||j.estado==="analise"){
          if(state.pix===p)state.pix=null;
          state.note=j.estado==="pago"?"Pix de "+brl(p.cents)+" recebido. O saldo já está na carteira.":"Recebemos o seu Pix e a equipe está conferindo.";state.noteKind="ok";load();return;
        }
        if((j.estado==="vencido"||j.estado==="cancelado")&&state.pix===p){state.pix=null;state.note="Esse Pix venceu. Gere outro para depositar.";state.noteKind="err";render();}
        if(j.estado==="cancelado")return;
        vigiaPix(p);
      }).catch(function(){vigiaPix(p);});
    },document.hidden?15000:5000);
  }
  function renderDeposit(d){
    if(state.pix){renderPix();return;}
    var chips=el("div","bh-wallet-chips");
    [1000,2000,5000,10000,20000].forEach(function(v){
      var c=el("button",v===state.amount?"is-on":"",brl(v).replace(",00",""));c.type="button";
      c.addEventListener("click",function(){state.amount=v;render();});chips.appendChild(c);
    });
    box.appendChild(chips);
    var other=el("label","bh-wallet-field");other.appendChild(el("span",null,"Outro valor"));
    var inp=el("input");inp.type="text";inp.inputMode="decimal";inp.placeholder="R$ 0,00";inp.autocomplete="off";inp.setAttribute("data-campo","deposito");
    if([1000,2000,5000,10000,20000].indexOf(state.amount)<0&&state.amount)inp.value=(state.amount/100).toFixed(2).replace(".",",");
    inp.addEventListener("input",function(){var v=Math.round(Number(String(inp.value).replace(/[^\d,]/g,"").replace(",","."))*100);state.amount=v>0?v:0;btn.textContent=label();});
    other.appendChild(inp);box.appendChild(other);
    function label(){return state.amount?"Gerar Pix de "+brl(state.amount):"Gerar Pix";}
    var btn=el("button","bh-wallet-go is-dep",label());btn.type="button";btn.disabled=state.busy;
    btn.addEventListener("click",function(){
      if(!state.amount){state.note="Escolha o valor do depósito.";state.noteKind="err";render();return;}
      state.busy=true;btn.disabled=true;btn.textContent="Gerando o Pix…";
      api("POST","/api/carteira/deposito",{valor:(state.amount/100).toFixed(2).replace(".",",")}).then(function(r){
        state.busy=false;
        if(r.pix){state.pix={id:r.id,cents:r.cents,copia:r.pix.copia,img:r.pix.img,ate:r.pix.ate};state.note="";render();vigiaPix(state.pix);return;}
        if(r.url){window.location.href=r.url;return;}
        state.note="Depósito de teste confirmado.";state.noteKind="ok";return load();
      }).catch(function(e){state.busy=false;state.note=e.message;state.noteKind="err";render();});
    });
    box.appendChild(btn);
    box.appendChild(el("p","bh-wallet-hint","Pix · mínimo "+brl(d?d.minDeposit:500)+" · o saldo entra quando o Pix for confirmado"));
  }

  function renderWithdraw(d){
    if(d&&d.pendingWithdrawal){
      var p=el("div","bh-wallet-pending");
      p.appendChild(el("b",null,"Saque de "+brl(d.pendingWithdrawal.amount_cents)+" em andamento"+(Number(d.pendingWithdrawal.fee_cents)>0?" (Pix de "+brl(d.pendingWithdrawal.amount_cents-d.pendingWithdrawal.fee_cents)+")":"")));
      // Saque sem espera (27 Dez 2026): "cai na hora" só com o Pix automático do Mercado Pago (naHora.automatico).
      var auto=!!(d.naHora&&d.naHora.automatico);
      var pw=d.pendingWithdrawal;
      p.appendChild(el("span",null,pw.saindo?"Seu Pix já está saindo. Agora não dá mais para cancelar."
        :pw.cancelar?"Você pediu para cancelar. A equipe confere se o Pix já saiu: se não saiu, o valor volta para o seu saldo."
        :pw.paying?"A equipe já está com o seu saque para pagar. Se o Pix ainda não caiu, você pode pedir para cancelar."
        :auto?"A equipe confere esse saque antes de pagar. Mudou de ideia? Cancele e o valor volta para o saldo."
        :"A organização paga em até "+(d.payoutDays||"3 dias úteis")+". Mudou de ideia? Cancele e o valor volta para o saldo."));
      if(!pw.saindo&&!pw.cancelar)p.appendChild(cancelBtn(pw,pw.paying));
      box.appendChild(p);return;
    }
    // Senha de saque (dono, 29 Dez 2026): primeiro cadastra CPF e senha. liberaEm só vem se o servidor tiver uma espera ligada.
    var ss=d&&d.senhaSaque;
    if(!d)return;
    if(ss&&ss.cadastrada&&ss.liberaEm){
      var w=el("div","bh-wallet-pending");
      w.appendChild(el("b",null,"Saque liberado em "+new Date(ss.liberaEm).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).replace(","," às")));
      w.appendChild(el("span",null,"CPF "+cpfOculto(d.cpf)+" e senha já cadastrados. Essa espera protege o seu dinheiro se alguém entrar na sua conta. Enquanto isso, dá para jogar normal."));
      w.appendChild(el("span",null,"Não foi você? Abra um ticket no Discord."));
      box.appendChild(w);return;
    }
    if(!ss||!ss.cadastrada){
      var convite=el("div","bh-wallet-convite");
      convite.appendChild(el("b",null,"Cadastre sua senha de saque"));
      convite.appendChild(el("span",null,"São 6 números que só você sabe. Sem ela, ninguém tira o seu dinheiro."));
      box.appendChild(convite);
      var cad=el("button","bh-wallet-go is-saq","Cadastrar senha");cad.type="button";
      cad.addEventListener("click",function(){janelaCadastro(d);});box.appendChild(cad);
      if(state.abrirCadastro){state.abrirCadastro=false;janelaCadastro(d);}
      return;
    }
    /*
     * Pedir saque (dono, 29 Dez 2026: "não fica intuitivo"). O valor digitado mora em state.saq: não se perde com erro,
     * atualização do saldo, troca de aba ou janela fechada, e é conferido aqui, embaixo do campo. A senha vem na janela.
     */
    var s=state.saq,min=d.minWithdrawal,tem=d.withdrawable!=null?d.withdrawable:d.available,pct=d.withdrawalFeePct!=null?Number(d.withdrawalFeePct):0;
    box.appendChild(cpfLigado(d.cpf));
    if(tem<min){
      var pouco=el("div","bh-wallet-pending");pouco.appendChild(el("b",null,"O saque começa em "+brl(min)));
      pouco.appendChild(el("span",null,"Assim que o seu saldo chegar nesse valor, é só pedir aqui."));box.appendChild(pouco);dicas(d);return;
    }
    var v=el("input"),row=el("span","bh-wallet-inrow"),l=el("label","bh-wallet-field"),vst=el("span","bh-wallet-st");
    v.type="text";v.inputMode="decimal";v.placeholder="R$ 0,00";v.autocomplete="off";v.value=s.valor;v.setAttribute("data-campo","valor");
    vst.id="bh-saq-valor";vst.setAttribute("role","status");v.setAttribute("aria-describedby",vst.id);
    row.appendChild(v);l.appendChild(el("span",null,"Quanto você quer sacar?"));l.appendChild(row);l.appendChild(vst);box.appendChild(l);
    v.addEventListener("input",function(){s.valor=v.value;s.erroValor=false;pinta();});
    v.addEventListener("blur",function(){if(s.valor)s.erroValor=true;pinta();});
    v.addEventListener("keydown",function(ev){if(ev.key==="Enter"){ev.preventDefault();seguir();}});
    var chips=el("div","bh-wallet-chips is-saq");
    [500,1000,2000,5000].filter(function(c){return c>=min&&c<tem;}).concat([tem]).forEach(function(c,i,lista){
      var b=el("button",null,i===lista.length-1?"Tudo":brl(c).replace(",00",""));b.type="button";b.setAttribute("data-c",c);
      b.addEventListener("click",function(){s.valor=v.value=reais(c);s.erroValor=false;pinta();});chips.appendChild(b);
    });
    box.appendChild(chips);
    var btn=el("button","bh-wallet-go is-saq");btn.type="button";box.appendChild(btn);

    function erroValor(){
      var c=centavos(s.valor);
      if(c!==c)return "Digite só o valor, por exemplo 25 ou 25,50.";
      if(!c)return "Digite quanto você quer sacar.";
      if(c<min)return "O saque mínimo é "+brl(min)+". Aumente o valor para continuar.";
      if(c>tem)return "É mais do que você tem para sacar"+(state.show?" ("+brl(tem)+").":". Toque em Tudo para usar o máximo.");
      return "";
    }
    function diz(tom,txt){vst.className="bh-wallet-st"+(tom?" is-"+tom:"");vst.textContent=txt;v.setAttribute("aria-invalid",String(tom==="err"));}
    function pinta(){
      var c=centavos(s.valor),ev=erroValor();
      if(ev&&(s.erroValor||c>tem))diz("err",ev);
      else if(ev)diz("","Mínimo "+brl(min)+". Um saque por vez.");
      else if(pct){var t=Math.round(c*pct/100);diz("ok","Cai no seu Pix: "+brl(c-t)+" (taxa de "+String(pct).replace(".",",")+"% = "+brl(t)+").");}
      else diz("ok","✓ Cai "+brl(c)+" no seu Pix, sem taxa.");
      [].forEach.call(chips.children,function(b){b.className=Number(b.getAttribute("data-c"))===c?"is-on":"";});
      btn.textContent=ev?"Sacar":"Sacar "+brl(c);
    }
    function seguir(){
      s.erroValor=true;state.note="";var velha=box.querySelector(".bh-wallet-note");if(velha)velha.remove();pinta();
      if(erroValor()){v.focus();return;}
      janelaSenha(d,reais(centavos(s.valor)),centavos(s.valor));
    }
    btn.addEventListener("click",seguir);
    pinta();dicas(d);
  }
  function cpfLigado(cpf){
    var lock=el("p","bh-wallet-cpf");lock.appendChild(el("i",null,"✓"));lock.appendChild(el("span",null,"Pix no seu CPF"));lock.appendChild(el("b",null,cpfOculto(cpf)));
    lock.title="CPF ligado à sua conta";return lock;
  }
  function dicas(d){
    if(d&&d.naHora&&d.naHora.automatico)box.appendChild(el("p","bh-wallet-hint","⚡ Até "+brl(d.naHora.limiteDia)+" por dia cai na hora no seu Pix. Acima disso, a equipe confere antes de pagar."));
    // Carência do depósito: o valor depositado pode ser usado no site, mas só sai por saque depois de alguns dias.
    if(d&&d.withdrawable!=null&&d.withdrawable<d.available)
      box.appendChild(el("p","bh-wallet-hint",d.naHora?"Dá para sacar agora até "+brl(d.withdrawable)+"."
        :"Dá para sacar agora até "+brl(d.withdrawable)+". Depósito só pode ser sacado "+(d.holdDays||7)+" dias depois; até lá, use no site."));
  }
  /** Tem algo digitado no saque: clicar fora sem querer não fecha a janela. */
  function digitando(){var d=state.data;return state.tab==="saq"&&!(d&&(d.pendingWithdrawal||!d.canMove))&&!!state.saq.valor;}

  /*
   * Janelas da senha de saque (dono, 29 Dez 2026): abrem no meio da tela, por cima de tudo. <dialog> do próprio navegador:
   * prende o foco, fecha no Esc e escurece o fundo. A senha só existe aqui até o envio; quem confere é o servidor.
   */
  function abreJanela(titulo,texto){
    if(janela)return null;
    var volta=document.activeElement,j=el("dialog","bh-senha"),f=el("form","bh-senha-in");
    j.setAttribute("data-lenis-prevent","");j.setAttribute("aria-labelledby","bh-senha-t");j.setAttribute("aria-describedby","bh-senha-d");f.noValidate=true;
    var x=el("button","bh-senha-x","×");x.type="button";x.setAttribute("aria-label","Fechar");f.appendChild(x);
    var ic=el("span","bh-senha-ic");ic.setAttribute("aria-hidden","true");f.appendChild(ic);
    var h=el("h2",null,titulo);h.id="bh-senha-t";f.appendChild(h);
    var p=el("p","bh-senha-d",texto);p.id="bh-senha-d";f.appendChild(p);
    var corpo=el("div","bh-senha-corpo"),msg=el("p","bh-senha-msg"),go=el("button","bh-senha-go");
    msg.setAttribute("role","alert");go.type="submit";
    f.appendChild(corpo);f.appendChild(msg);f.appendChild(go);j.appendChild(f);document.body.appendChild(j);
    var o={el:j,form:f,titulo:h,texto:p,corpo:corpo,go:go,preso:false,
      diz:function(t){msg.textContent=t||"";},
      ocupa:function(on,t){o.preso=on;go.disabled=on;x.disabled=on;go.textContent=t;f.setAttribute("aria-busy",String(on));},
      fecha:function(){if(o.preso||janela!==o)return;janela=null;if(j.open&&j.close)j.close();j.remove();
        if(volta&&volta.isConnected)volta.focus({preventScroll:true});else if(box&&!box.hidden){var q=box.querySelector("button");if(q)q.focus({preventScroll:true});}}};
    x.addEventListener("click",o.fecha);
    j.addEventListener("cancel",function(ev){ev.preventDefault();o.fecha();});
    j.addEventListener("close",function(){if(janela!==o)return;o.preso=false;o.fecha();});
    janela=o;
    if(j.showModal)j.showModal();else{j.setAttribute("open","");j.classList.add("is-antigo");}
    return o;
  }
  // Seis casas desenhadas por cima de um campo só: colar, apagar e teclado do celular funcionam normal.
  function casas(o,rotulo,muda){
    var l=el("label","bh-senha-campo");l.appendChild(el("span",null,rotulo));
    var w=el("span","bh-senha-casas"),i=el("input"),cs=[];
    i.type="password";i.inputMode="numeric";i.maxLength=6;i.autocomplete="off";i.setAttribute("data-1p-ignore","");i.setAttribute("data-lpignore","true");
    i.setAttribute("aria-label",rotulo+", 6 números");w.appendChild(i);
    for(var n=0;n<6;n++){var s=el("i");s.setAttribute("aria-hidden","true");cs.push(s);w.appendChild(s);}
    function pinta(){var t=i.value.length,foco=document.activeElement===i;cs.forEach(function(s,k){s.className=(k<t?"is-cheia":"")+(foco&&k===Math.min(t,5)?" is-aqui":"");});}
    function fim(){try{i.setSelectionRange(i.value.length,i.value.length);}catch(err){}}
    // Sem maxLength no colar: "12 34 56" também vira 123456.
    i.addEventListener("paste",function(ev){var t=ev.clipboardData&&ev.clipboardData.getData("text");if(!t)return;ev.preventDefault();i.value=t.replace(/\D/g,"").slice(0,6);pinta();muda();});
    i.addEventListener("input",function(){i.value=i.value.replace(/\D/g,"").slice(0,6);pinta();muda();});
    i.addEventListener("focus",function(){fim();pinta();});i.addEventListener("click",fim);i.addEventListener("blur",pinta);
    l.appendChild(w);o.corpo.appendChild(l);pinta();
    return {campo:i,valor:function(){return i.value;},
      limpa:function(){i.value="";pinta();},
      erro:function(on){w.classList.remove("is-erro");if(on){void w.offsetWidth;w.classList.add("is-erro");}}};
  }
  function ajuda(o,antes){
    var p=el("p","bh-senha-ajuda",antes+" "),a=el("a",null,"Abra um ticket");a.href=TICKET;a.target="_blank";a.rel="noopener noreferrer";
    p.appendChild(a);o.form.appendChild(p);
  }
  function janelaSenha(d,valor,cents){
    var o=abreJanela("Senha de saque","Digite seus 6 números para confirmar.");if(!o)return;
    var r=el("div","bh-senha-resumo"),pct=Number(d.withdrawalFeePct)||0;
    r.appendChild(el("b",null,brl(cents)));r.appendChild(el("span",null,"Pix para o CPF "+cpfOculto(d.cpf)+(pct?" · cai "+brl(cents-Math.round(cents*pct/100)):"")));o.corpo.appendChild(r);
    var s=casas(o,"Senha",function(){o.go.disabled=o.preso||s.valor().length<6;if(s.valor()){o.diz("");s.erro(false);}});
    o.go.textContent="Confirmar saque";o.go.disabled=true;ajuda(o,"Esqueceu a senha?");s.campo.focus();
    o.form.addEventListener("submit",function(ev){
      ev.preventDefault();
      if(o.preso||s.valor().length<6)return;
      var senha=s.valor();o.diz("");o.ocupa(true,"Confirmando…");
      api("POST","/api/carteira/saque",{valor:valor,chave:"",senha:senha}).then(function(){
        var auto=!!(d.naHora&&d.naHora.automatico);
        state.saq=novoSaque();state.note=auto?"Saque pedido. Até "+brl(d.naHora.limiteDia)+" por dia cai na hora no seu Pix; acima disso a equipe confere antes."
          :"Saque pedido. A organização paga por Pix em até "+(d.payoutDays||"3 dias úteis")+".";state.noteKind="ok";
        o.preso=false;o.fecha();
        // Saque na hora: dá um tempinho para o Pix sair e atualiza o status.
        if(auto)setTimeout(load,2500);
        load();
      }).catch(function(err){
        s.limpa();o.ocupa(false,"Confirmar saque");o.go.disabled=true;o.diz(err.message==="Failed to fetch"?"Sem internet. Confira se o saque aparece na carteira antes de tentar de novo.":err.message);s.erro(true);s.campo.focus();
        load();
      });
    });
  }

  function janelaCadastro(d){
    var o=abreJanela("Cadastre sua senha de saque","Ela protege o seu dinheiro. Vale no site e no Discord.");if(!o)return;
    var k=null;
    if(!d.cpf){
      var l=el("label","bh-senha-campo");l.appendChild(el("span",null,"Seu CPF (chave Pix)"));
      k=el("input","bh-senha-cpf");k.type="text";k.inputMode="numeric";k.placeholder="000.000.000-00";k.autocomplete="off";k.maxLength=14;
      k.addEventListener("input",function(){k.value=cpfFmt(k.value);k.classList.remove("is-erro");o.diz("");if(cpfOk(k.value))s1.campo.focus();});
      // Escondido por padrão, para não vazar em live (dono, 29 Dez 2026): o olhinho mostra.
      var ver=false,cx=el("span","bh-wallet-cpfin");cx.appendChild(k);
      var oculta=function(){k.classList.toggle("is-oculto",!ver);if(!(window.CSS&&CSS.supports&&CSS.supports("-webkit-text-security","disc")))k.type=ver?"text":"password";var b=olho(ver,function(){ver=!ver;oculta();k.focus({preventScroll:true});});if(cx.children[1])cx.replaceChild(b,cx.children[1]);else cx.appendChild(b);};
      oculta();l.appendChild(cx);l.appendChild(el("small",null,"O saque só vai para esse CPF. Depois não dá para trocar."));o.corpo.appendChild(l);
    }
    var s1=casas(o,"Crie a senha",function(){o.diz("");s1.erro(false);if(s1.valor().length===6&&!s2.valor())s2.campo.focus();});
    var s2=casas(o,"Repita a senha",function(){o.diz("");s2.erro(false);});
    s2.campo.addEventListener("keydown",function(ev){if(ev.key==="Backspace"&&!s2.valor())s1.campo.focus();});
    o.go.textContent="Cadastrar senha";ajuda(o,"Precisa de ajuda?");(k||s1.campo).focus();
    function erra(t,alvo){o.diz(t);if(alvo===k){k.classList.add("is-erro");k.focus();}else{alvo.erro(true);alvo.campo.focus();}}
    o.form.addEventListener("submit",function(ev){
      ev.preventDefault();
      if(o.preso)return;
      if(k&&!cpfOk(k.value))return erra("Confira o seu CPF.",k);
      if(s1.valor().length<6)return erra("A senha precisa ter 6 números.",s1);
      if(s2.valor()!==s1.valor()){s2.limpa();return erra("As duas senhas não são iguais.",s2);}
      o.diz("");o.ocupa(true,"Cadastrando…");
      api("POST","/api/carteira/senha",{chave:k?k.value:"",senha:s1.valor(),repetir:s2.valor()}).then(function(r){
        o.ocupa(false,r.liberaEm?"Entendi":"Sacar agora");o.el.classList.add("is-ok");o.titulo.textContent="Senha cadastrada";
        o.texto.textContent=r.liberaEm?"Seu saque libera em "+new Date(r.liberaEm).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).replace(",", " às")+".":"Você já pode sacar.";
        o.corpo.textContent="";o.corpo.appendChild(el("p","bh-senha-fim","A equipe nunca pede a sua senha. Não conte para ninguém."));
        o.pronto=true;o.go.focus();state.note="";load();
      }).catch(function(err){
        o.ocupa(false,"Cadastrar senha");var t=err.message==="Failed to fetch"?"Sem internet. Tente de novo.":err.message;
        if(k&&/CPF/.test(t))return erra(t,k);
        s1.limpa();s2.limpa();erra(t,s1);
      });
    });
    o.go.addEventListener("click",function(ev){if(o.pronto){ev.preventDefault();o.fecha();}});
  }

  function place(){
    // Aberta pelo botão de carteira do launcher: no meio da tela (dono, 2 Jan 2027).
    if(box&&centro){box.style.top=Math.max(12,Math.round((window.innerHeight-box.offsetHeight)/2))+"px";box.style.right=Math.max(12,Math.round((window.innerWidth-box.offsetWidth)/2))+"px";return;}
    if(!box||!anchor)return;
    if(window.matchMedia("(max-width:760px)").matches){box.style.removeProperty("top");box.style.removeProperty("right");return;}
    var r=anchor.getBoundingClientRect();
    topo=Math.round(r.bottom+10);
    box.style.right=Math.max(12,Math.min(window.innerWidth-box.offsetWidth-12,Math.round(window.innerWidth-r.right-120)))+"px";
    cabe();
  }
  /** Aberta por um botão no meio da página: sobe o que precisar para a janela inteira caber na tela. */
  function cabe(){
    if(!box||box.hidden||centro||window.matchMedia("(max-width:760px)").matches)return;
    box.style.top=Math.max(12,Math.min(topo,window.innerHeight-box.offsetHeight-12))+"px";
  }
  function open(from){
    if(!procura().length&&!centro)return;
    anchor=from&&from.offsetParent?from:pills.filter(function(p){return p.offsetParent;})[0]||pills[0];
    if(!box){
      box=el("div","bh-wallet");box.id="bh-wallet";box.setAttribute("role","dialog");box.setAttribute("aria-label","Carteira");
      document.body.appendChild(box);
    }
    // Botão "Sacar" da Partida Valendo (dono, 27 Dez 2026): abre direto na aba certa.
    var tab=from&&from.getAttribute("data-wallet-tab");
    if(tab==="saq"||tab==="dep"){state.tab=tab;state.note="";state.confirm=null;state.abrirCadastro=tab==="saq";}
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
  document.addEventListener("click",function(e){var p=e.target.closest?e.target.closest("[data-wallet-open]"):null;if(!p)return;e.preventDefault();
    if(e.target.closest("[data-wallet-olho]")){mostra(!state.show,true);return;}   // o olho do topo só mostra ou esconde
    if(box&&!box.hidden)close();else{centro=false;open(p);}});
  window.bhCarteira=function(){if(box&&!box.hidden){close();return true;}centro=true;open(null);return true;};
  document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!janela)close();});
  function dentro(t){return !!box&&(box.contains(t)||pills.some(function(p){return p.contains(t);}));}
  // Selecionar o texto do campo e soltar o mouse fora também virava um "clique fora": vale onde o toque começou.
  document.addEventListener("pointerdown",function(e){fora=!dentro(e.target);},true);
  document.addEventListener("click",function(e){
    if(!box||box.hidden||janela||!e.target.isConnected)return; // botão redesenhado dentro da janela
    if(!fora||dentro(e.target))return;
    if(digitando()){box.classList.remove("is-firme");void box.offsetWidth;box.classList.add("is-firme");return;}
    close();
  });
  window.addEventListener("resize",place);
  if(state.show){paintPills();load();}   // deixou visível: já entra visível em qualquer página

  // Volta do Mercado Pago: /?carteira=deposito (pago ou pendente) ou /?carteira=falha.
  var q=new URLSearchParams(location.search).get("carteira");
  // ?carteira=abrir (botão "Adicionar saldo" do Criar campeonato, 19 Dez 2026): só abre a janela.
  if(q==="abrir"||q==="sacar"){
    if(q==="sacar"){state.tab="saq";state.abrirCadastro=true;}   // "Cadastrar" da página Afiliados
    if(history.replaceState){var u0=new URL(location.href);u0.searchParams.delete("carteira");history.replaceState(null,"",u0.pathname+u0.search+u0.hash);}
    open(null);
  }else if(q){
    state.note=q==="falha"?"O pagamento não foi concluído. Nenhum valor entrou na carteira.":"Recebemos o seu Pix. O saldo aparece aqui assim que o pagamento for confirmado.";
    state.noteKind=q==="falha"?"err":"ok";
    if(history.replaceState){var u=new URL(location.href);u.searchParams.delete("carteira");history.replaceState(null,"",u.pathname+u.search+u.hash);}
    open(null);
  }
})();
