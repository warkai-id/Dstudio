export function consoleOptions(env=process.env){
 if(env.STUDIO_OFFLINE!==undefined&&!['0','1'].includes(env.STUDIO_OFFLINE))throw Error('STUDIO_OFFLINE must be 0 or 1');
 if(env.DRAMASAKU_MANAGED_VIDEO==='0')throw Error('Dramasaku requires managed Hubmodel routing');
 if(env.DRAMASAKU_PAID_TEST_SESSION!==undefined&&!['0','1'].includes(env.DRAMASAKU_PAID_TEST_SESSION))throw Error('DRAMASAKU_PAID_TEST_SESSION must be 0 or 1');
 const offline=env.STUDIO_OFFLINE!=='0';
 const hosts=(env.DRAMASAKU_HUBMODEL_MEDIA_HOSTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 for(const host of hosts)if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host))throw Error('DRAMASAKU_HUBMODEL_MEDIA_HOSTS requires exact DNS hostnames');
 let paidTestSession=null;
 if(env.DRAMASAKU_PAID_TEST_SESSION==='1'){
  const rawCap=(env.DRAMASAKU_MANUAL_TEST_CAP_CNY||'').trim();
  const cap=Number(rawCap);
  if(!rawCap||!/^\d+(?:\.\d{1,3})?$/.test(rawCap)||!Number.isFinite(cap)||cap<=0)throw Error('DRAMASAKU_MANUAL_TEST_CAP_CNY must be a positive CNY amount (e.g. 33.82)');
  paidTestSession={enabled:true,manualCapCny:cap};
 }
 return {managedVideo:true,videoEnabled:!offline,videoCapabilityVerified:!offline,readOnlyEnabled:!offline,channelMediaHosts:{hubmodel:hosts},publicOrigin:env.DRAMASAKU_PUBLIC_ORIGIN||null,paidTestSession};
}
