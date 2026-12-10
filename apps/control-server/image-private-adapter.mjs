import {compileImageRequest} from '../../packages/providers/src/image-plan.mjs';

const maxResult = 20 * 1024 * 1024;
const timeout = (ms) => AbortSignal.timeout(ms);
const fail = (code,status=409) => Object.assign(new Error(code),{code,status});

export function compileImageProfileRequest(input,resolveAsset,profile){
 const spec=profile.spec(input?.model);
 if(!spec)throw fail('IMAGE_MODEL_UNSUPPORTED',422);
 const plan=compileImageRequest(input,resolveAsset,[spec]);
 if(plan.files.some(f=>f.bytes>spec.maxSingleReferenceBytes||!['image/png','image/jpeg'].includes(f.mime)))
  throw fail('IMAGE_PRIVATE_REFERENCE_LIMIT',422);
 return plan;
}

async function readBounded(response,max,err){
 if(!response.body||Number(response.headers.get('content-length'))>max)throw fail(err,502);
 const reader=response.body.getReader();
 const chunks=[];let total=0;
 try{
  for(;;){
   const {done,value}=await reader.read(); if(done)break;
   total+=value.byteLength;
   if(total>max){await reader.cancel().catch(()=>{});throw fail(err,502);}
   chunks.push(Buffer.from(value));
  }
 }catch(e){throw fail(err,502);}
 finally{reader.releaseLock();}
 return Buffer.concat(chunks,total);
}

function verifyBytes(bytes){
 const mime=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':
  bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217?'image/jpeg':null;
 if(!mime||bytes.length<64||bytes.length>maxResult)throw fail('IMAGE_PRIVATE_MEDIA_INVALID',502);
 return {bytes,mime};
}

export function createPrivateImageAdapter({profile,fetchImpl=fetch,mediaHosts=[]}){
 const origin=profile.origin;
 const trusted=new Set(mediaHosts);
 function mediaUrl(raw){
  let u;try{u=new URL(raw);}catch{throw fail('IMAGE_PRIVATE_MEDIA_HOST',502);}
  if(u.protocol!=='https:'||u.username||u.password||u.port||!trusted.has(u.hostname))
   throw fail('IMAGE_PRIVATE_MEDIA_HOST',502);
  return u;
 }
 return {
  async submit({input,resolveAsset,readAsset,secret,consent}){
   if(consent!=='I_ACCEPT_PROVIDER_CHARGES')throw fail('PAID_CONSENT_REQUIRED',403);
   if(typeof secret!=='string'||secret.length<12)throw fail('IMAGE_KEY_REQUIRED');
   const plan=compileImageProfileRequest(input,resolveAsset,profile);
   const spec=profile.spec(plan.input.model),shape=profile.quote(plan.input,1);
   const fields={model:plan.input.model,prompt:plan.input.prompt,size:shape.providerSize,n:1,response_format:'url',...(shape.resolution?{resolution:shape.resolution}:{}),...shape.providerOptions};
   const headers={authorization:'Bearer '+secret,accept:'application/json'};
   let body;
   if(plan.files.length){
    body=new FormData();
    for(const [k,v] of Object.entries(fields))body.set(k,String(v));
    for(const file of plan.files){
     const {bytes}=await readAsset(file.id);
     if(!bytes?.length||bytes.length!==file.bytes||bytes.length>spec.maxSingleReferenceBytes)throw fail('IMAGE_REFERENCE_MISSING',422);
     body.append(plan.files.length===1?'image':'image[]',new Blob([bytes],{type:file.mime}),file.mime==='image/png'?'reference.png':'reference.jpg');
    }
   }else{headers['content-type']='application/json';body=JSON.stringify(fields);}
   let response;
   try{response=await fetchImpl(origin+'/v1/images/'+(plan.files.length?'edits':'generations'),
    {method:'POST',headers,body,redirect:'manual',signal:timeout(120000)});}
   catch{throw fail('IMAGE_SUBMISSION_UNKNOWN',502);}
   if([400,401,402,403,422].includes(response.status))throw fail('IMAGE_PROVIDER_REJECTED',response.status);
   if(!response.ok)throw fail('IMAGE_SUBMISSION_UNKNOWN',502);
   let result;try{result=JSON.parse((await readBounded(response,28*1024*1024,'IMAGE_SUBMISSION_UNKNOWN')).toString('utf8'));}
   catch{throw fail('IMAGE_SUBMISSION_UNKNOWN',502);}
   if(!Array.isArray(result?.data)||result.data.length!==1)throw fail('IMAGE_SUBMISSION_UNKNOWN',502);
   const data=result.data[0];const id=response.headers.get('x-request-id');
   const requestId=typeof id==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(id)?id:null;
   if(typeof data?.url==='string'&&data.url.length<=6000)
    return {url:data.url,requestId,requestHash:plan.requestHash};
   if(typeof data?.b64_json==='string'&&data.b64_json.length<=Math.ceil(maxResult/3)*4)
    return {base64:data.b64_json,requestId,requestHash:plan.requestHash};
   throw fail('IMAGE_SUBMISSION_UNKNOWN',502);
  },
  async recover(receipt,{secret}={}){
   if(typeof receipt?.base64==='string'){
    if(receipt.base64.length>Math.ceil(maxResult/3)*4)throw fail('IMAGE_PRIVATE_MEDIA_INVALID',502);
    return verifyBytes(Buffer.from(receipt.base64,'base64'));
   }
   let u=mediaUrl(receipt?.url);
   for(let hop=0;hop<=2;hop++){
    const headers={accept:'image/png, image/jpeg'};
    if(u.origin===origin&&secret)headers.authorization='Bearer '+secret;
    const response=await fetchImpl(u.href,{method:'GET',headers,redirect:'manual',signal:timeout(30000)})
      .catch(()=>{throw fail('IMAGE_PRIVATE_MEDIA_UNAVAILABLE',502);});
    if([301,302,303,307,308].includes(response.status)){
     const loc=response.headers.get('location'); if(!loc)throw fail('IMAGE_PRIVATE_MEDIA_HOST',502);
     u=mediaUrl(new URL(loc,u).href); continue;
    }
    if(!response.ok)throw fail('IMAGE_PRIVATE_MEDIA_UNAVAILABLE',502);
    return verifyBytes(await readBounded(response,maxResult,'IMAGE_PRIVATE_MEDIA_INVALID'));
   }
   throw fail('IMAGE_PRIVATE_MEDIA_HOST',502);
  }
 };
}
