// Keep the status scheduler ticking even when a single media GET takes minutes.
// The engine owns download limits, shutdown, and deduplication for manual checks.
export function createVideoPollScheduler(engine,{
 intervalMs=10_000, errorBackoffMs=60_000, maxChecks=4,
 now=Date.now, onPumpError=()=>console.error('Video queue temporarily unavailable'),
}={}){
 const inFlight=new Set(), retryAt=new Map();
 let timer, pumping=false, running=false, lastId=null;
 function tick(){
  if(!running)return;
  if(!pumping){
   pumping=true;
   void Promise.resolve().then(()=>engine.pump()).catch(onPumpError).finally(()=>{pumping=false;});
  }
  const time=now();
  for(const [id,due] of retryAt)if(due<=time)retryAt.delete(id);
  const pending=engine.pendingIds();
  const previous=pending.indexOf(lastId);
  // Rotate through the list so repeatedly pending jobs cannot starve later jobs.
  for(let i=0;i<pending.length&&inFlight.size<maxChecks;i++){
   const id=pending[(previous+1+i)%pending.length];
   if(inFlight.has(id)||retryAt.has(id))continue;
   inFlight.add(id);lastId=id;
   void Promise.resolve().then(()=>engine.check(id))
    .catch(()=>{if(running)retryAt.set(id,now()+errorBackoffMs);})
    .finally(()=>{inFlight.delete(id);});
  }
 }
 return {
  start(){
   if(running)return;
   running=true;timer=setInterval(tick,intervalMs);timer.unref();
  },
  stop(){running=false;clearInterval(timer);retryAt.clear();},
  tick,
 };
}
