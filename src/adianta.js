"use strict";
/*
 * Troca de abas mais rápida (dono, 30 Dez 2026). O navegador pede as próximas abas antes do toque (web/ui/adianta.js) com o
 * cabeçalho X-BH-Adiantar; só essa resposta pode ficar guardada no próprio aparelho, por 1 minuto. O clique usa a cópia e a
 * página abre sem esperar a internet. Todo o resto do site continua "no-store".
 * - "private": nem a Cloudflare nem outro servidor guardam. "Vary: Cookie": entrou ou saiu da conta, a cópia não vale mais.
 * - Só telas de leitura para onde nenhum formulário devolve a pessoa; o Perfil muda ao salvar, então vale 4 s
 *   e só é pedido quando o dedo encosta na aba.
 */
const ABAS=new Map([["/",60],["/campeonatos",60],["/loja",60],["/ranking",60],["/minha-conta",4]]);   // segundos
function adianta(req,res,u){
  if(req.method!=="GET"||req.headers["x-bh-adiantar"]!=="1"||u.search||!ABAS.has(u.pathname))return;
  const escreve=res.writeHead.bind(res);
  res.writeHead=(code,headers,...rest)=>{
    if(code===200&&headers&&typeof headers==="object"&&!headers["Set-Cookie"])headers={...headers,"Cache-Control":`private, max-age=${ABAS.get(u.pathname)}`,Vary:"Cookie"};
    return escreve(code,headers,...rest);
  };
}
module.exports={adianta,ABAS};
