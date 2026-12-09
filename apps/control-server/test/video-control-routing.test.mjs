import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initialControl,
  normalizeControl,
  settingsUpdate,
  routeSummary,
  modelEnabled,
  enabledRouteModels,
  routeModels,
  clipLimit,
} from '../video-control.mjs';

// Routing per-key Dramasaku — SATU provider: Hubmodel saja
// (keputusan Mas Ardi 1 Des 2026 16:00 WIB).
// - 1 rute: hubmodel (prioritas 1), manual default hubmodel.
// - Sakelar On/Off per model di entri control rute (default ON).
// - Plafon per klip Rp50.000.
// - Pemuatan control: tambah rute yang hilang, buang rute yang tidak ada,
//   perbaiki manual/mode — tanpa mengubah pilihan admin yang lain.

const ROUTE3 = 'Seedance2.5 · 720P（全参考）';
const LANCHI_B = 'seedance-2.5 · 720P · 澜驰B(¥7.5)';
const S = 'seedance2.5-S（全参考）';
const HUBMODEL_IDS = [ROUTE3, LANCHI_B, S];

test('initialControl: 2 rute terpisah (hubmodel prioritas 1, 888api prioritas 2), manual hubmodel, plafon 50000', () => {
  assert.equal(clipLimit, 50000);
  const control = initialControl();
  assert.equal(control.mode, 'manual');
  assert.equal(control.manual, 'hubmodel');
  assert.deepEqual(Object.keys(control.routes), ['hubmodel', '888api']);
  assert.equal(control.routes.hubmodel.priority, 1);
  assert.equal(control.routes['888api'].priority, 2);
  for (const route of Object.values(control.routes)) {
    assert.equal(route.enabled, false);
    assert.equal(route.quote, null);
    assert.equal(route.credit, null);
  }
});

test('normalizeControl: tambah rute hilang + buang rute tak dikenal + pertahankan pilihan admin', () => {
  const stored = {
    mode: 'manual',
    manual: 'hubmodel',
    routes: {
      hubmodel: {
        enabled: true,
        limit: 1,
        priority: 1,
        quote: 30000,
        credit: 10000,
        autoApprove: true,
        models: { 'seedance2.5-S（全参考）': { enabled: false } },
      },
      aiide: { enabled: false, limit: 1, priority: 3, quote: null, credit: null, autoApprove: false },
      'rute-lama': { enabled: true, limit: 1, priority: 9, quote: 1000, credit: 1000 },
    },
  };
  const next = normalizeControl(stored);
  assert.deepEqual(Object.keys(next.routes), ['hubmodel', '888api']);
  assert.equal(next.manual, 'hubmodel');
  assert.equal(next.routes.hubmodel.enabled, true);
  assert.equal(next.routes.hubmodel.quote, 30000);
  assert.equal(next.routes.hubmodel.credit, 10000);
  assert.equal(next.routes.hubmodel.autoApprove, true);
  assert.deepEqual(next.routes.hubmodel.models, { 'seedance2.5-S（全参考）': { enabled: false } });
  assert.deepEqual(routeModels('888api', next.routes['888api']).map((m) => m.id), ['HappyWan-720p', 'seedance2.5-720p-jm']);
});

test('normalizeControl: manual/mode tidak valid diperbaiki ke hubmodel/manual', () => {
  const next = normalizeControl({ mode: 'bogus', manual: 'rute-lama', routes: {} });
  assert.equal(next.mode, 'manual');
  assert.equal(next.manual, 'hubmodel');
  assert.equal(normalizeControl({ mode: 'auto', manual: 'hubmodel', routes: {} }).manual, 'hubmodel');
});

const baseInput = (over = {}) => ({
  provider: 'hubmodel',
  enabled: true,
  limit: 1,
  priority: 1,
  quote: 50000,
  credit: 100000,
  mode: 'manual',
  manual: 'hubmodel',
  ...over,
});

test('settingsUpdate: quote 50000 diterima, 50001 ditolak', () => {
  const ok = settingsUpdate(initialControl(), baseInput({ quote: 50000 }));
  assert.equal(ok.routes.hubmodel.quote, 50000);
  assert.throws(
    () => settingsUpdate(initialControl(), baseInput({ quote: 50001 })),
    (e) => e.code === 'VIDEO_ROUTE_INVALID',
  );
});

