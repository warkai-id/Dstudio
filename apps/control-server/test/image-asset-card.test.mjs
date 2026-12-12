import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../internal.js',import.meta.url),'utf8');
const body=code.split('/* __ASSET_MEDIA_INFO_BEGIN__ */')[1].split('/* __ASSET_MEDIA_INFO_END__ */')[0];
const info=new Function(body+';return internalAssetMediaInfo;')();
test('generated image preview and download use asset route; video routing stays unchanged',()=>{
 const result=info({id:'image-id',kind:'image',generatedJobId:'job-id'});
 assert.equal(result.source,'/api/seedance/assets/image-id/media');
 assert.equal(result.download,result.source);
 assert.equal(result.label,'Hasil Gambar');
 assert.equal(info({id:'video-id',kind:'video',generatedJobId:'job-id'}).download,'/api/seedance/assets/video-id/media?download=1');
 assert.deepEqual(info({id:'attachment',kind:'image'}),{source:'/api/seedance/assets/attachment/media'});
});
