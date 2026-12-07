export function consoleOptions(env=process.env){
 if(env.STUDIO_OFFLINE!==undefined&&!['0','1'].includes(env.STUDIO_OFFLINE))throw Error('STUDIO_OFFLINE must be 0 or 1');
 if(env.DRAMASAKU_MANAGED_VIDEO==='0')throw Error('Dramasaku requires managed Hubmodel routing');
 const offline=env.STUDIO_OFFLINE!=='0';
 const hosts=(env.DRAMASAKU_HUBMODEL_MEDIA_HOSTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 for(const host of hosts)if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host))throw Error('DRAMASAKU_HUBMODEL_MEDIA_HOSTS requires exact DNS hostnames');
 return {managedVideo:true,videoEnabled:!offline,videoCapabilityVerified:!offline,readOnlyEnabled:!offline,htPilotEnabled:env.DRAMASAKU_HT_PILOT==='1',channelMediaHosts:{hubmodel:hosts},publicOrigin:env.DRAMASAKU_PUBLIC_ORIGIN||null};
}
