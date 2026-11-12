"use strict";
// Configura apenas o Discord da aplicacao Square Cloud em homologacao.
// Nunca copia credenciais financeiras, nao liga Gateway e nao imprime segredos.
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {spawnSync}=require("node:child_process");
const dotenv=require("dotenv");
const root=path.resolve(__dirname,"..");
const src=dotenv.parse(fs.readFileSync(path.join(root,".env")));
const keys=["DISCORD_TOKEN","DISCORD_CLIENT_ID","DISCORD_GUILD_ID"];
for(const key of keys) if(!src[key] || /[\r\n]/.test(src[key])) throw new Error("Configuracao ausente ou invalida: "+key);
if(!/^\d{16,22}$/.test(src.DISCORD_CLIENT_ID)||!/^\d{16,22}$/.test(src.DISCORD_GUILD_ID))
  throw new Error("Identificadores do Discord invalidos");
const vars={
  DISCORD_TOKEN:src.DISCORD_TOKEN,
  DISCORD_CLIENT_ID:src.DISCORD_CLIENT_ID,
  DISCORD_GUILD_ID:src.DISCORD_GUILD_ID,
  BIND_HOST:"0.0.0.0",
  PORT:"80",
  DB_PATH:"./data/winnerscup.sqlite",
  PUBLIC_BASE_URL:"https://blackholecup-bot.squareweb.app",
  MP_PAYMENTS_ENABLED:"false",
  DISCORD_GATEWAY_ENABLED:"false"
};
for(const optional of ["ADMIN_DISCORD_IDS","STAFF_LOG_CHANNEL_ID","BRAND_NAME","BRAND_SUBTITLE"]) {
  if(src[optional] && !/[\r\n]/.test(src[optional])) vars[optional]=src[optional];
}
const app="8f2e883d4bd0463391fddad4c57170f4";
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bhc-square-secrets-"));
const secretFile=path.join(tmp,"config.env");
try {
  const body=Object.entries(vars).map(([k,v])=>{
    const val=String(v);
    if(/[\r\n]/.test(val))throw new Error("Nova linha nao permitida");
    return k+"="+JSON.stringify(val);
  }).join("\n")+"\n";
  fs.writeFileSync(secretFile,body,{encoding:"utf8",mode:0o600});
  const command='squarecloud app env set --app '+app+' --from-file '+secretFile;
  const r=spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",command],{
    cwd:root,windowsHide:true,encoding:"utf8",timeout:60000,
    maxBuffer:200000
  });
  // Saidas brutas podem conter secrets. Substituir TODOS os valores antes de diagnosticar.
  let diagnostic=String(r.stdout||"")+"\\n"+String(r.stderr||"");
  for(const value of Object.values(vars).sort((a,b)=>String(b).length-String(a).length)){
    if(value && String(value).length>=4) diagnostic=diagnostic.split(String(value)).join("[REDACTED]");
  }
  diagnostic=diagnostic.replace(/[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}/g,"[TOKEN_REDACTED]");
  console.log(JSON.stringify({
    diagnostic:r.status!==0?diagnostic.slice(0,1300):undefined,

    action:"squarecloud_discord_env",
    exitCode:r.status,
    variableCount:Object.keys(vars).length,
    variableNames:Object.keys(vars).filter(k=>k!=="DISCORD_TOKEN"),
    credentialsPrinted:false,
    gatewayActivated:false,
    paymentsEnabled:false
  }));
  if(r.status!==0)process.exitCode=1;
} finally {
  try{fs.rmSync(tmp,{recursive:true,force:true})}catch{}
}
