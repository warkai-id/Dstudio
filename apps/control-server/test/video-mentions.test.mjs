import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {profiles} from '../../../packages/providers/src/video-routes.mjs';
import {videoCatalog} from '../../../packages/providers/src/video-plan.mjs';

// Port @-tag Buat Video dari Aragi (head 420847a3, video-mentions.js +
// logika app.js §2-§3 referensi): ketik @ di prompt -> dropdown saran;
// tag terikat di-highlight, tag tanpa aset invalid; hapus/urut ulang
// lampiran -> nomor tag di prompt ikut berubah; batas mengikuti kontrak
// model Hubmodel (30 gambar, tanpa batas 5 MB/30 dtk untuk external).
// UI Dramasaku sendiri (hitam-merah) — yang di-port hanya fungsinya.
const appSrc=await readFile(new URL('../app.js',import.meta.url),'utf8');
const mentionsSrc=await readFile(new URL('../video-mentions.js',import.meta.url),'utf8');
const uiHtml=await readFile(new URL('../ui.html',import.meta.url),'utf8');
const appCss=await readFile(new URL('../app.css',import.meta.url),'utf8');

function makeClassList(){
 const set=new Set();
 return {
  toggle(name,force){ if(force===undefined){ if(set.has(name))set.delete(name);else set.add(name); } else if(force)set.add(name);else set.delete(name); },
  add(name){ set.add(name); },
  remove(name){ set.delete(name); },
  contains(name){ return set.has(name); },
 };
}
function makeEl(id,tag='div'){
 const listeners=new Map();
 const el={
  id,tagName:tag.toUpperCase(),value:'',textContent:'',disabled:false,hidden:false,checked:false,
  className:'',children:[],validity:{customError:false},validityMessage:'',
  classList:makeClassList(),dataset:{},style:{},options:[],
  selectedOptions:[],selectionStart:0,selectionEnd:0,scrollTop:0,scrollLeft:0,
  addEventListener(type,fn){ if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn); },
  listeners(type){ return listeners.get(type)??[]; },
  removeEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
  replaceChildren(...kids){ this.children=kids;this.options=kids.filter(k=>k&&k.tagName==='OPTION'); },
  append(...kids){ for(const k of kids){ this.children.push(k);if(k&&k.tagName==='OPTION')this.options.push(k); } },
  prepend(...kids){ for(const k of kids.reverse()){ this.children.unshift(k);if(k&&k.tagName==='OPTION')this.options.unshift(k); } },
  focus(){},blur(){},
  click(){ if(typeof this.onclick==='function')this.onclick(); },
  setAttribute(k,v){ this['attr:'+k]=v; },getAttribute(k){ return this['attr:'+k]??null; },removeAttribute(k){ delete this['attr:'+k]; },
  setCustomValidity(msg){ this.validityMessage=msg;this.validity={customError:!!msg}; },
  setRangeText(text,start,end,mode){ const s=start??this.selectionStart,e=end??this.selectionEnd;this.value=this.value.slice(0,s)+text+this.value.slice(e);const pos=s+text.length;this.selectionStart=pos;this.selectionEnd=pos; },
  setSelectionRange(s,e){ this.selectionStart=s;this.selectionEnd=e; },
  setPointerCapture(){},scrollIntoView(){},reset(){},submit(){},pause(){},load(){},
  files:[],elements:{namedItem:()=>null},
 };
 return el;
}
function buildSandbox(){
 const els=new Map();
 const labelVideo=makeEl('label-video-upload','label');
 const documentStub={
  title:'',hidden:false,
  createElement(tag){ return makeEl('',tag); },
  addEventListener(){},
  elementFromPoint:()=>null,
  querySelector(selector){ if(selector==='label[for="sd-video-upload"]')return labelVideo;return null; },
  querySelectorAll:()=>[],
 };
 const ctx={
  $:id=>{ if(!els.has(id))els.set(id,makeEl(id));return els.get(id); },
  document:documentStub,
  window:{location:{hash:'#video-studio'},DramasakuLang:undefined},
  videoText:id=>id,
  updatePromptCount(){},
  sdCatalog:videoCatalog(),
  sdChosen:[],sdAssets:[],
  sdLiveConfiguration:{enabled:true,credentialVerified:true,configured:true,autoActivation:true,availableModels:profiles.map(m=>m.id)},
  sdUploading:false,
  sdInvalidate(){},
  console,
 };
 ctx.sdCatalog.models=[...profiles];
 const slice=appSrc.slice(appSrc.indexOf('function sdText('),appSrc.indexOf('function videoLiveHelp('));
 vm.createContext(ctx);
 vm.runInContext(slice,ctx);
 vm.runInContext(mentionsSrc,ctx);
 const nodes=Object.fromEntries([...els.keys()].map(id=>[id,els.get(id)]));
 ctx.nodes=nodes;
 ctx.el=id=>{ if(!els.has(id))els.set(id,makeEl(id));return els.get(id); };
 // Model + mode default untuk tes: Route 3 Hubmodel, mode referensi.
 ctx.el('sd-model').value=profiles[0].id;
 ctx.el('sd-mode').value='reference';
 ctx.el('sd-prompt').value='';
 ctx.el('sd-prompt').selectionStart=0;ctx.el('sd-prompt').selectionEnd=0;
 return ctx;
}
function asset(id,kind,name,extra={}){
 return {id,kind,name,bytes:1024,inspected:true,durationSeconds:kind==='image'?0:5,mime:kind==='audio'?'audio/mpeg':kind==='video'?'video/mp4':'image/png',...extra};
}

