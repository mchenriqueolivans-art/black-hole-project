/*
 * Bolha do chat (dono, 2026-12-01): só na página de um jogo (/jogo/:id), para quem está
 * logado. Amigos e guilda SÃO DAQUELE JOGO. Abas Amigos e Guilda, adicionar amigo por
 * nick/ID, pedidos recebidos, conversa e canal da guilda. Atualiza por consulta periódica.
 */
(function(){
  "use strict";
  // Página do jogo (.bh-ga) ou sala do time ([data-chat-game], dono 2026-12-02).
  var area=document.querySelector(".bh-ga[data-game]")||document.querySelector("[data-chat-game]");
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  var meMeta=document.querySelector('meta[name="bh-me"]');
  if(!area||!csrfMeta||!window.fetch)return;
  var game=area.getAttribute("data-chat-game")||area.getAttribute("data-game"),csrf=csrfMeta.getAttribute("content"),me=meMeta?meMeta.getAttribute("content"):"";
  var gameName=area.getAttribute("data-chat-name")||(area.querySelector("h1")||{}).textContent||"este jogo";
  function api(method,url,body){
    var opt={method:method,headers:{"X-CSRF-Token":csrf,"Accept":"application/json"},credentials:"same-origin"};
    if(method!=="GET"&&method!=="DELETE"){opt.headers["Content-Type"]="application/json";opt.body=JSON.stringify(body||{});}
    return fetch(url,opt).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.message||"Falha");return j;});});
  }
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function avatar(p,size){
    var s=el("span","bh-chat-av");s.setAttribute("data-size",size||"md");
    if(p.avatar){var i=el("img");i.src=p.avatar;i.alt="";i.referrerPolicy="no-referrer";s.appendChild(i);}else s.textContent=(p.name||"?").charAt(0);
    if(p.online!=null){var d=el("i","bh-chat-dot");d.setAttribute("data-on",p.online?"1":"0");s.appendChild(d);}
    return s;
  }
  var base="/api/social/"+encodeURIComponent(game);
  var bubble=el("button","bh-chat-bubble");bubble.type="button";bubble.setAttribute("aria-label","Abrir chat de amigos e guilda");
  bubble.appendChild(el("span","bh-chat-bubble-ico","💬"));
  var badge=el("i","bh-chat-badge");badge.hidden=true;bubble.appendChild(badge);
  var win=el("section","bh-chat-win");win.hidden=true;win.setAttribute("aria-label","Chat de "+gameName);
  document.body.appendChild(win);document.body.appendChild(bubble);
  var state={tab:"friends",view:"list",target:null,last:0,poll:null};

  function setBadge(n){lastSummary=Date.now();badge.hidden=!n;badge.textContent=n>9?"9+":String(n);}
  function summary(){
    if(document.hidden)return;
    api("GET",base+"/resumo").then(function(r){setBadge((r.summary.unread||0)+(r.summary.requests||0));}).catch(function(){});
  }
  summary();
  // ---- tempo real (servidor do chat, 2026-12-01) ----------------------------------------
  // Uma conexão por aba recebe avisos curtos ("chegou algo"); aí o chat busca no site.
  // Sem conexão, tudo continua como antes (consultas periódicas).
  var live={on:false,es:null,retry:0};
  var lastSummary=0;
  setInterval(function(){if(!live.on||Date.now()-lastSummary>60000)summary();},8000);
  function onAviso(ev){
    var d={};try{d=JSON.parse(ev.data)||{};}catch(e){}
    if(d.game&&d.game!==game)return;
    summary();
    if(!win.hidden){
      if(state.reload)state.reload();
      else if(state.view==="list")draw();
    }
  }
  function connect(){
    if(!window.EventSource||document.hidden)return;
    api("GET","/api/social/tempo-real").then(function(r){
      if(!r.enabled)return;
      var es=new EventSource(r.url+"/stream?t="+encodeURIComponent(r.token));
      live.es=es;
      es.addEventListener("pronto",function(){live.on=true;live.retry=0;});
      es.addEventListener("aviso",onAviso);
      es.onerror=function(){
        // A senha de 2 min vence: em vez de reconectar com ela, pede uma nova.
        es.close();live.on=false;live.es=null;
        live.retry=Math.min(60000,(live.retry||2000)*2);
        setTimeout(connect,live.retry);
      };
    }).catch(function(){});
  }
  connect();
  document.addEventListener("visibilitychange",function(){
    if(document.hidden){if(live.es){live.es.close();live.es=null;live.on=false;}}
    else if(!live.es){connect();summary();}
  });

  function stopPoll(){state.reload=null;if(state.poll){clearInterval(state.poll);state.poll=null;}}
  function header(){
    var tabs=el("div","bh-chat-tabs");
    [["friends","Amigos"],["guild","Guilda"]].forEach(function(t){
      var b=el("button",null,t[1]);b.type="button";b.setAttribute("aria-pressed",state.tab===t[0]?"true":"false");
      b.addEventListener("click",function(){state.tab=t[0];state.view=t[0]==="guild"?"guild":"list";state.target=t[0]==="guild"?"guild":null;draw();});
      tabs.appendChild(b);
    });
    var x=el("button","bh-chat-x","×");x.type="button";x.setAttribute("aria-label","Fechar chat");x.addEventListener("click",toggle);
    var top=el("div","bh-chat-head");top.appendChild(el("b",null,gameName));top.appendChild(x);
    var wrap=el("div");wrap.appendChild(top);wrap.appendChild(tabs);return wrap;
  }
  function draw(){
    stopPoll();win.textContent="";win.appendChild(header());
    if(state.view==="chat"||state.view==="guild")return drawChat();
    if(state.view==="add")return drawAdd();
    drawList();
  }
  function drawList(){
    var box=el("div","bh-chat-list");win.appendChild(box);
    var add=el("button","bh-btn bh-chat-addbtn","+ Adicionar amigo");add.type="button";add.setAttribute("data-variant","ghost");
    add.addEventListener("click",function(){state.view="add";draw();});
    box.appendChild(add);
    var loading=el("p","bh-chat-empty","Carregando…");box.appendChild(loading);
    api("GET",base+"/amigos").then(function(r){
      loading.remove();
      if(r.received&&r.received.length){
        box.appendChild(el("span","bh-chat-sec","Pedidos de amizade · "+r.received.length));
        r.received.forEach(function(p){
          var row=el("div","bh-chat-row");row.appendChild(avatar(p));var name=el("span","bh-chat-name");name.appendChild(el("b",null,p.name));name.appendChild(el("small",null,"quer ser seu amigo"));row.appendChild(name);
          var ok=el("button","bh-chat-mini","Aceitar");ok.type="button";var no=el("button","bh-chat-mini","Recusar");no.type="button";no.setAttribute("data-variant","ghost");
          ok.addEventListener("click",function(){api("POST",base+"/amigos/"+p.id+"/responder",{aceitar:true}).then(draw).catch(alertErr);});
          no.addEventListener("click",function(){api("POST",base+"/amigos/"+p.id+"/responder",{aceitar:false}).then(draw).catch(alertErr);});
          row.appendChild(ok);row.appendChild(no);box.appendChild(row);
        });
      }
      var on=r.friends.filter(function(f){return f.online;}).length;
      box.appendChild(el("span","bh-chat-sec","Amigos em "+gameName+" · "+on+" online"));
      if(!r.friends.length)box.appendChild(el("p","bh-chat-empty","Nenhum amigo neste jogo ainda. Adicione pelo nick ou ID do jogo."));
      r.friends.forEach(function(p){
        var row=el("button","bh-chat-row bh-chat-row--btn");row.type="button";row.appendChild(avatar(p));
        var name=el("span","bh-chat-name");name.appendChild(el("b",null,p.name));name.appendChild(el("small",null,p.online?"online":"offline"));row.appendChild(name);
        if(p.unread){row.appendChild(el("i","bh-chat-count",String(p.unread)));}
        row.addEventListener("click",function(){state.view="chat";state.target=p;draw();});
        box.appendChild(row);
      });
      if(r.sent&&r.sent.length)box.appendChild(el("p","bh-chat-empty","Pedidos enviados: "+r.sent.map(function(p){return p.name;}).join(", ")));
    }).catch(function(e){loading.textContent=e.message;});
  }
  function drawAdd(){
    var box=el("div","bh-chat-list");win.appendChild(box);
    var back=el("button","bh-chat-back","← Amigos");back.type="button";back.addEventListener("click",function(){state.view="list";draw();});box.appendChild(back);
    box.appendChild(el("b",null,"Adicionar amigo em "+gameName));
    box.appendChild(el("p","bh-chat-empty","Busque pelo nick ou pelo ID de "+gameName+"."));
    var input=el("input","bh-chat-input");input.type="search";input.maxLength=40;input.placeholder="Nick ou ID do jogo";input.setAttribute("aria-label","Nick ou ID do jogo");
    box.appendChild(input);
    var results=el("div","bh-chat-results");box.appendChild(results);
    var t=null;
    input.addEventListener("input",function(){clearTimeout(t);t=setTimeout(search,300);});
    function search(){
      var q=input.value.trim();results.textContent="";
      if(q.length<2)return;
      api("GET",base+"/buscar?q="+encodeURIComponent(q)).then(function(r){
        if(!r.players.length){results.appendChild(el("p","bh-chat-empty","Ninguém com esse nick ou ID em "+gameName+"."));return;}
        r.players.forEach(function(p){
          var row=el("div","bh-chat-row");row.appendChild(avatar(p));var name=el("span","bh-chat-name");name.appendChild(el("b",null,p.name));row.appendChild(name);
          var label={none:"+ Adicionar",sent:"Enviado ✓",friend:"Já é amigo",received:"Aceitar"}[p.relation];
          var b=el("button","bh-chat-mini",label);b.type="button";b.disabled=p.relation==="sent"||p.relation==="friend";
          b.addEventListener("click",function(){api("POST",base+"/amigos",{alvo:p.id}).then(function(x){b.textContent=x.status==="friend"?"Amigos ✓":"Enviado ✓";b.disabled=true;}).catch(alertErr);});
          row.appendChild(b);results.appendChild(row);
        });
      }).catch(function(e){results.appendChild(el("p","bh-chat-empty",e.message));});
    }
    input.focus();
  }
  function drawChat(){
    state.menu=null;
    var guild=state.view==="guild";
    var target=guild?"guild":state.target.id;
    var head=el("div","bh-chat-convhead");
    if(!guild){var back=el("button","bh-chat-back","←");back.type="button";back.setAttribute("aria-label","Voltar");back.addEventListener("click",function(){state.view="list";draw();});head.appendChild(back);head.appendChild(avatar(state.target,"sm"));}
    var title=el("span","bh-chat-name");head.appendChild(title);
    if(!guild){
      var more=el("details","bh-chat-more");var sum=el("summary",null,"⋯");sum.setAttribute("aria-label","Mais opções");more.appendChild(sum);
      var menu=el("div","bh-chat-menu");
      var rm=el("button",null,"Desfazer amizade");rm.type="button";
      rm.addEventListener("click",function(){api("DELETE",base+"/amigos/"+state.target.id).then(function(){state.view="list";draw();}).catch(alertErr);});
      var bl=el("button","is-danger","Bloquear");bl.type="button";
      bl.addEventListener("click",function(){if(!window.confirm("Bloquear "+state.target.name+"? Ele não vai mais te chamar nem mandar mensagem."))return;api("POST","/api/bloqueios/"+state.target.id).then(function(){state.view="list";draw();}).catch(alertErr);});
      menu.appendChild(rm);menu.appendChild(bl);more.appendChild(menu);head.appendChild(more);
      state.menu=menu;
      title.appendChild(el("b",null,state.target.name));title.appendChild(el("small",null,state.target.online?"online":"offline"));
    }
    win.appendChild(head);
    var list=el("div","bh-chat-msgs");win.appendChild(list);
    var form=el("form","bh-chat-form");var input=el("input","bh-chat-input");input.maxLength=500;input.autocomplete="off";
    input.placeholder=guild?"Mensagem para a guilda":"Mensagem";input.setAttribute("aria-label","Mensagem");
    var send=el("button","bh-chat-send","➤");send.type="submit";send.setAttribute("aria-label","Enviar");
    form.appendChild(input);form.appendChild(send);win.appendChild(form);
    if(guild){
      api("GET",base+"/amigos").then(function(r){
        if(!r.guild){list.textContent="";list.appendChild(el("p","bh-chat-empty","Você não está em uma guilda de "+gameName+". Crie ou entre em uma na seção Guildas desta página."));form.hidden=true;stopPoll();return;}
        title.appendChild(el("b",null,"#geral · "+r.guild.name));
        title.appendChild(el("small",null,(r.members.filter(function(m){return m.online;}).length+1)+" online de "+(r.members.length+1)));
      }).catch(function(){});
    }
    state.last=0;
    function load(){
      state.lastLoad=Date.now();
      api("GET",base+"/chat/"+target+"?depois="+state.last).then(function(r){
        var near=list.scrollHeight-list.scrollTop-list.clientHeight<60;
        if(!guild&&state.menu&&!state.menu.querySelector("[data-guild-invite]")&&r.invite&&!r.invite.inGuild){
          var gb=el("button",null,r.invite.pending?"Convite para a guilda enviado":"Convidar para a guilda ["+r.invite.guild.tag+"]");
          gb.type="button";gb.setAttribute("data-guild-invite","");gb.disabled=Boolean(r.invite.pending);
          gb.addEventListener("click",function(){api("POST",base+"/chat/"+target+"/convite-guilda").then(function(){gb.textContent="Convite para a guilda enviado";gb.disabled=true;load();}).catch(alertErr);});
          state.menu.insertBefore(gb,state.menu.firstChild);
        }
        r.messages.forEach(function(m){
          state.last=Math.max(state.last,m.id);
          var row=el("div","bh-chat-msg");if(m.mine)row.classList.add("is-mine");
          if(guild&&!m.mine){row.appendChild(avatar(m.from,"sm"));}
          var b=el("div","bh-chat-bub");
          if(guild&&!m.mine)b.appendChild(el("b",null,m.from.name));
          if(m.kind==="guild_invite"&&m.invite){
            b.classList.add("bh-chat-invite");
            var gi=m.invite;
            b.appendChild(el("span",null,gi.guild?"Convite para a guilda ["+gi.guild.tag+"] "+gi.guild.name:"Convite de guilda"));
            if(gi.canAnswer){
              var acts=el("span","bh-chat-invite-acts");
              var yes=el("button","bh-chat-mini","Aceitar");yes.type="button";
              var no=el("button","bh-chat-mini","Recusar");no.type="button";no.setAttribute("data-variant","ghost");
              yes.addEventListener("click",function(){api("POST","/api/social/convites-guilda/"+gi.id,{aceitar:true}).then(function(x){window.alert("Você entrou na guilda "+(x.guild?x.guild.name:"")+"!");draw();}).catch(alertErr);});
              no.addEventListener("click",function(){api("POST","/api/social/convites-guilda/"+gi.id,{aceitar:false}).then(draw).catch(alertErr);});
              acts.appendChild(yes);acts.appendChild(no);b.appendChild(acts);
            }else{
              b.appendChild(el("small","bh-chat-invite-state",{pending:"aguardando resposta",accepted:"aceito ✓",declined:"recusado",expired:"vencido",cancelled:"não vale mais"}[gi.status]||""));
            }
          }else{
            var txt=el("span",null,m.body);if(m.kind==="removed")txt.className="bh-chat-removed";b.appendChild(txt);
          }
          if(!m.mine&&m.kind!=="removed"){
            var flag=el("button","bh-chat-flag","⚑");flag.type="button";flag.title="Denunciar mensagem";flag.setAttribute("aria-label","Denunciar mensagem");
            flag.addEventListener("click",function(){
              var why=window.prompt("Denunciar esta mensagem para a organização? Conte o motivo (opcional):","");
              if(why===null)return;
              api("POST","/api/social/mensagens/"+m.id+"/denunciar",{motivo:why}).then(function(){window.alert("Denúncia enviada. A organização vai analisar.");}).catch(alertErr);
            });
            b.appendChild(flag);
          }
          var d=new Date(m.at);b.appendChild(el("small",null,d.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})));
          row.appendChild(b);list.appendChild(row);
        });
        if(r.messages.length&&(near||state.last===r.messages[r.messages.length-1].id))list.scrollTop=list.scrollHeight;
        if(!list.children.length&&!list.querySelector(".bh-chat-empty"))list.appendChild(el("p","bh-chat-empty","Nenhuma mensagem ainda. Diga oi!"));
        else{var e=list.querySelector(".bh-chat-empty");if(e&&r.messages.length)e.remove();}
      }).catch(function(e){if(!list.children.length)list.appendChild(el("p","bh-chat-empty",e.message));stopPoll();});
    }
    state.reload=load;
    load();state.poll=setInterval(function(){if(!document.hidden&&(!live.on||Date.now()-(state.lastLoad||0)>20000))load();},2500);
    form.addEventListener("submit",function(ev){
      ev.preventDefault();var text=input.value.trim();if(!text)return;
      send.disabled=true;
      api("POST",base+"/chat/"+target,{texto:text}).then(function(){input.value="";load();}).catch(alertErr).then(function(){send.disabled=false;input.focus();});
    });
    input.focus();
  }
  function alertErr(e){window.alert(e.message||"Não foi possível concluir.");}
  function toggle(){
    win.hidden=!win.hidden;bubble.setAttribute("aria-expanded",win.hidden?"false":"true");
    if(!win.hidden){draw();}else{stopPoll();summary();}
  }
  bubble.addEventListener("click",toggle);
})();
