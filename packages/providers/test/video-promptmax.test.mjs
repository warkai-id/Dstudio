import test from 'node:test';
import assert from 'node:assert/strict';
import { profiles, candidateProfiles, routedModelId, routeNames, compileVideo } from '../src/video-routes.mjs';

// Batas prompt Hubmodel per exact model:
// - seedance2.5-S（全参考）: 8.000 karakter TERVERIFIKASI (bukti tes Aragi:
//   11.054 karakter ditolak HTTP 400 batas 8.000, biaya ¥0, tanpa Task ID;
//   6.196 karakter diterima).
// - Route 3 & Lanchi B: batas aplikasi 20.000 (promptLimitVerified: false —
//   belum terverifikasi kontrak provider).

const ROUTE3 = 'Seedance2.5 · 720P（全参考）';
const S = 'seedance2.5-S（全参考）';
const LANCHI_B = 'seedance-2.5 · 720P · 澜驰B(¥7.5)';
const HT25 = 'HT-2.5（满血·官链）';
const byId = (id) => profiles.find((m) => m.id === id);

test('Hubmodel: S = 8000 terverifikasi; Route 3, Lanchi B & kandidat HT-2.5 = 20000 batas aplikasi belum terverifikasi', () => {
  const hub = profiles.filter((m) => m.provider === 'hubmodel');
  assert.equal(hub.length, 3);
  assert.equal(byId(S).promptMaxChars, 8000);
  assert.equal(byId(S).promptLimitVerified, true);
  assert.equal(byId(ROUTE3).promptMaxChars, 20000);
  assert.equal(byId(ROUTE3).promptLimitVerified, false);
  assert.equal(byId(LANCHI_B).promptMaxChars, 20000);
  assert.equal(byId(LANCHI_B).promptLimitVerified, false);
  const ht = candidateProfiles.find((m) => m.id === HT25);
  assert.ok(ht);
  assert.equal(ht.promptMaxChars, 20000);
  assert.equal(ht.promptLimitVerified, false);
  assert.equal(ht.liveVerified, false);
  assert.equal(ht.dispatchAllowed, false);
  // Stable DIHAPUS 2 Des 2026: ID-nya tidak ada lagi di katalog live.
  assert.equal(byId('Seedance2.5 · 720P稳定（301按秒）'), undefined);
});

test('Label S eksplisit "S" dan berbeda dari Route 3; label lain tidak berubah', () => {
  assert.equal(byId(S).label, 'Seedance 2.5 Full Reference S 720p');
  assert.equal(byId(ROUTE3).label, 'Seedance 2.5 Route 3');
  assert.equal(byId(LANCHI_B).label, 'Seedance 2.5 Lanchi B 720p');
  assert.notEqual(byId(S).label, byId(ROUTE3).label);
});

test('Admin routing memakai Route 3 (routedModelId + routeNames)', () => {
  assert.equal(routedModelId('hubmodel'), ROUTE3);
  assert.equal(routeNames.hubmodel, 'Seedance 2.5 Route 3');
});

const promptInput = (n, model = S) => ({
  model,
  mode: 'text_to_video',
  prompt: 'x'.repeat(n),
  promptLanguage: 'id',
  ratio: '9:16',
  resolution: '720p',
  duration: 5,
  assets: [],
});
const noop = () => undefined;

test('compileVideo (Seedance S): 6196 & 8000 diterima; 8001 & 11054 ditolak INVALID_PROMPT tanpa pemotongan', () => {
  for (const n of [6196, 8000]) {
    const plan = compileVideo(promptInput(n, S), noop);
    assert.equal(plan.status, 'prepared_local');
    assert.equal(plan.payload.prompt.length, n);
  }
  for (const n of [8001, 11054]) {
    assert.throws(
      () => compileVideo(promptInput(n, S), noop),
      (e) => e.code === 'INVALID_PROMPT' && e.status === 422,
    );
  }
});

test('compileVideo (Route 3 batas aplikasi): 20000 diterima, 20001 ditolak INVALID_PROMPT', () => {
  assert.equal(compileVideo(promptInput(20000, ROUTE3), noop).status, 'prepared_local');
  assert.throws(
    () => compileVideo(promptInput(20001, ROUTE3), noop),
    (e) => e.code === 'INVALID_PROMPT' && e.status === 422,
  );
});
