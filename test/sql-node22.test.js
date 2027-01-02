"use strict";
// O Node 22.13 (o do servidor) erra quando a consulta usa ?1/?2 com valores em ordem: quebra ou compara com vazio.
// No Node 24 funciona, então o erro passava no PC e só aparecia no ar. Aqui barra antes: usar sempre "?".
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const raiz=path.join(__dirname,"..","src");
const arquivos=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?arquivos(path.join(dir,e.name)):e.name.endsWith(".js")?[path.join(dir,e.name)]:[]);
test("nenhuma consulta ao banco usa parâmetro numerado (?1)",()=>{
  const achados=[];
  for(const f of arquivos(raiz))fs.readFileSync(f,"utf8").split(/\r?\n/).forEach((l,i)=>{
    if(/(?:=|<|>|\(|,|\bLIKE )\s*\?[1-9]\d*(?=\s*(?:AND|OR|\)|,|`|"|$))/.test(l)&&/\b(SELECT|INSERT|UPDATE|DELETE|WHERE|VALUES|AND)\b/.test(l))achados.push(path.relative(raiz,f)+":"+(i+1));
  });
  assert.deepEqual(achados,[]);
});
