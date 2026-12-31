/*
 * BLACK HOLE — resgate de código com a animação do buraco negro (Fase 10+).
 * Liga o campo de código (ui/code-input.js) à API /api/me/redeem.
 * SÓ quando o código é VÁLIDO: as 12 células formam um círculo e o buraco negro
 * no centro suga tudo; depois aparece o check verde + "Abrir Otimizador".
 * Erro segue vermelho, no mesmo lugar. Sem JS, o <form> posta para /resgatar.
 * Nada inline (CSP): visual por classes do ui.css, estado por classes/custom props.
 */
(function(){
  "use strict";
  var form=document.getElementById("bh-redeem");
  if(!form)return;
  var field=form.querySelector("[data-bh-code]");
  var csrf=form.getAttribute("data-csrf")||"";
  var card=form.closest(".bh-glass")||form.parentNode;
  var reduce=document.documentElement.classList.contains("bh-reduce");
  var busy=false,done=false;

  function wait(ms){return new Promise(function(r){setTimeout(r,ms);});}
  function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c];});}

  function reveal(productName){
    var ov=document.createElement("div");
    ov.className="bh-redeem-success";
    ov.innerHTML=
      '<svg class="bh-check" viewBox="0 0 52 52" aria-hidden="true">'+
        '<circle class="bh-check-ring" cx="26" cy="26" r="24"></circle>'+
        '<path class="bh-check-mark" d="M14.5 27l7.5 7.5 16-16"></path></svg>'+
      '<h2 class="bh-redeem-title">Código resgatado!</h2>'+
      '<p class="bh-redeem-sub">'+esc(productName||"Otimizador")+' liberado para a sua conta.</p>'+
      '<div class="bh-row bh-redeem-actions">'+
        '<button type="button" class="bh-btn" data-variant="gold" data-open-optimizer>Abrir Otimizador</button>'+
        '<a class="bh-btn" data-variant="ghost" href="/minha-conta">Minha conta</a>'+
      '</div>';
    card.appendChild(ov);
    card.classList.add("bh-otp-done"); // estado de sucesso: esconde título/linha e leva o cadeado para baixo (ui.css)
    void ov.offsetWidth; // reflow para a transição pegar
    ov.classList.add("is-in");
    // Leva a tela de sucesso para o centro da área visível (suave; instantâneo com animação reduzida).
    try{ov.scrollIntoView({behavior:reduce?"auto":"smooth",block:"center"});}catch(_){}
    var openBtn=ov.querySelector("[data-open-optimizer]");
    if(openBtn)openBtn.addEventListener("click",function(){
      if(window.BHUI&&window.BHUI.toast)
        window.BHUI.toast("O app do Otimizador chega em breve. Seu código já está vinculado à sua conta.",{tone:"ok"});
    });
  }

  async function animateAndReveal(productName){
    var cells=[].slice.call(field.querySelectorAll(".bh-code-cell"));
    if(reduce){
      if(field.bhCode)field.bhCode.setState("ok","Otimizador liberado!");
      form.hidden=true;reveal(productName);return;
    }
    cells.forEach(function(c,i){c.style.setProperty("--i",i);c.readOnly=true;});
    field.classList.add("bh-redeem-play"); // dispara o círculo + sucção (ui.css)
    card.classList.add("bh-otp-anim");     // esconde título/linha durante a animação (ui.css)
    if(field.bhCode)field.bhCode.setState("ok","Otimizador liberado!");
    await wait(2100);               // dura a sucção
    form.classList.add("bh-redeem-fade");
    await wait(260);
    form.hidden=true;               // tira o formulário e mostra o sucesso
    reveal(productName);
  }

  async function submit(code){
    if(busy||done)return;busy=true;
    if(field&&field.bhCode)field.bhCode.setState("checking","Verificando o código...");
    try{
      var res=await fetch("/api/me/redeem",{method:"POST",headers:{"Content-Type":"application/json","X-CSRF-Token":csrf},body:JSON.stringify({code:code})});
      var data=await res.json().catch(function(){return {};});
      if(res.ok&&data.ok){
        done=true;
        if(field&&field.bhCode)field.bhCode.setState("checking","Validando sua licença...");
        await wait(reduce?0:650);   // suspense curto antes de sugar
        await animateAndReveal((data.product&&data.product.name)||"Otimizador");
      }else{
        if(field&&field.bhCode)field.bhCode.setState("error",(data&&data.message)||"Não foi possível resgatar.");
      }
    }catch(_){
      if(field&&field.bhCode)field.bhCode.setState("error","Falha de conexão. Tente de novo.");
    }finally{busy=false;}
  }

  form.addEventListener("bh:code-complete",function(e){submit(e.detail.value);});
  form.addEventListener("submit",function(e){
    e.preventDefault();
    var plain=form.querySelector(".bh-code-plain")||form.querySelector('[name="code"]');
    if(plain&&plain.value)submit(plain.value);
  });
})();
