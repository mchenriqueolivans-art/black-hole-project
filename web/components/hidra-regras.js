"use strict";
/*
 * Aba "Regras" do Hidra AC (dono, 2026-12-02): editor das regras (linguagem em src/hidra-regras.js),
 * erros com número da linha, "Testar num jogador" (roda sem gravar nada), versões anteriores e ajuda
 * com as fontes, campos e operadores.
 */
const c=require("./index");
const regras=require("../../src/hidra-regras");
const {html:h,fmtDayTime}=require("../../src/security");

const kit=()=>require("./admin");
const when=ms=>ms?fmtDayTime(new Date(Number(ms)).toISOString()):"—";
const LEVEL={info:"Info",low:"Leve",medium:"Médio",high:"Grave"};

// Campos de cada fonte (ajuda do editor). Os nomes em inglês do relatório também funcionam.
const FIELDS={
  "usn / disco":"nome, caminho, acao (FILE_CREATE, FILE_DELETE, RENAME_OLD_NAME…), quando, volume",
  "prefetch":"nome, quando (última execução), vezes",
  "bam / pca / amcache / userassist / executados":"caminho, nome, quando, sha1, editora, vezes",
  "lixeira":"nome, caminho (onde estava), quando, tamanho",
  "downloads / recentes / logs":"nome, caminho, quando, tamanho, jogo",
  "processos / elevados":"processo, nome, caminho, sha256, assinatura (valida/invalida/nenhuma), assinante, elevado, pai, inicio",
  "janelas":"processo, titulo, classe, visivel, topmost, transparente, captura (normal/escondida)",
  "acessos":"processo, caminho, alvo, acesso (VM_WRITE|VM_OPERATION|CREATE_THREAD…), assinatura",
  "drivers / servicos":"nome, caminho, assinatura, assinante, sha256, estado, inicio, exibicao",
  "tarefas / autoruns / ifeo / wmi":"nome, acao, gatilho, autor, escondida, local, comando, programa, debugger, filtro, consumidor",
  "defender / eventos":"tipo (exclusao_caminho, deteccao…), valor, quando, log, evento (número: 7045 serviço instalado, 5001 Defender desligado, 104/1102 log limpo), mensagem",
  "hosts / programas / certificados":"ip, host, nome, versao, editora, loja, assunto, emissor",
  "conexoes / rede / usb / pci":"processo, remoto, porta, estado, adaptador, descricao, vpn, id, nome",
  "injecao":"caminho, sha256, motivo (IMP/MSQ), apis, assinatura, compilado, nome_aleatorio",
  "uso_dados":"caminho, nome, enviados, recebidos (bytes), janela (2h, 24h, 7d ou 30d), existe (false = apagado), nome_aleatorio, compilado. Exemplo: fonte = uso_dados; existe = false; nome_aleatorio = true",
  "achados":"codigo (PROCESS_MATCH, WINDOW_HIDDEN_FROM_CAPTURE…), nivel, nome_achado, detalhe + campos do app (processo, caminho, assinatura, acesso, captura…)",
  "arquivos / hashes":"nome, caminho, sha256, assinante, assinatura, origem (process/driver/module/downloads/desktop/temp)"
};