test('ketik @ di prompt membuka dropdown saran tag terikat',()=>{
 const ctx=buildSandbox();
 ctx.sdAssets=[asset('a1','image','Kinan.png'),asset('a2','image','Dapur.png'),asset('b1','audio','Dialog.mp3')];
 ctx.sdChosen=[{assetId:'a1',role:'reference_image'},{assetId:'a2',role:'reference_image'},{assetId:'b1',role:'reference_audio'}];
 const editor=ctx.el('sd-prompt');
 editor.value='Adegan @';editor.selectionStart=8;editor.selectionEnd=8;
 vm.runInContext('sdSuggest()',ctx);
 const menu=ctx.el('sd-mentions');
 assert.equal(menu.hidden,false);
 const labels=menu.children.map(c=>c.textContent);
 assert(labels.some(t=>t.startsWith('@image1 · Kinan.png')));
 assert(labels.some(t=>t.startsWith('@image2 · Dapur.png')));
 assert(labels.some(t=>t.startsWith('@audio1 · Dialog.mp3')));
 // Klik opsi pertama menyisipkan tag + spasi di posisi kursor.
 menu.children[0].click();
 assert.equal(editor.value,'Adegan @image1 ');
});

test('tag terikat di-highlight bound, tag tanpa aset unbound + invalid',()=>{
 const ctx=buildSandbox();
 ctx.sdAssets=[asset('a1','image','Kinan.png')];
 ctx.sdChosen=[{assetId:'a1',role:'reference_image'}];
 const editor=ctx.el('sd-prompt');
 editor.value='Adegan @image1 dan @image9';
 const result=vm.runInContext('sdPromptPaint()',ctx);
 assert.equal(result.invalid,true);
 assert.match(editor.validityMessage,/Periksa tag lampiran/);
 const layer=ctx.el('sd-highlight');
 const marks=layer.children.filter(c=>c.tagName==='MARK');
 assert.equal(marks.find(m=>m.textContent==='@image1').className,'bound');
 assert.equal(marks.find(m=>m.textContent==='@image9').className,'unbound');
 const binding=ctx.el('sd-binding');
 assert(binding.children.some(c=>c.textContent.startsWith('@image1 · Kinan.png')));
 assert(binding.children.some(c=>c.textContent.includes('Pilih pengganti')));
});

test('hapus lampiran mengubah tag jadi [missing-reference:...] dan geser nomor',()=>{
 const ctx=buildSandbox();
 ctx.sdAssets=[asset('a1','image','Kinan.png'),asset('a2','image','Dapur.png')];
 ctx.sdChosen=[{assetId:'a1',role:'reference_image'},{assetId:'a2',role:'reference_image'}];
 const editor=ctx.el('sd-prompt');
 editor.value='Adegan @image1 dan @image2';
 const before=vm.runInContext('sdTags()',ctx);
 ctx.before=before;
 ctx.sdChosen=[{assetId:'a2',role:'reference_image'}];
 vm.runInContext('sdRemapPromptTags(before)',ctx);
 assert.equal(editor.value,'Adegan [missing-reference:image1] dan @image1');
});

test('urut ulang gambar mengubah nomor tag di prompt',()=>{
 const ctx=buildSandbox();
 ctx.sdAssets=[asset('a1','image','Satu.png'),asset('a2','image','Dua.png')];
 ctx.sdChosen=[{assetId:'a1',role:'reference_image'},{assetId:'a2',role:'reference_image'}];
 const editor=ctx.el('sd-prompt');
 editor.value='@image1 lalu @image2';
 const row=ctx.el('row'),handle=ctx.el('handle');
 ctx.row=row;ctx.handle=handle;
 vm.runInContext('sdOrderControls(row,handle,"a1",sdAssets.filter(a=>a.kind==="image"))',ctx);
 // Tombol → (anak kedua kontrol) memindahkan gambar pertama ke posisi kedua.
 const controls=row.children.find(c=>c.className==='ref-order');
 assert(controls,'kontrol urut dibuat');
 controls.children[1].click();
 assert.deepEqual(ctx.sdChosen.map(r=>r.assetId),['a2','a1']);
 assert.equal(editor.value,'@image2 lalu @image1');
});

