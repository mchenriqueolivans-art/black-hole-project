"use strict";
/*
 * Asset URLs tied to their contents, rather than manually managed releases.
 * Square Cloud caches CSS/JS aggressively; changing the ?v hash forces the
 * browser/CDN to retrieve the corresponding new version after deployment.
 *
 * This module owns only public, allowlisted static assets. It intentionally
 * never exposes .env, SQLite databases, backups or source files.
 */
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const PUBLIC_FILES=Object.freeze({
  "style.css":"text/css; charset=utf-8",
  "landing.css":"text/css; charset=utf-8",
  "login.css":"text/css; charset=utf-8",
  "final.css":"text/css; charset=utf-8",
  "home-motion.js":"text/javascript; charset=utf-8",
  "scoreboard-client.js":"text/javascript; charset=utf-8"
});
const files=new Map();
for(const [file,type] of Object.entries(PUBLIC_FILES)){
  const buffer=fs.readFileSync(path.join(__dirname,"..","web",file));
  files.set("/"+file,Object.freeze({
    type,content:buffer,
    revision:crypto.createHash("sha256").update(buffer).digest("hex").slice(0,16)
  }));
}
function assetUrl(file){
  const entry=files.get("/"+String(file).replace(/^\//,""));
  if(!entry)throw new Error("Arquivo público não autorizado.");
  return "/"+file.replace(/^\//,"")+"?v="+entry.revision;
}
function serveAsset(req,res,pathname,searchParams,send){
  if(req.method!=="GET"&&req.method!=="HEAD")return false;
  const entry=files.get(pathname);
  if(!entry)return false;
  const isVersioned=searchParams.get("v")===entry.revision;
  send(res,200,req.method==="HEAD"?"":entry.content,entry.type,{
    "Cache-Control":isVersioned?"public, max-age=31536000, immutable":"no-cache, must-revalidate",
    "ETag":'"'+entry.revision+'"',
    "X-Content-Type-Options":"nosniff"
  });
  return true;
}
module.exports={assetUrl,serveAsset};
