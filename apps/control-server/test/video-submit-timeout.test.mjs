import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { createEncryptedKeyPools } from '../../../packages/security/src/key-pools.mjs';
import { createVideoEngine } from '../video-engine.mjs';

function makeTimeoutError() {
 const err = new Error('The operation was aborted due to timeout');
 err.name = 'TimeoutError';
 return err;
}

test('videoEngine: slow POST ACK completes as submitted with exactly 1 POST', async (t) => {
 const root = await mkdtemp(join(tmpdir(), 'dramasaku-slow-ack-'));
 t.after(() => rm(root, { recursive: true, force: true }));
 const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc.json'), key: randomBytes(32).toString('base64') });
 await keyPool.add({ label: 'Hubmodel Video', provider: 'hubmodel', group: 'video', secret: 'mock-secret-key-123456' });

 let postCalls = 0;
 const observedPostSignals = [];
 const engine = createVideoEngine({
  root: join(root, 'video'),
  keyPool,
  enabled: true,
  capabilityVerified: true,
  managed: false,
  catalogFetch: async () => Response.json({ data: [{ id: 'seedance2.5-S（全参考）' }] }),
  channelFetch: async (url, opts) => {
   if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'seedance2.5-S（全参考）' }] });
   if (opts?.method === 'POST') {
    postCalls++;
    observedPostSignals.push(opts.signal);
    await new Promise((r) => setTimeout(r, 80));
    return Response.json({ task_id: 'task_slow_ack_engine_001' });
   }
   throw new Error('Unexpected fetch: ' + url);
  },
 });
 await engine.init();
 t.after(() => engine.close());

 const input = {
  model: 'seedance2.5-S（全参考）',
  mode: 'text_to_video',
  prompt: 'Slow ACK offline test',
  duration: 5,
  ratio: '9:16',
  resolution: '720p',
  generateAudio: false,
  watermark: false,
  assets: [],
 };
 const job = await engine.submit({ input, consent: 'I_ACCEPT_PROVIDER_CHARGES', actionId: 'slow-ack-action-00001' });
 assert.equal(postCalls, 1);
 assert.ok(observedPostSignals[0] instanceof AbortSignal);
 assert.equal(job.status, 'submitted');
 assert.equal(job.providerTaskId, 'task_slow_ack_engine_001');
});

test('videoEngine: POST timeout transitions to submission_unknown and never resends on subsequent pump()', async (t) => {
 const root = await mkdtemp(join(tmpdir(), 'dramasaku-post-timeout-'));
 t.after(() => rm(root, { recursive: true, force: true }));
 const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc.json'), key: randomBytes(32).toString('base64') });
 await keyPool.add({ label: 'Hubmodel Video', provider: 'hubmodel', group: 'video', secret: 'mock-secret-key-123456' });

 let postCalls = 0;
 const engine = createVideoEngine({
  root: join(root, 'video'),
  keyPool,
  enabled: true,
  capabilityVerified: true,
  managed: false,
  catalogFetch: async () => Response.json({ data: [{ id: 'seedance2.5-S（全参考）' }] }),
  channelFetch: async (url, opts) => {
   if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'seedance2.5-S（全参考）' }] });
   if (opts?.method === 'POST') {
    postCalls++;
    throw makeTimeoutError();
   }
   throw new Error('Unexpected fetch: ' + url);
  },
 });
 await engine.init();
 t.after(() => engine.close());

 const input = {
  model: 'seedance2.5-S（全参考）',
  mode: 'text_to_video',
  prompt: 'POST timeout no-resend offline test',
  duration: 5,
  ratio: '9:16',
  resolution: '720p',
  generateAudio: false,
  watermark: false,
  assets: [],
 };
 const job = await engine.submit({ input, consent: 'I_ACCEPT_PROVIDER_CHARGES', actionId: 'post-timeout-action-01' });
 assert.equal(postCalls, 1);
 assert.equal(job.status, 'submission_unknown');
 assert.equal(job.errorCode, 'VIDEO_SUBMISSION_UNKNOWN');
 assert.equal(job.providerTaskId, null);

 // Subsequent pump() and duplicate submit with same actionId must NEVER resend POST.
 await engine.pump();
 const replay = await engine.submit({ input, consent: 'I_ACCEPT_PROVIDER_CHARGES', actionId: 'post-timeout-action-01' });
 assert.equal(replay.id, job.id);
 assert.equal(replay.status, 'submission_unknown');
 assert.equal(postCalls, 1);

 // Polling a submission_unknown job requires manual reconciliation instead of silently retrying.
 await assert.rejects(() => engine.check(job.id), (e) => e?.code === 'VIDEO_MANUAL_RECONCILIATION_REQUIRED');
 assert.equal(postCalls, 1);
});
