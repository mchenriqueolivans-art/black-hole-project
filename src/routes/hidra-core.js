"use strict";
// HIDRA CORE (dono, 2026-12-12): /hidra-core/baixar — login com Discord + cargo de download. O link vem do painel
// do bot; o arquivo vem do servidor do HIDRA CORE (ver src/hidra-core.js).
const {redirect,errorPage,headers}=require("../http-kit");
const {createLimiter}=require("../rate-limit");
const core=require("../hidra-core");

const PATH="/hidra-core/baixar";
const limiter=createLimiter({limit:4}); // por conta, por minuto

async function handle(req,res,u,session){
  if(u.pathname!==PATH)return false;
  if(req.method!=="GET"&&req.method!=="HEAD"){errorPage(res,405,"Método não permitido.");return true;}
  if(!session){redirect(res,"/entrar/discord?next="+encodeURIComponent(PATH));return true;}
  const userId=String(session.userId);
  if(!(await require("../hidra-acesso").podeBaixar(userId))){errorPage(res,403,"Você não tem acesso para baixar o HIDRA CORE.");return true;}
  const inf=await core.info();
  if(!inf){errorPage(res,503,"O HIDRA CORE está fora do ar agora. Tente de novo em alguns minutos.");return true;}
  if(req.method==="HEAD"){res.writeHead(200,headers({"Content-Type":"application/octet-stream","Content-Length":String(inf.size)}));res.end();return true;}
  if(!limiter.hit("hidra-core:"+userId).ok){errorPage(res,429,"Muitos downloads seguidos. Espere um minuto.");return true;}
  require("../store").audit("core.download",userId,userId,inf.version);
  await core.stream(res,inf,headers);
  return true;
}

module.exports={handle,PATH};