test('batas Hubmodel: 30 gambar boleh; audio 6 MB/30 dtk boleh, >30 dtk ditolak fallback Studio',()=>{
 const ctx=buildSandbox();
 const images=Array.from({length:11},(_,i)=>asset('img'+i,'image','G'+i+'.png'));
 ctx.items=images;
 assert.doesNotThrow(()=>vm.runInContext('sdAttachmentCheck(items)',ctx));
 const tooMany=Array.from({length:31},(_,i)=>asset('img'+i,'image','G'+i+'.png'));
 ctx.items=tooMany;
 assert.throws(()=>vm.runInContext('sdAttachmentCheck(items)',ctx),/melebihi batas model/);
 // Audio 6 MB + 30 detik: lulus fallback Studio 30 detik; 40 detik ditolak.
 ctx.items=[asset('au1','audio','Narasi.mp3',{bytes:6*1024*1024,durationSeconds:30})];
 assert.doesNotThrow(()=>vm.runInContext('sdAttachmentCheck(items)',ctx));
 ctx.items=[asset('au1','audio','Narasi.mp3',{bytes:6*1024*1024,durationSeconds:40})];
 assert.throws(()=>vm.runInContext('sdAttachmentCheck(items)',ctx),/30 detik/);
 // Tapi audio WAV tetap ditolak profil Hubmodel (hanya MP3).
 ctx.items=[asset('au2','audio','Narasi.wav',{mime:'audio/wav'})];
 assert.throws(()=>vm.runInContext('sdAttachmentCheck(items)',ctx),/VIDEO_REFERENCE_AUDIO_FORMAT/);
});

test('kartu Info Lampiran menampung format dan batas; ringkasan tetap ringkas',()=>{
 const ctx=buildSandbox();
 ctx.sdAssets=[asset('a1','image','Kinan.png'),asset('b1','audio','Dialog.mp3'),asset('v1','video','Gerak.mp4')];
 ctx.sdChosen=[{assetId:'a1',role:'reference_image'},{assetId:'b1',role:'reference_audio'},{assetId:'v1',role:'reference_video'}];
 vm.runInContext('sdRenderAssets()',ctx);
 assert.match(ctx.el('sd-attachment-summary').textContent,/1 \/ 30 gambar/);
 assert.match(ctx.el('sd-audio-summary').textContent,/1 \/ 10 audio · .* detik$/);
 assert.match(ctx.el('sd-video-summary').textContent,/1 \/ 10 video · .* detik$/);
 assert.match(ctx.el('sd-rule-image').textContent,/JPG\/PNG.*10 MiB/);
 assert.match(ctx.el('sd-rule-video').textContent,/MP4\/MOV.*10 MB gabungan/);
 assert.match(ctx.el('sd-rule-audio').textContent,/MP3 10 MiB/);
 assert.match(uiHtml,/<details class="attachment-rules" id="sd-attachment-rules"><summary>Info Lampiran<\/summary>/);
 assert.equal(ctx.el('sd-audio-group').hidden,false);
 // Kartu audio masuk wadah audio sendiri, bukan wadah gambar.
 assert.equal(ctx.el('sd-audio-assets').children.length,1);
 assert.equal(ctx.el('sd-assets').children.length,1);
});

test('tidak ada string Aragi di UI/kode produk Dramasaku',()=>{
 for(const [name,src] of [['ui.html',uiHtml],['app.js',appSrc],['video-mentions.js',mentionsSrc],['app.css',appCss]]){
  assert.doesNotMatch(src,/aragi/i,name+' tidak boleh membawa nama Aragi');
 }
 assert.match(uiHtml,/id="sd-highlight"/,'prompt editor punya lapisan highlight');
 assert.match(uiHtml,/id="sd-mentions"/,'prompt editor punya dropdown saran');
 assert.match(uiHtml,/id="sd-binding"/,'prompt editor punya chip pengikat');
 assert.match(uiHtml,/id="sd-audio-upload"/,'grup audio referensi terpisah');
 assert.match(uiHtml,/video-mentions\.js/,'ui.html memuat video-mentions.js');
});

test('internal video rule follows duration changes without removing references',()=>{
 const ctx=buildSandbox();
 ctx.sdAssets=[{...asset('v1','video','A.mp4'),bytes:5000000,durationSeconds:15,inspected:true},{...asset('v2','video','B.mp4'),bytes:5000000,durationSeconds:15,inspected:true}];
 vm.runInContext("$('sd-duration').value='30';sdStudioVideoCheck(sdAssets)",ctx);
 vm.runInContext("$('sd-duration').value='29'",ctx);assert.throws(()=>vm.runInContext('sdStudioVideoCheck(sdAssets)',ctx),/melebihi durasi hasil/);
 assert.equal(ctx.sdAssets.length,2);
 vm.runInContext("$('sd-duration').value='30';sdAssets[1].bytes++",ctx);assert.throws(()=>vm.runInContext('sdStudioVideoCheck(sdAssets)',ctx),/10.000.000/);
});
