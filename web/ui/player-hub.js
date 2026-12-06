/*
 * BLACK HOLE — perfil de jogador v2 (dono, 2026-12-05).
 * Abas (sem JS, as seções ficam empilhadas), limite de 3 na vitrine e nas funções, copiar link,
 * barras de progresso e o cartão do jogador desenhado em <canvas> no próprio aparelho
 * (baixar PNG; o botão ao lado copia o link do perfil). Só CSSOM e atributos: nada inline (CSP).
 */
(function(){
  "use strict";

  // ---------- Abas ----------
  var nav=document.querySelector("[data-ph-tabs]");
  if(nav){
    var tabs=Array.prototype.slice.call(nav.querySelectorAll("[data-ph-tab]"));
    var panels=Array.prototype.slice.call(document.querySelectorAll("[data-ph-panel]"));
    var ids=panels.map(function(p){return p.id;});
    var panelFor=function(hash){
      if(!hash)return null;
      if(ids.indexOf(hash)>=0)return hash;
      var el=document.getElementById(hash);
      var p=el&&el.closest?el.closest("[data-ph-panel]"):null;
      return p?p.id:null;
    };
    var show=function(id,focusTop){
      if(ids.indexOf(id)<0)id=ids[0];
      panels.forEach(function(p){
        var on=p.id===id;
        p.hidden=!on;
        p.classList.toggle("is-in",on);
      });
      tabs.forEach(function(t){
        var on=t.getAttribute("data-ph-tab")===id;
        if(on)t.setAttribute("aria-current","true");else t.removeAttribute("aria-current");
      });
      slide();
      grow(document.getElementById(id));
      if(focusTop){
        var panelEl=document.getElementById(id);
        var top=panelEl.getBoundingClientRect().top+window.pageYOffset-124;// 18px da animação de entrada + cabeçalho
        if(window.pageYOffset>top)window.scrollTo({top:top,behavior:"smooth"});
      }
    };
    var go=function(id,ev){
      if(ev)ev.preventDefault();
      show(id,true);
      try{history.replaceState(null,"","#"+id);}catch(e){}
    };
    tabs.forEach(function(t){t.addEventListener("click",function(ev){go(t.getAttribute("data-ph-tab"),ev);});});
    document.addEventListener("click",function(ev){
      var a=ev.target.closest&&ev.target.closest("[data-ph-go]");
      if(a)go(a.getAttribute("data-ph-go"),ev);
    });
    // Pílula de vidro que desliza até o item ativo (só CSSOM).
    var ind=nav.querySelector("[data-ph-ind]");
    var slide=function(){
      if(!ind)return;
      var cur=nav.querySelector('[aria-current="true"]');
      if(!cur){ind.classList.remove("is-on");return;}
      ind.style.setProperty("transform","translate("+cur.offsetLeft+"px,"+cur.offsetTop+"px)");
      ind.style.setProperty("width",cur.offsetWidth+"px");
      ind.style.setProperty("height",cur.offsetHeight+"px");
      ind.classList.add("is-on");
    };
    window.addEventListener("resize",slide);window.addEventListener("load",slide);
    var first=panelFor(location.hash.slice(1));
    show(first||ids[0],false);
    if(first&&location.hash.slice(1)!==first){
      var target=document.getElementById(location.hash.slice(1));
      if(target)setTimeout(function(){target.scrollIntoView({block:"start"});},60);
    }
    window.addEventListener("hashchange",function(){var id=panelFor(location.hash.slice(1));if(id)show(id,false);});
  }

  // ---------- Perfil remasterizado: voltar de um formulário salvo ----------
  // Depois de salvar, o servidor volta com #links, #ficha ou #conquistas: reabre onde a pessoa estava.
  (function(){
    var hash=location.hash.slice(1);
    var dlg={links:"hl-links",time:"hl-funcoes"}[hash];
    var d=dlg&&document.getElementById(dlg);
    if(d&&typeof d.showModal==="function"){setTimeout(function(){if(!d.open)d.showModal();grow(d);},120);return;}
    if(hash==="conquistas"){
      var det=document.getElementById("conquistas");
      if(det){det.open=true;grow(det);setTimeout(function(){det.scrollIntoView({block:"start"});},80);}
    }
  })();
  // Barras dentro de <details>/<dialog> só animam quando aparecem.
  document.addEventListener("toggle",function(ev){if(ev.target&&ev.target.open)grow(ev.target);},true);
  document.addEventListener("click",function(ev){
    var o=ev.target.closest&&ev.target.closest("[data-bh-open]");
    if(o)setTimeout(function(){grow(document.getElementById(o.getAttribute("data-bh-open")));},30);
  });

  // Reflexo do vidro que acompanha o mouse.
  var glassRaf=0,glassEv=null;
  document.addEventListener("pointermove",function(ev){
    if(ev.pointerType&&ev.pointerType!=="mouse")return;
    glassEv=ev;
    if(glassRaf)return;
    glassRaf=requestAnimationFrame(function(){
      glassRaf=0;
      var g=glassEv.target&&glassEv.target.closest?glassEv.target.closest(".bh-ph-glass"):null;
      if(!g)return;
      var r=g.getBoundingClientRect();
      g.style.setProperty("--mx",(glassEv.clientX-r.left)+"px");
      g.style.setProperty("--my",(glassEv.clientY-r.top)+"px");
    });
  },{passive:true});

  // Barras (progresso das conquistas e cliques por link): largura só via CSSOM.
  function grow(root){
    if(!root)return;
    var bars=root.querySelectorAll("[data-ph-w]");
    for(var i=0;i<bars.length;i++)(function(el){
      var w=Math.max(0,Math.min(100,Number(el.getAttribute("data-ph-w"))||0));
      el.style.setProperty("width","0%");
      requestAnimationFrame(function(){requestAnimationFrame(function(){el.style.setProperty("width",w+"%");});});
    })(bars[i]);
  }
  if(!nav)grow(document);

  // ---------- Limite de marcação (vitrine 3, funções 3) ----------
  document.addEventListener("change",function(ev){
    var box=ev.target;
    if(!box||!box.matches||!box.matches("input[type=checkbox][data-ph-max]"))return;
    var max=Number(box.getAttribute("data-ph-max"));
    if(!max)return;
    var form=box.form;
    var gk=box.getAttribute("data-ph-group");
    var group=form?form.querySelectorAll(gk?'input[type=checkbox][data-ph-group="'+gk+'"]':'input[type=checkbox][name="'+box.name+'"][data-ph-max]'):[];
    var on=0;for(var i=0;i<group.length;i++)if(group[i].checked)on++;
    for(var j=0;j<group.length;j++)if(!group[j].checked)group[j].disabled=on>=max;
  });
  (function initLimits(){
    var boxes=document.querySelectorAll("input[type=checkbox][data-ph-max]");
    var seen={};
    for(var i=0;i<boxes.length;i++){var b=boxes[i];var k=b.getAttribute("data-ph-group")||b.name;if(seen[k])continue;seen[k]=1;b.dispatchEvent(new Event("change",{bubbles:true}));}
  })();

  // ---------- Copiar link ----------
  document.addEventListener("click",function(ev){
    var btn=ev.target.closest&&ev.target.closest("[data-ph-copy]");
    if(!btn)return;
    var url=location.origin+btn.getAttribute("data-ph-copy");
    var done=function(){var old=btn.textContent;btn.textContent="Link copiado";setTimeout(function(){btn.textContent=old;},1800);};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(url).then(done,function(){window.prompt("Copie o link:",url);});
    else window.prompt("Copie o link:",url);
  });

  // ---------- Cartão do jogador (canvas 1080x1350, formato do story/feed 4:5) ----------
  var holder=document.querySelector("[data-ph-card-data]");
  var canvas=document.querySelector("[data-ph-canvas]");
  if(!holder||!canvas)return;
  var data;try{data=JSON.parse(holder.getAttribute("data-ph-card-data")||"{}");}catch(e){return;}
  var msg=document.querySelector("[data-ph-card-msg]");
  var TIER={comum:"#b4a6e0",rara:"#60a5fa",epica:"#c084fc",lendaria:"#f5c542"};
  var drawn=null;

  function load(src){
    return new Promise(function(resolve){
      if(!src){resolve(null);return;}
      var img=new Image();img.crossOrigin="anonymous";img.decoding="async";
      img.onload=function(){resolve(img);};img.onerror=function(){resolve(null);};
      img.src=src;
    });
  }
  function fit(ctx,text,max,size,weight){
    var s=size;
    do{ctx.font=weight+" "+s+"px Archivo, system-ui, sans-serif";s-=2;}while(ctx.measureText(text).width>max&&s>18);
    return text;
  }
  function round(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}

  function draw(avatar,logo){
    var ctx=canvas.getContext("2d");var W=1080,H=1350;
    ctx.fillStyle="#000";ctx.fillRect(0,0,W,H);
    // Brilho do buraco negro.
    var g=ctx.createRadialGradient(W/2,330,40,W/2,330,720);
    g.addColorStop(0,"rgba(124,58,237,.55)");g.addColorStop(.45,"rgba(76,29,149,.22)");g.addColorStop(1,"rgba(0,0,0,0)");
    ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    ctx.strokeStyle="rgba(167,139,250,.18)";ctx.lineWidth=2;
    for(var r=250;r<=430;r+=60){ctx.beginPath();ctx.ellipse(W/2,330,r*1.35,r*.42,-.18,0,Math.PI*2);ctx.stroke();}
    // Moldura.
    round(ctx,36,36,W-72,H-72,44);ctx.strokeStyle="rgba(167,139,250,.35)";ctx.lineWidth=3;ctx.stroke();
    // Cabeçalho.
    ctx.textBaseline="middle";
    if(logo)ctx.drawImage(logo,84,82,52,52);
    ctx.fillStyle="#fff";ctx.font="800 30px Archivo, system-ui, sans-serif";ctx.textAlign="left";ctx.fillText("BLACK HOLE",logo?150:84,109);
    ctx.textAlign="right";ctx.fillStyle="#a78bfa";ctx.font="700 24px Archivo, system-ui, sans-serif";ctx.fillText("CARTÃO DE JOGADOR",W-84,109);
    // Avatar.
    var cx=W/2,cy=360,R=150;
    var ring=ctx.createLinearGradient(cx-R,cy-R,cx+R,cy+R);ring.addColorStop(0,"#7c3aed");ring.addColorStop(1,"#c084fc");
    ctx.beginPath();ctx.arc(cx,cy,R+12,0,Math.PI*2);ctx.fillStyle=ring;ctx.fill();
    ctx.beginPath();ctx.arc(cx,cy,R+4,0,Math.PI*2);ctx.fillStyle="#000";ctx.fill();
    ctx.save();ctx.beginPath();ctx.arc(cx,cy,R,0,Math.PI*2);ctx.clip();
    if(avatar)ctx.drawImage(avatar,cx-R,cy-R,R*2,R*2);
    else{ctx.fillStyle="#1d1236";ctx.fillRect(cx-R,cy-R,R*2,R*2);ctx.fillStyle="#d8ccff";ctx.textAlign="center";ctx.font="800 120px Archivo, system-ui, sans-serif";ctx.fillText(String(data.name||"?").trim().charAt(0).toUpperCase(),cx,cy+6);}
    ctx.restore();
    // Nome, @ e guilda.
    ctx.textAlign="center";ctx.fillStyle="#fff";
    fit(ctx,data.name||"Jogador",W-200,78,"800");ctx.fillText(data.name||"Jogador",cx,592);
    var sub=[data.handle,data.guild].filter(Boolean).join("  ·  ");
    if(sub){ctx.fillStyle="#c4b5fd";fit(ctx,sub,W-220,34,"600");ctx.fillText(sub,cx,652);}
    // Selo e funções.
    var y=720;
    var pills=[];if(data.lfg)pills.push({t:"PROCURANDO TIME",c:"#4ade80"});
    (data.roles||[]).forEach(function(t){pills.push({t:String(t).toUpperCase(),c:"#a78bfa"});});
    if(pills.length){
      ctx.font="700 24px Archivo, system-ui, sans-serif";
      var widths=pills.map(function(p){return ctx.measureText(p.t).width+48;});
      var total=widths.reduce(function(a,b){return a+b;},0)+(pills.length-1)*14;
      var x=cx-total/2;
      pills.forEach(function(p,i){
        round(ctx,x,y-24,widths[i],48,24);ctx.fillStyle=p.c===("#4ade80")?"rgba(74,222,128,.14)":"rgba(124,58,237,.28)";ctx.fill();
        ctx.strokeStyle=p.c;ctx.lineWidth=2;ctx.stroke();ctx.fillStyle="#fff";ctx.textAlign="center";ctx.fillText(p.t,x+widths[i]/2,y+1);
        x+=widths[i]+14;
      });
    }
    // Números.
    var sy=800,bw=(W-168-3*18)/4;
    (data.stats||[]).forEach(function(s,i){
      var bx=84+i*(bw+18);
      round(ctx,bx,sy,bw,150,22);ctx.fillStyle="rgba(255,255,255,.04)";ctx.fill();ctx.strokeStyle="rgba(167,139,250,.25)";ctx.lineWidth=2;ctx.stroke();
      ctx.textAlign="center";ctx.fillStyle=i===1&&Number(s[0])>0?"#d6b26a":"#fff";ctx.font="800 64px Archivo, system-ui, sans-serif";
      ctx.fillText(Number(s[0]||0).toLocaleString("pt-BR"),bx+bw/2,sy+66);
      ctx.fillStyle="#9a8fb8";ctx.font="600 24px Archivo, system-ui, sans-serif";ctx.fillText(String(s[1]),bx+bw/2,sy+118);
    });
    // Vitrine de conquistas.
    var medals=data.medals||[];
    if(medals.length){
      ctx.fillStyle="#a78bfa";ctx.font="700 22px Archivo, system-ui, sans-serif";ctx.fillText("CONQUISTAS EM DESTAQUE",cx,1000);
      var step=280,start=cx-(medals.length-1)*step/2;
      medals.forEach(function(m,i){
        var mx=start+i*step,my=1085,col=TIER[m.tier]||TIER.comum;
        ctx.beginPath();ctx.arc(mx,my,52,0,Math.PI*2);ctx.fillStyle="rgba(8,5,16,.95)";ctx.fill();
        ctx.lineWidth=4;ctx.strokeStyle=col;ctx.shadowColor=col;ctx.shadowBlur=24;ctx.stroke();ctx.shadowBlur=0;
        if(window.Path2D){ctx.save();ctx.translate(mx-26,my-26);ctx.scale(52/24,52/24);ctx.strokeStyle=col;ctx.lineWidth=1.6;ctx.lineCap="round";ctx.lineJoin="round";try{ctx.stroke(new Path2D(m.icon));}catch(e){}ctx.restore();}
        ctx.fillStyle="#fff";fit(ctx,m.name,250,26,"700");ctx.fillText(m.name,mx,my+84);
        ctx.fillStyle=col;ctx.font="700 20px Archivo, system-ui, sans-serif";ctx.fillText(String(m.tierName||"").toUpperCase(),mx,my+116);
      });
    }
    // Rodapé.
    ctx.fillStyle="#fff";ctx.font="700 30px Archivo, system-ui, sans-serif";ctx.fillText(data.url||"blackholecup.com.br",cx,H-92);
    drawn=true;
  }

  function prepare(){
    var fonts=document.fonts&&document.fonts.load?Promise.all([document.fonts.load("800 40px Archivo"),document.fonts.load("600 24px Archivo")]).catch(function(){}):Promise.resolve();
    var av=holder.getAttribute("data-ph-avatar")||"";
    // Avatar do Discord em PNG para o canvas aceitar.
    av=av.replace(/\.webp(\?|$)/,".png$1");
    return Promise.all([fonts,load(av),load(holder.getAttribute("data-ph-logo"))]).then(function(r){draw(r[1],r[2]);});
  }
  function say(t){if(!msg)return;msg.hidden=!t;msg.textContent=t||"";}
  function blob(){
    return new Promise(function(resolve,reject){
      try{canvas.toBlob(function(b){b?resolve(b):reject(new Error("vazio"));},"image/png");}catch(e){
        // Foto de fora bloqueou a imagem: desenha de novo sem ela.
        draw(null,null);try{canvas.toBlob(function(b){b?resolve(b):reject(e);},"image/png");}catch(e2){reject(e2);}
      }
    });
  }
  var fileName="cartao-blackhole-"+String(data.handle||data.name||"jogador").replace(/[^a-z0-9]+/gi,"-").toLowerCase().replace(/^-|-$/g,"")+".png";
  document.addEventListener("click",function(ev){
    if(ev.target.closest&&ev.target.closest("[data-ph-card-open]")){say("");prepare();return;}
    var dl=ev.target.closest&&ev.target.closest("[data-ph-download]");
    if(dl){
      (drawn?Promise.resolve():prepare()).then(blob).then(function(b){
        var url=URL.createObjectURL(b);var a=document.createElement("a");a.href=url;a.download=fileName;document.body.appendChild(a);a.click();a.remove();
        setTimeout(function(){URL.revokeObjectURL(url);},4000);say("Imagem salva. Agora é só postar.");
      }).catch(function(){say("Não deu para gerar a imagem neste navegador.");});
      return;
    }
  });
})();
