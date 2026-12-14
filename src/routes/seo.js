"use strict";
/*
 * robots.txt e sitemap.xml (divulgação do Hermes, 2026-12-06). Abertos a todos, antes do portão de login:
 * sem eles o Google batia num redirecionamento para /entrar e não achava as páginas de vitrine.
 * Só entram páginas que o visitante lê sem conta (ver visitorCanRead em src/http.js). O endereço secreto do
 * cofre NUNCA entra aqui: listar um caminho no robots.txt é anunciá-lo.
 */
const {config}=require("../config");
const {GAMES}=require("../games");
const {send}=require("../http-kit");

const PUBLIC_PAGES=["/","/otimizador","/otimizador/baixar","/otimizador/termos","/campeonatos","/loja","/guildas","/ranking"];
// Áreas de conta, ação e ferramenta: não servem ao Google (e quase todas pedem login).
const DISALLOW=["/admin","/api/","/entrar","/minha-conta","/hermes/entrar","/hermes/baixar/arquivo","/hermes/teste/","/otimizador/entrar","/otimizador/baixar/arquivo","/otimizador/teste/","/overlay/","/c/","/launcher/baixar"];
const CACHE={"Cache-Control":"public, max-age=3600"};
const base=()=>String(config.publicBaseUrl||"").replace(/\/+$/,"");
const xml=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");

function sitemapPaths(){return [...PUBLIC_PAGES,...GAMES.map(game=>"/jogo/"+game.id)];}
function robotsTxt(){
  const b=base();
  return ["User-agent: *","Allow: /",...DISALLOW.map(p=>"Disallow: "+p),...(b?["","Sitemap: "+b+"/sitemap.xml"]:[]),""].join("\n");
}
function sitemapXml(){
  const b=base();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    +sitemapPaths().map(p=>`  <url><loc>${xml(b+p)}</loc></url>`).join("\n")+`\n</urlset>\n`;
}
function handle(req,res,u){
  const p=u.pathname;
  if(p!=="/robots.txt"&&p!=="/sitemap.xml")return false;
  if(req.method!=="GET"&&req.method!=="HEAD"){send(res,405,"Método não permitido.","text/plain; charset=utf-8",{Allow:"GET, HEAD"});return true;}
  if(p==="/robots.txt"){send(res,200,req.method==="HEAD"?"":robotsTxt(),"text/plain; charset=utf-8",CACHE);return true;}
  // Sem endereço público (rodando local) não há como montar um mapa com endereços absolutos.
  if(!base()){send(res,404,"Sem PUBLIC_BASE_URL.","text/plain; charset=utf-8");return true;}
  send(res,200,req.method==="HEAD"?"":sitemapXml(),"application/xml; charset=utf-8",CACHE);
  return true;
}
module.exports={handle,robotsTxt,sitemapXml,sitemapPaths,PUBLIC_PAGES,DISALLOW};
