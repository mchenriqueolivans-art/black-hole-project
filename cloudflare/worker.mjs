// BLACK HOLE CUP - Cloudflare Workers webhook gateway (sem cobrancas).
// Binding D1: EVENTS_DB. Secrets: MP_WEBHOOK_SECRET, BRIDGE_TOKEN.
// A assinatura de Mercado Pago e verificada antes de armazenar. O bot deve
// consultar a API oficial de pagamentos antes de confirmar inscricoes.
const encoder = new TextEncoder();
function json(data, status=200) {
  return new Response(JSON.stringify(data), {
    status, headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY"
    }
  });
}
function signatureParts(value) {
  const parts = Object.create(null);
  for (const pair of String(value||"").split(",")) {
    const i=pair.indexOf("=");
    if (i>0) parts[pair.slice(0,i).trim()]=pair.slice(i+1).trim();
  }
  return parts;
}
async function constantTimeMatch(a,b) {
  if (!a || !b || a.length>1024 || b.length>1024) return false;
  const [ha,hb]=await Promise.all([
    crypto.subtle.digest("SHA-256",encoder.encode(a)),
    crypto.subtle.digest("SHA-256",encoder.encode(b))
  ]);
  const x=new Uint8Array(ha),y=new Uint8Array(hb);
  let difference=0;
  for (let i=0;i<x.length;i++) difference|=x[i]^y[i];
  return difference===0;
}
async function validSignature(request,resourceId,secret) {
  const {ts,v1}=signatureParts(request.headers.get("x-signature"));
  const requestId=request.headers.get("x-request-id");
  if (!requestId || requestId.length>200 ||
      !/^\d{10,13}$/.test(ts||"") || !/^[a-f0-9]{64}$/i.test(v1||"")) return false;
  const milliseconds=Number(ts)*(ts.length===10?1000:1);
  if (!Number.isFinite(milliseconds)||Math.abs(Date.now()-milliseconds)>600000) return false;
  const manifest="id:"+resourceId.toLowerCase()+";request-id:"+requestId+";ts:"+ts+";";
  const key=await crypto.subtle.importKey("raw",encoder.encode(secret),
    {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const mac=new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode(manifest)));
  const received=Uint8Array.from(v1.match(/../g),p=>parseInt(p,16));
  let diff=0;
  for (let i=0;i<mac.length;i++) diff|=mac[i]^received[i];
  return diff===0;
}
async function bridgeAuthorized(request,env) {
  if (!env.BRIDGE_TOKEN) return false;
  const auth=request.headers.get("authorization")||"";
  if (!auth.startsWith("Bearer ")) return false;
  return constantTimeMatch(auth.slice(7),env.BRIDGE_TOKEN);
}
async function bridgeRequest(request,env,path,url) {
  if (!env.BRIDGE_TOKEN || !env.EVENTS_DB) return json({error:"bridge_not_configured"},503);
  if (!await bridgeAuthorized(request,env)) return json({error:"unauthorized"},401);
  try {
    if (request.method==="GET" && path==="/internal/events") {
      const requested=Number(url.searchParams.get("limit")||25);
      const limit=Number.isInteger(requested)?Math.min(50,Math.max(1,requested)):25;
      const result=await env.EVENTS_DB.prepare(
        "SELECT id,topic,resource_id,request_id FROM incoming_events WHERE status='pending' ORDER BY id LIMIT ?"
      ).bind(limit).all();
      return json({events:result.results||[]});
    }
    const matched=/^\/internal\/events\/(\d+)\/ack$/.exec(path);
    if (request.method==="POST"&&matched) {
      const id=Number(matched[1]);
      if (!Number.isSafeInteger(id)||id<1) return json({error:"invalid_event"},400);
      const result=await env.EVENTS_DB.prepare(
        "UPDATE incoming_events SET status='processed' WHERE id=? AND status='pending'"
      ).bind(id).run();
      if (Number(result.meta?.changes||0)>0) return json({acknowledged:true});
      const prior=await env.EVENTS_DB.prepare("SELECT status FROM incoming_events WHERE id=?").bind(id).first();
      return prior?.status==="processed"?json({acknowledged:true}):json({error:"event_not_found"},404);
    }
    return json({error:"not_found"},404);
  } catch {
    return json({error:"database_unavailable"},503);
  }
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    const path=url.pathname;
    if (request.method==="GET"&&path==="/health")
      return json({status:"ok",service:"blackholecup-mp-webhook",accepting_payments:false});
    if (path.startsWith("/internal/")) return bridgeRequest(request,env,path,url);
    if (request.method!=="POST"||path!=="/webhooks/mercadopago")
      return json({error:"not_found"},404);
    if (!env.MP_WEBHOOK_SECRET || !env.EVENTS_DB)
      return json({error:"webhook_not_configured"},503);
    const size=Number(request.headers.get("content-length")||0);
    if (size>12000) return json({error:"payload_too_large"},413);
    let raw;
    try {raw=await request.text();}catch{return json({error:"invalid_body"},400);}
    if (encoder.encode(raw).length>12000) return json({error:"payload_too_large"},413);
    let data;
    try {data=JSON.parse(raw);}catch{return json({error:"invalid_json"},400);}
    const topic=String(data?.type||"");
    const bodyId=String(data?.data?.id||"").trim();
    const queryId=String(url.searchParams.get("data.id")||url.searchParams.get("data_id")||"").trim();
    if (!["payment","order"].includes(topic)||!bodyId||bodyId!==queryId||
        !/^[a-zA-Z0-9_-]{1,96}$/.test(queryId))
      return json({error:"invalid_event"},400);
    if (!await validSignature(request,queryId,env.MP_WEBHOOK_SECRET))
      return json({error:"invalid_signature"},401);
    const requestId=request.headers.get("x-request-id");
    try {
      await env.EVENTS_DB.prepare(
        "INSERT OR IGNORE INTO incoming_events(topic,resource_id,request_id,payload) VALUES (?,?,?,?)"
      ).bind(topic,queryId,requestId,raw).run();
      return json({received:true,queued:true});
    }catch{return json({error:"store_unavailable"},503);}
  }
};