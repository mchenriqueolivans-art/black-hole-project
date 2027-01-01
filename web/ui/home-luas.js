/* Luas em órbita da página inicial — layout 9 "Capítulos" (dono, 2026-12-05).
   Cena presa (section[data-luas]): enquanto a pessoa rola, o buraco negro desliza para a
   esquerda (ui/home-scroll.js, cena "luas") e cada produto vira uma lua que cresce até o
   centro da tela com o seu card ao lado: Capítulo 01 Hermes, Capítulo 02 Hidra.
   A órbita se desenha em volta do buraco negro no começo da cena (não aparece pronta) e
   cada lua deixa um rastro de luz pelo caminho que percorre.
   Só CSSOM (element.style), nada inline — compatível com a CSP. Sem este script as duas
   fichas ficam empilhadas e legíveis (ver home-luas.css). */
(function(){
  "use strict";
  var sec=document.querySelector("[data-luas]");
  var root=document.querySelector("[data-home]");
  if(!sec||!root||window.BHNova||!("requestAnimationFrame" in window))return;   // no computador os produtos entram no launcher (ui/home-nova.js)
  var moons=[].slice.call(sec.querySelectorAll("[data-luas-moon]"));
  var cards=[].slice.call(sec.querySelectorAll("[data-luas-card]"));
  var caps=[].slice.call(sec.querySelectorAll("[data-luas-cap]"));
  var links=[].slice.call(sec.querySelectorAll("[data-luas-link]"));
  var pin=sec.querySelector(".bh-luas-pin");
  // Rastros das luas: um <svg> com segmentos de linha (atributos, sem estilo inline).
  var SVG="http://www.w3.org/2000/svg",SEG=16,TAIL=.12,segs=[],trails=null,ring=null,tip=null;
  var hole=document.querySelector("[data-home-hole]");
  // Celular (ui/home-scroll.js, .is-leve): a órbita e os rastros são elementos de CSS que só mudam transform e
  // opacity; o svg da tela inteira com brilho desfocado era redesenhado a cada quadro da rolagem.
  var leve=root.classList.contains("is-leve"),orbita=null,riscos=[];
  if(leve&&pin){
    orbita=document.createElement("i");orbita.className="bh-luas-orbita";orbita.setAttribute("aria-hidden","true");pin.insertBefore(orbita,pin.firstChild);
    moons.forEach(function(){var r=document.createElement("i");r.className="bh-luas-risco";r.setAttribute("aria-hidden","true");pin.insertBefore(r,orbita.nextSibling);riscos.push(r);});
  }
  if(!leve&&pin&&document.createElementNS){
    trails=document.createElementNS(SVG,"svg");
    trails.setAttribute("class","bh-luas-trails");trails.setAttribute("aria-hidden","true");
    trails.setAttribute("preserveAspectRatio","none");
    moons.forEach(function(_,i){
      var g=document.createElementNS(SVG,"g"),list=[];
      g.setAttribute("stroke",i?"#c4b5fd":"#e9e2ff");g.setAttribute("stroke-linecap","round");
      for(var j=0;j<SEG;j++){var l=document.createElementNS(SVG,"line");g.appendChild(l);list.push(l);}
      trails.appendChild(g);segs.push(list);
    });
    // Órbita: elipse em volta do buraco negro que se DESENHA com a rolagem (não aparece pronta).
    ring=document.createElementNS(SVG,"ellipse");
    ring.setAttribute("fill","none");ring.setAttribute("stroke","#a78bfa");ring.setAttribute("stroke-width","1.5");
    ring.setAttribute("pathLength","1");ring.setAttribute("stroke-dasharray","1 1");ring.setAttribute("stroke-dashoffset","1");
    tip=document.createElementNS(SVG,"circle");tip.setAttribute("r","3");tip.setAttribute("fill","#fff");
    trails.insertBefore(tip,trails.firstChild);trails.insertBefore(ring,trails.firstChild);
    pin.insertBefore(trails,pin.firstChild);
  }
  var bar=sec.querySelector("[data-luas-bar]");
  var MOON=200; // tamanho base da lua no CSS; o resto é escala

  function clamp(v,a,b){return Math.min(b===undefined?1:b,Math.max(a===undefined?0:a,v));}
  function ease(t){return t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;}
  function K(v,p){
    if(p<=v[0][0])return v[0][1];
    for(var i=1;i<v.length;i++){
      if(p<=v[i][0]){var a=v[i-1],b=v[i];return a[1]+(b[1]-a[1])*ease((p-a[0])/((b[0]-a[0])||1));}
    }
    return v[v.length-1][1];
  }
  // Tela larga: posições no quadro de referência 1440 x 810 (o mesmo do layout aprovado).
  var WIDE={
    // 4 cap\u00edtulos (dono, 14 Dez 2026): Optimizer, Ant Cheater, CORE e Clipador, um de cada vez no centro.
    moons:[
      {x:[[0,700],[.14,1080],[.28,1080],[.42,1330]],y:[[0,470],[.14,470],[.28,470],[.42,140]],s:[[0,50],[.14,190],[.28,190],[.42,50]]},
      {x:[[0,420],[.28,420],[.42,1080],[.52,1080],[.66,1180]],y:[[0,690],[.28,690],[.42,470],[.52,470],[.66,110]],s:[[0,40],[.28,40],[.42,190],[.52,190],[.66,44]]},
      {x:[[0,250],[.52,250],[.66,1080],[.76,1080],[.9,1040]],y:[[0,750],[.52,750],[.66,470],[.76,470],[.9,80]],s:[[0,32],[.52,32],[.66,190],[.76,190],[.9,40]]},
      {x:[[0,110],[.76,110],[.92,1080]],y:[[0,780],[.76,780],[.92,470]],s:[[0,28],[.76,28],[.92,190]]}
    ],
    show:[[[.08,0],[.15,1],[.28,1],[.34,0]],[[.37,0],[.43,1],[.52,1],[.58,0]],[[.61,0],[.67,1],[.76,1],[.82,0]],[[.87,0],[.94,1]]]
  };
  // Celular: frações da tela; a lua ativa fica no meio e o card logo abaixo.
  // Trocas curtas e com os cards se cruzando: não sobra tela vazia entre um produto e outro (dono, 31 Dez 2026).
  var NARROW={
    moons:[
      {x:[[0,.78],[.14,.5],[.33,.5],[.42,.88]],y:[[0,.62],[.14,.34],[.33,.34],[.42,.16]],s:[[0,.14],[.14,.4],[.33,.4],[.42,.12]]},
      {x:[[0,.2],[.33,.2],[.42,.5],[.56,.5],[.65,.12]],y:[[0,.8],[.33,.8],[.42,.34],[.56,.34],[.65,.14]],s:[[0,.12],[.33,.12],[.42,.4],[.56,.4],[.65,.1]]},
      {x:[[0,.5],[.56,.5],[.65,.5],[.79,.5],[.88,.7]],y:[[0,.93],[.56,.93],[.65,.34],[.79,.34],[.88,.1]],s:[[0,.09],[.56,.09],[.65,.4],[.79,.4],[.88,.09]]},
      {x:[[0,.82],[.79,.82],[.88,.5]],y:[[0,.93],[.79,.93],[.88,.34]],s:[[0,.08],[.79,.08],[.88,.4]]}
    ],
    show:[[[.08,0],[.15,1],[.345,1],[.385,0]],[[.365,0],[.405,1],[.575,1],[.615,0]],[[.595,0],[.635,1],[.805,1],[.845,0]],[[.825,0],[.865,1]]]
  };

  function st(el,k,v){var c=el.__bhSt||(el.__bhSt={});if(c[k]!==v){c[k]=v;el.style[k]=v;}}
  // Medidas do layout (14 Dez): lidas só quando algo muda de tamanho (resize, load, fontes, ResizeObserver),
  // não em todo quadro. O quadro só redesenha quando a rolagem, a tela ou o centro do buraco negro mudam.
  var pinH=0,secTop=0,secH=0,cardW=[],cardH=[],lastKey=null;
  function measure(){
    secTop=sec.getBoundingClientRect().top+window.scrollY;secH=sec.offsetHeight;pinH=pin?pin.offsetHeight:0;
    for(var i=0;i<cards.length;i++){cardW[i]=cards[i].offsetWidth;cardH[i]=cards[i].offsetHeight;}
    lastKey=null;
    if(leve)frame();
  }
  function frame(){
    if(!leve)requestAnimationFrame(frame);
    var W=window.innerWidth,H=(leve&&pinH)||window.innerHeight||1;
    var top=secTop-window.scrollY,r={top:top,bottom:top+secH};
    if(r.bottom<-50||r.top>H+50)return;           // fora da tela: não faz nada
    var span=secH-H;
    var p=span>0?clamp(-r.top/span):0;
    // Celular: a cena já entra na tela com o primeiro produto no centro, sem a tela vazia de antes (dono, 31 Dez 2026).
    if(leve&&W<900)p=.17+.83*p;
    var wide=W>=900,T=wide?WIDE:NARROW;
    var vs0=hole&&hole.voidStage;
    var key=W+"|"+H+"|"+r.top.toFixed(2)+"|"+(vs0?(+vs0.x).toFixed(5)+","+(+vs0.y).toFixed(5):"-");
    if(key===lastKey)return;                      // nada mudou desde o último quadro: o desenho seria o mesmo
    lastKey=key;
    var kx=W/1440,ky=H/810,ks=Math.min(kx,ky),side=Math.min(W,H);

    // Cada lua deixa um rastro de luz pelo caminho que acabou de fazer.
    // O rastro é o próprio trajeto (de p-0,12 até p), mais fino e apagado na cauda; parada, ele some.
    if(trails&&(trails.__w!==W||trails.__h!==H)){trails.__w=W;trails.__h=H;trails.setAttribute("viewBox","0 0 "+W+" "+H);}
    // A órbita nasce no ponto mais à direita e se desenha em volta do buraco negro no começo da cena;
    // depois fica fraca, só como guia. Segue o centro do buraco negro (container.voidStage).
    if(ring){
      // O buraco negro é fixo na tela, mas o svg da órbita vive no quadro preso (pin), que sobe junto
      // com a página quando a cena termina. Desconta a posição do pin para a órbita não sair do centro.
      var vs=hole&&hole.voidStage,pr=pin.getBoundingClientRect(),hb=hole?hole.getBoundingClientRect():{left:0,top:0,width:W,height:H};
      var hx=hb.left+(vs?vs.x:.2)*hb.width-pr.left,hy=hb.top+(vs?vs.y:.52)*hb.height-pr.top;
      var rx=wide?.43*W:.46*W,ry=wide?.22*H:.06*H,draw=ease(clamp(p/.26));
      ring.setAttribute("cx",hx.toFixed(1));ring.setAttribute("cy",hy.toFixed(1));
      ring.setAttribute("rx",rx.toFixed(1));ring.setAttribute("ry",ry.toFixed(1));
      ring.setAttribute("transform","rotate(-6 "+hx.toFixed(1)+" "+hy.toFixed(1)+")");
      ring.setAttribute("stroke-dashoffset",(1-draw).toFixed(4));
      ring.setAttribute("stroke-opacity",K([[0,.75],[.26,.6],[.45,.3],[1,.2]],p).toFixed(3));
      var ga=draw*Math.PI*2,rot=-6*Math.PI/180,ex=rx*Math.cos(ga),ey=ry*Math.sin(ga);
      tip.setAttribute("cx",(hx+ex*Math.cos(rot)-ey*Math.sin(rot)).toFixed(1));
      tip.setAttribute("cy",(hy+ex*Math.sin(rot)+ey*Math.cos(rot)).toFixed(1));
      tip.setAttribute("opacity",(draw>0&&draw<1?1:0).toString());
    }
    if(orbita){
      var vl=hole&&hole.voidStage,ph=document.documentElement.clientHeight,preso=top>0?top:Math.max(0,-top)>span?top+span:0;
      var ox=(vl?vl.x:.5)*W,oy=(vl?vl.y:.12)*ph-preso;
      st(orbita,"transform","translate3d("+ox.toFixed(1)+"px,"+oy.toFixed(1)+"px,0) rotate(-6deg) scale("+(.7+.3*ease(clamp(p/.2))).toFixed(3)+")");
      st(orbita,"opacity",(ease(clamp(p/.16))*K([[0,.9],[.26,.7],[.45,.4],[1,.3]],p)).toFixed(3));
    }
    function at(i,q){
      var m=T.moons[i];q=clamp(q);
      return wide?{x:K(m.x,q)*kx,y:K(m.y,q)*ky,s:K(m.s,q)*ks}:{x:K(m.x,q)*W,y:K(m.y,q)*H,s:K(m.s,q)*side};
    }

    for(var i=0;i<moons.length;i++){
      var here=at(i,p),x=here.x,y=here.y,s=here.s;
      if(riscos[i]){
        var de=at(i,p-.07),dx=de.x-x,dy=de.y-y,comp=Math.hypot(dx,dy);
        st(riscos[i],"opacity",clamp(comp/90).toFixed(3));
        if(comp>1)st(riscos[i],"transform","translate3d("+x.toFixed(1)+"px,"+y.toFixed(1)+"px,0) rotate("+(Math.atan2(dy,dx)*180/Math.PI).toFixed(1)+"deg) scale("+(comp/100).toFixed(3)+","+(s/200+.2).toFixed(3)+")");
      }
      if(segs[i]){
        var prev=here;
        for(var j=0;j<SEG;j++){
          var q=at(i,p-TAIL*(j+1)/SEG),ln2=segs[i][j],fade=1-(j+1)/SEG;
          var moved=Math.hypot(prev.x-q.x,prev.y-q.y);
          ln2.setAttribute("x1",prev.x.toFixed(1));ln2.setAttribute("y1",prev.y.toFixed(1));
          ln2.setAttribute("x2",q.x.toFixed(1));ln2.setAttribute("y2",q.y.toFixed(1));
          ln2.setAttribute("stroke-width",Math.max(.6,Math.min(7,prev.s*.09)*fade+.4).toFixed(2));
          ln2.setAttribute("stroke-opacity",(moved>.3?.85*fade:0).toFixed(3));
          prev=q;
        }
      }
      st(moons[i],"transform","translate3d("+(x-MOON/2).toFixed(1)+"px,"+(y-MOON/2).toFixed(1)+"px,0) scale("+(s/MOON).toFixed(4)+")");

      var o=K(T.show[i],p),card=cards[i];
      if(card){
        var cw=cardW[i],ch=cardH[i],cx,cy;
        if(wide){cx=Math.max(16,x-s/2-56*ks-cw);cy=y-ch/2;}
        else{cx=(W-cw)/2;cy=Math.min(H-ch-16,y+s/2+20);}
        st(card,"transform","translate3d("+cx.toFixed(1)+"px,"+(cy+(1-o)*24).toFixed(1)+"px,0)");
        st(card,"opacity",o.toFixed(3));
        st(card,"visibility",o<.02?"hidden":"visible");
        st(card,"pointerEvents",o>.5?"auto":"none");
        var ln=links[i];
        if(ln){
          if(wide){
            var x1=cx+cw,x2=x-s/2,len=Math.max(0,x2-x1);
            st(ln,"width",len.toFixed(1)+"px");
            st(ln,"transform","translate3d("+x1.toFixed(1)+"px,"+y.toFixed(1)+"px,0)");
            st(ln,"opacity",(o*.9).toFixed(3));
          }else st(ln,"opacity","0");
        }
      }
      if(caps[i]){
        var co=wide?o:0;
        st(caps[i],"opacity",co.toFixed(3));
        st(caps[i],"transform","translate3d(0,"+((1-co)*16).toFixed(1)+"px,0)");
      }
    }
    if(bar)st(bar,"transform","scaleY("+(leve&&!wide?(p-.17)/.83:p).toFixed(4)+")");
  }
  sec.classList.add("is-on");
  measure();
  window.addEventListener("resize",measure);
  window.addEventListener("load",measure);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(measure);
  if(window.ResizeObserver){
    var ro=new ResizeObserver(function(){measure();});
    ro.observe(document.body);ro.observe(sec);cards.forEach(function(c){ro.observe(c);});
    if(sec.previousElementSibling)ro.observe(sec.previousElementSibling);
  }
  // Mede de novo quando a seção entra na tela: cobre algo acima dela mudar de altura sem mudar o body.
  if(window.IntersectionObserver){
    new IntersectionObserver(function(es){for(var i=0;i<es.length;i++)if(es[i].isIntersecting){measure();break;}}).observe(sec);
  }
  if(leve&&hole){hole.aoMover=frame;frame();}
  else requestAnimationFrame(frame);
})();
