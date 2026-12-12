const assetId=/^[a-f0-9]{24}$/;
const roles=new Set(['reference_image','reference_video','reference_audio','first_frame','last_frame']);
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));

// Store only the user's prompt and ordered, local references. Never persist provider receipts here.
export function normalizeGenerationDetail(value){
 if(!exact(value,['prompt','references'])||typeof value.prompt!=='string'||!value.prompt.trim()||[...value.prompt].length>45000||!Array.isArray(value.references)||value.references.length>100)throw Error('GENERATION_DETAIL_INVALID');
 const references=value.references.map(r=>{
  if(!exact(r,['assetId','role'])||!roles.has(r.role)||(r.assetId!==null&&(typeof r.assetId!=='string'||!assetId.test(r.assetId))))throw Error('GENERATION_DETAIL_INVALID');
  return {assetId:r.assetId,role:r.role};
 });
 return {prompt:value.prompt,references};
}

export function makeGenerationDetail(prompt,references){
 return normalizeGenerationDetail({prompt,references});
}

export const generationReferenceKind=role=>role==='first_frame'||role==='last_frame'?'image':role.replace('reference_','');