test('settingsUpdate: sakelar model divalidasi + dipertahankan bila tidak dikirim', () => {
  const withModels = settingsUpdate(
    initialControl(),
    baseInput({
      models: {
        [ROUTE3]: { enabled: false },
        [LANCHI_B]: { enabled: true },
      },
    }),
  );
  assert.deepEqual(
    enabledRouteModels('hubmodel', withModels.routes.hubmodel),
    [LANCHI_B, S],
  );
  assert.throws(
    () => settingsUpdate(initialControl(), baseInput({ models: { 'model-tidak-ada': { enabled: false } } })),
    (e) => e.code === 'VIDEO_ROUTE_INVALID',
  );
  // Model yang sudah dihapus dari kode (Stable, 2 Des 2026) juga ditolak
  // saat disimpan — bukan lagi model yang dikenal.
  assert.throws(
    () => settingsUpdate(initialControl(), baseInput({ models: { 'Seedance2.5 · 720P稳定（301按秒）': { enabled: true } } })),
    (e) => e.code === 'VIDEO_ROUTE_INVALID',
  );
  assert.throws(
    () => settingsUpdate(initialControl(), baseInput({ models: { [ROUTE3]: { enabled: 'ya' } } })),
    (e) => e.code === 'VIDEO_ROUTE_INVALID',
  );
  const kept = settingsUpdate(withModels, baseInput({ quote: 40000 }));
  assert.deepEqual(kept.routes.hubmodel.models, withModels.routes.hubmodel.models);
  assert.equal(kept.routes.hubmodel.quote, 40000);
});

test('routeSummary: semua model OFF -> rute tidak siap + modelList berisi status sakelar', () => {
  const allOff = settingsUpdate(
    initialControl(),
    baseInput({
      models: {
        [ROUTE3]: { enabled: false },
        [LANCHI_B]: { enabled: false },
        [S]: { enabled: false },
      },
    }),
  );
  const summary = routeSummary(allOff, []);
  const hub = summary.find((r) => r.id === 'hubmodel');
  assert.equal(hub.contractReady, false);
  assert.equal(hub.modelList.length, 3);
  assert.ok(hub.modelList.every((m) => m.enabled === false));
  assert.deepEqual(
    hub.modelList.map((m) => m.id),
    HUBMODEL_IDS,
  );
  const oneOn = settingsUpdate(
    initialControl(),
    baseInput({ models: { [ROUTE3]: { enabled: false } } }),
  );
  assert.equal(routeSummary(oneOn, []).find((r) => r.id === 'hubmodel').contractReady, true);
});

test('modelEnabled: tanpa entri = ON; routeModels memuat metadata + status sakelar', () => {
  assert.equal(modelEnabled(undefined, ROUTE3), true);
  assert.equal(modelEnabled({}, ROUTE3), true);
  assert.equal(
    modelEnabled({ models: { [ROUTE3]: { enabled: false } } }, ROUTE3),
    false,
  );
  const list = routeModels('hubmodel', { models: { [S]: { enabled: false } } });
  assert.equal(list.length, 3);
  assert.equal(list.find((m) => m.id === S).enabled, false);
  assert.equal(list.find((m) => m.id === ROUTE3).enabled, true);
  assert.deepEqual(list.find((m) => m.id === ROUTE3).resolutions, ['720p']);
});

test('routeModels: entri model lama yang sudah dihapus (Stable) diabaikan, tidak crash', () => {
  // Config tersimpan di mesin admin masih bisa menyebut Stable (job
  // 180fda7e... 2 Des 2026). Entri basi itu harus difilter diam-diam:
  // tidak muncul di modelList, tidak dihitung enabled, tidak crash.
  const stale = { models: { 'Seedance2.5 · 720P稳定（301按秒）': { enabled: false } } };
  const list = routeModels('hubmodel', stale);
  assert.equal(list.length, 3);
  assert.equal(list.find((m) => m.id === 'Seedance2.5 · 720P稳定（301按秒）'), undefined);
  assert.deepEqual(
    enabledRouteModels('hubmodel', stale),
    [ROUTE3, LANCHI_B, S],
  );
});
