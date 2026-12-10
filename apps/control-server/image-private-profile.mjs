import {open,rename,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {validateVaultKey} from '../../packages/security/src/vault.mjs';
const fail=()=>{throw Object.assign(Error('IMAGE_PROFILE_INVALID'),{code:'IMAGE_PROFILE_INVALID',status:422});};
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const keys=(obj,allowed)=>isObj(obj)&&Object.keys(obj).every(k=>allowed.includes(k));
const id=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(x);
const size=x=>typeof x==='string'&&/^(?:[1-9]\d{0,3}x[1-9]\d{0,3}|\d{1,2}:\d{1,2}(?:@\d(?:\.\d)?K)?)$/.test(x);
const range=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const max=240000;
export function parseImageProfile(input,origins){
 if(!keys(input,['schema','denomination','provider','models','catalogOnly'])||input.schema!==1||input.denomination!=='CNY'||!id(input.provider)||!Object.hasOwn(origins,input.provider)||!Array.isArray(input.models)||!range(input.models.length,1,64)||!Array.isArray(input.catalogOnly)||input.catalogOnly.length>64||!input.catalogOnly.every(id))fail();
 const endpoint=new URL(origins[input.provider]);
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.port)fail();
 const models=new Map();
 for(const item of input.models){
  if(!keys(item,['spec','sizes'])||!keys(item.spec,['id','label','ratios','sizes','maxReferences','maxReferenceBytes','maxSingleReferenceBytes','maxPromptChars']))fail();
  const spec=item.spec;
  if(!id(spec.id)||spec.label!==spec.id||models.has(spec.id)||!isObj(spec.ratios)||!range(spec.maxReferences,0,50)||!range(spec.maxPromptChars,1,20000)||!range(spec.maxReferenceBytes,1,50*1024*1024)||!range(spec.maxSingleReferenceBytes,1,32*1024*1024)||!Array.isArray(spec.sizes)||!range(spec.sizes.length,1,64)||!spec.sizes.every(size)||!Array.isArray(item.sizes)||item.sizes.length!==spec.sizes.length)fail();
  const flat=Object.entries(spec.ratios).flatMap(([r,arr])=>{if(!/^\d{1,2}:\d{1,2}$/.test(r)||!Array.isArray(arr)||!arr.every(size))fail();return arr;});
  if(new Set(flat).size!==flat.length||flat.length!==spec.sizes.length||!spec.sizes.every(s=>flat.includes(s)))fail();
  const choices=new Map();
  for(const x of item.sizes){
   if(!keys(x,['size','providerSize','providerOptions','resolution','priceMicrosByReferenceCount'])||!spec.sizes.includes(x.size)||choices.has(x.size)||!size(x.providerSize)||!Array.isArray(x.priceMicrosByReferenceCount)||x.priceMicrosByReferenceCount.length!==spec.maxReferences+1||!x.priceMicrosByReferenceCount.every((v,i,a)=>range(v,1,50000000)&&(i===0||v>=a[i-1])))fail();
   const level=t=>typeof t==='string'&&/^[1-4](?:\.5)?K$/.test(t);
   if(x.resolution!==undefined&&!level(x.resolution))fail();
   if(x.providerOptions!==undefined&&(!keys(x.providerOptions,['quality','image_size','aspect_ratio'])||!level(x.providerOptions.quality)||!level(x.providerOptions.image_size)||!Object.hasOwn(spec.ratios,x.providerOptions.aspect_ratio)))fail();
   choices.set(x.size,x);
  }
  models.set(spec.id,{spec,choices});
 }
 if(input.catalogOnly.some(s=>models.has(s)))fail();
 return {provider:input.provider,origin:endpoint.origin,models,catalogOnly:new Set(input.catalogOnly),
  spec:id=>models.get(id)?.spec??null,
  quote({model,size,references=[]}={},fx){
   const x=models.get(model)?.choices.get(size), n=Array.isArray(references)?references.length:-1;
   const micros=x?.priceMicrosByReferenceCount[n];if(!micros)return null;
   return {micros,cny:(micros/1000000).toFixed(6).replace(/0{1,4}$/,''),idr:Math.round(micros*fx/1000000),providerSize:x.providerSize,resolution:x.resolution,providerOptions:x.providerOptions};
  }
 };
}
export function imageProfileStore(path,vaultKey,origins){
 const key=validateVaultKey(vaultKey);const aad=Buffer.from('dramasaku:image-profile:v1');
 return {
  async load(){
   let f;
   try {
    f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
    const s=await f.stat();if(!s.isFile()||(s.mode&0o077)||s.size>max+28)return null;
    const b=await f.readFile();const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
    d.setAAD(aad);d.setAuthTag(b.subarray(12,28));
    return parseImageProfile(JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()])),origins);
   }catch{return null;}finally{await f?.close();}
  },
  async save(input){
   const plain=Buffer.from(JSON.stringify(input));if(plain.length>max)fail();
   const profile=parseImageProfile(input,origins);
   const nonce=randomBytes(12), c=createCipheriv('aes-256-gcm',key,nonce);c.setAAD(aad);
   const encrypted=Buffer.concat([c.update(plain),c.final()]);
   const temp=path+'.'+randomBytes(8).toString('hex');let f;
   try{f=await open(temp,'wx',0o600);await f.writeFile(Buffer.concat([nonce,c.getAuthTag(),encrypted]));await f.sync();await f.close();f=null;await rename(temp,path);}
   finally{await f?.close();await unlink(temp).catch(()=>{});}
   return profile;
  }
 };
}