function rulesTab(session,back,{text=null,errors=[],test=null,saved=false}={}){
  const {panel,table}=kit();
  const set=regras.activeSet();
  const current=text??set.text;
  const players=require("../../src/hidra-ac").players({}).slice(0,200);
  const errs=errors.length?`<ul class="bh-hd-rule-errors" role="alert">${errors.map(e=>`<li><b>Linha ${Number(e.line)}:</b> ${h(e.msg)}</li>`).join("")}</ul>`:"";
  const editor=`<form method="post" action="/admin/hidra/regras" class="bh-hd-rules">${kit().csrf(session)}
      ${saved?'<p class="bh-hd-flash" role="status">Regras salvas. Já valem para os próximos dados que chegarem dos PCs.</p>':""}${errs}
      <textarea class="bh-input bh-hd-rules-text" name="texto" rows="26" spellcheck="false" aria-label="Texto das regras">${h(current)}</textarea>
      <div class="bh-hd-rules-actions">
        ${c.button({label:"Salvar regras",type:"submit",data:{}}).replace("<button",'<button name="acao" value="salvar"')}
        <label class="bh-hd-rules-test">Testar no jogador <select class="bh-input" name="jogador">${players.map(p=>`<option value="${h(p.discord_id)}">${h(p.name)}${p.online?" (conectado)":""}</option>`).join("")||'<option value="">ninguém conectou ainda</option>'}</select></label>
        ${c.button({label:"Testar sem salvar",variant:"ghost",type:"submit"}).replace("<button",'<button name="acao" value="testar"')}
      </div></form>`;
  let testHtml="";
  if(test){
    testHtml=panel("Resultado do teste",test.error?`<p class="bh-hd-flash is-error">${h(test.error)}</p>`:
      test.fired.length?`<ul class="bh-hd-finds">${test.fired.map(f=>`<li class="bh-hd-find" data-sev="${h(f.level)}"><div class="bh-hd-find-head"><span class="bh-hd-sev" data-sev="${h(f.level)}">${h(LEVEL[f.level]||f.level)}</span><b>${h(f.name)}</b><span>· ${Number(f.count)} registro(s)</span></div>
        ${f.sample.slice(0,3).map(s=>`<code class="bh-hd-detail">${h(JSON.stringify(s).slice(0,400))}</code>`).join("")}</li>`).join("")}</ul>`
        :'<p class="bh-adm-empty">Nenhuma regra disparou com os dados deste jogador (último relatório de telagem de até 6 h, achados das últimas 2 h e arquivos vistos).</p>',
      {hint:"O teste não grava nada nem gera alertas."});
  }
  const hist=table("Versões",'<th>Versão</th><th>Quem salvou</th><th>Quando</th><th></th>',regras.versions().map(v=>`<tr><td>#${Number(v.id)}${v.active?" (ativa)":""}</td><td>${h(v.display_name||v.username||"—")}</td><td>${h(when(v.created_at))}</td>
      <td>${v.active?"":`<form method="post" action="/admin/hidra/regras/restaurar" class="bh-hd-inline">${kit().csrf(session)}<input type="hidden" name="voltar" value="${h(back)}"><input type="hidden" name="id" value="${Number(v.id)}">${c.button({label:"Restaurar",variant:"ghost",type:"submit",size:"sm"})}</form>`}</td></tr>`).join(""),
    "Ainda usando as regras de exemplo (nenhuma versão salva).",4);
  const help=`<details class="bh-hd-rules-help"><summary>Como escrever regras</summary>
    <pre class="bh-hd-detail">regra "Nome que aparece no alerta [[{campo}]]" {
    id = apelido            # opcional, para outra regra usar em "exige"
    nivel = grave           # info, baixo, medio, alto ou grave
    fonte = acessos         # de onde vêm os registros
    exige = overlay         # outra regra precisa ter disparado no mesmo PC (janela = 30m)
    acesso contem "VM_WRITE"
    assinatura != valida
    qualquer { nome em familia_x ; sha256 em familia_x }   # OU
    nenhum { caminho comeca "C:\\Program Files\\" }         # exclusão
    quando &lt; 24h            # rodou/aconteceu nas últimas 24 h (criado &gt; 30d = há mais de 30 dias)
    contagem &gt;= 3           # pelo menos 3 registros
}
lista "familia_x" {
    nomes = "inject.exe", "menu.exe"
    hashes = "&lt;sha256&gt;"
}</pre>
    <p>Operadores: <code>=</code> <code>!=</code> <code>contem</code> <code>nao contem</code> <code>comeca</code> <code>termina</code> <code>~</code> (expressão regular) <code>em</code> <code>nao em</code> <code>&gt;</code> <code>&lt;</code> <code>&gt;=</code> <code>&lt;=</code> <code>existe</code>. Sem diferenciar maiúsculas; vários valores separados por vírgula valem como OU. Nível info só fica no histórico (não vira alerta).</p>
    ${table("Fontes e campos",'<th>Fonte</th><th>Campos</th>',Object.entries(FIELDS).map(([k,v])=>`<tr><td><code>${h(k)}</code></td><td>${h(v)}</td></tr>`).join(""),"",2)}
  </details>`;
  return panel("Regras",editor+help,{hint:`${set.parsed.rules.length} regra(s) ativa(s). Cada telagem, achado ou arquivo que chega de um PC passa pelas regras; a que dispara vira alerta. Sinais fracos sozinhos, fortes quando juntos.`})
    +testHtml+panel("Versões anteriores",hist,{flush:true});
}

module.exports={rulesTab};
