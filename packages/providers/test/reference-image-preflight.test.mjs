import test from 'node:test';
import assert from 'node:assert/strict';
import {compileVideo} from '../src/video-routes.mjs';
import {feedbackCode} from '../src/video-feedback.mjs';

const route3='Seedance2.5 · 720P（全参考）';
const seedanceS='seedance2.5-S（全参考）';
const refs=[
 {id:'hero',kind:'image',width:1920,height:1080},
 {id:'motion',kind:'video',inspected:true,durationSeconds:3,bytes:512},
 {id:'landscape',kind:'image',width:3200,height:800},
].map(a=>({...a,sha256:a.id,providerReference:'https://example.com/'+a.id}));
const input={model:route3,mode:'reference',prompt:'Follow @image1 @video1 and @image2.',resolution:'720p',ratio:'9:16',duration:5,assets:refs.map(a=>({assetId:a.id,role:'reference_'+a.kind}))};
const resolve=id=>refs.find(a=>a.id===id);

test('Route 3 warns about suspect dimensions per image tag without altering the request',()=>{
 const plan=compileVideo(input,resolve,{forDispatch:true});
 assert.deepEqual(plan.referenceImageDimensions,[{tag:'@image1',width:1920,height:1080},{tag:'@image2',width:3200,height:800}]);
 assert.equal(plan.warnings.length,1);
 assert.match(plan.warnings[0],/@image2 \(3200 × 800 px\).*belum terverifikasi/);
 assert.equal(plan.payload.content.length,3);
 assert.equal(plan.payload.content.find(e=>e.image_url?.url.endsWith('/landscape')).image_url.url,'https://example.com/landscape');
 const differentMetadata=compileVideo(input,id=>id==='landscape'?{...resolve(id),width:1600,height:800}:resolve(id));
 assert.equal(differentMetadata.requestHash,plan.requestHash);
 assert.deepEqual(differentMetadata.warnings,[]);
});

test('Route 3 guidance does not carry over to a different model',()=>{
 const plan=compileVideo({...input,model:seedanceS},resolve,{forDispatch:true});
 assert.equal(plan.referenceImageDimensions.length,2);
 assert.deepEqual(plan.warnings,[]);
});

test('reports image dimensions failure without confusing audio/video limits',()=>{
 const message='参考图片的宽高或像素数量不符合模型要求，请按该模型的尺寸限制调整后重新上传。';
 assert.equal(feedbackCode({fail_reason:message}),'VIDEO_REFERENCE_IMAGE_DIMENSIONS');
 assert.equal(feedbackCode({error:{message:'Reference image width and height out of range'}},422),'VIDEO_REFERENCE_IMAGE_DIMENSIONS');
 assert.equal(feedbackCode({fail_reason:'参考视频分辨率不符合要求'}),'VIDEO_PROVIDER_FAILED');
 assert.equal(feedbackCode({fail_reason:'所选模型对音频总时长有限制，当前音频已超过上限'}),'VIDEO_REFERENCE_AUDIO_DURATION');
});
