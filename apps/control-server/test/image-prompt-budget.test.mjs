import test from 'node:test';
import assert from 'node:assert/strict';
import {compileImagePrompt,countImagePromptChars} from '../../../packages/workflow/src/image.mjs';
import {compileImageRequest} from '../../../packages/providers/src/image-plan.mjs';
const ref='a'.repeat(24),size='1024x1024', model='test-image';
const asset={name:'@image8.jpg',kind:'image',mime:'image/jpeg',bytes:1024,sha256:'fixture'};
const resolve=()=>asset;
const settings={references:[ref]};
const rules={limit:20000,privateRoute:true};
const verify=(prompt,maxPromptChars=20000)=>compileImageRequest({model,size,prompt,references:[ref]},resolve,[{id:model,sizes:[size],maxPromptChars,maxReferences:2,maxReferenceBytes:4096}]);
test('image brief preserves 15k and 20k, including multibyte glyphs, with attached reference',()=>{
 for(const [n,c] of [[15000,'x'],[20000,'海'],[20000,'🌅']]){
  const brief=c.repeat(n);
  const prompt=compileImagePrompt(brief,settings,resolve,rules);
  assert(prompt.includes(brief));
  assert(countImagePromptChars(prompt)<=20000);
  assert.equal(verify(prompt).input.references[0],ref);
  if(n===20000)assert.equal(prompt,brief);
 }
 assert.throws(()=>compileImagePrompt('海'.repeat(20001),settings,resolve,rules),{code:'IMAGE_PROMPT_TOO_LONG'});
 assert.throws(()=>verify('x'.repeat(20001)),{code:'IMAGE_PROMPT_TOO_LONG'});
});
test('published model limit overrides Studio default; filename never becomes a tag',()=>{
 const short={limit:120,privateRoute:true};
 const brief='@Image 1 '+ 'x'.repeat(111);
 assert.equal(verify(compileImagePrompt(brief,settings,resolve,short),120).input.prompt,brief);
 assert.throws(()=>verify(brief+'x',120),{code:'IMAGE_PROMPT_TOO_LONG'});
 const regular=compileImagePrompt('Study light',settings,resolve,rules);
 assert.match(regular,/@Image 1/);
 assert.doesNotMatch(regular,/@image8/i);
 assert.doesNotThrow(()=>verify(regular));
 assert.throws(()=>verify('Use @Image 8'),{code:'IMAGE_REFERENCE_TAG_UNBOUND'});
});
