"use strict";

// Regressão de segurança do deploy (CI-01, HARD-01): o segredo da Square Cloud só
// existe num job de deploy preso ao ramo/Environment "producao", sem rodar código
// do projeto, e o pacote publicado sai de uma lista branca (git archive).
// Lê os arquivos como texto: sem parser YAML externo.

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");

const ROOT=path.join(__dirname,"..");
const read=(rel)=>fs.readFileSync(path.join(ROOT,rel),"utf8").replace(/\r\n/g,"\n");
const lines=(rel)=>read(rel).split("\n").map((l)=>l.trim());

// Bloco de um job: da linha "  nome:" (2 espaços) até o próximo job de mesmo nível.
function jobBlock(yml,name) {
  const start=yml.search(new RegExp(`^  ${name}:\\s*$`,"m"));
  if(start<0) return null;
  const rest=yml.slice(start+1);
  const next=rest.search(/^  [A-Za-z0-9_-]+:\s*$/m);
  return next<0 ? yml.slice(start) : yml.slice(start,start+1+next);
}

const DEPLOY=".github/workflows/deploy-producao.yml";

test("deploy-producao: job deploy preso ao Environment e ao ramo producao, depois dos testes", () => {
  const yml=read(DEPLOY);
  assert.ok(yml.includes("environment: producao"),"falta environment: producao");
  assert.ok(yml.includes("refs/heads/producao"),"falta a trava de ramo refs/heads/producao");
  assert.ok(yml.includes("needs: test"),"deploy precisa depender do job test");
  assert.ok(yml.includes("git archive HEAD src web"),"pacote precisa sair de lista branca (git archive)");

  const deploy=jobBlock(yml,"deploy");
  const testJob=jobBlock(yml,"test");
  assert.ok(deploy,"job deploy não encontrado");
  assert.ok(testJob,"job test não encontrado");

  assert.match(deploy,/environment: producao/);
  assert.match(deploy,/if: github\.ref == 'refs\/heads\/producao'/);
  assert.match(deploy,/needs: test/);
  assert.match(deploy,/permissions:\s*\n\s*contents: read/);
  assert.match(deploy,/persist-credentials: false/);
  assert.match(deploy,/set -euo pipefail/);
  // O job com o segredo não roda código do projeto (testes, scripts npm, dependências).
  assert.ok(!deploy.includes("npm run verify"),"job deploy não pode rodar npm run verify");
  assert.ok(!/\bnpm (ci|install|test|run)\b/.test(deploy),"job deploy não pode rodar npm");

  // O job de testes não vê o segredo.
  assert.match(testJob,/npm run verify/);
  assert.ok(!testJob.includes("SQUARECLOUD_API_KEY"),"job test não pode receber o segredo");
  assert.match(testJob,/permissions:\s*\n\s*contents: read/);
});

test("deploy-producao: lista branca não leva segredos, banco, testes nem docs", () => {
  const yml=read(DEPLOY);
  const m=yml.match(/git archive HEAD ([^|\n]+)\|/);
  assert.ok(m,"linha do git archive não encontrada");
  const entries=m[1].trim().split(/\s+/);
  for(const bad of [".env","data","test","docs","scripts","_work","cloudflare",".github","h.txt","."]) {
    assert.ok(!entries.includes(bad),`lista branca não pode incluir ${bad}`);
  }
  for(const need of ["src","web","package.json","package-lock.json","app-start.js","squarecloud.app"]) {
    assert.ok(entries.includes(need),`lista branca precisa incluir ${need}`);
  }
  // A publicação é feita de dentro do pacote montado, não da raiz do checkout.
  assert.match(yml,/cd "\$STAGE"\s*\n\s*squarecloud commit "\$APP_ID" --restart/);
});

test("ci.yml: token do GitHub só com leitura", () => {
  const ci=read(".github/workflows/ci.yml");
  assert.match(ci,/permissions:\s*\n\s*contents: read/);
  assert.match(ci,/persist-credentials: false/);
  assert.ok(!ci.includes("secrets."),"ci.yml roda código de push/PR: não pode receber segredos");
});

test("squarecloud.ignore: barra rascunhos e segredos sem tirar licenças do vendor", () => {
  const l=lines("squarecloud.ignore");
  for(const need of ["scripts/","_work/","*.bak","PASSAGEM-*",".env"]) {
    assert.ok(l.includes(need),`squarecloud.ignore precisa da linha ${need}`);
  }
  for(const bad of ["*.md","*.txt","squarecloud.app","package.json","package-lock.json","package*.json"]) {
    assert.ok(!l.includes(bad),`squarecloud.ignore não pode ter a linha ${bad}`);
  }
});

test(".gitignore: cópias .bak e h.txt fora do repositório", () => {
  const l=lines(".gitignore");
  assert.ok(l.includes("*.bak"),".gitignore precisa de *.bak");
  assert.ok(l.includes("/h.txt"),".gitignore precisa de /h.txt");
});
