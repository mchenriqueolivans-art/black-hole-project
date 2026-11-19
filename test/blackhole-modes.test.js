"use strict";
// Passo 1 do PROMPT-LOGIN-DASHBOARD-BLACK-HOLE.md: a cena do buraco negro tem
// uma coreografia de scroll POR TELA ("modo"), lida de data-bh-mode. Sem o
// atributo é a home — e a curva da home continua EXATAMENTE a aprovada pelo
// dono (encolhe até ~metade e vai para a direita, dentro da tela).
// A cena em si só roda no navegador (WebGL); aqui travamos o contrato no fonte,
// como os outros testes de animação fazem.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const src=fs.readFileSync(path.join(__dirname,"..","web","motion","blackhole.js"),"utf8");

test("a cena lê o modo de data-bh-mode e cai para 'home' sem atributo",()=>{
  assert.match(src,/createScene\(container,canvas,container\.dataset\.bhMode\)/,"lê data-bh-mode do [data-blackhole]");
  assert.match(src,/function resolveMode\(/,"tem o resolvedor de modo");
  assert.match(src,/\?key:"home"/,"sem atributo (ou modo desconhecido) vira 'home'");
  assert.match(src,/dataset\.bhModeResolved=scene\.mode/,"expõe o modo resolvido para conferência");
});

test("existem os três modos: home, login e dashboard",()=>{
  const modes=/const MODES=\{([\s\S]*?)\n\};/.exec(src);
  assert.ok(modes,"há a tabela MODES");
  for(const name of ["home","login","dashboard"])
    assert.match(modes[1],new RegExp("^\\s*"+name+"\\(s,t,e,pointer\\)\\{","m"),"modo "+name+" com a assinatura (s,t,e,pointer)");
});

test("login tem curva própria (Passo 3: mergulho); dashboard, por enquanto, clona a home",()=>{
  const login=/login\(s,t,e,pointer\)\{([\s\S]*?)\n\s*\},/.exec(src);
  assert.ok(login,"há a curva login");
  const body=login[1];
  assert.match(body,/s\.camera\.position\.z=6\.2-e\*/,"a câmera APROXIMA ao rolar (mergulho)");
  assert.match(body,/s\.clock=\(s\.clock\|\|0\)\+dt\*\(1\+e\*/,"o disco acelera com relógio próprio (sem pulo de fase)");
  assert.match(body,/s\.diskUniforms\.uTime\.value=s\.clock/,"o shader usa o relógio próprio");
  assert.match(body,/s\.photon\.material\.opacity=0\.8\+e\*/,"o anel de fótons brilha mais");
  assert.match(body,/s\.diskUniforms\.uIntensity\.value=1\+e\*/,"o disco intensifica");
  assert.doesNotMatch(body,/MODES\.home/,"login não clona mais a home");
  assert.match(src,/dashboard\(s,t,e,pointer\)\{MODES\.home\(s,t,e,pointer\);\}/,"dashboard ainda clona a home");
});

test("a curva da HOME ancora o buraco negro no canto direito ao rolar, girando",()=>{
  const home=/home\(s,t,e,pointer\)\{([\s\S]*?)\n\s*\},/.exec(src);
  assert.ok(home,"há a curva home");
  const body=home[1];
  assert.match(body,/s\.group\.rotation\.z=t\*0\.08/,"gira sempre, independente do scroll");
  assert.match(body,/s\.group\.position\.x=2\.6\+e\*2\.0/,"ancora na borda direita (metade pra fora)");
  assert.match(body,/s\.group\.scale\.setScalar\(0\.86-e\*0\.24\)/,"encolhe de leve");
  assert.match(body,/s\.stars\.position\.x=-e\*1\.2/);
  // A cena da home é FIXA e lê a rolagem da página inteira (data-bh-dock).
  assert.match(src,/const dock=container\.hasAttribute\("data-bh-dock"\)/,"há o modo de cena fixa ancorada");
  assert.match(src,/window\.scrollY\/\(window\.innerHeight/,"o progresso vem da rolagem da página");
});

test("o render usa a curva do modo e mantém o que é comum (ponteiro, estrelas, lookAt)",()=>{
  assert.match(src,/const curve=MODES\[state\.mode\]/,"escolhe a curva pelo modo");
  assert.match(src,/curve\(state,t,e,pointer\)/,"render chama a curva do modo");
  assert.match(src,/camera\.position\.x\+= \(pointer\.x\*0\.4 - camera\.position\.x\)\*0\.05/,"parallax do ponteiro é comum");
  assert.match(src,/stars\.rotation\.y=t\*0\.01/,"giro das estrelas é comum");
  assert.match(src,/camera\.lookAt\(0,0,0\)/);
});
