"use strict";

function createReconciler({store,mp,notify=async()=>{}}) {
  let running=false;
  async function run({tournamentId=null,limit=50}={}) {
    if(running) return {skipped:true,reason:"already-running"};
    running=true;
    const summary={registrations:0,payments:0,confirmed:0,review:0,errors:0};
    try {
      const args=[];
      let sql="SELECT * FROM registrations WHERE status IN ('pending','expired','review')";
      if(tournamentId!==null) { sql+=" AND tournament_id=?";args.push(Number(tournamentId)); }
      sql+=" ORDER BY id LIMIT ?";args.push(Math.max(1,Math.min(200,Number(limit)||50)));
      const registrations=store.all(sql,...args);
      summary.registrations=registrations.length;
      for(const registration of registrations) {
        try {
          const matches=await mp.searchByReference(`wc-reg-${registration.id}`);
          for(const candidate of matches) {
            const payment=await mp.payment(candidate.id);
            const result=store.applyVerifiedPayment(payment);
            summary.payments++;
            if(result.kind==="confirmed") {summary.confirmed++;await notify(result);}
            else if(result.kind==="review") summary.review++;
          }
        } catch(error) {
          summary.errors++;
          store.audit?.("reconciliation.error",registration.id,"system",String(error.message||error).slice(0,500));
        }
      }
      return summary;
    } finally { running=false; }
  }
  return {run};
}

async function drainBridge({bridge,store,processWebhook,limit=25}) {
  const summary={received:0,acknowledged:0,errors:0};
  const events=await bridge.list(limit);
  for(const remote of events) {
    summary.received++;
    try {
      if(!Number.isSafeInteger(remote.id)||remote.id<1||!["payment","order"].includes(remote.topic)||
          !/^[a-zA-Z0-9_-]{1,96}$/.test(String(remote.resource_id||""))||
          !String(remote.request_id||"").trim()) throw new Error("Evento remoto invalido");
      const local=store.enqueueWebhook({
        topic:remote.topic,resourceId:remote.resource_id,requestId:remote.request_id,
        payload:{type:remote.topic,data:{id:remote.resource_id}}
      });
      if(local.status!=="processed") await processWebhook(local.id);
      // Somente confirmar a entrega depois da verificacao financeira local.
      if(store.webhookEvent(local.id)?.status==="processed") {
        await bridge.ack(remote.id);
        summary.acknowledged++;
      }
    }catch(error) {
      summary.errors++;
      console.error("[cloudflare bridge] event processing:",String(error.message||error).slice(0,160));
    }
  }
  return summary;
}
function startReconciliation({store,mp,bridge=null,notify,processWebhook,intervalMs=5*60*1000}) {
  const reconciler=createReconciler({store,mp,notify});
  let stopped=false,cycleRunning=false;
  async function cycle() {
    if(stopped||cycleRunning) return;
    cycleRunning=true;
    try {
      store.recoverStaleWebhooks();
      if(bridge) {
        try {await drainBridge({bridge,store,processWebhook});}
        catch(error){console.error("[cloudflare bridge]",String(error.message||error).slice(0,160));}
      }
      for(const event of store.webhooksDue(Date.now(),25)) await processWebhook(event.id);
      await reconciler.run();
    } finally {cycleRunning=false;}
  }
  const first=setTimeout(()=>cycle().catch(error=>console.error("[reconciliation]",error.message)),15000);
  first.unref();
  const timer=setInterval(()=>cycle().catch(error=>console.error("[reconciliation]",error.message)),intervalMs);
  timer.unref();
  return {run:reconciler.run,stop(){stopped=true;clearTimeout(first);clearInterval(timer);}};
}

module.exports={createReconciler,drainBridge,startReconciliation};
