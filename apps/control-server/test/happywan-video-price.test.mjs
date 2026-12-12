import test from 'node:test';
import assert from 'node:assert/strict';
import {happyWanVideoQuote} from '../happywan-video-price.mjs';

test('HappyWan preserves fractional reference seconds and keeps the reserve separate',()=>{
 assert.deepEqual(happyWanVideoQuote(10,2.375,'0.28'),{
  referenceSeconds:2.375,costMicros:3465000,settlementCents:347,reserveCents:1540,
 });
 assert.equal(happyWanVideoQuote(10,0,'0.28'),null);
 assert.equal(happyWanVideoQuote(10,45.01,'0.28'),null);
 assert.equal(happyWanVideoQuote(10,Number.NaN,'0.28'),null);
});
