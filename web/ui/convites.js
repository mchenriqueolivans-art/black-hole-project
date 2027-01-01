/*
 * Popup de convite de sala (dono, 2026-12-01): aparece em qualquer página para quem
 * está logado. 15 segundos para responder, botão Bloquear com confirmação.
 * Consulta /api/convites a cada 3 s só com a aba visível (14 Dez: o próximo pedido só sai 3 s depois
 * da resposta do anterior — um por vez, nada de pedidos empilhados em rede lenta).
 */
(function(){
  "use strict";
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  if(!csrfMeta||!window.fetch)return;
  var csrf=csrfMeta.getAttribute("content");
  function api(method,url,body,limiteMs){
    var opt={method:method,headers:{"X-CSRF-Token":csrf,"Accept":"application/json"},credentials:"same-origin"};
    if(method!=="GET"){opt.headers["Content-Type"]="application/json";opt.body=JSON.stringify(body||{});}
    var ctl=null,t=null;
    if(limiteMs&&window.AbortController){ctl=new AbortController();opt.signal=ctl.signal;t=setTimeout(function(){ctl.abort();},limiteMs);}
    var p=fetch(url,opt).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.message||"Falha");return j;});});
    if(!limiteMs)return p;
    // tempo-limite (só na consulta): um pedido pendurado não pode travar a fila de consultas
    var corte=new Promise(function(_,rej){setTimeout(function(){rej(new Error("tempo"));},limiteMs+500);});
    return Promise.race([p,corte]).then(function(j){clearTimeout(t);return j;},function(e){clearTimeout(t);throw e;});
  }
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function money(c){return (Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});}
  var MODE={equal:"Igual",captain:"Tudo pro capitão",advanced:"Avançada"};
  var shown=null,timer=null,handled={};
  // Convite de sala e de squad da Partida Valendo têm ids de tabelas diferentes: a chave leva o tipo.
  function key(inv){return (inv.kind||"sala")+":"+inv.id;}

  function close(){if(shown){shown.root.remove();shown=null;}if(timer){clearInterval(timer);timer=null;}}
  function toast(text){
    var t=el("div","bh-inv-toast",text);document.body.appendChild(t);
    setTimeout(function(){t.classList.add("is-out");},2600);setTimeout(function(){t.remove();},3200);
  }
  function render(inv){
    close();
    var root=el("div","bh-inv");root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-label","Convite de squad");
    var card=el("div","bh-inv-card");
    var top=el("div","bh-inv-top");
    var blockBtn=el("button","bh-inv-block","⛔ Bloquear");blockBtn.type="button";
    var face=el("span","bh-inv-face");
    if(inv.from.avatar){var img=el("img");img.src=inv.from.avatar;img.alt="";img.referrerPolicy="no-referrer";face.appendChild(img);}else face.textContent=(inv.from.name||"?").charAt(0);
    top.appendChild(blockBtn);top.appendChild(face);
    var body=el("div","bh-inv-body");
    var pv=inv.kind==="valendo";
    body.appendChild(el("span","bh-inv-kicker",pv?"Partida Valendo":"Convite de squad"));
    body.appendChild(el("strong","bh-inv-title",pv?inv.titulo:(inv.from.name||"Alguém")+" quer você no time"));
    if(pv)body.appendChild(el("span","bh-inv-sub",inv.sub));
    else{
      var date=new Date(inv.tournament.starts_at);
      body.appendChild(el("span","bh-inv-sub",inv.team+" · "+inv.tournament.title+(isNaN(date)?"":" · "+date.toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"2-digit"})+" "+date.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}))));
    }
    var mid=el("div","bh-inv-mid");
    var ring=el("span","bh-inv-ring");var ringIn=el("span","bh-inv-ring-in");var secs=el("b",null,"15");ringIn.appendChild(secs);ringIn.appendChild(el("small",null,"segundos"));ring.appendChild(ringIn);
    var facts=el("dl","bh-inv-facts");
    function fact(k,v,cls){var d=el("div");d.appendChild(el("dt",null,k));d.appendChild(el("dd",cls||null,v));facts.appendChild(d);}
    if(pv)(inv.facts||[]).forEach(function(f){fact(f[0],f[1],f[2]);});
    else{
      fact("Você paga",inv.you_pay?money(inv.you_pay):"Grátis");
      if(inv.prize)fact("Se ganharem",inv.your_prize!=null?money(inv.your_prize):money(inv.prize),"is-ok");
      fact("Divisão",MODE[inv.prize_mode]||"Igual");
      fact("Squad",inv.filled+" de "+inv.titulares);
    }
    mid.appendChild(ring);mid.appendChild(facts);body.appendChild(mid);
    var row=el("div","bh-inv-actions");
    var no=el("button","bh-btn","Recusar");no.type="button";no.setAttribute("data-variant","ghost");
    var yes=el("button","bh-btn bh-inv-yes","ACEITAR");yes.type="button";
    row.appendChild(no);row.appendChild(yes);body.appendChild(row);
    var bar=el("div","bh-inv-bar");var fill=el("i");bar.appendChild(fill);body.appendChild(bar);
    card.appendChild(top);card.appendChild(body);root.appendChild(card);document.body.appendChild(root);
    shown={id:key(inv),root:root};
    var end=Date.now()+inv.expires_in;
    function tick(){
      var left=Math.max(0,end-Date.now());var pct=left/15000;
      secs.textContent=String(Math.ceil(left/1000));
      ring.style.setProperty("--p",(pct*100).toFixed(1)+"%");
      fill.style.width=(pct*100).toFixed(1)+"%";
      if(left<=0){handled[key(inv)]=1;close();toast("O tempo do convite acabou.");}
    }
    tick();timer=setInterval(tick,200);
    function answer(action){
      handled[key(inv)]=1;yes.disabled=no.disabled=true;
      api("POST",(pv?"/api/convites-valendo/":"/api/convites/")+inv.id,{acao:action}).then(function(r){
        close();
        if(action==="accept"&&r.url){if(window.BHTela)window.BHTela(r.url);else location.href=r.url;}
        else if(action==="accept"&&r.room_id)location.href="/sala/"+r.room_id;
        else if(action==="block")toast("Jogador bloqueado.");
      }).catch(function(e){close();toast(e.message);});
    }
    yes.addEventListener("click",function(){answer("accept");});
    no.addEventListener("click",function(){answer("decline");});
    blockBtn.addEventListener("click",function(){
      // Confirmação do bloqueio (o tempo continua correndo).
      body.hidden=true;
      var confirm=el("div","bh-inv-confirm");
      confirm.appendChild(el("strong",null,"Bloquear "+(inv.from.name||"este jogador")+"?"));
      confirm.appendChild(el("p",null,"Ele não vai mais conseguir te chamar para salas nem te adicionar. Ele não fica sabendo do bloqueio. Dá para desbloquear em Meu perfil."));
      var r2=el("div","bh-inv-actions");
      var cancel=el("button","bh-btn","Cancelar");cancel.type="button";cancel.setAttribute("data-variant","ghost");
      var ok=el("button","bh-btn bh-inv-danger","Bloquear");ok.type="button";
      r2.appendChild(cancel);r2.appendChild(ok);confirm.appendChild(r2);card.appendChild(confirm);
      cancel.addEventListener("click",function(){confirm.remove();body.hidden=false;});
      ok.addEventListener("click",function(){answer("block");});
    });
  }
  var emVoo=false,espera=null;
  function agenda(){if(espera)clearTimeout(espera);espera=setTimeout(poll,3000);}
  function poll(){
    if(espera){clearTimeout(espera);espera=null;}
    if(emVoo)return;                       // já tem um pedido em andamento: ele reagenda quando voltar
    if(document.hidden)return;             // aba escondida: para; volta no visibilitychange
    emVoo=true;
    api("GET","/api/convites",null,10000).then(function(r){
      var next=(r.invites||[]).filter(function(i){return !handled[key(i)]&&i.expires_in>800;})[0];
      // Quem chamou cancelou, ou o squad completou (30 Dez 2026): o popup sai da tela antes do tempo.
      if(shown&&!handled[shown.id]&&!(r.invites||[]).some(function(i){return key(i)===shown.id;})){handled[shown.id]=1;close();toast("Esse convite foi cancelado.");}
      if(next&&!shown)render(next);
    }).catch(function(){}).then(function(){emVoo=false;if(!document.hidden)agenda();});
  }
  poll();
  document.addEventListener("visibilitychange",poll);
})();
