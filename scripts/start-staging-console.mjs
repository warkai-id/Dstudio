/**
 * Linux / Coolify staging entrypoint for Dramasaku Studio (f14f694 baseline).
 * Paid calls remain strictly OFF (internalTeam: true, HUBMODEL_WALLET_UNVERIFIED).
 * Requires persistent DRAMASAKU_DATA_DIR, secret manager credentials, exact HTTPS
 * DRAMASAKU_PUBLIC_ORIGIN, and unique admin password provisioned before listen.
 */
import {startStagingConsole} from './staging-console-lib.mjs';

let instance=null;
try{
 instance=await startStagingConsole({env:process.env});
 // Clear one-time bootstrap password from process env immediately after provisioning.
 delete process.env.DRAMASAKU_INITIAL_TEAM_PASSWORD;
 console.log('DRAMASAKU STAGING CONSOLE READY (HUBMODEL + 888API CATALOG READY · PAID OFF)');
 console.log(`Bind: http://${instance.config.host}:${instance.config.port}`);
 console.log(`Public origin: ${instance.config.publicOrigin}`);
 console.log(`Data dir: ${instance.config.dataDir}`);
 console.log(`Payload shape: ${instance.config.payloadShape}`);
 console.log(instance.admin.provisioned
  ?'Admin password: provisioned from DRAMASAKU_INITIAL_TEAM_PASSWORD (remove that env var after first boot).'
  :'Admin password: using existing persisted hash in data volume.');
 console.log('Paid generation: OFF at startup; see Admin readiness for the optional single-job test.');
}catch(error){
 console.error(`Staging console refused to start: ${error.message}`);
 process.exit(1);
}

let shuttingDown=false;
async function shutdown(signal){
 if(shuttingDown)return;
 shuttingDown=true;
 console.log(`Received ${signal}; shutting down Dramasaku staging console...`);
 try{await instance?.close();}
 finally{process.exit(0);}
}
process.on('SIGTERM',()=>void shutdown('SIGTERM'));
process.on('SIGINT',()=>void shutdown('SIGINT'));
