/**
 * Linux / Coolify staging launcher library for Dramasaku Studio (f14f694 baseline).
 * - Separates immutable app code from persistent DRAMASAKU_DATA_DIR volume.
 * - Enforces strict POSIX permissions (0700 dir, 0600 secret/password files).
 * - Provisions a unique admin password BEFORE listen (forbids bootstrap 654321).
 * - Enforces single-instance lock per data directory / SQLite database.
 * - Keeps internalTeam=true and paid calls strictly OFF (HUBMODEL_WALLET_UNVERIFIED).
 */
import {chmod,lstat,mkdir,open,readFile,rm} from 'node:fs/promises';
import {isAbsolute,join,resolve} from 'node:path';
import {createLocalConsole} from '../apps/control-server/server.mjs';
import {teamPassword,validTeamPassword} from '../apps/control-server/team-password.mjs';
import {resolveVideoPayloadShape} from '../packages/providers/src/video-routes.mjs';

const BOOTSTRAP_PASSWORD='654321';

function isPidAlive(pid){
 if(!Number.isInteger(pid)||pid<=0)return false;
 try{process.kill(pid,0);return true;}
 catch(e){return e.code==='EPERM';}
}

export function parseStagingEnv(env=process.env){
 const port=Number(env.PORT||4184);
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('PORT must be 1024..65535');

 const dataDir=(env.DRAMASAKU_DATA_DIR||'').trim();
 if(!dataDir||!isAbsolute(dataDir))throw Error('DRAMASAKU_DATA_DIR must be an absolute path to a persistent volume (e.g. /data)');

 const publicOrigin=(env.DRAMASAKU_PUBLIC_ORIGIN||'').trim();
 if(!publicOrigin)throw Error('DRAMASAKU_PUBLIC_ORIGIN is required (exact https:// origin without trailing slash)');
 let parsedOrigin;
 try{parsedOrigin=new URL(publicOrigin);}catch{throw Error('DRAMASAKU_PUBLIC_ORIGIN is not a valid URL');}
 if(parsedOrigin.protocol!=='https:'||parsedOrigin.origin!==publicOrigin){
  throw Error('DRAMASAKU_PUBLIC_ORIGIN must be an exact https:// origin with no path or trailing slash');
 }

 const rawMediaOrigin=(env.DRAMASAKU_REFERENCE_MEDIA_ORIGIN||'').trim();
 let referenceMediaOrigin=null;
 if(rawMediaOrigin){
  let parsedMedia;
  try{parsedMedia=new URL(rawMediaOrigin);}catch{throw Error('DRAMASAKU_REFERENCE_MEDIA_ORIGIN is not a valid URL');}
  if(parsedMedia.protocol!=='https:'||parsedMedia.origin!==rawMediaOrigin){
   throw Error('DRAMASAKU_REFERENCE_MEDIA_ORIGIN must be an exact https:// origin with no path or trailing slash');
  }
  if(parsedMedia.origin===parsedOrigin.origin){
   throw Error('DRAMASAKU_REFERENCE_MEDIA_ORIGIN must be distinct from DRAMASAKU_PUBLIC_ORIGIN');
  }
  referenceMediaOrigin=rawMediaOrigin;
 }

 const adminToken=env.DRAMASAKU_LOCAL_ADMIN_TOKEN||'';
 if(typeof adminToken!=='string'||adminToken.length<20)throw Error('DRAMASAKU_LOCAL_ADMIN_TOKEN must be at least 20 characters');

 const vaultKey=env.DRAMASAKU_VAULT_KEY_B64||'';
 let decodedVaultKey;
 try{decodedVaultKey=Buffer.from(vaultKey,'base64');}catch{decodedVaultKey=Buffer.alloc(0);}
 if(!vaultKey||decodedVaultKey.length!==32||decodedVaultKey.toString('base64')!==vaultKey.trim()){
  throw Error('DRAMASAKU_VAULT_KEY_B64 must be a valid 32-byte base64 key');
 }

 if(env.DRAMASAKU_CONTAINER_BIND!==undefined&&!['0','1'].includes(env.DRAMASAKU_CONTAINER_BIND)){
  throw Error('DRAMASAKU_CONTAINER_BIND must be 0 or 1');
 }
 const allowContainerBind=env.DRAMASAKU_CONTAINER_BIND==='1';
 const host=allowContainerBind?'0.0.0.0':'127.0.0.1';

 if(env.STUDIO_OFFLINE!==undefined&&!['0','1'].includes(env.STUDIO_OFFLINE)){
  throw Error('STUDIO_OFFLINE must be 0 or 1');
 }

 const hosts=(env.DRAMASAKU_HUBMODEL_MEDIA_HOSTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 for(const h of hosts){
  if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h)){
   throw Error('DRAMASAKU_HUBMODEL_MEDIA_HOSTS requires exact DNS hostnames');
  }
 }
 const api888Hosts=(env.DRAMASAKU_888API_MEDIA_HOSTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 for(const h of api888Hosts){
  if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h)){
   throw Error('DRAMASAKU_888API_MEDIA_HOSTS requires exact DNS hostnames');
  }
 }
 const staging888Paid=env.DRAMASAKU_STAGING_888API_PAID==='1'&&env.STUDIO_OFFLINE==='0'&&
  (!env.DRAMASAKU_STAGING_888API_ORIGIN||env.DRAMASAKU_STAGING_888API_ORIGIN===publicOrigin);
 if(staging888Paid&&(!referenceMediaOrigin||!api888Hosts.includes('888api.xin'))){
  throw Error('888API staging requires a dedicated reference origin and the documented 888api.xin download host');
 }
 const rawMemberToken=(env.DRAMASAKU_TEAM_MEMBER_TOKEN||'').trim();
 let teamMemberToken=null;
 if(rawMemberToken){
  if(rawMemberToken.length<12)throw Error('DRAMASAKU_TEAM_MEMBER_TOKEN must be at least 12 characters');
  if(rawMemberToken===adminToken)throw Error('DRAMASAKU_TEAM_MEMBER_TOKEN must be distinct from DRAMASAKU_LOCAL_ADMIN_TOKEN');
  teamMemberToken=rawMemberToken;
 }

 const payloadShape=resolveVideoPayloadShape({payloadShape:env.DRAMASAKU_PAYLOAD_SHAPE});
 const uiV14Enabled=env.DRAMASAKU_UI_V14==='1';
 const multiUserEnabled=env.DRAMASAKU_MULTI_USER==='1';
 const teamGalleryEnabled=env.DRAMASAKU_TEAM_GALLERY==='1';

 return {
  host,
  port,
  allowContainerBind,
  dataDir:resolve(dataDir),
  publicOrigin,
  referenceMediaOrigin,
  adminToken,
  teamMemberToken,
  vaultKey:vaultKey.trim(),
  channelMediaHosts:{hubmodel:hosts,'888api':api888Hosts},
  initialTeamPassword:env.DRAMASAKU_INITIAL_TEAM_PASSWORD??'',
  payloadShape,
  uiV14Enabled,
  multiUserEnabled,
  teamGalleryEnabled,
  staging888Paid,
  stagingImagePaid:env.STUDIO_OFFLINE==='0'&&env.DRAMASAKU_STAGING_IMAGE_PAID==='1'&&
   Boolean(env.DRAMASAKU_STAGING_888API_ORIGIN)&&env.DRAMASAKU_STAGING_888API_ORIGIN===publicOrigin&&
   Boolean(referenceMediaOrigin)&&referenceMediaOrigin!==publicOrigin&&Boolean(hosts.length||api888Hosts.length),
  teamPilotEnabled:env.DRAMASAKU_TEAM_PAID_CANARY==='1'&&env.STUDIO_OFFLINE==='0',
 };
}

