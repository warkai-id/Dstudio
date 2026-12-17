import test from 'node:test';
import assert from 'node:assert/strict';
import {validateVideoAttachments} from '../video-attachment-policy.mjs';
import {SEEDANCE_JM_888API_ID,HAPPYWAN_888API_ID,C3_SEEDANCE_FULL_888API_ID,SEEDANCE_MAX_888API_ID} from '../../../packages/providers/src/video-routes.mjs';
const MiB=1024*1024;
const check=(model,kind,mime,bytes)=>validateVideoAttachments({model,assets:[{assetId:'fixture'}]},()=>({kind,mime,bytes}));
test('Studio Video effective local limits and layouts preserve supported formats',()=>{
 for(const model of [SEEDANCE_JM_888API_ID,HAPPYWAN_888API_ID,C3_SEEDANCE_FULL_888API_ID,SEEDANCE_MAX_888API_ID]){
  assert.doesNotThrow(()=>check(model,'image','image/png',10*MiB));
  assert.doesNotThrow(()=>check(model,'image','image/jpeg',10*MiB));
  assert.throws(()=>check(model,'image','image/webp',240),{code:'VIDEO_REFERENCE_IMAGE_FORMAT'});
  assert.doesNotThrow(()=>check(model,'video','video/quicktime',15*MiB));
  assert.throws(()=>check(model,'video','video/mp4',15*MiB+1),{code:'VIDEO_REFERENCE_FILE_TOO_LARGE'});
  assert.doesNotThrow(()=>check(model,'audio','audio/mp4',15_000_000));
  assert.throws(()=>check(model,'audio','audio/wav',15_000_001),{code:'VIDEO_REFERENCE_FILE_TOO_LARGE'});
  assert.throws(()=>check(model,'audio','audio/mpeg',10*MiB+1),{code:'VIDEO_REFERENCE_FILE_TOO_LARGE'});
 }
 const hub='Seedance2.5 · 720P（全参考）';
 assert.doesNotThrow(()=>check(hub,'audio','audio/mpeg',6*MiB));
 assert.throws(()=>check(hub,'audio','audio/wav',6*MiB),{code:'VIDEO_REFERENCE_AUDIO_FORMAT'});
 assert.doesNotThrow(()=>check(hub,'video','video/mp4',10_000_000));
 assert.throws(()=>check(hub,'video','video/mp4',10_000_001),{code:'VIDEO_REFERENCE_FILE_TOO_LARGE'});
});
