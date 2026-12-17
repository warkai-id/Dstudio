'use strict';
/**
 * Dramasaku Studio V1.4 Admin Dashboard Module.
 * Served ONLY to authenticated Admin sessions (HTTP 403 for non-admin/User roles).
 */
(function () {
 window.DSAdmin = function createAdminModule({ A, state, $, esc, ico, btn, rp, pill, row, modal, foot, close, toast, paint, refreshCoreData, buildCombinedJobs, statusLabel, aliasForTech }) {
  const adminApi = {
   getTeamBudget: () => A.request('/api/team-budget'),
   allocateBudget: (payload) => A.request('/api/team-budget/allocate', { method: 'POST', json: payload }),
   adjustBudget: (payload) => A.request('/api/team-budget/adjust', { method: 'POST', json: payload }),
   changeTeamPassword: (currentPassword, newPassword) => A.request('/api/team/password', { method: 'POST', json: { currentPassword, newPassword } }),
   getAdminModels: () => A.request('/api/admin/models'),
   toggleAdminModel: (payload) => A.request('/api/admin/models', { method: 'POST', json: payload }),
   getAdminPublicModels: () => A.request('/api/admin/public-models'),
   listKeyPools: () => A.request('/api/key-pools'),
   addKey: (payload) => A.request('/api/key-pools', { method: 'POST', json: payload }),
   updateKey: (payload) => A.request('/api/key-pools/update', { method: 'POST', json: payload }),
   testKey: (keyId) => A.request('/api/key-pools/test', { method: 'POST', json: { keyId } }),
   moveKeyToVideo: (keyId) => A.request('/api/key-pools/move-to-video', { method: 'POST', json: { keyId } }),
   deleteKey: (id) => A.request('/api/key-pools/' + id, { method: 'DELETE' }),
   getImageProfile: () => A.request('/api/admin/image-profile'),
   saveImageProfile: (jsonObj) => A.request('/api/admin/image-profile', { method: 'POST', json: jsonObj }),
   getVideoRecovery: () => A.request('/api/admin/video-recovery'),
   recoverVideo: (payload) => A.request('/api/admin/video-recovery', { method: 'POST', json: payload }),
   getImageRecovery: () => A.request('/api/admin/image-recovery'),
   confirmImageNotCreated: (payload) => A.request('/api/admin/image-recovery', { method: 'POST', json: payload }),
   recoverImagePng: async (jobId, evidenceRef, chargedMicros, file) => {
    const buf = await file.arrayBuffer();
    return A.request('/api/admin/image-recovery/' + jobId, {
     method: 'POST',
     binary: buf,
     headers: { 'x-image-task-evidence': evidenceRef, 'x-image-cost-micros': String(chargedMicros) },
    });
   },
   getStudioStatus: () => A.request('/api/studio/status'),
   getHubmodelReadiness: () => A.request('/api/hubmodel/readiness'),
   getHubmodelWallet: () => A.request('/api/hubmodel/wallet'),
   getHubmodelPaidControl: () => A.request('/api/hubmodel/paid-control'),
   listUsers: () => A.request('/api/admin/users'),
   createUser: (payload) => A.request('/api/admin/users', { method: 'POST', json: payload }),
  };

  async function loadAdminData() {
   const [tb, aModels, pubModels, keyPools, iProf, vRec, iRec, sStat, hReady, hWallet, hPaid, usersRes] = await Promise.all([
    adminApi.getTeamBudget().catch(() => null),
    adminApi.getAdminModels().catch(() => null),
    adminApi.getAdminPublicModels().catch(() => ({ models: [] })),
    adminApi.listKeyPools().catch(() => null),
    adminApi.getImageProfile().catch(() => null),
    adminApi.getVideoRecovery().catch(() => ({ jobs: [] })),
    adminApi.getImageRecovery().catch(() => ({ jobs: [] })),
    adminApi.getStudioStatus().catch(() => null),
    adminApi.getHubmodelReadiness().catch(() => null),
    adminApi.getHubmodelWallet().catch(() => null),
    adminApi.getHubmodelPaidControl().catch(() => null),
    adminApi.listUsers().catch(() => ({ users: [] })),
   ]);
   state.teamBudget = tb;
   state.adminModels = aModels;
   state.adminPublicModels = pubModels?.models || [];
   state.keyPools = keyPools;
   state.imageProfile = iProf;
   state.videoRecovery = vRec?.jobs || [];
   state.imageRecovery = iRec?.jobs || [];
   state.studioStatus = sStat;
   state.hubReadiness = hReady;
   state.hubWallet = hWallet;
   state.hubPaidControl = hPaid;
   state.users = usersRes?.users || [];
  }

  const adminSections = [
   ['Studio', ['route', 'route', 'Rute video'], ['images', 'images', 'Katalog gambar'], ['keys', 'shield-check', 'Kunci & akses']],
   ['Operasional', ['funds', 'wallet', 'Anggaran'], ['recover', 'history', 'Pemulihan'], ['log', 'align-left', 'Aktivitas']],
   ['Teknis', ['api', 'server', 'Jalur API']],
  ];

  const adminPanel = (title, body, extra = '') => `<section class="panel"><div class="routeTitle"><h3>${esc(title)}</h3>${extra}</div>${body}</section>`;

  function adminRoutes() {
   const routes = state.adminModels?.routes || [];
   if (!routes.length) return adminPanel('Rute video', '<p class="sub">Data rute belum termuat.</p>');
   return routes.map((r) => {
    const rows = (r.models || []).map((m) => {
     const alias = aliasForTech('video', m.id);
     const meta = [alias, m.minDuration + '–' + m.maxDuration + ' dtk', (m.maxImages || 0) + ' gambar'].filter(Boolean).join(' · ');
     return `<div class="routeRow">
      <div><strong>${esc(m.label)}</strong><small>${esc(meta)} · ${esc(m.id)}</small></div>
      <span>${m.inKeyCatalog ? 'Cocok' : m.keyConfigured ? 'Tidak di katalog' : 'Belum ada kunci'}</span>
      <div>${pill(!m.enabled ? 'Nonaktif' : m.ready ? 'Siap' : 'Belum siap', !m.enabled ? '' : m.ready ? 'green' : 'amber')}</div>
      <button data-act="toggleModel:${esc(r.provider)}|${esc(m.id)}|${m.enabled ? '0' : '1'}" role="switch" aria-checked="${m.enabled}" aria-label="Izin ${esc(m.label)}"><i></i></button>
     </div>`;
    }).join('');
    return adminPanel(r.provider.toUpperCase() + ' · ' + (r.models || []).length + ' model', `<div class="routeRow headings"><span>Model video</span><span>Katalog</span><span>Status</span><span>Izin</span></div>` + rows, btn('section:keys', '', r.keyConfigured ? 'Kunci aktif' : 'Cek kunci', 'keyLink'));
   }).join('') + '<p class="sub">Izin berlaku per model. Studio hanya menawarkan rute dengan kunci aktif dan katalog cocok. Perpindahan provider otomatis dinonaktifkan.</p>';
  }

  function adminImages() {
   const specs = state.imageStatus.modelSpecs || [];
   const conflicts = (state.imageStatus.catalogPriceCards || []).filter((c) => c.priceConflict);
   const fx = state.imageStatus.idrPerCny || 2742;
   const list = specs.map((m, i) => {
    const minIdr = A.imageMinPriceIdr(m, fx);
    const ratios = Object.keys(A.activeRatiosForImage(m)).length;
    const alias = aliasForTech('image', m.id);
    return `<button class="catalogItem" data-act="opsSpec:${i}">
     <span><b>${esc(m.id)}</b><small>${esc(alias ? alias + ' · ' : '')}${m.maxReferences} ref · maks ${Math.round((m.maxSingleReferenceBytes || 10485760) / A.MiB)} MiB · ${ratios} rasio</small></span>
     <b>${rp(minIdr)}</b>${ico('chevron-right', 15)}</button>`;
   }).join('');
   return adminPanel('Profil privat gambar (' + (state.imageProfile?.modelCount ?? specs.length) + ' model)',
    `<p class="sub">Tarif dibaca langsung dari profil server (termasuk tarif dinamis per jumlah referensi).</p>
     <label class="search">${ico('search')}<input id="catalogSearch" aria-label="Cari model gambar" placeholder="Cari model atau alias"></label>
     <div id="specs">${list || '<p class="sub">Profil gambar belum diunggah.</p>'}</div><p id="noSpecs" hidden>Model tidak ditemukan.</p>`,
    btn('opsUploadProfile', 'settings-2', 'Unggah JSON Profil', 'keyLink'))
    + (conflicts.length ? adminPanel('Perlu diperiksa (Konflik Tarif)', conflicts.map((c) => row(c.id, 'Tarif tidak konsisten · di luar katalog aktif')).join('')) : '');
  }

  function adminKeys() {
   const pools = state.keyPools?.pools || [];
   const allKeys = pools.flatMap((p) => (p.keys || []).map((k) => ({ ...k, group: p.id })));
   const keyRows = allKeys.length
    ? allKeys.map((k) => `<div class="kv">
       <span><strong>${esc(k.label)}</strong> · ${esc(k.provider)} (${esc(k.group)}) · ${k.enabled ? 'Aktif' : 'Nonaktif'}</span>
       <div class="wrap">
        ${btn('opsKeyTest:' + k.id, '', 'Uji koneksi', 'secondary')}
        ${btn('opsKeyToggle:' + k.id + '|' + (k.enabled ? '0' : '1'), '', k.enabled ? 'Matikan' : 'Aktifkan', 'secondary')}
        ${k.group !== 'video' ? btn('opsKeyMove:' + k.id, '', 'Pindah Video', 'secondary') : ''}
        ${btn('opsKeyDel:' + k.id, '', 'Hapus', 'secondary')}
       </div>
      </div>`).join('')
    : '<p class="sub">Belum ada kunci API tersimpan.</p>';

   const usersPanel = adminPanel('Manajemen Akun & Multi-User',
    row('Mode Multi-User Komersial', state.session?.multiUserEnabled ? 'AKTIF' : 'NONAKTIF (Fokus 1 akun Admin tim)')
    + row('Akun User terdaftar', String(state.users.length))
    + (state.users.length ? state.users.map((u) => row(u.username + (u.email ? ' · ' + u.email : ''), u.status)).join('') : '')
    + '<div class="wrap">' + btn('opsAddUser', 'plus', 'Tambah Akun User (Siap Komersial)', 'secondary') + '</div>');

   return adminPanel('Kunci API Provider', keyRows + '<div class="wrap">' + btn('opsAddKey', 'plus', 'Tambah Kunci API', 'primary') + '</div>')
    + adminPanel('Keamanan & Password Tim', '<p class="sub">Mengganti password tim akan meminta semua sesi Admin login ulang.</p>' + btn('opsChangePass', 'shield-check', 'Ganti Password Tim', 'secondary'))
    + usersPanel;
  }

  function adminFunds() {
   const tb = state.teamBudget;
   const provs = tb?.providers ? Object.entries(tb.providers) : [];
   const cards = provs.map(([id, f]) => adminPanel(id.toUpperCase() + (id === '888api' ? ' (Video & Gambar)' : ' (Video)'),
    `<div class="amountRow"><strong class="amount">${rp(f.remainingIdr)}</strong><small>≈ ¥${esc(f.remainingCny)} · Kurs ¥1 = ${rp(tb.idrPerCny || 2742)}</small></div>`,
    btn('opsBudgetForm:' + id, 'pencil-line', 'Atur saldo', 'keyLink'))).join('');
   const hist = (tb?.history || []).slice(0, 20).map((h) => row(
    `${String(h.provider || '').toUpperCase()} · ${h.kind} · ${h.reason || '—'}`,
    `${h.deltaIdr >= 0 ? '+' : ''}${rp(h.deltaIdr)} · ${new Date(h.at).toLocaleString('id-ID')}`
   )).join('') || '<p class="sub">Belum ada histori penyesuaian saldo.</p>';
   const hubReady = state.hubReadiness;
   const hw = state.hubWallet;
   const hp = state.hubPaidControl;
   const hubWalletPanel = adminPanel('Status Dompet Hubmodel & Paid Control',
    row('Status dompet', hw?.state || 'unverified')
    + row('Keterangan', hw?.message || 'Saldo dompet Hubmodel belum terverifikasi.')
    + row('Paid control Hubmodel', hp?.enabled ? 'AKTIF' : 'TERKUNCI')
    + (hp?.blockers?.length ? row('Blocker', hp.blockers.join(', ')) : ''));
   return adminPanel('Status Generate & Kesiapan',
    row('Paid Calls Enabled', state.health?.paidCallsEnabled ? 'AKTIF' : 'MATI')
    + row('Signed Media Origin', hubReady?.signedMedia?.mode || '—')
    + row('Slot Video Konkuren', `${state.videoStatus.occupied ?? 0} / ${state.videoStatus.maxOpenJobs ?? 8} open · ${state.videoStatus.maxConcurrentSubmits ?? 1} POST · ${state.videoStatus.maxConcurrentDownloads ?? 1} DL`))
    + cards
    + hubWalletPanel
    + adminPanel('Histori Alokasi & Penggunaan', hist);
  }

  function adminRecovery() {
   const vList = state.videoRecovery || [];
   const iList = state.imageRecovery || [];
   const vHtml = vList.length
    ? vList.map((j) => `<div class="kv"><span><strong>${esc(j.id)}</strong> · ${esc(j.model || 'Video')} · ${esc(j.sentAt || '')}</span>${btn('opsRecoverVideo:' + j.id, 'history', 'Rekonsiliasi', 'secondary')}</div>`).join('')
    : '<p class="sub">Tidak ada job video berstatus submission_unknown.</p>';
   const iHtml = iList.length
    ? iList.map((j) => `<div class="kv"><span><strong>${esc(j.id)}</strong> · ${esc(j.model || 'Gambar')} · ${esc(j.submitDiagnostics?.outcome || 'unknown')}</span><div class="wrap">${btn('opsRecoverImgNotCreated:' + j.id, 'x', 'Konfirmasi Tidak Tercipta', 'secondary')}${btn('opsRecoverImgPng:' + j.id, 'upload', 'Upload PNG Bukti', 'secondary')}</div></div>`).join('')
    : '<p class="sub">Tidak ada job gambar berstatus submission_unknown.</p>';
   return adminPanel('Pemulihan Video (submission_unknown)', vHtml)
    + adminPanel('Pemulihan Gambar (submission_unknown & Bukti PNG)', iHtml + '<div class="wrap">' + btn('opsRecoverImgManual', 'upload', 'Pulihkan Job Gambar Manual (PNG)', 'secondary') + '</div>');
  }

  function adminLog() {
   const tools = (state.studioStatus?.tools || []).map((t) => row('Tool · ' + t.name, t.available ? 'Tersedia' : 'Tidak tersedia')).join('');
   const blockers = (state.hubReadiness?.blockers || []).map((b) => row('Blocker Hubmodel', b)).join('');
   const allJobs = buildCombinedJobs().slice(0, 25);
   return adminPanel('Kesiapan Produksi & Engine',
    row('Versi Studio', state.studioStatus?.version || '—')
    + row('UI V1.4 Feature Flag', state.session?.uiV14Enabled ? 'ON (Utama)' : 'OFF (Preview /v14)')
    + tools + blockers
    + '<div class="wrap"><a class="secondary" href="/legacy">Buka UI Lama (/legacy)</a>' + btn('section:api', 'server', 'Jalur API', 'secondary') + '</div>')
    + adminPanel('Tugas Terbaru', allJobs.map((j) => row(j.id + ' · ' + j.kind + ' · ' + (j.model || ''), statusLabel(j.status))).join('') || '<p class="sub">Belum ada tugas.</p>');
  }

  function adminApiTab() {
   return btn('section:log', 'history', 'Kembali ke aktivitas', 'keyLink')
    + adminPanel('Jejak Request Sesi Ini', (A.apiTrace || []).map((l) => row(l.cmd, 'HTTP ' + l.status + ' · ' + l.time)).join('') || '<p class="sub">Belum ada jejak request.</p>');
  }

  function renderDashboard(main) {
   const routes = state.adminModels?.routes || [];
   const readyVideos = routes.reduce((n, r) => n + (r.readyCount || 0), 0);
   const totalVideos = routes.reduce((n, r) => n + (r.models?.length || 0), 0);
   const recCount = (state.videoRecovery?.length || 0) + (state.imageRecovery?.length || 0);
   const sections = { route: adminRoutes, images: adminImages, keys: adminKeys, funds: adminFunds, recover: adminRecovery, log: adminLog, api: adminApiTab };
   const nav = adminSections.map(([group, ...entries]) =>
    `<div><small>${esc(group)}</small>${entries.map(([id, ic, label]) => btn('section:' + id, ic, label, state.adminTab === id ? 'selected' : '')).join('')}</div>`).join('');
   const metric = (id, ic, label, value, desc) => btn('section:' + id, '', `<span>${ico(ic)}${esc(label)}</span><b>${esc(value)}</b><small>${esc(desc)}</small>`, 'metric');

   main.innerHTML = `<div class="workspace library admin">
    <div class="titleRow"><h2>Dashboard Admin</h2>${btn('refreshAll', 'history', 'Muat ulang data', 'secondary')}</div>
    <div class="opsLayout"><nav class="opsNav" aria-label="Fungsi Admin">${nav}</nav>
    <div class="opsBody"><div class="opsMetrics">
     ${metric('route', 'video', 'Video', readyVideos + ' / ' + totalVideos, 'Model siap')}
     ${metric('images', 'images', 'Gambar', String((state.imageStatus.modelSpecs || []).length), 'Model aktif')}
     ${metric('recover', 'history', 'Pemulihan', String(recCount), 'Perlu diperiksa')}
    </div>${(sections[state.adminTab] || adminRoutes)()}</div></div></div>`;
  }

  async function handleAdminAction(action, arg, main) {
   switch (action) {
    case 'toggleModel': {
     const [provider, model, en] = arg.split('|');
     await adminApi.toggleAdminModel({ provider, model, enabled: en === '1' });
     await refreshCoreData({ includeAdmin: true });
     renderDashboard(main);
     toast('Preferensi model diperbarui.');
     return true;
    }
    case 'opsSpec': {
     const m = state.imageStatus.modelSpecs?.[Number(arg)];
     if (!m) return true;
     const rows = Object.entries(A.activeRatiosForImage(m)).map(([r, sizes]) =>
      row(r, sizes.map((sz) => {
       const p0 = A.imagePriceIdrFor(m, sz, 0);
       const pMax = A.imagePriceIdrFor(m, sz, m.maxReferences);
       return sz + ' · ' + (p0 === pMax ? rp(p0) : rp(p0) + '–' + rp(pMax));
      }).join(' / '))).join('');
     modal(m.id, row('Alias publik', aliasForTech('image', m.id) || '—')
      + row('Batas referensi', `${m.maxReferences} gambar · maks ${Math.round((m.maxSingleReferenceBytes || 10485760) / A.MiB)} MiB/file`) + rows);
     return true;
    }
    case 'opsUploadProfile':
     modal('Unggah Konfigurasi Privat Gambar',
      `<form id="imgProfileForm"><label>File konfigurasi (.json)<input id="imgProfileFile" type="file" accept=".json,application/json" required></label>
       <div class="foot">${btn('close', '', 'Batal', 'secondary')}<button type="submit" class="primary">Simpan Profil</button></div></form>`);
     return true;
    case 'opsAddKey':
     modal('Tambah Kunci API',
      `<form id="addKeyForm">
        <label>Provider<select id="keyProv"><option value="888api">888API</option><option value="hubmodel">Hubmodel</option></select></label>
        <label>Grup<select id="keyGroup"><option value="video">Video</option><option value="creative">Creative</option></select></label>
        <label>Label<input id="keyLabel" required maxlength="60"></label>
        <label>API Key<input id="keySecret" type="password" required maxlength="300"></label>
        <div class="foot">${btn('close', '', 'Batal', 'secondary')}<button type="submit" class="primary">Simpan Kunci</button></div>
       </form>`);
     return true;
    case 'opsKeyTest': {
     const res = await adminApi.testKey(arg);
     await refreshCoreData({ includeAdmin: true });
     renderDashboard(main);
     toast('Uji koneksi: ' + (res.state || 'selesai') + ' (' + (res.matchingVideoModels?.length || 0) + ' model cocok)');
     return true;
    }
    case 'opsKeyToggle': {
     const [id, en] = arg.split('|');
     await adminApi.updateKey({ id, enabled: en === '1' });
     await refreshCoreData({ includeAdmin: true });
     renderDashboard(main);
     toast('Status kunci diperbarui.');
     return true;
    }
    case 'opsKeyMove':
     await adminApi.moveKeyToVideo(arg);
     await refreshCoreData({ includeAdmin: true });
     renderDashboard(main);
     toast('Kunci dipindah ke grup Video.');
     return true;
    case 'opsKeyDel':
     await adminApi.deleteKey(arg);
     await refreshCoreData({ includeAdmin: true });
     renderDashboard(main);
     toast('Kunci dihapus.');
     return true;
    case 'opsChangePass':
     modal('Ganti Password Tim',
      `<form id="teamPassForm">
        <label>Password saat ini<input id="curPass" type="password" required></label>
        <label>Password baru (min 6 char, huruf+angka+simbol)<input id="newPass" type="password" required minlength="6"></label>
        <div class="foot">${btn('close', '', 'Batal', 'secondary')}<button type="submit" class="primary">Simpan Password</button></div>
       </form>`);
     return true;
    case 'opsAddUser':
     modal('Tambah Akun User',
      `<form id="addUserForm">
        <label>Username<input id="uName" required minlength="3" maxlength="40"></label>
        <label>Email (opsional)<input id="uEmail" type="email" maxlength="120"></label>
        <label>Nama tampilan<input id="uDisp" maxlength="60"></label>
        <label>Password (min 8 char, huruf+angka)<input id="uPass" type="password" required minlength="8"></label>
        <div class="foot">${btn('close', '', 'Batal', 'secondary')}<button type="submit" class="primary">Buat Akun</button></div>
       </form>`);
     return true;
    case 'opsBudgetForm':
     modal('Atur Saldo · ' + arg.toUpperCase(),
      `<form id="budgetForm" data-provider="${esc(arg)}">
        <label>Jenis<select id="bKind"><option value="allocation">Tambah alokasi (+Rp)</option><option value="correction">Penyesuaian saldo (+/- Rp)</option></select></label>
        <label>Nominal (Rp)<input id="bAmount" required placeholder="10000 atau -5000"></label>
        <label>Alasan (wajib min 3 huruf)<input id="bReason" required minlength="3" maxlength="200"></label>
        <div class="foot">${btn('close', '', 'Batal', 'secondary')}<button type="submit" class="primary">Simpan Saldo</button></div>
       </form>`);
     return true;
    case 'opsRecoverVideo':
     modal('Rekonsiliasi Video · ' + arg,
      `<form id="recVidForm" data-id="${esc(arg)}">
        <p>Isi SALAH SATU: Task ID provider (jika task ada) ATAU referensi bukti tidak tercipta.</p>
        <label>Provider Task ID<input id="rvTask" maxlength="200"></label>
        <label>Referensi bukti tidak tercipta<input id="rvEv" maxlength="79"></label>
        <div class="foot">${btn('close', '', 'Batal', 'secondary')}<button type="submit" class="primary">Simpan Rekonsiliasi</button></div>
       </form>`);
     return true;
    case 'opsRecoverImgNotCreated':
     modal('Konfirmasi Gambar Tidak Tercipta · ' + arg,
      `<form id="recImgNcForm" data-id="${esc(arg)}">
        <label>Referensi bukti audit (min 5 char)<input id="riEv" required minlength="5" maxlength="79"></label>
        <div class="foot">${btn('close', '', 'Batal', 'secondary')}<button type="submit" class="primary">Tutup & Lepas Hold</button></div>
       </form>`);
     return true;
    case 'opsRecoverImgPng':
    case 'opsRecoverImgManual':
     modal('Pulihkan Hasil Gambar (PNG Bukti)',
      `<form id="recImgPngForm">
        <label>ID Job Studio (24 hex)<input id="rpJob" required minlength="24" maxlength="24" value="${action === 'opsRecoverImgPng' ? esc(arg) : ''}"></label>
        <label>Task ID Bukti Render<input id="rpEv" required minlength="6" maxlength="120"></label>
        <label>Biaya Aktual (CNY, mis. 0.0375)<input id="rpCost" required></label>
        <label>File PNG Asli<input id="rpFile" type="file" accept="image/png,.png" required></label>
        <div class="foot">${btn('close', '', 'Batal', 'secondary')}<button type="submit" class="primary">Pulihkan PNG</button></div>
       </form>`);
     return true;
    default:
     return false;
   }
  }

  async function handleAdminSubmit(form, main) {
   const id = form.id;
   if (id === 'imgProfileForm') {
    const f = $('#imgProfileFile').files?.[0];
    if (!f) return true;
    const parsed = JSON.parse(await f.text());
    await adminApi.saveImageProfile(parsed);
    await refreshCoreData({ includeAdmin: true });
    close(); renderDashboard(main); toast('Profil gambar berhasil disimpan.');
    return true;
   }
   if (id === 'addKeyForm') {
    await adminApi.addKey({ provider: $('#keyProv').value, group: $('#keyGroup').value, label: $('#keyLabel').value, secret: $('#keySecret').value });
    await refreshCoreData({ includeAdmin: true });
    close(); renderDashboard(main); toast('Kunci API ditambahkan.');
    return true;
   }
   if (id === 'teamPassForm') {
    await adminApi.changeTeamPassword($('#curPass').value, $('#newPass').value);
    close();
    state.session = await A.getSession();
    paint();
    toast('Password diganti. Silakan masuk ulang.');
    return true;
   }
   if (id === 'addUserForm') {
    await adminApi.createUser({ username: $('#uName').value, email: $('#uEmail').value || null, displayName: $('#uDisp').value, password: $('#uPass').value });
    await refreshCoreData({ includeAdmin: true });
    close(); renderDashboard(main); toast('Akun user dibuat.');
    return true;
   }
   if (id === 'budgetForm') {
    const provider = form.dataset.provider;
    const payload = { provider, amountIdr: $('#bAmount').value, reason: $('#bReason').value };
    if ($('#bKind').value === 'correction') await adminApi.adjustBudget(payload);
    else await adminApi.allocateBudget(payload);
    await refreshCoreData({ includeAdmin: true });
    close(); renderDashboard(main); toast('Saldo diperbarui.');
    return true;
   }
   if (id === 'recVidForm') {
    const jobId = form.dataset.id;
    const task = $('#rvTask').value.trim();
    const ev = $('#rvEv').value.trim();
    await adminApi.recoverVideo({ id: jobId, ...(task ? { providerTaskId: task } : { evidenceRef: ev }) });
    await refreshCoreData({ includeAdmin: true });
    close(); renderDashboard(main); toast('Rekonsiliasi video tersimpan.');
    return true;
   }
   if (id === 'recImgNcForm') {
    await adminApi.confirmImageNotCreated({ id: form.dataset.id, evidenceRef: $('#riEv').value.trim() });
    await refreshCoreData({ includeAdmin: true });
    close(); renderDashboard(main); toast('Job gambar ditutup & hold dilepas.');
    return true;
   }
   if (id === 'recImgPngForm') {
    const jobId = $('#rpJob').value.trim();
    const ev = $('#rpEv').value.trim();
    const cny = Number(String($('#rpCost').value).replace(',', '.'));
    const file = $('#rpFile').files?.[0];
    if (!Number.isFinite(cny) || cny <= 0 || !file) { toast('Periksa biaya CNY dan file PNG.'); return true; }
    await adminApi.recoverImagePng(jobId, ev, Math.round(cny * 1e6), file);
    await refreshCoreData({ includeAdmin: true });
    close(); renderDashboard(main); toast('Hasil gambar PNG berhasil dipulihkan.');
    return true;
   }
   return false;
  }

  function renderJobAdminRows(rawJob) {
   if (!rawJob) return '';
   const d = rawJob.submitDiagnostics;
   const diag = d
    ? [d.outcome, d.durationMs ? d.durationMs + ' ms' : '', d.httpStatus ? 'HTTP ' + d.httpStatus : ''].filter(Boolean).join(' · ')
    : '';
   return (rawJob.providerTaskId ? row('ID Task Provider', rawJob.providerTaskId) : '')
    + (rawJob.feedback ? row('Catatan', rawJob.feedback) : '')
    + (diag ? row('Diagnostik Kirim', diag) : '');
  }

  return { loadAdminData, renderDashboard, handleAdminAction, handleAdminSubmit, renderJobAdminRows };
 };
})();
