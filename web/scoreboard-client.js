"use strict";
for(const form of document.querySelectorAll('[data-score-form]')) {
  const rules=JSON.parse(form.dataset.rules||'{}');
  const killPoints=Number(form.dataset.killPoints||0),deathPenalty=Number(form.dataset.deathPenalty||0);
  const output=form.querySelector('output');
  function refresh(){
    const field=(name)=>Number(form.elements.namedItem(name)?.value||0);
    const manual=form.elements.namedItem('manual_score')?.value;
    const pts=(rules[field('placement')]||0)+field('kills')*killPoints-field('deaths')*deathPenalty+field('bonus');
    if(output) output.textContent=manual!==undefined&&manual!==''?manual+' (manual)':String(pts);
  }
  form.addEventListener('input',refresh);refresh();
}
for(const form of document.querySelectorAll('[data-delete-result]')){
  // Com a interface nova, o data-bh-confirm do formulário já pergunta no meio da tela.
  if(window.BHUI&&window.BHUI.confirm)continue;
  form.addEventListener('submit',event=>{if(!confirm('Excluir este resultado da classificação?'))event.preventDefault();});
}