export async function ensureStagingDataDir(dataDir){
 await mkdir(dataDir,{recursive:true,mode:0o700});
 const st=await lstat(dataDir);
 if(st.isSymbolicLink()||!st.isDirectory())throw Error('DRAMASAKU_DATA_DIR must be a real directory, not a symlink');
 if(process.platform!=='win32'){
  await chmod(dataDir,0o700);
  const after=await lstat(dataDir);
  if((after.mode&0o077)!==0)throw Error('DRAMASAKU_DATA_DIR permissions must not be open to group or world (0700 required)');
 }
}

// Locks held by this process. In a container every run is PID 1, so a lock left by a
// killed container carries our own PID and must count as stale unless we hold it.
const heldLocks=new Set();

export async function acquireInstanceLock(dataDir){
 const lockFile=join(dataDir,'.console.lock');
 const payload=JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()});
 for(let attempt=0;attempt<2;attempt++){
  try{
   const fh=await open(lockFile,'wx',0o600);
   try{await fh.writeFile(payload);await fh.sync();}finally{await fh.close();}
   heldLocks.add(lockFile);
   let released=false;
   return {
    lockFile,
    async release(){
     if(released)return;
     released=true;
     await rm(lockFile,{force:true});
     heldLocks.delete(lockFile);
    },
   };
  }catch(e){
   if(e.code!=='EEXIST')throw e;
   let existing=null;
   try{existing=JSON.parse(await readFile(lockFile,'utf8'));}catch{}
   if(existing&&(existing.pid===process.pid?heldLocks.has(lockFile):isPidAlive(existing.pid))){
    throw Object.assign(Error(`STAGING_INSTANCE_LOCKED: data directory is already locked by active PID ${existing.pid}`),{code:'STAGING_INSTANCE_LOCKED'});
   }
   if(attempt===1)throw Object.assign(Error('STAGING_INSTANCE_LOCKED: could not acquire exclusive data directory lock'),{code:'STAGING_INSTANCE_LOCKED'});
   await rm(lockFile,{force:true});
  }
 }
 throw Object.assign(Error('STAGING_INSTANCE_LOCKED'),{code:'STAGING_INSTANCE_LOCKED'});
}

