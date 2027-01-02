/*
 * Sala do time (dono, 2026-12-01). Monta a tela a partir de /api/salas/:id e atualiza
 * sozinha a cada 2 s. Painel de convite (Amigos / Guilda do jogo) com caixinhas para
 * chamar vários de uma vez e a seta para fechar/abrir; janelas de prêmio, pagamento
 * (simulado no teste local) e valores. Tudo com textContent: nada do servidor vira HTML.
 */
(function(){
  "use strict";
  // Confirmação no meio da tela (ui/interactions.js); sem ela, cai no confirm() do navegador.
  function ask(text,opts){return window.BHUI&&window.BHUI.confirm?window.BHUI.confirm(text,opts):Promise.resolve(window.confirm(text));}
  var root=document.querySelector(".bh-sala[data-room]");
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  if(!root||!csrfMeta)return;
  var roomId=root.getAttribute("data-room"),game=root.getAttribute("data-game"),csrf=csrfMeta.getAttribute("content");
  var COLORS=["#7c3aed","#0ea5e9","#f59e0b","#ec4899","#22c55e","#06b6d4","#f43f5e","#a3e635","#facc15","#38bdf8","#c084fc"];
  var MODE={equal:"Igual para todos",captain:"Tudo para o capitão",advanced:"Divisão avançada"};
  var $=function(s){return root.querySelector(s);};
  var ui={banner:$("[data-sala-banner]"),lobby:$("[data-sala-lobby]"),slots:$("[data-sala-slots]"),boxes:$("[data-sala-boxes]"),cta:$("[data-sala-cta]"),foot:$("[data-sala-foot]"),side:$("[data-sala-side]"),modal:$("[data-sala-modal]"),name:$("[data-sala-name]")};
  var sideDraw=null,sideTab=null,chat={list:null,input:null,badge:null,draft:"",shown:-1,seen:-1},data=null,list={tab:"friends",people:[],guild:null,filter:"",picked:{},adding:false},sideClosed=false;
  // Modelo "Equilibrado" (dono, 2026-12-03): o painel de chamar fica sempre aberto à direita.
  var fixedSide=root.classList.contains("is-sd");
  if(!fixedSide)try{sideClosed=localStorage.getItem("bh-sala-side")==="fechado";}catch(_){}
  // Sala de espera do launcher: sem lista na lateral; o painel de convite/chat abre como gaveta quando chamado.
  if(root.classList.contains("is-lobby"))sideClosed=true;
  // Sala do time no jeito do lobby (dono, 21 Dez 2026): cartões com você no meio, Prêmio · botão · Inscrição embaixo;
  // o "+" abre a janela de chamar amigos na frente e o chat do time abre numa gaveta pelo botão do canto esquerdo.
  var TL=root.classList.contains("is-tl");
  if(TL)sideClosed=true;
  ui.pbox=$("[data-sala-pbox]");ui.ibox=$("[data-sala-ibox]");
  var tlChat=$("[data-tl-chat]"),tlUnread=$("[data-tl-unread]"),inv=null,feedDraw=null;

  function api(method,url,body){
    var opt={method:method,credentials:"same-origin",headers:{"Accept":"application/json","X-CSRF-Token":csrf}};
    if(method!=="GET"){opt.headers["Content-Type"]="application/json";opt.body=JSON.stringify(body||{});}
    return fetch(url,opt).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.message||"Não foi possível concluir.");return j;});});
  }
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function btn(label,cls,variant){var b=el("button","bh-btn"+(cls?" "+cls:""),label);b.type="button";if(variant)b.setAttribute("data-variant",variant);return b;}
  function money(c){return (Number(c||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});}
  function face(p,cls){
    var s=el("span",cls||"bh-sala-face");
    if(p&&p.avatar){var i=el("img");i.src=p.avatar;i.alt="";i.referrerPolicy="no-referrer";s.appendChild(i);}else s.textContent=((p&&p.name)||"?").charAt(0).toUpperCase();
    return s;
  }
  function tag(text,kind){var t=el("span","bh-sala-pill",text);t.setAttribute("data-kind",kind);return t;}
  function toast(text,bad){var t=el("div","bh-inv-toast"+(bad?" is-bad":""),text);document.body.appendChild(t);setTimeout(function(){t.classList.add("is-out");},2600);setTimeout(function(){t.remove();},3200);}
  function fail(e){toast(e.message||"Não foi possível concluir.",true);}

  // ---- dados ----
  function load(){
    return api("GET","/api/salas/"+roomId).then(function(v){data=v;render();}).catch(function(e){
      if(/não encontrada/i.test(e.message)){ui.banner.textContent="";ui.banner.appendChild(el("p","bh-sala-note","Você não faz mais parte desta sala."));stop();}
    });
  }
  function loadList(){
    if(!data||!data.me.captain||data.room.status!=="open")return Promise.resolve();
    return api("GET","/api/salas/"+roomId+"/lista?aba="+(list.tab==="guild"?"guilda":"amigos")).then(function(r){
      list.people=r.people||[];list.guild=r.guild||null;
      Object.keys(list.picked).forEach(function(id){if(!list.people.some(function(p){return p.id===id&&p.state==="free";}))delete list.picked[id];});
      // Só redesenha as linhas: a busca e o foco continuam onde a pessoa estava.
      if(inv)inv.draw();else if(TL)return;else if(sideDraw)sideDraw();else if(sideTab!=="chat")renderSide();
    }).catch(function(){});
  }
  var timers=[];
  function stop(){timers.forEach(clearInterval);timers=[];}
  function start(){
    load().then(loadList);
    timers.push(setInterval(function(){if(!document.hidden)load();},2000));
    timers.push(setInterval(function(){if(!document.hidden&&!list.adding)loadList();},4000));
  }

  // ---- tela ----
  function render(){
    if(ui.name)ui.name.textContent=data.room.name;
    var t=data.tournament,n=t.titulares;
    // Dono (2026-12-03): depois de confirmar/começar, a sala fica igual (o painel de convite não some
    // e as vagas não esticam); só os convites ficam travados.
    // Chat do time (dono, 2026-12-10): o painel da direita aparece para todo o time; "Chamar jogadores" só para o capitão.
    var showSide=data.me.captain||data.me.member;
    if(TL){if(sideTab!=="feed")sideTab="chat";if(tlChat)tlChat.hidden=!showSide;}
    else if(!data.me.captain)sideTab="chat";
    else if(!sideTab)sideTab=data.room.status==="open"?"invite":"chat";
    root.classList.toggle("has-side",showSide&&!sideClosed);
    root.classList.toggle("has-rail",showSide&&sideClosed);
    ui.side.hidden=!showSide;
    renderPrizeButton();
    renderBanner();renderLobby();renderSlots();renderBoxes();renderCta();renderFoot();
    if(showSide&&!ui.side.firstChild)renderSide();
    renderChat();
    if(TL&&feedDraw)feedDraw();
  }
  /*
   * Sala do jogo (Frente 4 do Hidra, dono, 2026-12-02). O servidor só manda a senha depois do início e, com
   * "Exigir Hidra AC", só se o Hidra desta conta estiver ligado agora; aqui ela fica escondida (streamer em live)
   * até a pessoa tocar em Mostrar. Atualiza sozinha: abriu o Hidra, em 2 s a senha aparece.
   */
  var lobbyShown=false;
  function lobbyHint(t){
    var base=t.format==="mata-mata"?"Veja seus adversários na chave.":"Todos os squads jogam na mesma sala.";
    return data.lobby?base+" A senha da sala fica logo abaixo.":base;
  }
  function svgIcon(d){
    var NS="http://www.w3.org/2000/svg",svg=document.createElementNS(NS,"svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
    var p=document.createElementNS(NS,"path");p.setAttribute("d",d);svg.appendChild(p);return svg;
  }
  var ICON_KEY="M7 14a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm5.6-4H22v4h-2v3h-3v-3h-4.4a5 5 0 1 1 0-4Z";
  var ICON_LOCK="M7 10V7a5 5 0 0 1 10 0v3h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h1Zm2 0h6V7a3 3 0 0 0-6 0v3Z";
  var ICON_CLOCK="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm1 5h-2v6l5 3 1-1.7-4-2.3V7Z";
  // Nome próprio: um segundo "btn" sobrescrevia o de cima e o botão principal perdia a classe bh-sala-go.
  function lobbyBtn(label,variant){
    var b=el("button","bh-btn",label);b.type="button";b.setAttribute("data-size","sm");
    if(variant)b.setAttribute("data-variant",variant);return b;
  }
  /* Cartão "Sala do jogo": estado (Aguardando · Travada · Liberada), mensagem principal e ações. */
  // Partida começou: janela no meio da tela com a senha (dono, 2026-12-03, layout 6). "Fechar" mostra o time;
  // o botão "Sala do jogo" no topo abre de novo. Quando a senha chega, a janela abre sozinha.
  var overHide=root.querySelector("[data-sala-over-hide]"),overOpen=root.querySelector("[data-sala-over-open]"),overClosed=false,hadPass=null;
  // Inscrição confirmada antes do início (dono, 2026-12-10): o aviso abre no meio da tela, por cima da sala.
  // Fechou, fica fechado nesta aba; o botão do topo ("Começa em …") abre de novo.
  var popKey="bh-sala-pop-"+roomId,popClosed=false,lastPhase=null,forcedOpen=false;
  try{popClosed=sessionStorage.getItem(popKey)==="1";}catch(_){}
  function setOver(closed){
    if(root.classList.contains("is-pop")){popClosed=closed;try{sessionStorage.setItem(popKey,closed?"1":"0");}catch(_){}}
    else overClosed=closed;
    root.classList.toggle("is-over-closed",closed);
  }
  if(overHide)overHide.addEventListener("click",function(){setOver(true);});
  if(overOpen)overOpen.addEventListener("click",function(){setOver(false);});
  document.addEventListener("keydown",function(e){if(e.key==="Escape"&&(root.classList.contains("is-live")||root.classList.contains("is-pop"))&&!root.classList.contains("is-over-closed")&&ui.modal.hidden)setOver(true);});
  function countdown(t){
    var left=new Date(t.starts_at).getTime()-Date.now();if(!(left>0))return "";
    var d=Math.floor(left/864e5),h=Math.floor(left%864e5/36e5),m=Math.floor(left%36e5/6e4);
    return (d?d+"d ":"")+String(h).padStart(2,"0")+":"+String(m).padStart(2,"0");
  }
  function renderLobby(){
    var box=ui.lobby;if(!box)return;
    var L=data.lobby;
    // A sala do jogo só aparece depois que a partida começa, por cima das vagas (dono, 2026-12-03).
    var live=Boolean(L&&L.started)||Boolean(data.tournament.status&&data.tournament.status!=="open"&&data.room.status==="confirmed");
    var pop=!live&&(data.room.status==="confirmed"||data.no_show);
    // A janela de presença abriu e falta você: o aviso volta a abrir (uma vez), mesmo se você tinha fechado.
    var ph=data.checkin?data.checkin.phase:"";
    if(ph!==lastPhase){if(lastPhase!==null&&ph==="open")popClosed=false;lastPhase=ph;}
    if(needMe()&&!forcedOpen){forcedOpen=true;popClosed=false;}
    root.classList.toggle("is-live",live);
    root.classList.toggle("is-pop",pop);
    if(overHide)overHide.hidden=!(live||pop);
    if(overOpen){
      overOpen.hidden=!(live||pop);
      var cd=pop?countdown(data.tournament):"";
      overOpen.textContent=live?"🎮 Sala do jogo":data.no_show?"✕ Fora da chave":needMe()?"✋ Confirmar presença":cd?"⏱ Começa em "+cd:"✓ Inscrição confirmada";
    }
    var hasPass=Boolean(L&&L.password);
    if(hadPass===false&&hasPass)overClosed=false;
    hadPass=hasPass;
    root.classList.toggle("is-over-closed",live?overClosed:pop&&popClosed);
    box.textContent="";box.hidden=!L||!L.started;
    if(!L||!L.started)return;
    var state="wait",icon=ICON_CLOCK,pill="Aguardando",title,sub="",pass=null,actions=[];
    if(!L.started){
      title="A senha aparece aqui quando o campeonato começar.";
      sub=L.required?"Este campeonato exige o Hidra AC: deixe ele aberto no seu PC antes da partida.":"Fique de olho nesta página no horário da partida.";
    }else if(!L.has_password){
      title="A organização ainda vai colocar a senha da sala.";
      sub="Ela aparece aqui sozinha, sem precisar recarregar.";
    }else if(L.gate&&!L.gate.ok){
      state="locked";icon=ICON_LOCK;pill="Travada";
      title=L.gate.text||"Abra o Hidra AC no seu PC.";
      sub="Este campeonato exige o Hidra AC ligado. Assim que ele estiver pronto, a senha libera sozinha.";
      // Sem PC: o código para conectar está no card do jogador. App velho ou não oficial: baixar de novo em /hidra.
      var go={desatualizado:"Atualizar pelo launcher","nao-oficial":"Baixar pelo launcher"}[L.gate.reason];
      if(L.gate.reason==="sem-pc")sub="Use o botão \"Copiar código\" no seu card logo abaixo e cole no app. A senha libera sozinha.";
      if(go){var a=el("a","bh-btn",go);a.href="/launcher";a.setAttribute("data-size","sm");actions.push(a);}
    }else if(L.password){
      state="ok";icon=ICON_KEY;pill=L.required?"Liberada · Hidra ligado":"Liberada";
      pass=lobbyShown?L.password:"••••••••";
      sub="Não mostre a senha na live. Boa partida!";
      var show=lobbyBtn(lobbyShown?"Esconder":"Mostrar","ghost");
      show.addEventListener("click",function(){lobbyShown=!lobbyShown;renderLobby();});
      var copy=lobbyBtn("Copiar senha");
      copy.addEventListener("click",function(){
        var fail=function(){toast("Não deu para copiar. Toque em Mostrar.",true);};
        if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(L.password).then(function(){toast("Senha copiada.");},fail);
        else fail();
      });
      actions.push(show,copy);
    }else return;
    box.setAttribute("data-state",state);
    var ico=el("span","bh-sala-game-ico");ico.appendChild(svgIcon(icon));box.appendChild(ico);
    var body=el("div","bh-sala-game-body");
    var head=el("div","bh-sala-game-head");
    head.appendChild(el("span","bh-sala-game-kicker","Sala do jogo"));
    head.appendChild(el("span","bh-sala-game-pill",pill));
    body.appendChild(head);
    if(pass!==null){var p=el("b","bh-sala-game-pass",pass);if(!lobbyShown)p.setAttribute("aria-label","Senha escondida");body.appendChild(p);}
    else body.appendChild(el("b","bh-sala-game-title",title));
    if(sub)body.appendChild(el("small","bh-sala-game-sub",sub));
    box.appendChild(body);
    if(actions.length){var row=el("div","bh-sala-game-actions");actions.forEach(function(x){row.appendChild(x);});box.appendChild(row);}
  }
  function renderBanner(){
    var b=ui.banner;b.textContent="";b.className="bh-sala-banner";
    var t=data.tournament,n=t.titulares,pend=data.pending.length;
    if(data.no_show){
      b.classList.add("is-bad");
      b.appendChild(el("span","bh-sala-banner-ico","✕"));
      var nt=el("span","bh-sala-banner-txt");
      nt.appendChild(el("b",null,"O "+data.room.name+" não confirmou presença a tempo"));
      nt.appendChild(el("small",null,"Todos os titulares precisavam confirmar até 5 minutos antes do horário. O time saiu da chave"+(t.fee_cents?" e a inscrição voltou para cada jogador.":".")));
      b.appendChild(nt);
      return;
    }
    if(data.room.status==="confirmed"){
      b.classList.add("is-ok");
      b.appendChild(el("span","bh-sala-banner-ico","✓"));
      var txt=el("span","bh-sala-banner-txt");
      txt.appendChild(el("b",null,(t.fee_cents?"Todos pagaram! ":"Inscrição confirmada! ")+"O "+data.room.name+" está na chave."));
      txt.appendChild(el("small",null,lobbyHint(t)));
      b.appendChild(txt);
      var start=new Date(t.starts_at).getTime(),left=start-Date.now();
      // Iniciado pelo ADM: sem contagem (o campeonato já começou).
      if(t.status&&t.status!=="open"){var lv=el("span","bh-sala-count");lv.appendChild(el("small",null,"Campeonato"));lv.appendChild(el("b",null,"Em andamento"));b.appendChild(lv);}
      else if(left>0){var cd=el("span","bh-sala-count");cd.appendChild(el("small",null,"Começa em"));var d=Math.floor(left/864e5),h=Math.floor(left%864e5/36e5),m=Math.floor(left%36e5/6e4);cd.appendChild(el("b",null,(d?d+"d ":"")+String(h).padStart(2,"0")+":"+String(m).padStart(2,"0")));b.appendChild(cd);}
      if(data.checkin)b.appendChild(checkinBox(data.checkin,t));
      return;
    }
    if(data.filled<n){
      b.classList.add("is-progress");
      var bar=el("span","bh-sala-progress");var fill=el("i");fill.style.width=(data.filled/n*100)+"%";bar.appendChild(fill);
      b.appendChild(bar);b.appendChild(el("b",null,data.filled+"/"+n+(n===1?" titular":" titulares")));
      b.appendChild(el("span","bh-sala-muted",data.room.status==="locked"?"· o campeonato começou: o time está travado":pend?"· "+pend+(pend===1?" convite esperando resposta":" convites esperando resposta")+" · quem aceitar primeiro entra":data.me.captain?"· clique numa vaga livre para chamar o seu squad":"· copie o código e mande para o seu squad"));
      return;
    }
    if(!data.room.prize_mode){b.classList.add("is-progress");b.appendChild(el("b",null,"Squad completo!"));b.appendChild(el("span","bh-sala-muted",data.me.captain?"· agora escolha como dividir o prêmio":"· esperando o capitão escolher a divisão do prêmio"));return;}
    if(t.fee_cents>0){
      b.classList.add("is-progress");
      var bar2=el("span","bh-sala-progress is-pay");var f2=el("i");f2.style.width=(data.paid_cents/t.fee_cents*100)+"%";bar2.appendChild(f2);
      b.appendChild(bar2);b.appendChild(el("b",null,money(data.paid_cents)+" de "+money(t.fee_cents)));
      b.appendChild(el("span","bh-sala-muted",data.simulated?"· pagamento de TESTE: nenhum dinheiro é cobrado":"· quando todos pagarem, o time entra na chave"));
    }
  }
  // Confirmar presença (dono, 2026-12-10): abre 30 min antes, fecha 5 min antes; todos os titulares confirmam.
  function hhmm(iso){return new Date(iso).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});}
  function needMe(){var c=data&&data.checkin;return Boolean(c&&c.phase==="open"&&data.me.member&&!data.me.reserve&&c.players.some(function(p){return p.id===data.me.id&&!p.ok;}));}
  function checkinBox(c,t){
    var box=el("div","bh-sala-ck");box.setAttribute("data-phase",c.phase);
    if(c.phase==="soon"){
      box.appendChild(el("b",null,"⚠ Confirme a presença do time"));
      box.appendChild(el("span",null,"Todos os titulares precisam confirmar entre "+hhmm(c.opens_at)+" e "+hhmm(c.closes_at)+". Quem não confirmar até "+hhmm(c.closes_at)+" não poderá participar"+(t.fee_cents?" e a inscrição volta para a carteira.":".")));
      return box;
    }
    if(c.phase==="done"){box.appendChild(el("b",null,"✓ Presença confirmada"));box.appendChild(el("span",null,"Todos os titulares confirmaram. É só esperar o horário."));return box;}
    var head=el("div","bh-sala-ck-head");head.appendChild(el("b",null,c.phase==="open"?"Confirme a presença agora":"A confirmação fechou"));
    if(c.phase==="open"){var left=Math.max(0,c.close_ms),mm=Math.floor(left/6e4),ss=Math.floor(left%6e4/1e3);head.appendChild(el("span","bh-sala-ck-time","Fecha em "+mm+":"+String(ss).padStart(2,"0")));}
    box.appendChild(head);
    var ul=el("ul","bh-sala-ck-list");
    c.players.forEach(function(p){var li=el("li",p.ok?"is-ok":null);li.appendChild(el("i",null,p.ok?"✓":"…"));li.appendChild(el("span",null,p.id===data.me.id?"Você":p.name));ul.appendChild(li);});
    box.appendChild(ul);
    if(needMe()){
      var go=btn("Confirmar minha presença","bh-sala-ck-go");
      go.addEventListener("click",function(){go.disabled=true;api("POST","/api/salas/"+roomId+"/presenca").then(function(){toast("Presença confirmada!");return load();}).catch(function(e){go.disabled=false;fail(e);});});
      box.appendChild(go);
    }else if(c.phase==="open"){
      var miss=c.players.filter(function(p){return !p.ok;}).length;
      box.appendChild(el("span",null,"Esperando "+miss+(miss===1?" titular confirmar.":" titulares confirmarem.")+" Até "+hhmm(c.closes_at)+", senão o time sai da chave."));
    }
    return box;
  }
  var slotsKey="";
  function renderSlots(){
    if(TL)return renderTlSlots();
    var box=ui.slots;
    // Otimização (dono, 18 Dez 2026): a sala recarrega a cada 2 s; as vagas só são refeitas quando mudam
    // (sem refazer as fotos e sem piscar).
    var key=JSON.stringify([data.slots,data.pending,data.room.status,data.room.prize_mode,data.me.id,data.me.captain,data.me.hidra,data.me.hidra_ready,data.checkin&&data.checkin.phase,data.tournament.fee_cents]);
    if(key===slotsKey&&box.firstChild)return;
    slotsKey=key;box.textContent="";
    var waiting=data.pending.slice();
    data.slots.forEach(function(s,i){
      var m=s.member;
      var card=el("div","bh-sala-slot");card.style.setProperty("--c",COLORS[i%COLORS.length]);
      if(!m){
        var w=!s.reserve&&waiting.length?waiting.shift():null;
        card.classList.add(w?"is-waiting":"is-empty");
        // Sala de espera (dono, 18 Dez 2026): a próxima vaga de titular fica em destaque; a reserva é opcional.
        if(!w&&!s.reserve&&!box.querySelector(".is-next"))card.classList.add("is-next");
        if(!w&&s.reserve)card.appendChild(el("span","bh-sala-opt","Opcional"));
        var ring=el("span","bh-sala-ring",w?"⏳":"+");card.appendChild(ring);
        card.appendChild(el("b","bh-sala-slot-name",w?"Aguardando":s.label));
        // Vaga livre com a sala montando o time: o quadrado inteiro convida (dono, 2026-12-03).
        // Capitão abre a lista de amigos; os outros copiam o código da sala para mandar a um amigo.
        var canInvite=!w&&data.room.status==="open";
        card.appendChild(el("span","bh-sala-muted",w?w.to.name:canInvite?(data.me.captain?"Convidar amigo":"Copiar código p/ amigo"):"vaga livre"));
        if(canInvite){
          card.classList.add("is-invite");card.tabIndex=0;card.setAttribute("role","button");
          card.setAttribute("aria-label",(data.me.captain?"Convidar um amigo para ":"Copiar o código da sala para ")+s.label);
          var go=function(){if(data.me.captain)openSide();else{var c=root.querySelector("[data-sala-copy]");if(c)c.click();}};
          card.addEventListener("click",go);
          card.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();go();}});
        }
        box.appendChild(card);return;
      }
      if(m.id===data.me.id)card.classList.add("is-me");
      card.appendChild(el("span","bh-sala-role",m.captain?"Capitão 👑":s.reserve?"Reserva":"Titular"));
      if(m.id===data.me.id)card.appendChild(el("span","bh-sala-you","Você"));
      if(data.me.captain&&!m.captain&&!m.paid&&data.room.status==="open"){
        var x=el("button","bh-sala-kick","×");x.type="button";x.setAttribute("aria-label","Tirar "+m.name+" do time");x.title="Tirar do time";
        x.addEventListener("click",function(){ask("Remover "+m.name+" da sala?",{title:"Remover jogador",ok:"Remover"}).then(function(yes){if(yes)api("POST","/api/salas/"+roomId+"/remover",{id:m.id}).then(load).then(loadList).catch(fail);});});
        card.appendChild(x);
      }
      var lobby=root.classList.contains("is-lobby");
      if(lobby&&m.photo){
        // Foto competitiva do perfil como arte do cartão (já chega reduzida a 512 px no envio).
        var art=el("img","bh-lob-art");art.src=m.photo;art.alt="";art.decoding="async";art.width=270;art.height=520;
        card.classList.add("has-art");card.appendChild(art);
      }
      if(lobby&&m.nivel)card.appendChild(el("span","bh-lob-lvl",String(m.nivel)));
      card.appendChild(face(m,"bh-sala-face"));
      if(lobby){var rd=el("span","bh-lob-ready","Pronto");card.appendChild(rd);}
      card.appendChild(el("b","bh-sala-slot-name",m.name));
      var tags=el("span","bh-sala-tags");if(!lobby)tags.appendChild(tag("✓ Aceitou","ok"));
      if(!s.reserve&&data.tournament.fee_cents>0&&data.room.prize_mode&&data.room.status!=="confirmed")tags.appendChild(m.paid?tag("✓ Pagou","ok"):tag("⏳ "+money(m.owes),"wait"));
      // Confirmar presença (dono, 2026-12-10): com a janela aberta, cada titular mostra se já confirmou.
      if(!s.reserve&&data.checkin&&data.checkin.phase!=="soon")tags.appendChild(m.checkin||data.checkin.phase==="done"?tag("✓ Presente","ok"):tag("Falta confirmar","wait"));
      // Campeonato começou: selo do Hidra AC em cada jogador (ligado / desligado), para o time ver quem falta.
      if(typeof m.hidra_on==="boolean"){
        var hs=el("span","bh-sala-hidra-on"+(m.hidra_on?" is-on":""),m.hidra_on?"Hidra conectado":"Hidra desligado");
        hs.title=m.hidra_on?"O Hidra AC deste jogador está ligado":"Este jogador ainda não ligou o Hidra AC";
        tags.appendChild(hs);
      }
      card.appendChild(tags);
      // Botão do código do anti-cheat: só no card do próprio jogador e só depois que o campeonato começa
      // (dono, 2026-12-02: antes do início ele não aparece; os cards dos jogadores continuam iguais).
      if(m.id===data.me.id&&data.me.hidra&&data.me.hidra_ready)card.appendChild(hidraButton());
      box.appendChild(card);
    });
    // Sala de espera do launcher (dono, 17 Dez 2026): você no meio, igual ao lobby dos jogos.
    if(root.classList.contains("is-lobby")){
      var cards=Array.prototype.slice.call(box.children),me=box.querySelector(".is-me");
      if(me&&cards.length>2){
        var rest=cards.filter(function(x){return x!==me;}),mid=Math.floor(cards.length/2);
        rest.splice(mid,0,me);rest.forEach(function(x){box.appendChild(x);});
      }
      Array.prototype.forEach.call(box.children,function(x,i){x.style.setProperty("--i",String(i-Math.floor(box.children.length/2)));});
    }
  }
  function hidraButton(){
    var wrap=el("span","bh-sala-hidra");
    var b=document.createElement("button");b.type="button";b.className="bh-sala-hidra-btn";
    // Ícone fixo (SVG do próprio site) + duas linhas de texto; nada vindo do usuário entra aqui.
    b.innerHTML='<svg class="bh-sala-hidra-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.5 8 11 4.6-1.5 8-6 8-11V5l-8-3Z" fill="currentColor" opacity=".22"/><path d="M12 2 4 5v6c0 5 3.4 9.5 8 11 4.6-1.5 8-6 8-11V5l-8-3Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m8.5 12 2.4 2.4 4.6-4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'+
      '<span class="bh-sala-hidra-txt"><small>Hidra AC</small><b>Copiar código</b></span>';
    var label=b.querySelector("b"),timer=0;
    function state(name,text){b.dataset.state=name;label.textContent=text;}
    b.title="Gera o seu código do Hidra AC e copia sem mostrar na tela (vale 10 min, uma vez)";
    b.addEventListener("click",function(){
      if(!navigator.clipboard){toast("Seu navegador não deixou copiar. Pegue o código em blackholecup.com.br/hidra.",true);return;}
      b.disabled=true;clearTimeout(timer);state("busy","Gerando…");
      // O código nunca aparece na tela (streamer em live): vai direto para a área de transferência.
      api("POST","/api/salas/"+roomId+"/hidra-codigo").then(function(r){
        return navigator.clipboard.writeText(r.code).then(function(){state("ok","Copiado!");toast("Código copiado! Abra o Hidra AC e cole. Vale 10 min.");},function(){
          // Navegador bloqueou a cópia: mostra numa janela (só quando ele mesmo pede).
          state("ok","Código gerado");
          var card=modal("Seu código do Hidra AC","Digite no app · vale 10 min, uma vez");
          card.appendChild(el("b","bh-sala-hidra-code",r.code));
        });
      }).catch(function(e){state("","Copiar código");fail(e);}).then(function(){
        b.disabled=false;timer=setTimeout(function(){state("","Copiar código");},4000);
      });
    });
    wrap.appendChild(b);
    wrap.appendChild(el("small","bh-sala-hidra-hint","Cole no app · vale 10 min"));
    return wrap;
  }
  function boxEl(kicker,action,onAction){
    var b=el("div","bh-sala-box");var top=el("div","bh-sala-box-top");top.appendChild(el("span","bh-sala-kicker",kicker));
    if(action){var a=el("button","bh-sala-link",action);a.type="button";a.addEventListener("click",onAction);top.appendChild(a);}
    b.appendChild(top);return b;
  }
  /* Botão "Divisão do prêmio" no topo, ao lado de Copiar código (dono, 2026-12-03): mesma janela do "Escolher"
     da caixa Prêmio e as mesmas regras — só o capitão, sala aberta e ninguém pagou ainda. */
  var prizeBtn=root.querySelector("[data-sala-prize]");
  if(prizeBtn)prizeBtn.addEventListener("click",function(){openPrize();});
  function renderPrizeButton(){
    if(!prizeBtn)return;
    var can=data.me.captain&&data.room.status==="open"&&!(data.paid_cents>0);
    prizeBtn.hidden=!can;
    if(can)prizeBtn.textContent=data.room.prize_mode?"🏆 Mudar premiação":"🏆 Configurar premiação";
  }
  function renderBoxes(){
    if(TL)return renderTlBoxes();
    var box=ui.boxes;box.textContent="";
    var t=data.tournament,open=data.room.status==="open",cap=data.me.captain,anyPaid=data.paid_cents>0;
    // Prêmio
    var p=boxEl("Prêmio"+(t.prize_cents?" · "+money(t.prize_cents):""),cap&&open&&!anyPaid?(data.room.prize_mode?"Mudar":"Configurar"):"",openPrize);
    p.appendChild(el("b","bh-sala-big",data.room.prize_mode?MODE[data.room.prize_mode]:"Ainda não definido"));
    if(data.room.prize_mode){
      var bar=el("span","bh-sala-split");
      data.slots.filter(function(s){return !s.reserve&&s.member;}).forEach(function(s,i){
        var seg=el("i");seg.style.flex=String(Math.max(0.0001,s.member.prize_pct||0));seg.style.background=COLORS[data.slots.indexOf(s)%COLORS.length];bar.appendChild(seg);
      });
      p.appendChild(bar);
      var mine=data.slots.filter(function(s){return s.member&&s.member.id===data.me.id;})[0];
      var line=data.room.prize_mode==="equal"?(t.prize_cents?money(Math.round(t.prize_cents/t.titulares))+" para cada titular":"Partes iguais entre os titulares")
        :data.room.prize_mode==="captain"?"O prêmio cai inteiro com o capitão":"Dono fica com "+data.room.owner_pct+"% · o resto em partes iguais";
      p.appendChild(el("span","bh-sala-muted",line+(mine&&!mine.reserve&&mine.member.prize!=null&&data.room.prize_mode!=="equal"?" · sua parte: "+money(mine.member.prize):"")));
    }else p.appendChild(el("span","bh-sala-muted","O capitão escolhe como dividir antes do pagamento. Todos veem a divisão."));
    box.appendChild(p);
    // Inscrição
    var full=data.filled>=t.titulares;
    var q=boxEl("Inscrição"+(t.fee_cents?" · "+money(t.fee_cents):""),cap&&open&&!anyPaid&&t.fee_cents>0?"Escolher":"",function(){openValues(false);});
    if(!t.fee_cents){q.appendChild(el("b","bh-sala-big","Grátis"));q.appendChild(el("span","bh-sala-muted",data.room.status==="confirmed"?"Inscrição confirmada ✓":"O capitão confirma quando o time estiver pronto"));}
    else if(!full){q.appendChild(el("b","bh-sala-big","Libera com "+t.titulares+" titulares"));var b0=el("span","bh-sala-progress is-pay");b0.appendChild(el("i"));q.appendChild(b0);q.appendChild(el("span","bh-sala-muted",data.room.pay_mode==="captain"?"O capitão paga tudo":data.room.pay_mode==="custom"?"Valores livres":money(Math.floor(t.fee_cents/t.titulares))+" para cada um"));}
    else{
      q.appendChild(el("b","bh-sala-big",money(data.paid_cents)+" pagos"));
      var b1=el("span","bh-sala-progress is-pay");var f1=el("i");f1.style.width=(data.paid_cents/t.fee_cents*100)+"%";b1.appendChild(f1);q.appendChild(b1);
      var missing=data.slots.filter(function(s){return !s.reserve&&s.member&&!s.member.paid&&s.member.owes>0;}).map(function(s){return s.member.name;});
      q.appendChild(el("span","bh-sala-muted",data.room.status==="confirmed"?"Inscrição completa ✓":missing.length?"Falta: "+missing.join(", "):"Tudo pago"));
    }
    // Código do anti-cheat do time (dono, 19 Dez 2026): um cantinho na caixa da inscrição. Borrado, só com o botão
    // de copiar; todos do time veem o mesmo. Vale só para este campeonato.
    if(data.anticheat&&data.anticheat.code){
      var ac=el("div","bh-sala-ac");
      ac.appendChild(el("span","bh-sala-ac-k","Código do anti-cheat"));
      var cod=el("span","bh-sala-ac-code",data.anticheat.code);cod.setAttribute("aria-hidden","true");ac.appendChild(cod);
      var cp=el("button","bh-sala-ac-copy","Copiar");cp.type="button";cp.title="Copia o código do anti-cheat deste campeonato. Cole no launcher BLACK HOLE.";
      cp.addEventListener("click",function(){
        var code=data.anticheat&&data.anticheat.code;if(!code)return;
        if(!navigator.clipboard||!navigator.clipboard.writeText){toast("Seu navegador não deixou copiar.",true);return;}
        navigator.clipboard.writeText(code).then(function(){cp.textContent="Copiado!";toast("Código do anti-cheat copiado. Cole no launcher BLACK HOLE, na página do Hidra AC.");setTimeout(function(){cp.textContent="Copiar";},3000);},
          function(){toast("Seu navegador não deixou copiar.",true);});
      });
      ac.appendChild(cp);q.appendChild(ac);
    }
    box.appendChild(q);
    // O que aconteceu
    var f=boxEl("O que aconteceu");
    var ul=el("ul","bh-sala-feed");
    data.feed.forEach(function(e){var li=el("li");li.setAttribute("data-kind",e.kind);li.appendChild(el("b",null,e.name));li.appendChild(document.createTextNode(" "+e.text));ul.appendChild(li);});
    f.appendChild(ul);box.appendChild(f);
  }
  function renderCta(){
    if(TL)return renderTlCta();
    var c=ui.cta;c.textContent="";
    var t=data.tournament,cap=data.me.captain;
    var b;
    if(data.no_show){b=btn("Fora da chave","bh-sala-go");b.disabled=true;c.appendChild(b);return;}
    if(data.room.status==="confirmed"){b=el("a","bh-btn bh-sala-go",root.classList.contains("is-lobby")?"ABRIR CAMPEONATO":"Ver a chave →");b.href="/torneio/"+t.id+"/chave";c.appendChild(b);return;}
    if(data.filled<t.titulares){b=btn(t.titulares-data.filled===1?"Falta 1 titular":"Faltam "+(t.titulares-data.filled)+" titulares","bh-sala-go");b.disabled=true;}
    else if(!data.room.prize_mode){b=btn(cap?"Escolher a divisão do prêmio":"Esperando o capitão escolher o prêmio","bh-sala-go");if(cap)b.addEventListener("click",openPrize);else b.disabled=true;}
    else if(!t.fee_cents){b=btn(cap?"Confirmar inscrição":"Esperando o capitão confirmar","bh-sala-go");if(cap)b.addEventListener("click",function(){b.disabled=true;api("POST","/api/salas/"+roomId+"/confirmar").then(load).catch(function(e){b.disabled=false;fail(e);});});else b.disabled=true;}
    else if(data.me.reserve){b=btn("Reserva não paga a inscrição","bh-sala-go");b.disabled=true;}
    else if(!data.me.paid&&data.me.owes>0){b=btn("Pagar minha parte · "+money(data.me.owes),"bh-sala-go");b.addEventListener("click",openPay);}
    else{var left=data.slots.filter(function(s){return !s.reserve&&s.member&&!s.member.paid&&s.member.owes>0;}).length;b=btn("⏳ Esperando "+left+(left===1?" pagamento":" pagamentos")+" para entrar na chave","bh-sala-go");b.disabled=true;}
    c.appendChild(b);
    if(root.classList.contains("is-lobby"))lobbyCta(c,b);
  }
  /* Sala de espera do launcher (dono, 17 Dez 2026): o botão é sempre "Confirmar inscrição" (o que falta vai na
     linha de baixo), vira "Abrir campeonato" depois de confirmado, e ao lado fica "Ver chave" (a chave é pública). */
  function lobbyCta(c,b){
    var t=data.tournament,wrap=el("div","bh-lob-ctas");
    var confirmed=data.room.status==="confirmed";
    var paying=/^Pagar /.test(b.textContent);
    var motivo="";
    if(!confirmed&&!paying){motivo=b.textContent;if(b.disabled||!/^Confirmar/.test(motivo))b.textContent="Confirmar inscrição";if(/^Confirmar/.test(motivo))motivo="";}
    c.textContent="";
    // Esquerda: ABRIR CHAT (vira FECHAR CHAT); meio: o botão principal; direita: VER CHAVE (dono, 17 Dez 2026).
    var aberto=!sideClosed&&sideTab==="chat";
    var cb=el("button","bh-btn bh-lob-side bh-lob-chat",aberto?"Fechar chat":"Abrir chat");cb.type="button";cb.setAttribute("data-lob-chat","");
    cb.setAttribute("aria-pressed",aberto?"true":"false");
    cb.addEventListener("click",function(){if(!sideClosed&&sideTab==="chat"){closeLobbySide();return;}sideTab="chat";sideClosed=false;render();renderSide();});
    wrap.appendChild(cb);wrap.appendChild(b);
    var ch=el("a","bh-btn bh-lob-side bh-lob-chave",confirmed?"Ver chave":"Ver chave");ch.href="/torneio/"+t.id+"/chave";
    if(confirmed)ch.hidden=true; // confirmado: o botão do meio já é ABRIR CAMPEONATO (vai para a chave)
    wrap.appendChild(ch);
    c.appendChild(wrap);
    if(motivo)c.appendChild(el("span","bh-lob-why",motivo));
  }
  function renderFoot(){
    var f=ui.foot;f.textContent="";
    // O "Mudou de ideia? Cancelar inscrição" saiu (dono, 2026-12-10): no lugar, o aviso de confirmar presença
    // abre no meio da tela (renderBanner).
    if(data.room.status!=="open")return;
    var cap=data.me.captain;
    if(!cap&&data.me.paid)return;
    var a=el("button","bh-sala-link is-danger",cap?"Excluir time":"Sair da sala");a.type="button";
    // Com pagamento começado o capitão ainda desfaz o time: cada parte paga volta para a carteira (rodada 19 Dez 2026).
    var devolve=cap&&data.paid_cents>0?" O que já foi pago volta para a carteira de cada um.":"";
    a.addEventListener("click",function(){
      ask(cap?"Todos saem e os convites são cancelados."+devolve:"Você sai do time e libera a vaga.",{title:cap?"Excluir o time?":"Sair da sala?",ok:cap?"Excluir time":"Sair",cancel:"Voltar"}).then(function(yes){if(!yes)return;
      api("POST","/api/salas/"+roomId+"/sair").then(function(){location.href="/jogo/"+game;}).catch(fail);});
    });
    f.appendChild(a);
  }

  // ---- sala do time no jeito do lobby (dono, 21 Dez 2026) ----
  // Personagem do cartão: a foto competitiva do perfil; sem foto, um personagem da arte do jogo (um por vaga).
  var TL_ART={"free-fire":4,"valorant":5,"fortnite":4,"fate-trigger":4,"superhero":4};
  function tlArt(slot){var k=TL_ART[game],i=Math.max(0,Number(slot)-1);return k?"/images/sala-"+game+"-"+(i%k+1)+".webp":"/images/valendo-p"+(i%5+1)+".webp";}
  function tlBadge(text,kind){return el("span","bh-tl-badge is-"+(kind||"ok"),text);}
  function isLive(){return root.classList.contains("is-live");}
  function tlSeal(s,m){
    var t=data.tournament;
    if(s.reserve)return tlBadge("Reserva","muted");
    if(isLive()){
      if(data.lobby&&data.lobby.required&&typeof m.hidra_on==="boolean")return m.hidra_on?tlBadge("Hidra ligado"):tlBadge("Hidra desligado","wait");
      return tlBadge("No jogo");
    }
    if(data.checkin&&data.checkin.phase!=="soon")return m.checkin||data.checkin.phase==="done"?tlBadge("Presente ✓"):tlBadge("Falta confirmar","wait");
    if(data.room.status==="confirmed")return tlBadge("Inscrito ✓");
    if(t.fee_cents>0&&data.room.prize_mode&&data.filled>=t.titulares)return m.paid?tlBadge("Pago ✓"):m.owes>0?tlBadge("Falta pagar","wait"):tlBadge("Pronto");
    return tlBadge(m.captain?"Pronto":"Aceitou");
  }
  function tlCard(s,waiting){
    var m=s.member,t=data.tournament,open=data.room.status==="open",cap=data.me.captain;
    var card=el("div","bh-tl-card"+(s.reserve?" is-res":""));
    if(!m){
      var w=!s.reserve&&waiting.length?waiting.shift():null;
      if(w){
        card.classList.add("is-call");card.appendChild(face(w.to,"bh-tl-call-av"));
        card.appendChild(el("span","bh-tl-inv","Chamando"));card.appendChild(el("b","bh-tl-call-n",w.to.name));
        var d=el("span","bh-tl-dots");d.setAttribute("aria-hidden","true");d.appendChild(el("i"));d.appendChild(el("i"));d.appendChild(el("i"));card.appendChild(d);
        return card;
      }
      card.classList.add("is-empty");
      card.appendChild(el("span","bh-tl-plus",open?"+":""));
      var lb=el("span","bh-tl-inv",s.reserve?"Reserva":open?(cap?"Convidar":"Copiar código"):"Vaga livre");
      if(s.reserve&&open)lb.appendChild(el("small",null,"opcional"));
      card.appendChild(lb);
      if(open){
        card.classList.add("is-invite");card.tabIndex=0;card.setAttribute("role","button");
        card.setAttribute("aria-label",cap?"Convidar um amigo para "+s.label:"Copiar o código da sala para "+s.label);
        var go=function(){if(cap)openInvite();else{var c=root.querySelector("[data-sala-copy]");if(c)c.click();}};
        card.addEventListener("click",go);
        card.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();go();}});
      }
      return card;
    }
    var me=m.id===data.me.id;if(me)card.classList.add("is-me");
    var art=el("img","bh-tl-art");art.src=m.photo||tlArt(s.slot);art.alt="";art.decoding="async";card.appendChild(art);
    if(!m.photo)card.classList.add("is-art");
    card.appendChild(tlSeal(s,m));
    if(m.captain){var cr=el("span","bh-tl-crown","♛");cr.setAttribute("aria-label","Capitão");card.appendChild(cr);}
    else if(cap&&!m.paid&&open){
      var x=el("button","bh-tl-kick","×");x.type="button";x.setAttribute("aria-label","Tirar "+m.name+" do time");x.title="Tirar do time";
      x.addEventListener("click",function(){ask("Remover "+m.name+" da sala?",{title:"Remover jogador",ok:"Remover"}).then(function(yes){if(yes)api("POST","/api/salas/"+roomId+"/remover",{id:m.id}).then(load).then(loadList).catch(fail);});});
      card.appendChild(x);
    }
    var plate=el("div","bh-tl-nick");
    if(m.avatar){var av=el("img","bh-tl-av");av.src=m.avatar;av.alt="";av.referrerPolicy="no-referrer";plate.appendChild(av);}
    plate.appendChild(el("b",null,m.name));
    plate.appendChild(el("small",null,(m.nivel?"Nível "+m.nivel+" · ":"")+(m.captain?"Capitão":s.reserve?"Reserva":"Titular")+(me?" · Você":"")));
    // Quanto cada um ganha e paga, direto no cartão (layout 2).
    var vals=[];
    if(!s.reserve&&data.room.prize_mode&&t.prize_cents&&m.prize>0)vals.push(["Ganha",money(m.prize),"win"]);
    if(!s.reserve&&t.fee_cents>0&&data.room.status!=="confirmed"&&m.owes>0)vals.push([m.paid?"Pagou":"Paga",money(m.owes),m.paid?"ok":"pay"]);
    if(vals.length){var vr=el("span","bh-tl-vals");vals.forEach(function(v){var xv=el("span","bh-tl-val is-"+v[2]);xv.appendChild(el("small",null,v[0]));xv.appendChild(el("b",null,v[1]));vr.appendChild(xv);});plate.appendChild(vr);}
    card.appendChild(plate);
    if(me&&data.me.hidra&&data.me.hidra_ready)card.appendChild(hidraButton());
    return card;
  }
  var tlKey="";
  function renderTlSlots(){
    var box=ui.slots,t=data.tournament;
    var key=JSON.stringify([data.slots,data.pending.map(function(p){return p.id;}),data.room.status,data.room.prize_mode,data.room.pay_mode,data.me.id,data.me.captain,data.me.hidra,data.me.hidra_ready,
      data.checkin&&data.checkin.phase,t.fee_cents,t.prize_cents,isLive(),data.lobby&&data.lobby.required,data.filled]);
    if(key===tlKey&&box.firstChild)return;
    tlKey=key;box.textContent="";
    var waiting=data.pending.slice(),tits=[],res=[],meCard=null;
    data.slots.forEach(function(s){
      var c=tlCard(s,waiting);
      if(s.reserve)res.push(c);else if(s.member&&s.member.id===data.me.id)meCard=c;else tits.push(c);
    });
    // Você no meio do time, como no lobby (4 titulares: 2º lugar; 5: no centro).
    if(meCard)tits.splice(Math.min(tits.length,Math.floor((t.titulares-1)/2)),0,meCard);
    box.setAttribute("data-n",String(t.titulares+(res.length?1:0)));
    tits.concat(res).forEach(function(c,i){c.style.setProperty("--i",String(i));box.appendChild(c);});
  }
  var PRIZE_SHORT={equal:"Igual",captain:"Capitão",advanced:"Patrocínio"};
  var PAY_SHORT={equal:"Dividido",captain:"Capitão paga",custom:"Livre"};
  var PAY_LONG={equal:"Racha igual entre os titulares",captain:"O capitão paga tudo",custom:"Valores livres"};
  function reais(c){return money(c).replace(",00","");}
  function tlBox(k,v,sub,chip,fn){
    var b=el("button","bh-tl-box");b.type="button";
    b.appendChild(el("small",null,k));b.appendChild(el("b",null,v));if(sub)b.appendChild(el("em",null,sub));
    b.appendChild(el("span","bh-tl-tr",chip));b.addEventListener("click",fn);return b;
  }
  function renderTlBoxes(){
    var t=data.tournament,open=data.room.status==="open",cap=data.me.captain,anyPaid=data.paid_cents>0,pm=data.room.prize_mode;
    // Prêmio: a caixa inteira abre a divisão (o capitão muda; os outros só veem).
    var canP=cap&&open&&!anyPaid;
    var subP=!pm?(cap?"Escolha como dividir":"O capitão escolhe"):pm==="equal"?(t.prize_cents?money(Math.round(t.prize_cents/t.titulares))+" para cada um":"Partes iguais")
      :pm==="captain"?"Tudo com o capitão":"Patrocinador +"+data.room.owner_pct+"%";
    ui.pbox.textContent="";
    ui.pbox.appendChild(tlBox("Prêmio"+(t.prize_cents?" · "+reais(t.prize_cents):""),pm?PRIZE_SHORT[pm]:"A definir",subP,canP?"Trocar":"Ver",function(){openPrize(false,!canP);}));
    // Inscrição: quem paga e quanto falta.
    var canI=cap&&open&&!anyPaid&&t.fee_cents>0,pay=data.room.pay_mode||"equal",v,sub;
    var tits=data.slots.filter(function(s){return !s.reserve&&s.member;}).map(function(s){return s.member;});
    if(!t.fee_cents){v="Grátis";sub=data.room.status==="confirmed"?"Inscrição confirmada ✓":"Sem pagamento";}
    else if(data.room.status==="confirmed"){v="Paga ✓";sub="O time está na chave";}
    else{
      v=PAY_SHORT[pay]||"Dividido";
      if(data.filled>=t.titulares&&pm){var dev=tits.filter(function(m){return m.owes>0||m.paid;}),pg=dev.filter(function(m){return m.paid;}).length;sub=pg+" de "+dev.length+" pagaram";}
      else sub=pay==="captain"?money(t.fee_cents)+" só o capitão":pay==="custom"?"Valores livres":money(Math.floor(t.fee_cents/t.titulares))+" para cada um";
    }
    ui.ibox.textContent="";
    ui.ibox.appendChild(tlBox("Inscrição"+(t.fee_cents?" · "+reais(t.fee_cents):""),v,sub,canI?"Trocar":"Ver",function(){if(canI)openValues(false);else openInsc();}));
    // Código do anti-cheat do time: só o botão de copiar (o código não aparece na tela).
    if(data.anticheat&&data.anticheat.code){
      var cp=el("button","bh-tl-ac","Copiar código do anti-cheat");cp.type="button";cp.title="Cole no launcher BLACK HOLE, na página do Hidra AC.";
      cp.addEventListener("click",function(){
        var code=data.anticheat&&data.anticheat.code;if(!code)return;
        if(!navigator.clipboard||!navigator.clipboard.writeText){toast("Seu navegador não deixou copiar.",true);return;}
        navigator.clipboard.writeText(code).then(function(){toast("Código do anti-cheat copiado. Cole no launcher BLACK HOLE, na página do Hidra AC.");},function(){toast("Seu navegador não deixou copiar.",true);});
      });
      ui.ibox.appendChild(cp);
    }
  }
  function tlGo(big,small,fn,cls,kicker){
    var c=ui.cta,b=el(fn?"button":"div","bh-tl-go"+(cls?" "+cls:""));
    if(fn){b.type="button";b.addEventListener("click",fn);}else b.setAttribute("aria-disabled","true");
    if(kicker)b.appendChild(el("span","bh-tl-go-k",kicker));
    b.appendChild(el("b",null,big));if(small)b.appendChild(el("small",null,small));
    if(String(big).length>11)b.classList.add("is-long");
    c.appendChild(b);return b;
  }
  function confirmFree(e){var b=e&&e.currentTarget;if(b)b.disabled=true;api("POST","/api/salas/"+roomId+"/confirmar").then(load).catch(function(x){if(b)b.disabled=false;fail(x);});}
  function presenca(e){var b=e&&e.currentTarget;if(b)b.disabled=true;api("POST","/api/salas/"+roomId+"/presenca").then(function(){toast("Presença confirmada!");return load();}).catch(function(x){if(b)b.disabled=false;fail(x);});}
  function renderTlCta(){
    ui.cta.textContent="";
    var t=data.tournament,cap=data.me.captain,n=t.titulares,L=data.lobby,open=data.room.status==="open";
    if(data.no_show)return tlGo("Fora da chave","O time não confirmou presença a tempo",null,"is-bad");
    // Campeonato começou (layout 7): o botão vira a Sala do jogo; tocar abre a janela com a senha.
    if(isLive()){
      var abrir=function(){setOver(false);};
      if(L&&L.password)return tlGo("Senha "+(lobbyShown?L.password:"••••••"),"Toque para ver e copiar",abrir,"is-live","Sala do jogo · liberada");
      if(L&&L.gate&&!L.gate.ok)return tlGo("Abra o Hidra AC","A senha libera sozinha",abrir,"is-live is-lock","Sala do jogo · travada");
      return tlGo("Aguardando a senha","Ela aparece aqui sozinha",abrir,"is-live","Sala do jogo");
    }
    if(data.room.status==="confirmed"){
      if(needMe()){var ms=Math.max(0,data.checkin.close_ms);return tlGo("Confirmar presença","Fecha em "+Math.floor(ms/6e4)+":"+String(Math.floor(ms%6e4/1e3)).padStart(2,"0"),presenca,"is-pay");}
      var cd=countdown(t);
      return tlGo("Inscrito ✓",t.status&&t.status!=="open"?"Campeonato em andamento":cd?"Começa em "+cd:"Toque para ver os detalhes",function(){setOver(false);},"is-ok");
    }
    if(data.filled<n){
      var f=n-data.filled,pode=cap&&open;
      return tlGo(f===1?"Falta 1":"Faltam "+f,data.room.status==="locked"?"O campeonato começou: o time travou":pode?(f===1?"Chame mais 1 titular":"Chame mais "+f+" titulares"):"Copie o código e chame um amigo",pode?openInvite:null);
    }
    if(!data.room.prize_mode)return cap?tlGo("Escolher prêmio","Como dividir se vocês ganharem",function(){openPrize(true);}):tlGo("Quase lá","Esperando o capitão escolher o prêmio",null,"is-wait");
    if(!t.fee_cents)return cap?tlGo("Confirmar","O time entra na chave",confirmFree):tlGo("Quase lá","Esperando o capitão confirmar",null,"is-wait");
    if(data.me.reserve)return tlGo("Reserva","A reserva não paga a inscrição",null,"is-wait");
    if(!data.me.paid&&data.me.owes>0)return tlGo("Pagar "+money(data.me.owes),"Sua parte da inscrição",openPay,"is-pay");
    var left=data.slots.filter(function(s){return !s.reserve&&s.member&&!s.member.paid&&s.member.owes>0;}).length;
    return tlGo("Pago ✓",left?"Esperando "+left+(left===1?" pagamento":" pagamentos"):"Entrando na chave…",null,"is-ok");
  }
  /* Chamar para o time (layout 3): lista de amigos ou da guilda na frente, com Chamar em cada um, e o adicionar por nick ou ID. */
  function openInvite(){
    if(!data||!data.me.captain||data.room.status!=="open")return;
    var livres=Math.max(0,data.slots.filter(function(s){return !s.member;}).length-data.pending.length);
    var card=modal("Chamar para o time",data.room.name+" · "+data.tournament.title+" · "+(livres?livres+(livres===1?" vaga livre":" vagas livres"):"time completo")+". Quem aceitar primeiro entra.");
    card.classList.add("bh-tl-invite");
    var tabs=el("div","bh-tl-tabs");tabs.setAttribute("role","tablist");card.appendChild(tabs);
    var filt=el("input","bh-tl-in");filt.type="search";filt.placeholder="Procurar na lista";filt.setAttribute("aria-label","Procurar na lista");filt.value=list.filter;card.appendChild(filt);
    var rows=el("ul","bh-tl-frs");card.appendChild(rows);
    var add=el("form","bh-tl-add");var lab=el("label",null,"Adicionar amigo");lab.htmlFor="tl-add";add.appendChild(lab);
    var row=el("div","bh-tl-add-row");var ai=el("input","bh-tl-in");ai.id="tl-add";ai.placeholder="Nick ou ID do jogador";ai.autocomplete="off";ai.spellcheck=false;ai.maxLength=40;
    var ab=el("button",null,"Adicionar");ab.type="submit";row.appendChild(ai);row.appendChild(ab);add.appendChild(row);
    var found=el("ul","bh-tl-frs is-found");add.appendChild(found);card.appendChild(add);
    function drawTabs(){
      tabs.textContent="";
      [["friends","Amigos"],["guild","Guilda"]].forEach(function(x){
        var b=el("button",null,x[1]);b.type="button";b.setAttribute("role","tab");b.setAttribute("aria-selected",list.tab===x[0]?"true":"false");
        b.addEventListener("click",function(){if(list.tab===x[0])return;list.tab=x[0];list.people=[];drawTabs();draw();loadList();});tabs.appendChild(b);
      });
    }
    function draw(){
      rows.textContent="";
      var q=list.filter.trim().toLowerCase();
      var people=list.people.filter(function(p){return !q||p.name.toLowerCase().indexOf(q)>=0;});
      people=people.filter(function(p){return p.online;}).concat(people.filter(function(p){return !p.online;}));
      if(list.tab==="guild"&&!list.guild){rows.appendChild(el("li","bh-tl-fr-empty","Você não está em uma guilda deste jogo."));return;}
      if(!people.length){rows.appendChild(el("li","bh-tl-fr-empty",list.tab==="guild"?"Ninguém da guilda para chamar agora.":"Nenhum amigo ainda. Adicione pelo nick ou ID logo abaixo: o amigo vale para todos os jogos."));return;}
      people.forEach(function(p){
        var li=el("li","bh-tl-fr");var f=face(p,"bh-tl-fr-av");var dot=el("i","bh-chat-dot");dot.setAttribute("data-on",p.online?"1":"0");f.appendChild(dot);li.appendChild(f);
        var nm=el("span","bh-tl-fr-m");nm.appendChild(el("b",null,p.name));nm.appendChild(el("small",p.online?"is-on":null,(p.role?p.role+" · ":"")+(p.online?"Online":"Offline")));li.appendChild(nm);
        if(p.state==="free"&&livres>0){
          var b=el("button","bh-tl-fr-call","Chamar");b.type="button";
          b.addEventListener("click",function(){b.disabled=true;api("POST","/api/salas/"+roomId+"/convidar",{ids:[p.id]}).then(function(r){
            if(r.sent.length)toast("Convite enviado! "+p.name+" tem 15 segundos para aceitar.");else if(r.skipped.length)toast("Não enviado: "+r.skipped[0].reason,true);
            return load().then(loadList);}).catch(function(e){b.disabled=false;fail(e);});});
          li.appendChild(b);
        }else{
          var st={in:"No time",sent:"Chamado",no:"Recusou",expired:"Não respondeu",chat:"Convite no chat",cancelled:"Cancelado",busy:"Em outro time",free:"Sem vaga"}[p.state]||"";
          li.appendChild(el("span","bh-tl-fr-st"+(p.state==="sent"?" is-call":""),st));
        }
        rows.appendChild(li);
      });
    }
    filt.addEventListener("input",function(){list.filter=filt.value;draw();});
    var tm=null;
    function busca(){
      var q=ai.value.trim();found.textContent="";if(q.length<2)return;
      api("GET","/api/social/"+encodeURIComponent(game)+"/buscar?q="+encodeURIComponent(q)).then(function(r){
        found.textContent="";
        if(!r.players.length){found.appendChild(el("li","bh-tl-fr-empty","Ninguém encontrado."));return;}
        r.players.slice(0,5).forEach(function(p){
          var li=el("li","bh-tl-fr");li.appendChild(face(p,"bh-tl-fr-av"));var nm=el("span","bh-tl-fr-m");nm.appendChild(el("b",null,p.name));li.appendChild(nm);
          var b=el("button","bh-tl-fr-call",{none:"Adicionar",sent:"Enviado ✓",friend:"Já é amigo",received:"Aceitar"}[p.relation]);b.type="button";b.disabled=p.relation==="sent"||p.relation==="friend";
          b.addEventListener("click",function(){b.disabled=true;api("POST","/api/social/amigos",{alvo:p.id}).then(function(x){b.textContent=x.status==="friend"?"Amigos ✓":"Enviado ✓";if(x.status==="friend")loadList();}).catch(function(e){b.disabled=false;fail(e);});});
          li.appendChild(b);found.appendChild(li);
        });
      }).catch(fail);
    }
    ai.addEventListener("input",function(){clearTimeout(tm);tm=setTimeout(busca,300);});
    add.addEventListener("submit",function(e){e.preventDefault();clearTimeout(tm);busca();});
    drawTabs();draw();
    inv={draw:function(){livres=Math.max(0,data.slots.filter(function(s){return !s.member;}).length-data.pending.length);draw();}};
    loadList();
  }
  /* Inscrição só para ver (quem não muda): quanto cada titular paga e quem já pagou. */
  function openInsc(){
    var t=data.tournament;
    var card=modal("Inscrição",t.fee_cents?money(t.fee_cents)+" por time · "+(PAY_LONG[data.room.pay_mode]||PAY_LONG.equal):"Inscrição grátis neste campeonato");
    var ul=el("ul","bh-tl-ins");
    data.slots.filter(function(s){return !s.reserve&&s.member;}).forEach(function(s){
      var m=s.member,li=el("li");li.appendChild(face(m,"bh-tl-fr-av"));li.appendChild(el("span",null,m.id===data.me.id?"Você":m.name));
      li.appendChild(el("b",null,t.fee_cents?money(m.owes):"—"));
      if(t.fee_cents)li.appendChild(el("em",m.paid||!m.owes?"is-ok":"is-wait",m.paid?"Pagou ✓":m.owes>0?"Falta":"Não paga"));
      ul.appendChild(li);
    });
    card.appendChild(ul);
    card.appendChild(el("p","bh-sala-muted bh-tl-ro",!t.fee_cents?"Não tem pagamento: o capitão confirma quando o time estiver completo.":data.me.captain?"Depois que alguém paga, a forma de pagar não muda mais.":"Só o capitão muda quem paga, antes de alguém pagar. A reserva não paga."));
  }
  // Perfil: clicar copia o ID (o mesmo do "Adicionar amigo"). Carteira: olhinho esconde o saldo (lembrado neste navegador).
  var meCopy=$("[data-tl-copy]");
  if(meCopy)meCopy.addEventListener("click",function(){
    var id=meCopy.getAttribute("data-tl-copy"),lb=meCopy.querySelector("[data-tl-copy-label]"),old=lb?lb.textContent:"";
    var ok=function(){toast("ID copiado! Seu amigo usa ele no Adicionar amigo.");if(lb){lb.textContent="ID copiado!";setTimeout(function(){lb.textContent=old;},1800);}};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(id).then(ok,function(){toast("Não deu para copiar.",true);});else toast("Não deu para copiar.",true);
  });
  var saldoEl=$("[data-tl-saldo]"),saldoEye=$("[data-tl-saldo-eye]");
  function pintaSaldo(){
    if(!saldoEl||!saldoEye)return;var off=false;try{off=localStorage.getItem("bh-saldo")==="0";}catch(_){}   // mesma escolha da carteira
    saldoEl.textContent=off?"R$ •••••":saldoEl.getAttribute("data-tl-saldo");
    saldoEye.classList.toggle("is-off",off);saldoEye.setAttribute("aria-pressed",off?"true":"false");saldoEye.setAttribute("aria-label",off?"Mostrar saldo":"Esconder saldo");
  }
  if(saldoEye)saldoEye.addEventListener("click",function(){var off=false;try{off=localStorage.getItem("bh-saldo")==="0";localStorage.setItem("bh-saldo",off?"1":"0");}catch(_){}pintaSaldo();document.dispatchEvent(new CustomEvent("bh:olho",{detail:{ver:off}}));});
  document.addEventListener("bh:olho",pintaSaldo);
  pintaSaldo();

  // ---- painel de convite (capitão) ----
  function openSide(){sideClosed=false;try{localStorage.setItem("bh-sala-side","aberto");}catch(_){}render();renderSide();}
  function closeLobbySide(){if(sideClosed)return;sideClosed=true;render();renderSide();}
  if(root.classList.contains("is-lobby")||TL){
    document.addEventListener("keydown",function(e){if(e.key==="Escape"&&ui.modal.hidden)closeLobbySide();});
    document.addEventListener("mousedown",function(e){if(sideClosed||!ui.side||ui.side.contains(e.target)||e.target.closest(".bh-sala-slot.is-invite,[data-lob-chat],[data-tl-chat],.bh-sala-modal,.bh-inv-toast"))return;closeLobbySide();});
  }
  if(tlChat)tlChat.addEventListener("click",function(){if(!sideClosed){closeLobbySide();return;}sideTab="chat";sideClosed=false;render();renderSide();});
  function renderSide(){
    var s=ui.side;if(!data||s.hidden)return;
    s.textContent="";sideDraw=null;feedDraw=null;
    var handle=el("button","bh-sala-handle",sideClosed?"‹":"›");handle.type="button";if(fixedSide||TL)handle.hidden=true;
    handle.setAttribute("aria-label",sideClosed?"Abrir painel de convite":"Fechar painel de convite");
    handle.setAttribute("aria-expanded",sideClosed?"false":"true");
    handle.addEventListener("click",function(){sideClosed=!sideClosed;try{localStorage.setItem("bh-sala-side",sideClosed?"fechado":"aberto");}catch(_){}render();renderSide();});
    s.appendChild(handle);
    s.classList.toggle("is-rail",sideClosed);
    // Fechado: só a setinha no meio da borda direita (dono, 2026-12-01).
    if(sideClosed)return;
    chat.list=null;chat.input=null;chat.badge=null;chat.shown=-1;
    var stabs=el("div","bh-sala-sidetabs");stabs.setAttribute("role","tablist");
    (TL?[["chat","Chat do time"],["feed","O que aconteceu"]]:[["chat","Chat do time"],["invite","Chamar jogadores"]]).forEach(function(x){
      if(x[0]==="invite"&&!data.me.captain)return;
      var b=el("button",null,x[1]);b.type="button";b.setAttribute("role","tab");b.setAttribute("aria-selected",sideTab===x[0]?"true":"false");
      if(x[0]==="chat"){chat.badge=el("i","bh-sala-unread");chat.badge.hidden=true;b.appendChild(chat.badge);}
      b.addEventListener("click",function(){if(sideTab===x[0])return;sideTab=x[0];renderSide();if(sideTab==="invite")loadList();});
      stabs.appendChild(b);
    });
    s.appendChild(stabs);
    // Sala de espera: gaveta com X para fechar (e fecha ao clicar fora ou no Esc).
    if(root.classList.contains("is-lobby")||TL){var x=el("button","bh-lob-close","×");x.type="button";x.setAttribute("aria-label","Fechar");x.title="Fechar";
      x.addEventListener("click",closeLobbySide);s.appendChild(x);}
    if(sideTab==="chat"){buildChat(s);renderChat();return;}
    if(TL){
      // O que aconteceu (quem entrou, pagou, recusou): fica numa aba da gaveta, atualiza junto com a sala.
      var ful=el("ul","bh-sala-feed bh-tl-feed");s.appendChild(ful);
      feedDraw=function(){ful.textContent="";if(!data.feed.length)ful.appendChild(el("li",null,"Nada por aqui ainda."));
        data.feed.forEach(function(e){var li=el("li");li.setAttribute("data-kind",e.kind);li.appendChild(el("b",null,e.name));li.appendChild(document.createTextNode(" "+e.text));ful.appendChild(li);});};
      feedDraw();return;
    }
    var head=el("div","bh-sala-side-head");head.appendChild(el("b",null,"Chamar jogadores"));
    var add=btn(list.adding?"← Voltar":"+ Adicionar amigo","bh-sala-mini","ghost");
    add.addEventListener("click",function(){list.adding=!list.adding;renderSide();});
    head.appendChild(add);s.appendChild(head);
    if(list.adding)return renderAdd(s);
    var tabs=el("div","bh-sala-tabs");
    [["friends","Amigos"],["guild","Guilda"]].forEach(function(x){
      var b=el("button",null,x[1]);b.type="button";b.setAttribute("aria-pressed",list.tab===x[0]?"true":"false");
      b.addEventListener("click",function(){if(list.tab===x[0])return;list.tab=x[0];list.people=[];list.picked={};renderSide();loadList();});
      tabs.appendChild(b);
    });
    s.appendChild(tabs);
    var search=el("input","bh-sala-search");search.type="search";search.placeholder=list.tab==="guild"?"Buscar na guilda":"Buscar amigo";search.value=list.filter;search.setAttribute("aria-label",search.placeholder);
    search.addEventListener("input",function(){list.filter=search.value;drawRows();});
    s.appendChild(search);
    if(list.tab==="guild"&&list.guild){
      var gh=el("div","bh-sala-guildhead");gh.appendChild(el("span","bh-sala-guildlogo",(list.guild.tag||"G").slice(0,3)));
      var gt=el("span");gt.appendChild(el("b",null,list.guild.name));gt.appendChild(el("small",null,list.people.filter(function(p){return p.online;}).length+" online agora"));gh.appendChild(gt);s.appendChild(gh);
    }
    var rows=el("div","bh-sala-rows");s.appendChild(rows);
    var foot=el("div","bh-sala-side-foot");
    var locked=data.room.status!=="open";
    var call=btn(locked?"Time travado":"Chamar selecionados","bh-sala-call");
    if(locked)call.disabled=true;else call.addEventListener("click",sendInvites);
    foot.appendChild(call);foot.appendChild(el("small",null,locked?"O time já foi confirmado: não dá mais para chamar jogadores":"Quem aceitar primeiro entra no squad"));
    s.appendChild(foot);
    function drawRows(){
      rows.textContent="";
      var q=list.filter.trim().toLowerCase();
      var people=list.people.filter(function(p){return !q||p.name.toLowerCase().indexOf(q)>=0;});
      if(list.tab==="guild"&&!list.guild){rows.appendChild(el("p","bh-sala-muted","Você não está em uma guilda deste jogo."));}
      else if(!people.length){rows.appendChild(el("p","bh-sala-muted",list.tab==="guild"?"Ninguém da guilda para chamar agora.":"Nenhum amigo ainda. Use “+ Adicionar amigo”: o amigo vale para todos os jogos."));}
      if(list.tab==="guild")people=people.filter(function(p){return p.online||p.state!=="free";}).concat(people.filter(function(p){return !p.online&&p.state==="free";}));
      people.forEach(function(p){
        var row=el("label","bh-sala-row");row.setAttribute("data-state",p.state);
        var free=p.state==="free";
        var box=el("input");box.type="checkbox";box.disabled=!free;box.checked=Boolean(list.picked[p.id]);
        box.addEventListener("change",function(){if(box.checked)list.picked[p.id]=1;else delete list.picked[p.id];updateCall();});
        row.appendChild(box);
        var f=face(p,"bh-sala-rowface");var dot=el("i","bh-chat-dot");dot.setAttribute("data-on",p.online?"1":"0");f.appendChild(dot);row.appendChild(f);
        var nm=el("span","bh-sala-rowname");nm.appendChild(el("b",null,p.name));nm.appendChild(el("small",null,(p.role?p.role+" · ":"")+(p.online?"online":"offline")));row.appendChild(nm);
        var st={in:["✓ No squad","ok"],sent:["⏳ Aguardando","wait"],no:["✕ Recusou","bad"],expired:["⌛ Não respondeu","muted"],chat:["💬 Convite no chat","wait"],cancelled:["Convite cancelado","muted"],busy:["Em outro time","muted"]}[p.state];
        if(st){var lab=el("span","bh-sala-rowstate",st[0]);lab.setAttribute("data-kind",st[1]);row.appendChild(lab);}
        rows.appendChild(row);
      });
      updateCall();
    }
    function updateCall(){
      var n=Object.keys(list.picked).length;
      call.textContent=locked?"Time travado":n?"Chamar "+n+(n===1?" selecionado":" selecionados"):"Marque quem você quer chamar";
      call.disabled=locked||!n;
    }
    drawRows();sideDraw=drawRows;
  }
  // ---- chat do time (dono, 2026-12-10): só os jogadores da sala veem; atualiza junto com a sala (2 s) ----
  function buildChat(s){
    var wrap=el("div","bh-sala-chat");
    var lst=el("div","bh-sala-chat-list");lst.setAttribute("aria-live","polite");lst.setAttribute("aria-label","Mensagens do time");
    wrap.appendChild(lst);
    var form=el("form","bh-sala-chat-form");
    var inp=el("input","bh-sala-search");inp.type="text";inp.maxLength=300;inp.autocomplete="off";
    inp.placeholder="Mensagem para o time";inp.setAttribute("aria-label","Mensagem para o time");inp.value=chat.draft;
    inp.addEventListener("input",function(){chat.draft=inp.value;});
    var send=btn("Enviar","bh-sala-chat-send");send.type="submit";
    form.appendChild(inp);form.appendChild(send);
    form.addEventListener("submit",function(e){
      e.preventDefault();var text=inp.value.trim();if(!text||send.disabled)return;
      send.disabled=true;
      api("POST","/api/salas/"+roomId+"/chat",{texto:text}).then(function(){inp.value="";chat.draft="";chat.stick=true;return load();})
        .catch(fail).then(function(){send.disabled=false;inp.focus();});
    });
    wrap.appendChild(form);
    wrap.appendChild(el("small","bh-sala-chat-note","Só o seu time vê este chat."));
    s.appendChild(wrap);
    chat.list=lst;chat.input=inp;
  }
  function renderChat(){
    if(!data||!data.chat)return;
    var msgs=data.chat,last=msgs.length?msgs[msgs.length-1].id:0;
    if(chat.seen<0)chat.seen=last;
    var open=sideTab==="chat"&&chat.list;
    if(open)chat.seen=last;
    if(chat.badge){
      var unread=msgs.filter(function(m){return m.id>chat.seen&&!m.mine;}).length;
      chat.badge.hidden=!unread;chat.badge.textContent=unread>9?"9+":String(unread);
    }
    if(tlUnread){var un=msgs.filter(function(m){return m.id>chat.seen&&!m.mine;}).length;tlUnread.hidden=!un||Boolean(open);tlUnread.textContent=un>9?"9+":String(un);}
    if(!open||chat.shown===last)return;
    var L=chat.list,near=L.scrollHeight-L.scrollTop-L.clientHeight<60||chat.shown<0||chat.stick;
    chat.stick=false;chat.shown=last;L.textContent="";
    if(!msgs.length){L.appendChild(el("p","bh-sala-muted","Nenhuma mensagem ainda. Combinem a estratégia por aqui."));return;}
    msgs.forEach(function(m){
      var row=el("div","bh-sala-msg"+(m.mine?" is-mine":"")+(m.system?" is-sys":""));
      var top=el("span","bh-sala-msg-top");top.appendChild(el("b",null,m.mine?"Você":m.who));
      var d=new Date(m.at);top.appendChild(el("small",null,d.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})));
      row.appendChild(top);row.appendChild(el("span","bh-sala-msg-text",m.text));L.appendChild(row);
    });
    if(near)L.scrollTop=L.scrollHeight;
  }
  function sendInvites(){
    var ids=Object.keys(list.picked);if(!ids.length)return;
    api("POST","/api/salas/"+roomId+"/convidar",{ids:ids}).then(function(r){
      list.picked={};
      if(r.sent.length)toast(r.sent.length===1?"Convite enviado! Ele tem 15 segundos para aceitar.":r.sent.length+" convites enviados! Quem aceitar primeiro entra.");
      if(r.skipped.length&&!r.sent.length)toast("Não enviado: "+r.skipped[0].reason,true);
      load();loadList();
    }).catch(fail);
  }
  function renderAdd(s){
    s.appendChild(el("p","bh-sala-muted","Busque pelo nick ou ID de qualquer jogo, ou pelo nome da conta. O amigo vale para todos os jogos: depois que ele aceitar, aparece aqui para chamar."));
    var input=el("input","bh-sala-search");input.type="search";input.placeholder="Nick, ID do jogo ou nome";input.setAttribute("aria-label","Nick, ID do jogo ou nome");s.appendChild(input);
    var res=el("div","bh-sala-rows");s.appendChild(res);
    var t=null;
    input.addEventListener("input",function(){clearTimeout(t);t=setTimeout(function(){
      var q=input.value.trim();res.textContent="";if(q.length<2)return;
      api("GET","/api/social/"+encodeURIComponent(game)+"/buscar?q="+encodeURIComponent(q)).then(function(r){
        if(!r.players.length){res.appendChild(el("p","bh-sala-muted","Ninguém encontrado."));return;}
        r.players.forEach(function(p){
          var row=el("div","bh-sala-row");row.appendChild(face(p,"bh-sala-rowface"));var nm=el("span","bh-sala-rowname");nm.appendChild(el("b",null,p.name));row.appendChild(nm);
          var label={none:"+ Adicionar",sent:"Enviado ✓",friend:"Já é amigo",received:"Aceitar"}[p.relation];
          var b=btn(label,"bh-sala-mini");b.disabled=p.relation==="sent"||p.relation==="friend";
          b.addEventListener("click",function(){api("POST","/api/social/amigos",{alvo:p.id}).then(function(x){b.textContent=x.status==="friend"?"Amigos ✓":"Enviado ✓";b.disabled=true;}).catch(fail);});
          row.appendChild(b);res.appendChild(row);
        });
      }).catch(fail);
    },300);});
    input.focus();
  }

  // ---- janelas ----
  function modal(title,sub){
    var m=ui.modal;m.textContent="";m.hidden=false;inv=null;
    var card=el("div","bh-sala-dialog");card.setAttribute("role","dialog");card.setAttribute("aria-modal","true");card.setAttribute("aria-label",title);
    var top=el("div","bh-sala-dialog-top");var tt=el("div");tt.appendChild(el("b",null,title));if(sub)tt.appendChild(el("small",null,sub));top.appendChild(tt);
    var x=el("button","bh-chat-x","×");x.type="button";x.setAttribute("aria-label","Fechar");x.addEventListener("click",closeModal);top.appendChild(x);
    card.appendChild(top);m.appendChild(card);
    // Clicar fora não fecha (dono, 2026-12-10: atrapalhava digitar os valores); só o × ou Esc.
    m.onclick=null;
    return card;
  }
  function closeModal(){inv=null;ui.modal.hidden=true;ui.modal.textContent="";ui.modal.classList.remove("is-locked");}
  // Janela travada (inscrição, dono 2026-12-11): sem ×, sem Esc; só sai pelos botões dela.
  document.addEventListener("keydown",function(ev){if(ev.key==="Escape"&&!ui.modal.hidden&&!ui.modal.classList.contains("is-locked"))closeModal();});
  function openPrize(next,ro){
    var t=data.tournament;
    var card=modal(ro?"Divisão do prêmio":"Como dividir o prêmio?",(t.prize_cents?"Se vocês ganharem "+money(t.prize_cents):"Se vocês ganharem")+" · todos do time veem essa divisão");
    var mode=data.room.prize_mode||"equal",pct=data.room.owner_pct||20;
    // Divisão do prêmio (dono, 2026-12-11): abas curtas; Igual/Capitão em pilhas de moedas, Patrocínio em pizza.
    var COR=["#a78bfa","#38bdf8","#4ade80","#f472b6","#facc15","#fb923c","#22d3ee","#e879f9"];
    var seg=el("div","bh-sala-seg");seg.setAttribute("role","tablist");card.appendChild(seg);
    var viz=el("div","bh-sala-viz");card.appendChild(viz);
    var adv=el("div","bh-sala-adv");card.appendChild(adv);
    var tits=data.slots.filter(function(s){return !s.reserve;});
    var NS="http://www.w3.org/2000/svg";
    function shares(){
      var n=t.titulares||tits.length||1;
      return tits.map(function(s,i){return mode==="captain"?(i===0?100:0):mode==="advanced"?(100-pct)/n+(i===0?pct:0):100/n;});
    }
    function valor(share){return t.prize_cents?money(Math.round(t.prize_cents*share/100)):(Math.round(share*10)/10)+"%";}
    function nome(s){return s.member?s.member.name:s.label.replace("Titular","Vaga");}
    function draw(){
      seg.textContent="";seg.hidden=Boolean(ro);
      if(!ro)[["equal","Igual"],["captain","Capitão"],["advanced","Patrocínio"]].forEach(function(o){
        var b=el("button","bh-sala-segb",o[1]);b.type="button";b.setAttribute("role","tab");b.setAttribute("aria-selected",mode===o[0]?"true":"false");
        b.addEventListener("click",function(){mode=o[0];draw();});seg.appendChild(b);
      });
      adv.textContent="";adv.hidden=mode!=="advanced"||Boolean(ro);
      if(mode==="advanced"&&!ro){
        var lab=el("label","bh-sala-advlabel");lab.appendChild(el("span",null,"Sua parte extra (patrocinador)"));var out=el("b",null,pct+"%");lab.appendChild(out);adv.appendChild(lab);
        var range=el("input","bh-sala-range");range.type="range";range.min="0";range.max="90";range.step="5";range.value=String(pct);range.setAttribute("aria-label","Parte extra do capitão em porcentagem");
        range.addEventListener("input",function(){pct=Number(range.value);out.textContent=pct+"%";drawViz();});adv.appendChild(range);
      }
      drawViz();
    }
    function drawViz(){
      viz.textContent="";var sh=shares();
      viz.className="bh-sala-viz is-"+(mode==="advanced"?"pizza":"pilhas");
      if(mode==="advanced"){
        var svg=document.createElementNS(NS,"svg");svg.setAttribute("viewBox","0 0 190 190");svg.setAttribute("class","bh-sala-pizza");svg.setAttribute("aria-hidden","true");
        var r=70,c=2*Math.PI*r,o=0;
        sh.forEach(function(p,i){if(p<=0)return;var ci=document.createElementNS(NS,"circle");
          ci.setAttribute("r",r);ci.setAttribute("cx",95);ci.setAttribute("cy",95);ci.setAttribute("fill","none");ci.setAttribute("stroke",COR[i%COR.length]);ci.setAttribute("stroke-width",26);
          ci.setAttribute("stroke-dasharray",Math.max(0,c*p/100-3)+" "+c);ci.setAttribute("stroke-dashoffset",-c*o/100);ci.setAttribute("transform","rotate(-90 95 95)");svg.appendChild(ci);o+=p;});
        var t1=document.createElementNS(NS,"text");t1.setAttribute("x",95);t1.setAttribute("y",t.prize_cents?92:100);t1.setAttribute("text-anchor","middle");t1.setAttribute("class","bh-sala-pizza-v");
        t1.textContent=t.prize_cents?money(t.prize_cents).replace(",00",""):"100%";svg.appendChild(t1);
        var t2=document.createElementNS(NS,"text");t2.setAttribute("x",95);t2.setAttribute("y",114);t2.setAttribute("text-anchor","middle");t2.setAttribute("class","bh-sala-pizza-l");t2.textContent="prêmio";svg.appendChild(t2);
        viz.appendChild(svg);
        var leg=el("div","bh-sala-leg");
        tits.forEach(function(s,i){var row=el("div","bh-sala-legrow");var f=face(s.member||{name:"?"},"bh-sala-rowface");f.style.boxShadow="0 0 0 2px "+COR[i%COR.length];row.appendChild(f);
          row.appendChild(el("span",null,nome(s)));row.appendChild(el("b",null,valor(sh[i])));leg.appendChild(row);});
        viz.appendChild(leg);
      }else{
        var max=Math.max.apply(null,sh)||1;
        tits.forEach(function(s,i){
          var col=el("div","bh-sala-pilha");var st=el("span","bh-sala-moedas");st.setAttribute("aria-hidden","true");
          var n=sh[i]<=0?0:Math.max(1,Math.round(sh[i]/max*(mode==="captain"?12:4)));
          for(var k=0;k<n;k++)st.appendChild(el("i"));
          col.appendChild(st);col.appendChild(el("b",sh[i]>0?"":"is-zero",sh[i]>0?valor(sh[i]):"—"));
          var f=face(s.member||{name:"?"},"bh-sala-rowface");f.style.boxShadow="0 0 0 2px "+COR[i%COR.length];col.appendChild(f);
          col.appendChild(el("small",null,nome(s)));viz.appendChild(col);
        });
      }
    }
    draw();
    if(ro){card.appendChild(el("p","bh-sala-muted bh-tl-ro",data.room.prize_mode?(data.me.captain?"Depois que alguém paga, a divisão não muda mais.":"Só o capitão muda a divisão, antes de alguém pagar."):"O capitão ainda vai escolher como dividir."));return;}
    var save=btn("Salvar divisão","bh-sala-save");save.addEventListener("click",function(){
      save.disabled=true;api("POST","/api/salas/"+roomId+"/premio",{modo:mode,dono:pct}).then(function(){closeModal();return load();}).then(function(){
        // Sala nova (dono, 2026-12-11): depois de salvar o prêmio, já pergunta como pagar a inscrição.
        if(next&&data&&data.me.captain&&data.room.status==="open"&&data.tournament.fee_cents>0&&!(data.paid_cents>0))openValues(true);
      }).catch(function(e){save.disabled=false;fail(e);});
    });
    card.appendChild(save);
  }
  function openPay(){
    // Pagar a parte (dono, 12 Dez 2026): o jogador escolhe saldo da carteira (na hora) ou Pix (Mercado Pago).
    var t=data.tournament,owes=data.me.owes,saldo=data.wallet?data.wallet.available:0;
    var card=modal("Pagar sua parte","Inscrição de "+money(t.fee_cents)+" dividida no time");
    var top=el("div","bh-sala-paytop");top.appendChild(el("small",null,"Sua parte"));top.appendChild(el("b","bh-sala-paybig",money(owes)));
    top.appendChild(el("span","bh-sala-muted","A sala atualiza sozinha quando o pagamento cai."));card.appendChild(top);
    var done=function(r){closeModal();toast(r&&r.confirmed?"Pago! Todo mundo pagou: o time está na chave.":"Pago! Esperando o resto do time.");load();};
    if(data.simulated){
      card.appendChild(el("p","bh-sala-testnote","Versão de teste: este pagamento é simulado e nenhum dinheiro é cobrado."));
      var pay=btn("Pagar (teste) · "+money(owes),"bh-sala-save");
      pay.addEventListener("click",function(){pay.disabled=true;api("POST","/api/salas/"+roomId+"/pagar").then(done).catch(function(e){pay.disabled=false;fail(e);});});
      card.appendChild(pay);return;
    }
    var opts=el("div","bh-sala-paywho");
    var enough=saldo>=owes;
    var w=el("button","bh-sala-payopt");w.type="button";
    w.appendChild(el("span","bh-sala-payic","👛"));var wx=el("span");wx.appendChild(el("b",null,"Saldo da carteira"));
    wx.appendChild(el("small",null,enough?"Você tem "+money(saldo)+" · paga na hora":"Saldo "+money(saldo)+" · falta "+money(owes-saldo)));w.appendChild(wx);
    if(!enough)w.disabled=true;
    w.addEventListener("click",function(){w.disabled=true;p.disabled=true;api("POST","/api/salas/"+roomId+"/pagar").then(done).catch(function(e){w.disabled=!enough;p.disabled=false;fail(e);});});
    var p=el("button","bh-sala-payopt");p.type="button";
    p.appendChild(el("span","bh-sala-payic","⚡"));var px=el("span");px.appendChild(el("b",null,"Pix"));
    px.appendChild(el("small",null,"Abre o Mercado Pago com "+money(owes)+" · cai em segundos"));p.appendChild(px);
    p.addEventListener("click",function(){p.disabled=true;w.disabled=true;
      api("POST","/api/salas/"+roomId+"/pagar-pix").then(function(r){
        if(r&&r.url){location.href=r.url;return;}
        done(r);
      }).catch(function(e){p.disabled=false;w.disabled=!enough;fail(e);});});
    // Vale-inscrição ganho numa Box (dono, 2 Jan 2027): cobre a parte inteira, sem troco.
    var cupomVale=data.wallet&&data.wallet.vale;
    if(cupomVale){
      var g=el("button","bh-sala-payopt");g.type="button";
      g.appendChild(el("span","bh-sala-payic","🎟️"));var gx=el("span");gx.appendChild(el("b",null,"Vale-inscrição de "+money(cupomVale)));
      gx.appendChild(el("small",null,cupomVale>owes?"Paga a sua parte. O que sobra do vale não volta":"Paga a sua parte, sem usar o saldo"));g.appendChild(gx);
      g.addEventListener("click",function(){g.disabled=true;w.disabled=true;p.disabled=true;
        api("POST","/api/salas/"+roomId+"/pagar",{vale:true}).then(done).catch(function(e){g.disabled=false;w.disabled=!enough;p.disabled=false;fail(e);});});
      opts.appendChild(g);
    }
    opts.appendChild(w);opts.appendChild(p);card.appendChild(opts);
    card.appendChild(el("p","bh-sala-muted bh-sala-paynote","Se o time for cancelado ou recusado antes do campeonato, o valor volta para a sua carteira."));
  }
  function openValues(fromPrize){
    // "Quem paga a inscrição?" (dono, 2026-12-11, layout 8): âmbar para não parecer o prêmio,
    // três cards grandes, passo 2 de 2 quando vem da sala nova, e só fecha pelos botões.
    var t=data.tournament;
    var card=modal("Quem paga a inscrição?");
    ui.modal.classList.add("is-locked");card.classList.add("bh-sala-insc");card.textContent="";
    if(fromPrize){
      var st=el("div","bh-sala-steps");var s1=el("span","bh-sala-step is-ok");s1.appendChild(el("i",null,"✓"));s1.appendChild(document.createTextNode("Prêmio"));
      var s2=el("span","bh-sala-step is-now");s2.appendChild(el("i",null,"2"));s2.appendChild(document.createTextNode("Inscrição"));
      st.appendChild(s1);st.appendChild(el("span","bh-sala-stepln"));st.appendChild(s2);card.appendChild(st);
    }
    var hd=el("div","bh-sala-insc-hd");hd.appendChild(el("span","bh-sala-insc-ic","🎟️"));
    var hx=el("div");hx.appendChild(el("b",null,"Quem paga a inscrição?"));hx.appendChild(el("small",null,money(t.fee_cents)+" por time · antes do jogo · só os titulares pagam"));hd.appendChild(hx);card.appendChild(hd);
    var mode=data.room.pay_mode||"equal";
    var n=t.titulares,base=Math.floor(t.fee_cents/n),extra=t.fee_cents-base*n;
    var opts=el("div","bh-sala-insc-opts");card.appendChild(opts);
    var vals=el("div","bh-sala-vals");card.appendChild(vals);
    var tits=data.slots.filter(function(s){return !s.reserve&&s.member;});
    var custom={};tits.forEach(function(s){custom[s.member.id]=s.member.owes;});
    var sum=el("p","bh-sala-muted");
    function draw(){
      opts.textContent="";
      [["equal","🤝","Racha igual",money(base),"cada titular"],["captain","👑","Eu pago",money(t.fee_cents),"só o capitão"],["custom","✍️","Livre","—","você define"]].forEach(function(o){
        var b=el("button","bh-sala-insc-opt");b.type="button";b.setAttribute("aria-pressed",mode===o[0]?"true":"false");
        b.appendChild(el("span","bh-sala-insc-oic",o[1]));b.appendChild(el("b",null,o[2]));b.appendChild(el("strong",null,o[3]));b.appendChild(el("small",null,o[4]));
        b.addEventListener("click",function(){mode=o[0];draw();});opts.appendChild(b);
      });
      vals.textContent="";vals.hidden=mode!=="custom";
      if(mode==="custom"){
        tits.forEach(function(s){
          var m=s.member,row=el("label","bh-sala-prevrow");row.appendChild(face(m,"bh-sala-rowface"));row.appendChild(el("span",null,m.name));
          var inp=el("input","bh-sala-money");inp.type="number";inp.min="0";inp.step="0.01";inp.value=(custom[m.id]/100).toFixed(2);inp.setAttribute("aria-label","Valor de "+m.name);
          inp.addEventListener("input",function(){custom[m.id]=Math.round(Number(inp.value||0)*100);total();});row.appendChild(inp);vals.appendChild(row);
        });
        vals.appendChild(sum);total();
      }
    }
    function total(){
      var s=Object.keys(custom).reduce(function(a,k){return a+custom[k];},0);
      sum.textContent="Soma: "+money(s)+" de "+money(t.fee_cents)+(s===t.fee_cents?" ✓":" · precisa dar exatamente o valor");
    }
    draw();
    var foot=el("div","bh-sala-insc-foot");
    var back=el("button","bh-sala-insc-back",fromPrize?"← Prêmio":"Cancelar");back.type="button";
    back.addEventListener("click",function(){closeModal();if(fromPrize)openPrize(true);});
    var save=el("button","bh-sala-insc-save",fromPrize?"Salvar e continuar":"Salvar");save.type="button";
    save.addEventListener("click",function(){
      save.disabled=true;api("POST","/api/salas/"+roomId+"/pagamento-modo",{modo:mode,valores:custom}).then(function(){closeModal();load();}).catch(function(e){save.disabled=false;fail(e);});
    });
    foot.appendChild(back);foot.appendChild(save);card.appendChild(foot);
    card.appendChild(el("p","bh-sala-insc-lock","🔒 Essa janela só fecha pelos botões"));
    save.focus();
  }
  var rename=root.querySelector("[data-sala-rename]");
  if(rename)rename.addEventListener("click",function(){
    var card=modal("Nome do time");var inp=el("input","bh-sala-search");inp.maxLength=32;inp.value=data?data.room.name:"";inp.setAttribute("aria-label","Nome do time");card.appendChild(inp);
    var save=btn("Salvar nome","bh-sala-save");save.addEventListener("click",function(){api("POST","/api/salas/"+roomId+"/nome",{nome:inp.value}).then(function(){closeModal();load();}).catch(fail);});card.appendChild(save);inp.focus();
  });
  var copy=root.querySelector("[data-sala-copy]");
  if(copy)copy.addEventListener("click",function(){
    var code=copy.getAttribute("data-sala-copy");
    // O código nunca aparece na tela (streamer em live): só vai para a área de transferência.
    var done=function(){toast("Código copiado! Cole para o seu squad entrar pelo “Tenho código”.");
      clearTimeout(copy._t);copy.classList.add("is-ok");copy.textContent="Copiado!";
      copy._t=setTimeout(function(){copy.classList.remove("is-ok");copy.textContent="⧉";},1800);};
    var fail=function(){toast("Não deu para copiar. Tente de novo.");};
    if(navigator.clipboard)navigator.clipboard.writeText(code).then(done,fail);else fail();
  });
  // Código oculto por padrão; o olhinho mostra e esconde (dono, 2026-12-03). Copiar funciona oculto.
  var eye=root.querySelector("[data-sala-eye]"),codeText=root.querySelector("[data-sala-code-text]");
  if(eye&&codeText&&copy)eye.addEventListener("click",function(){
    var on=eye.getAttribute("aria-pressed")!=="true";
    eye.setAttribute("aria-pressed",on?"true":"false");
    eye.setAttribute("aria-label",on?"Esconder o código":"Mostrar o código");eye.title=eye.getAttribute("aria-label");
    codeText.textContent=on?copy.getAttribute("data-sala-copy"):codeText.getAttribute("data-masked");
    codeText.classList.toggle("is-open",on);
  });
  // Acabou de criar o time: abre a configuração da premiação (dono, 2026-12-03).
  var justCreated=/[?&]novo=1\b/.test(location.search);
  if(justCreated)try{history.replaceState(null,"",location.pathname+location.hash);}catch(_){}
  var askedPrize=false;
  var prevRender=render;
  render=function(){prevRender();if(justCreated&&!askedPrize&&data&&data.me.captain&&data.room.status==="open"&&!data.room.prize_mode&&!(data.paid_cents>0)){askedPrize=true;openPrize(true);}};
  start();
  document.addEventListener("visibilitychange",function(){if(!document.hidden)load();});
})();
