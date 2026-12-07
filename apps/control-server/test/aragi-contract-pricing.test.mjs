import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {profiles,HT25_OFFICIAL_CHAIN_LIVE_ID} from '../../../packages/providers/src/video-routes.mjs';
import {hubmodelPricingContract,hubmodelPricingCardEstimate,hubmodelPricingEstimateOrReason,IDR_PER_CNY} from '../operator-view.mjs';

const ROUTE_S='seedance2.5-S（全参考）';
const ROUTE_3='Seedance2.5 · 720P（全参考）';

test('Aragi contract parity: Seedance S exact ID, per-second rate, limits, and non-paid flags',()=>{
 const profile=profiles.find(p=>p.id===ROUTE_S);
 assert.ok(profile);
 assert.equal(profile.promptMaxChars,8000);
 assert.equal(profile.promptLimitVerified,true);
 assert.equal(profile.promptLimitSource,'provider');
 assert.equal(profile.maxReferenceAssetBytes,10_000_000);
 assert.equal(profile.minDuration,5);
 assert.equal(profile.maxDuration,30);
 assert.deepEqual(profile.resolutions,['720p']);
 assert.deepEqual(profile.ratioOptions,['9:16','16:9','1:1','4:3','3:4','21:9']);
 assert.equal(profile.maxImages,30);
 assert.equal(profile.maxVideos,10);
 assert.equal(profile.maxAudios,10);

 const contract=hubmodelPricingContract(profile);
 assert.equal(contract.available,true);
 assert.equal(contract.basis,'per-second');
 assert.equal(contract.margin,0);
 assert.equal(contract.livePriceVerified,false);
 assert.equal(contract.paidReady,false);
 assert.deepEqual(Object.keys(contract.tiersCnyPerSecond),['720p']);

 const est5=hubmodelPricingCardEstimate(ROUTE_S,'720p',5);
 assert.equal(est5.cny,1.75);
 assert.equal(est5.idrEstimate,Math.round(1.75*IDR_PER_CNY));
 assert.equal(est5.margin,0);
 assert.equal(est5.liveVerified,false);
 assert.equal(est5.paidReady,false);

 const est10=hubmodelPricingCardEstimate(ROUTE_S,'720p',10);
 assert.equal(est10.cny,3.5);
 const est30=hubmodelPricingCardEstimate(ROUTE_S,'720p',30);
 assert.equal(est30.cny,10.5);
});

test('Aragi contract parity: Route 3 exact ID, per-second rate, app prompt limit, and non-paid flags',()=>{
 const profile=profiles.find(p=>p.id===ROUTE_3);
 assert.ok(profile);
 assert.equal(profile.promptMaxChars,20000);
 assert.equal(profile.promptLimitVerified,false);
 assert.equal(profile.promptLimitSource,'app');
 assert.equal(profile.audioDurationEvidence,'combined-limit-observed');
 assert.equal(profile.minDuration,4);
 assert.equal(profile.maxDuration,30);
 assert.deepEqual(profile.resolutions,['720p']);
 assert.deepEqual(profile.ratioOptions,['9:16','16:9','1:1']);

 const est4=hubmodelPricingCardEstimate(ROUTE_3,'720p',4);
 assert.equal(est4.cny,1.87);
 const est5=hubmodelPricingCardEstimate(ROUTE_3,'720p',5);
 assert.equal(est5.cny,2.34);
 assert.equal(est5.idrEstimate,Math.round(2.34*IDR_PER_CNY));
 assert.equal(est5.margin,0);
 assert.equal(est5.paidReady,false);
 const est30=hubmodelPricingCardEstimate(ROUTE_3,'720p',30);
 assert.equal(est30.cny,14.04);
});

test('Missing proof returns explicit specific reason, never empty or copied from another route',()=>{
 // S does not have verified 480p rate in Aragi.
 const s480=hubmodelPricingEstimateOrReason(ROUTE_S,'480p',5);
 assert.equal(s480.available,false);
 assert.match(s480.reason,/tarif resolusi 480p.*belum terverifikasi.*tidak menyalin tarif rute lain/i);

 // S minDuration is 5s, so 4s must return out-of-range reason.
 const s4=hubmodelPricingEstimateOrReason(ROUTE_S,'720p',4);
 assert.equal(s4.available,false);
 assert.match(s4.reason,/di luar rentang kontrak 5–30 detik/i);

 // Unknown model must return specific reason.
 const unknown=hubmodelPricingEstimateOrReason('seedance-unknown-model','720p',5);
 assert.equal(unknown.available,false);
 assert.match(unknown.reason,/belum terverifikasi di Hubmodel.*tidak menyalin tarif rute lain/i);

 // HT remains candidate-only and not paid-ready.
 const ht=hubmodelPricingContract(HT25_OFFICIAL_CHAIN_LIVE_ID);
 assert.equal(ht.livePriceVerified,false);
 assert.equal(ht.paidReady,false);
});

test('UI sdCatalogPriceEstimate renders clean one-line estimate without technical jargon',async()=>{
 const appSrc=await readFile(new URL('../app.js',import.meta.url),'utf8');
 const start=appSrc.indexOf('const SD_ESTIMATE_RATES=');
 const end=appSrc.indexOf('function sdUpdateEstimateDisplay()');
 assert.ok(start>0&&end>start);
 const ctx={};
 vm.runInNewContext(appSrc.slice(start,end)+' this.sdCatalogPriceEstimate=sdCatalogPriceEstimate;',ctx);
 const fn=ctx.sdCatalogPriceEstimate;

 const s5=fn({id:ROUTE_S,label:'Seedance 2.5 Full Reference S 720p',resolutions:['720p']},'720p',5);
 assert.equal(s5,'Perkiraan biaya: Rp4.799 untuk 5 detik (perkiraan, bukan harga pasti).');
 assert.doesNotMatch(s5,/Tes 02|tanpa margin|debit aktual|paid|provider/i);

 const s10=fn({id:ROUTE_S,label:'Seedance 2.5 Full Reference S 720p',resolutions:['720p']},'720p',10);
 assert.equal(s10,'Perkiraan biaya: Rp9.597 untuk 10 detik (perkiraan, bukan harga pasti).');

 const r3_5=fn({id:ROUTE_3,label:'Seedance 2.5 Route 3',resolutions:['720p']},'720p',5);
 assert.equal(r3_5,'Perkiraan biaya: Rp6.416 untuk 5 detik (perkiraan, bukan harga pasti).');

 const ht480=fn({id:HT25_OFFICIAL_CHAIN_LIVE_ID,label:'HT 2.5 Full Reference',resolutions:['480p','720p']},'480p',5);
 assert.equal(ht480,'Perkiraan biaya: Rp4.113 untuk 5 detik (perkiraan, bukan harga pasti).');

 const s480=fn({id:ROUTE_S,label:'Seedance 2.5 Full Reference S 720p',resolutions:['720p']},'480p',5);
 assert.equal(s480,'Harga belum tersedia.');

 const unk=fn({id:'unverified-route',label:'Rute Baru',resolutions:['720p']},'720p',5);
 assert.equal(unk,'Harga belum tersedia.');

 const uiHtml=await readFile(new URL('../ui.html',import.meta.url),'utf8');
 assert.doesNotMatch(uiHtml,/Rp548\/gambar/);
 assert.match(uiHtml,/Harga belum tersedia/);
 assert.match(uiHtml,/Pembuatan gambar AI belum tersedia/);
});