export async function provisionAdminPassword(dataDir,initialPassword){
 const file=join(dataDir,'team-password.json');
 const pw=teamPassword(file);
 if(await pw.configured()){
  const st=await lstat(file);
  if(st.isSymbolicLink()||!st.isFile())throw Error('team-password.json must be a regular file');
  if(process.platform!=='win32'&&(st.mode&0o077)!==0){
   throw Error('TEAM_PASSWORD_PERMISSIONS_TOO_OPEN: team-password.json must be mode 0600');
  }
  return {provisioned:false,file};
 }
 if(!initialPassword||typeof initialPassword!=='string'){
  throw Error('STAGING_ADMIN_PASSWORD_REQUIRED: set DRAMASAKU_INITIAL_TEAM_PASSWORD (12+ chars, letter+number+symbol) before first listen; bootstrap 654321 is forbidden');
 }
 if(initialPassword===BOOTSTRAP_PASSWORD||[...initialPassword].length<12||!validTeamPassword(initialPassword)){
  throw Error('STAGING_ADMIN_PASSWORD_WEAK: DRAMASAKU_INITIAL_TEAM_PASSWORD must be at least 12 characters with letter, number, and symbol (not 654321)');
 }
 await pw.replace(initialPassword);
 if(process.platform!=='win32'){
  const st=await lstat(file);
  if((st.mode&0o077)!==0)throw Error('TEAM_PASSWORD_PERMISSIONS_TOO_OPEN');
 }
 return {provisioned:true,file};
}

export async function startStagingConsole({env=process.env,keyTestFetchImpl}={}){
 const config=parseStagingEnv(env);
 await ensureStagingDataDir(config.dataDir);
 const lock=await acquireInstanceLock(config.dataDir);
 try{
  const admin=await provisionAdminPassword(config.dataDir,config.initialTeamPassword);
  const app=createLocalConsole({
   host:config.host,
   port:config.port,
   allowContainerBind:config.allowContainerBind,
   internalTeam:true,
   teamPilotEnabled:config.teamPilotEnabled,
   staging888Paid:config.staging888Paid,
   stagingImagePaid:config.stagingImagePaid,
   teamLogin:true,
   managedVideo:true,
   adminToken:config.adminToken,
   teamMemberToken:config.teamMemberToken,
   vaultKey:config.vaultKey,
   vaultFile:join(config.dataDir,'credentials.enc.json'),
   assetRoot:join(config.dataDir,'seedance-assets'),
   publicOrigin:config.publicOrigin,
   referenceMediaOrigin:config.referenceMediaOrigin,
   channelMediaHosts:config.channelMediaHosts,
   uiV14Enabled:config.uiV14Enabled,
   multiUserEnabled:config.multiUserEnabled,
   teamGalleryEnabled:config.teamGalleryEnabled,
   ...(keyTestFetchImpl?{keyTestFetchImpl}:{}),
  });
  await app.listen();
  let closed=false;
  const close=async()=>{
   if(closed)return;
   closed=true;
   const force=setTimeout(()=>app.server.closeAllConnections(),5000);
   await new Promise(r=>app.server.close(r));
   clearTimeout(force);
   await app.videoEngine.close();
   await lock.release();
  };
  return {app,config,admin,lock,close};
 }catch(error){
  await lock.release();
  throw error;
 }
}
