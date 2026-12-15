/*
 * Bolha do chat (dono, 2026-12-02: chat GLOBAL). Aparece em todas as páginas para quem está logado.
 * Amigos valem para todos os jogos; a aba Guildas lista cada guilda da pessoa com o nome do jogo.
 * Clicou, abre a conversa ali mesmo. Mensagens somem sozinhas depois de 48 horas.
 */
(function(){
  "use strict";
  if(window.__bhChat)return;window.__bhChat=true;
  var csrfMeta=document.querySelector('meta[name="bh-csrf"]');
  if(!csrfMeta||!window.fetch)return;
  var csrf=csrfMeta.getAttribute("content");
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
  function guildAvatar(g,size){
    var s=el("span","bh-chat-av bh-chat-av--guild");s.setAttribute("data-size",size||"md");
    if(g.logo){var i=el("img");i.src=g.logo;i.alt="";i.referrerPolicy="no-referrer";s.appendChild(i);}else s.textContent=String(g.tag||g.name||"?").slice(0,4);
    return s;
  }
  var base="/api/social";
  var bubble=el("button","bh-chat-bubble");bubble.type="button";bubble.setAttribute("aria-label","Abrir chat de amigos e guildas");
  bubble.appendChild(el("span","bh-chat-bubble-ico","💬"));
  var badge=el("i","bh-chat-badge");badge.hidden=true;bubble.appendChild(badge);
  var win=el("section","bh-chat-win");win.hidden=true;win.setAttribute("aria-label","Chat");
  document.body.appendChild(win);document.body.appendChild(bubble);
  var state={tab:"friends",view:"list",target:null,last:0,poll:null};

  var lastSummary=0;
  function setBadge(n){lastSummary=Date.now();badge.hidden=!n;badge.textContent=n>9?"9+":String(n);}
  function summary(){
    if(document.hidden)return;
    api("GET",base+"/resumo").then(function(r){setBadge((r.summary.unread||0)+(r.summary.requests||0));}).catch(function(){});
  }
  summary();
  // ---- tempo real (servidor do chat): avisos curtos; sem conexão, consulta periódica ----
  var live={on:false,es:null,retry:0};
  setInterval(function(){if(document.hidden)return;if(!live.on||Date.now()-lastSummary>60000)summary();},8000);
  function onAviso(){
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
    [["friends","Amigos"],["guilds","Guildas"]].forEach(function(t){
      var b=el("button",null,t[1]);b.type="button";b.setAttribute("aria-pressed",state.tab===t[0]?"true":"false");
      b.addEventListener("click",function(){state.tab=t[0];state.view="list";state.target=null;draw();});
      tabs.appendChild(b);
    });
    var x=el("button","bh-chat-x","×");x.type="button";x.setAttribute("aria-label","Fechar chat");x.addEventListener("click",toggle);
    var top=el("div","bh-chat-head");top.appendChild(el("b",null,"Chat"));
    // Voltar (dono, 15 Dez): botão com a seta "<" ao lado do X, só dentro de uma conversa ou da busca.
    var acts=el("span","bh-chat-acts");
    if(state.view!=="list"){
      var bk=el("button","bh-chat-backbtn");bk.type="button";bk.setAttribute("aria-label","Voltar");bk.title="Voltar";
      bk.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
      bk.addEventListener("click",function(){state.view="list";draw();});acts.appendChild(bk);
    }
    acts.appendChild(x);top.appendChild(acts);
    var wrap=el("div");wrap.appendChild(top);wrap.appendChild(tabs);return wrap;
  }
  function draw(){
    stopPoll();win.textContent="";win.appendChild(header());
    if(state.view==="chat")return drawChat();
    if(state.view==="add")return drawAdd();
    if(state.tab==="guilds")return drawGuilds();
    drawList();
  }
  function drawList(){
    var box=el("div","bh-chat-list");win.appendChild(box);
    var add=el("button","bh-btn bh-chat-addbtn","+ Adicionar amigo");add.type="button";add.setAttribute("data-variant","ghost");
    add.addEventListener("click",function(){state.view="add";draw();});
    box.appendChild(add);
    var loading=el("p","bh-chat-empty","Carregando…");box.appendChild(loading);
    api("GET",base+"/conversas").then(function(r){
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
      box.appendChild(el("span","bh-chat-sec","Amigos · "+on+" online"));
      if(!r.friends.length)box.appendChild(el("p","bh-chat-empty","Nenhum amigo ainda. Adicione pelo nick ou ID de qualquer jogo — o amigo vale para todos os jogos."));
      r.friends.forEach(function(p){
        var row=el("button","bh-chat-row bh-chat-row--btn");row.type="button";row.appendChild(avatar(p));
        var name=el("span","bh-chat-name");name.appendChild(el("b",null,p.name));name.appendChild(el("small",null,p.online?"online":"offline"));row.appendChild(name);
        if(p.unread){row.appendChild(el("i","bh-chat-count",String(p.unread)));}
        row.addEventListener("click",function(){state.view="chat";state.target={kind:"dm",id:p.id,person:p};draw();});
        box.appendChild(row);
      });
      if(r.sent&&r.sent.length)box.appendChild(el("p","bh-chat-empty","Pedidos enviados: "+r.sent.map(function(p){return p.name;}).join(", ")));
      // Guildas com mensagem nova aparecem no número da aba.
      var gUnread=(r.guilds||[]).reduce(function(s,g){return s+g.unread;},0);
      if(gUnread){var gt=win.querySelector('.bh-chat-tabs button:last-child');if(gt)gt.appendChild(el("i","bh-chat-count",String(gUnread)));}
    }).catch(function(e){loading.textContent=e.message;});
  }
  function drawGuilds(){
    var box=el("div","bh-chat-list");win.appendChild(box);
    var loading=el("p","bh-chat-empty","Carregando…");box.appendChild(loading);
    api("GET",base+"/conversas").then(function(r){
      loading.remove();
      var gs=r.guilds||[];
      box.appendChild(el("span","bh-chat-sec","Suas guildas · "+gs.length));
      if(!gs.length)box.appendChild(el("p","bh-chat-empty","Você ainda não está em nenhuma guilda. Entre ou crie uma na página de guildas de cada jogo."));
      gs.forEach(function(g){
        var row=el("button","bh-chat-row bh-chat-row--btn");row.type="button";row.appendChild(guildAvatar(g));
        var name=el("span","bh-chat-name");name.appendChild(el("b",null,g.name+" ["+g.tag+"]"));
        name.appendChild(el("small",null,g.gameName+" · "+g.online+" online de "+g.members));row.appendChild(name);
        if(g.unread){row.appendChild(el("i","bh-chat-count",String(g.unread)));}
        row.addEventListener("click",function(){state.view="chat";state.target={kind:"guild",id:"g"+g.id,guild:g};draw();});
        box.appendChild(row);
      });
    }).catch(function(e){loading.textContent=e.message;});
  }
  function drawAdd(){
    var box=el("div","bh-chat-list");win.appendChild(box);

    box.appendChild(el("b",null,"Adicionar amigo"));
    box.appendChild(el("p","bh-chat-empty","Busque pelo nick ou ID de qualquer jogo, ou pelo nome da conta. O amigo vale para todos os jogos."));
    var input=el("input","bh-chat-input");input.type="search";input.maxLength=40;input.placeholder="Nick, ID do jogo ou nome";input.setAttribute("aria-label","Nick, ID do jogo ou nome");
    box.appendChild(input);
    var results=el("div","bh-chat-results");box.appendChild(results);
    var t=null;
    input.addEventListener("input",function(){clearTimeout(t);t=setTimeout(search,300);});
    function search(){
      var q=input.value.trim();results.textContent="";
      if(q.length<2)return;
      api("GET",base+"/buscar?q="+encodeURIComponent(q)).then(function(r){
        if(!r.players.length){results.appendChild(el("p","bh-chat-empty","Ninguém encontrado com esse nick, ID ou nome."));return;}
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
    var tg=state.target,guild=tg.kind==="guild";
    var head=el("div","bh-chat-convhead"+(guild?" is-guild":""));

    head.appendChild(guild?guildAvatar(tg.guild,"sm"):avatar(tg.person,"sm"));
    var title=el("span","bh-chat-name");head.appendChild(title);
    if(guild){
      var gn=el("b","bh-chat-gname",tg.guild.name);if(tg.guild.tag)gn.appendChild(el("span","bh-chat-gtag",tg.guild.tag));title.appendChild(gn);
      title.appendChild(el("small",null,tg.guild.gameName+" · "+tg.guild.online+" online de "+tg.guild.members));
    }else{
      var more=el("details","bh-chat-more");var sum=el("summary",null,"⋯");sum.setAttribute("aria-label","Mais opções");more.appendChild(sum);
      var menu=el("div","bh-chat-menu");
      var rm=el("button",null,"Desfazer amizade");rm.type="button";
      rm.addEventListener("click",function(){api("DELETE",base+"/amigos/"+tg.id).then(function(){state.view="list";draw();}).catch(alertErr);});
      var bl=el("button","is-danger","Bloquear");bl.type="button";
      bl.addEventListener("click",function(){
        var msg="Bloquear "+tg.person.name+"? Ele não vai mais te chamar nem mandar mensagem.";
        var ask=window.BHUI&&window.BHUI.confirm?window.BHUI.confirm(msg,{title:"Bloquear jogador",ok:"Bloquear"}):Promise.resolve(window.confirm(msg));
        ask.then(function(yes){if(!yes)return;api("POST","/api/bloqueios/"+tg.id).then(function(){state.view="list";draw();}).catch(alertErr);});
      });
      menu.appendChild(rm);menu.appendChild(bl);more.appendChild(menu);head.appendChild(more);
      state.menu=menu;
      title.appendChild(el("b",null,tg.person.name));title.appendChild(el("small",null,tg.person.online?"online":"offline"));
    }
    win.appendChild(head);
    var list=el("div","bh-chat-msgs");win.appendChild(list);
    var form=el("form","bh-chat-form");var input=el("input","bh-chat-input");input.maxLength=500;input.autocomplete="off";
    input.placeholder=guild?"Mensagem para a guilda":"Mensagem";input.setAttribute("aria-label","Mensagem");
    var send=el("button","bh-chat-send","➤");send.type="submit";send.setAttribute("aria-label","Enviar");
    form.appendChild(input);form.appendChild(send);win.appendChild(form);
    win.appendChild(el("p","bh-chat-ttl","As mensagens somem sozinhas depois de 48 horas."));
    state.last=0;state.seen={};state.loading=false;state.again=false;
    var url=base+"/conversa/"+tg.id;
    // Uma busca por vez: enviar + aviso ao vivo chegando juntos duplicavam a mensagem (dono, 2026-12-03).
    function done(){state.loading=false;if(state.again){state.again=false;load();}}
    function load(){
      if(state.loading){state.again=true;return;}
      state.loading=true;state.lastLoad=Date.now();
      api("GET",url+"?depois="+state.last).then(function(r){
        var near=list.scrollHeight-list.scrollTop-list.clientHeight<60;
        if(!guild&&state.menu&&!state.menu.querySelector("[data-guild-invite]")&&r.invite&&r.invite.guilds){
          r.invite.guilds.filter(function(o){return !o.inGuild;}).forEach(function(o){
            var gb=el("button",null,o.pending?"Convite enviado · ["+o.guild.tag+"]":"Convidar para ["+o.guild.tag+"] · "+o.gameName);
            gb.type="button";gb.setAttribute("data-guild-invite","");gb.disabled=Boolean(o.pending);
            gb.addEventListener("click",function(){api("POST",url+"/convite-guilda/"+o.guild.id).then(function(){gb.textContent="Convite enviado · ["+o.guild.tag+"]";gb.disabled=true;load();}).catch(alertErr);});
            state.menu.insertBefore(gb,state.menu.firstChild);
          });
        }
        r.messages.forEach(function(m){
          state.last=Math.max(state.last,m.id);
          if(state.seen[m.id])return;state.seen[m.id]=1;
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
          }else if(m.kind==="squad_invite"&&m.squad){
            // Convite de squad que venceu no popup (dono, 2026-12-03): cartão curto com Aceitar (verde) e Recusar (vermelho).
            var sq=m.squad;b.classList.add("bh-chat-invite","bh-chat-squad");
            b.appendChild(el("small","bh-chat-squad-tag","CONVITE DE SQUAD"));
            b.appendChild(el("b","bh-chat-squad-team",sq.team||"Time"));
            if(sq.tournament)b.appendChild(el("span","bh-chat-squad-line",sq.tournament+" · "+(sq.you_pay?"R$ "+(sq.you_pay/100).toFixed(2).replace(".",","):"Grátis")+" · "+sq.filled+" de "+sq.titulares));
            if(sq.canAnswer){
              var sacts=el("span","bh-chat-invite-acts");
              var sy=el("button","bh-chat-mini","Aceitar");sy.type="button";sy.setAttribute("data-variant","ok");
              var sn=el("button","bh-chat-mini","Recusar");sn.type="button";sn.setAttribute("data-variant","bad");
              var answer=function(acao){sy.disabled=sn.disabled=true;api("POST","/api/convites/"+sq.id,{acao:acao}).then(function(x){
                if(x&&x.status==="accepted"&&x.room_id){window.location.href="/sala/"+x.room_id;return;}
                sacts.replaceWith(el("small","bh-chat-invite-state","recusado"));}).catch(function(e){sy.disabled=sn.disabled=false;alertErr(e);});};
              sy.addEventListener("click",function(){answer("accept");});
              sn.addEventListener("click",function(){answer("decline");});
              sacts.appendChild(sy);sacts.appendChild(sn);b.appendChild(sacts);
            }else{
              b.appendChild(el("small","bh-chat-invite-state",{pending:"aguardando resposta",accepted:"aceito ✓",declined:"recusado",expired:"vencido",cancelled:"não vale mais"}[sq.status]||""));
            }
          }else{
            var txt=el("span");if(m.kind==="removed"){txt.className="bh-chat-removed";txt.textContent=m.body;}else linkify(txt,m.body);b.appendChild(txt);
          }
          if(!m.mine&&m.kind!=="removed"&&m.kind!=="squad_invite"){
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
      }).catch(function(e){if(!list.children.length)list.appendChild(el("p","bh-chat-empty",e.message));stopPoll();}).then(done);
    }
    state.reload=load;
    load();state.poll=setInterval(function(){if(!document.hidden&&(!live.on||Date.now()-(state.lastLoad||0)>20000))load();},2500);
    form.addEventListener("submit",function(ev){
      ev.preventDefault();var text=input.value.trim();if(!text)return;
      send.disabled=true;
      api("POST",url,{texto:text}).then(function(){input.value="";load();}).catch(alertErr).then(function(){send.disabled=false;input.focus();});
    });
    input.focus();
  }
  // Links na mensagem viram clicáveis (dono, 15 Dez). Só http/https; abre em outra aba, sem passar quem clicou.
  function linkify(node,text){
    var re=/\bhttps?:\/\/[^\s<>"]+/gi,i=0,m;text=String(text||"");
    while((m=re.exec(text))){
      var url=m[0].replace(/[.,!?;:)\]]+$/,"");
      if(m.index>i)node.appendChild(document.createTextNode(text.slice(i,m.index)));
      var a=el("a","bh-chat-link",url);a.href=url;a.target="_blank";a.rel="noopener noreferrer nofollow";node.appendChild(a);
      i=m.index+url.length;re.lastIndex=i;
    }
    if(i<text.length)node.appendChild(document.createTextNode(text.slice(i)));
  }
  function alertErr(e){window.alert(e.message||"Não foi possível concluir.");}
  function toggle(){
    win.hidden=!win.hidden;bubble.setAttribute("aria-expanded",win.hidden?"false":"true");
    if(!win.hidden){draw();}else{stopPoll();summary();}
  }
  bubble.addEventListener("click",toggle);
  document.addEventListener("click",function(ev){
    var t=ev.target&&ev.target.closest&&ev.target.closest("[data-bh-open-chat]");if(!t)return;
    ev.preventDefault();var gid=Number(t.getAttribute("data-bh-open-chat"));
    if(win.hidden){win.hidden=false;bubble.setAttribute("aria-expanded","true");}
    state.tab="guilds";state.view="list";stopPoll();draw();
    api("GET",base+"/conversas").then(function(r){
      var g=(r.guilds||[]).filter(function(x){return x.id===gid;})[0];
      if(g){stopPoll();state.view="chat";state.target={kind:"guild",id:"g"+g.id,guild:g};draw();}
    }).catch(function(){});
  });
})();
