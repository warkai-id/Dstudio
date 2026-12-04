/** Convenience bootstrap for DEV ONLY. Generates local credentials ONCE in ignored 0600 file. */
import {consoleOptions} from './console-options.mjs';
import {existsSync} from 'node:fs';
import {delimiter} from 'node:path';
import {mkdir,open,readFile} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createLocalConsole} from '../apps/control-server/server.mjs';
import {resolveVideoPayloadShape} from '../packages/providers/src/video-routes.mjs';
import {validateOperatorSecretsFile} from './validate-operator-secrets.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const file=resolve(root,'.local-private','local-console-operator.json');
async function secrets(){
 await mkdir(dirname(file),{recursive:true,mode:0o700});
 try{
  const token=randomBytes(32).toString('hex');const key=randomBytes(32).toString('base64');
  const f=await open(file,'wx',0o600);try{await f.writeFile(JSON.stringify({version:1,token,key}));await f.sync();}finally{await f.close();}
 }catch(e){if(e.code!=='EEXIST')throw e;}
 await validateOperatorSecretsFile(file);
 const data=JSON.parse(await readFile(file,'utf8'));if(data.version!==1||typeof data.token!=='string'||data.token.length<20)throw Error('Invalid local operator secrets');
 return data;
}
// Desktop launches may omit package-manager paths. Keep the user's PATH first.
const mediaDirs=process.platform==='darwin'?['/opt/homebrew/bin','/usr/local/bin','/Applications/CapCut.app/Contents/Resources']:[];
process.env.PATH=[process.env.PATH||'',...mediaDirs.filter(dir=>existsSync(resolve(dir,'ffprobe')))].join(delimiter);
const s=await secrets();const port=Number(process.env.PORT||4184);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('PORT must be 1024..65535');
const options=consoleOptions();
// Bentuk payload referensi video: validasi di awal (nilai env yang tidak
// dikenal menggagalkan start dengan pesan jelas) dan catat untuk log.
const payloadShape=resolveVideoPayloadShape();
const app=createLocalConsole({...options,port,internalTeam:true,teamLogin:true,adminToken:s.token,vaultKey:s.key,vaultFile:resolve(root,'.local-private','credentials.enc.json')});
await app.listen();
console.log('\nDRAMASAKU LOCAL OPERATOR CONSOLE (DEVELOPMENT ONLY)');
console.log(`Open: http://127.0.0.1:${port}`);
console.log('Masuk dengan password tim. Password awal 654321 berlaku sampai diganti di Pengaturan.');
console.log('Never share the token or API keys in chat, screenshots, or GitHub.');
if(process.platform==='win32')console.warn('Windows: review NTFS permissions on .local-private (this console only binds to localhost).');
if(options.paidTestSession?.enabled&&options.videoEnabled){
 console.log(`Hubmodel: SESI TES BERBAYAR OPT-IN AKTIF · Batas tes manual ¥${options.paidTestSession.manualCapCny} CNY (bukan saldo aktual Hubmodel; Seedance S / Route 3 saja).`);
}else{
 console.log('Hubmodel: katalog tersedia; Generate terkunci sampai dompet dan tarif resmi terverifikasi.');
}
console.log('Payload referensi video: '+payloadShape);
console.log('Dashboard Admin internal: Hubmodel saja; tanpa alokasi atau top-up internal.');
if(options.publicOrigin)console.log('Public origin: '+options.publicOrigin+' (password tim harus sudah diganti melalui localhost)');
console.log('Voice TTS: DISABLED — local release lock');
console.log('Publishing remains disabled. Use Ctrl+C to stop.\n');
