import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {IMAGE_MODELS} from '../../../packages/providers/src/image-plan.mjs';

test('Studio Gambar UI: default shows prompt, references, model/ratio/resolution outside Mode Profesional; Mode Profesional closed by default',async()=>{
 const html=await readFile(new URL('../ui.html',import.meta.url),'utf8');
 const sectionStart=html.indexOf('id="image-studio"');
 const sectionEnd=html.indexOf('id="motion-studio"');
 assert.ok(sectionStart>0&&sectionEnd>sectionStart);
 const imgSection=html.slice(sectionStart,sectionEnd);

 const proTogglePos=imgSection.indexOf('id="image-professional-toggle"');
 const proPanelPos=imgSection.indexOf('id="image-professional-settings"');
 assert.ok(proTogglePos>0&&proPanelPos>proTogglePos);

 // Default controls MUST be outside Mode Profesional (before #image-professional-settings).
 for(const id of ['id="image-prompt"','id="image-reference-slots"','id="image-model"','id="image-ratio"','id="image-output-size"']){
  const pos=imgSection.indexOf(id);
  assert.ok(pos>0&&pos<proPanelPos,`${id} must be outside Mode Profesional`);
 }

 // Mode Profesional MUST be hidden by default and contain shot/direction controls.
 assert.match(imgSection,/<button[^>]+id="image-professional-toggle"[^>]+aria-expanded="false"[^>]*>Mode Profesional<\/button>/);
 assert.match(imgSection,/<div id="image-professional-settings"[^>]+hidden>/);
 const proBlock=imgSection.slice(proPanelPos,imgSection.indexOf('id="image-generate-ai"'));
 assert.match(proBlock,/id="image-shot"/);
 assert.match(proBlock,/id="image-direction"/);

 // Price is an explicitly variable minimum in Info Harga, not the price charged.
 assert.match(imgSection,/Info Harga<\/summary>[^]*?mulai sekitar Rp548 per gambar\. Biaya akhir mengikuti ukuran dan kualitas\. Ini bukan tarif tetap\./);
 assert.match(imgSection,/<button[^>]+id="image-generate-ai"[^>]+disabled>Hasilkan Gambar AI<\/button>/);
 assert.match(imgSection,/Hasil gambar tampil selama 60 menit\. Hasil tersimpan dapat dilihat di Aset \(72 jam\)\./);
});

test('Studio Gambar JS: Mode Profesional toggle preserves prompt, model, ratio, resolution, and references',async()=>{
 const js=await readFile(new URL('../image-studio.js',import.meta.url),'utf8');
 // Toggle handler only flips hidden + aria-expanded and never resets inputs or slots.
 const toggleBlock=js.slice(js.indexOf('const proToggle = $("image-professional-toggle")'),js.indexOf('const direction = $("image-direction")'));
 assert.match(toggleBlock,/proPanel\.hidden = !opening/);
 assert.match(toggleBlock,/proToggle\.setAttribute\("aria-expanded", String\(opening\)\)/);
 assert.doesNotMatch(toggleBlock,/slots\s*=|image-prompt.*value\s*=|image-model.*value\s*=/);
});

test('IMAGE_MODELS exposes supported ratios and resolutions per model',()=>{
 const gpt=IMAGE_MODELS.find(m=>m.id==='gpt-image-2');
 assert.ok(gpt);
 assert.ok(gpt.ratios['1:1'].includes('1024x1024'));
 assert.ok(gpt.ratios['16:9'].includes('1536x864'));
 assert.ok(gpt.ratios['9:16'].includes('864x1536'));
});
