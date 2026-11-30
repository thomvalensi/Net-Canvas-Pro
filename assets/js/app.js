import {
  NETCANVAS_VERSION,
  SAMPLE_MERMAID,
  TEMPLATES,
  esc,
} from './constants.js';
import {
  clearSelection,
  commitSnapshotBeforeChange,
  contentSnapshot,
  copySelection,
  getHistoryEditBefore,
  hasClipboard,
  isRestoringHistory,
  loadNormalizedContent,
  markDirty,
  nextLinkId,
  nextZoneId,
  normalizeLink,
  normalizeZone,
  pasteSelection,
  prefs,
  layers,
  registerStateHooks,
  serialize,
  setHistoryEditBefore,
  state,
  undoLastChange,
  redoLastChange,
  flushPendingEditHistory,
} from './state.js';
import { autoLayoutTopology } from './layout.js';
import { parseMermaid } from './mermaid.js';
import {
  buildCableScheduleCsv,
  buildCleanSvg,
  buildDrawioXml,
  buildInventoryCsv,
  buildPrintReportHtml,
  svgToPngBlob,
  toMermaid,
} from './exporter.js';
import { api, setCsrf } from './api.js';
import { initDialogs, toast, uiAlert, uiConfirm, uiPrompt } from './dialogs.js';
import {
  applyViewportTransform,
  deleteNode,
  deleteSelectedLink,
  deleteZone,
  draw,
  fit,
  initCanvasInteractions,
  initContextMenu,
  nodeSizeOf,
  setRendererDeps,
  setTool,
  setZoom,
  tidySelectedConnection,
} from './renderer.js';
import {
  initCanvasSearch,
  initPaletteInteractions,
  openLinterModal,
  refreshLinterBadge,
  renderConnections,
  renderDevicePalette,
  renderProperties,
  setPanelsDeps,
} from './panels.js';

const $ = (s) => document.querySelector(s);
const $id = (id) => document.getElementById(id);

let currentUser = null;
let currentProjectId = 0;
let currentProjectVersion = 1;
let currentProjectUpdatedAt = '';
let autoSaveTimer = null;
let saveInFlight = false;
let saveQueued = false;
let presenceTimer = null;
let projectListCache = [];
let auditPage = 1;
let canvasSearchCtrl = null;

function canEdit() {
  return Boolean(currentUser && ['admin', 'editor'].includes(currentUser.role));
}

function roleName(role) {
  return ({ admin: 'Admin', editor: 'Editor', viewer: 'Viewer' })[role] || role;
}

function setSaveStatus(text, mode = 'ok') {
  const lbl = $id('saveStatus');
  const dot = $id('saveDot');
  if (lbl) lbl.textContent = text;
  if (dot) {
    dot.classList.remove('dirty', 'error');
    if (mode === 'dirty') dot.classList.add('dirty');
    if (mode === 'error') dot.classList.add('error');
  }
}

function updateProjectBadge() {
  const badge = $id('projectVerBadge');
  if (!badge) return;
  badge.textContent = currentProjectId ? `v${currentProjectVersion}` : 'Baru';
}

function showLogin(message = '') {
  document.body.classList.remove('auth-pending');
  document.body.classList.add('auth-locked');
  $id('authChecking').hidden = true;
  $id('loginForm').hidden = false;
  $id('loginError').style.display = message ? 'block' : 'none';
  $id('loginError').textContent = message;
  $id('loginPassword').value = '';
  setTimeout(() => $id('loginUsername')?.focus(), 30);
}

function hideLogin() {
  document.body.classList.remove('auth-pending', 'auth-locked');
  $id('authChecking').hidden = true;
  $id('loginForm').hidden = true;
  window.dispatchEvent(new Event('resize'));
}

function applyUser() {
  const isViewer = currentUser?.role === 'viewer';
  const isAdmin = currentUser?.role === 'admin';
  document.body.classList.toggle('viewer', isViewer);

  $id('accountBadge').textContent = currentUser ? currentUser.display_name : '';
  $id('accountRoleHint').textContent = currentUser ? roleName(currentUser.role) : 'Akun NetCanvas';
  const initial = currentUser ? (String(currentUser.display_name || currentUser.username || 'U').trim().charAt(0).toUpperCase() || 'U') : 'U';
  $id('accountAvatar').textContent = initial;
  $id('accountAvatarLarge').textContent = initial;
  $id('accountMenuTrigger').title = currentUser ? `${currentUser.display_name} · ${roleName(currentUser.role)}` : 'Akun dan pengaturan';

  $id('accountMenu').hidden = !currentUser;
  $id('logoutBtn').hidden = !currentUser;
  $id('changePassMenuBtn').hidden = !currentUser;
  $id('usersBtn').hidden = !isAdmin;
  $id('auditsMenuBtn').hidden = !isAdmin;
  $id('accountAdminSeparator').hidden = !isAdmin;

  ['newBtn', 'importBtn', 'saveBtn', 'connectModeBtn', 'addZoneBtn', 'addConnectionBtn', 'autoLayoutBtn', 'createSnapshotBtn', 'templatesBtn'].forEach((id) => {
    const el = $id(id);
    if (el) el.hidden = !canEdit();
  });
  $id('projectName').readOnly = !canEdit();
  if (!canEdit()) setSaveStatus('Mode hanya melihat', 'ok');
}

function loadProjectIntoEditor(project) {
  currentProjectId = Number(project.id);
  currentProjectVersion = Number(project.version) || 1;
  currentProjectUpdatedAt = project.updated_at || '';
  state.projectDescription = project.description || '';
  state.projectFolder = project.folder || '';
  state.projectTags = project.tags || '';
  state.projectVersion = currentProjectVersion;

  loadNormalizedContent(project.content || {}, project.name);
  $id('projectName').value = state.projectName;
  updateProjectBadge();
  setSaveStatus('Tersimpan di server', 'ok');
  draw();
  fit();
  refreshLinterBadge();
  sendPresenceHeartbeat();
}

function scheduleAutoSave() {
  if (!canEdit() || !currentProjectId) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => saveServer(false), 1800);
}

async function saveServer(showToast = true, force = false, extraOpts = {}) {
  if (!canEdit()) return;
  if (saveInFlight) {
    saveQueued = true;
    return;
  }

  state.projectName = $id('projectName').value.trim() || 'Untitled network';
  if (!currentProjectId) {
    await createProject(state.projectName, serialize(), {
      description: state.projectDescription,
      folder: state.projectFolder,
      tags: state.projectTags,
    });
    return;
  }

  saveInFlight = true;
  setSaveStatus('Menyimpan…', 'dirty');
  try {
    const d = await api('project-save', {
      method: 'POST',
      body: {
        id: currentProjectId,
        name: state.projectName,
        description: state.projectDescription || '',
        folder: state.projectFolder || '',
        tags: state.projectTags || '',
        content: serialize(),
        expected_version: currentProjectVersion,
        expected_updated_at: currentProjectUpdatedAt,
        force,
        create_snapshot: Boolean(extraOpts.createSnapshot),
        snapshot_label: extraOpts.snapshotLabel || '',
      },
    });
    currentProjectId = Number(d.id);
    currentProjectVersion = Number(d.version) || currentProjectVersion;
    currentProjectUpdatedAt = d.updated_at || '';
    state.projectVersion = currentProjectVersion;
    state.dirty = false;
    updateProjectBadge();
    setSaveStatus('Tersimpan di server', 'ok');
    if (showToast) toast(extraOpts.createSnapshot ? 'Snapshot versi tersimpan' : 'Proyek tersimpan ke database');
  } catch (e) {
    setSaveStatus('Gagal menyimpan', 'error');
    if (e.conflict) {
      const overwrite = await uiConfirm(
        `${e.message}\n\nPilih "Timpa server" untuk menyimpan versi Anda, atau "Batal" untuk memuat ulang versi server terbaru.`,
        { title: 'Konflik Versi Proyek', confirmText: 'Timpa server', tone: 'danger' }
      );
      saveInFlight = false;
      if (overwrite) {
        await saveServer(showToast, true, extraOpts);
      } else {
        await openProject(currentProjectId, true);
      }
      return;
    }
    toast(e.message);
  } finally {
    saveInFlight = false;
    if (saveQueued) {
      saveQueued = false;
      scheduleAutoSave();
    }
  }
}

async function refreshProjects() {
  const q = ($id('projectSearchInput')?.value || '').trim();
  const folder = ($id('projectFolderFilter')?.value || '').trim();
  let query = '';
  if (q) query += `&q=${encodeURIComponent(q)}`;
  if (folder) query += `&folder=${encodeURIComponent(folder)}`;
  const data = await api('projects', { query });
  projectListCache = data.projects || [];
  renderFolderFilterOptions();
  renderProjects();
}

function renderFolderFilterOptions() {
  const sel = $id('projectFolderFilter');
  if (!sel) return;
  const current = sel.value;
  const folders = [...new Set(projectListCache.map((p) => p.folder).filter(Boolean))].sort();
  sel.innerHTML = `<option value="">Semua Folder</option>${folders.map((f) => `<option value="${esc(f)}" ${f === current ? 'selected' : ''}>${esc(f)}</option>`).join('')}`;
}

function renderProjects() {
  const box = $id('projectList');
  if (!box) return;
  box.innerHTML = '';
  if (!projectListCache.length) {
    box.innerHTML = '<div class="prop-empty">Belum ada proyek yang cocok.</div>';
    return;
  }
  for (const p of projectListCache) {
    const row = document.createElement('div');
    row.className = 'manager-row';
    const info = document.createElement('div');
    info.className = 'manager-info';
    const metaBadges = [
      `v${p.version || 1}`,
      p.folder ? `📁 ${p.folder}` : '',
      p.tags ? `🏷 ${p.tags}` : '',
    ].filter(Boolean).join(' · ');
    info.innerHTML = `
      <strong>${esc(p.name)}</strong>
      <small>${esc(metaBadges)} · Diperbarui ${esc(new Date(p.updated_at).toLocaleString('id-ID'))} oleh ${esc(p.updated_by || '—')}</small>
      ${p.description ? `<small>${esc(p.description)}</small>` : ''}
    `;
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const open = document.createElement('button');
    open.className = 'primary';
    open.textContent = Number(p.id) === currentProjectId ? 'Terbuka' : 'Buka';
    open.onclick = () => openProject(Number(p.id));
    actions.append(open);

    if (currentUser?.role === 'admin') {
      const del = document.createElement('button');
      del.className = 'danger';
      del.textContent = 'Hapus';
      del.onclick = async () => {
        if (!(await uiConfirm(`Hapus proyek “${p.name}”? Tindakan ini tidak dapat dibatalkan.`, { title: 'Hapus proyek', confirmText: 'Hapus', tone: 'danger' }))) return;
        try {
          await api('project-delete', { method: 'POST', body: { id: Number(p.id) } });
          await refreshProjects();
          if (currentProjectId === Number(p.id)) {
            currentProjectId = 0;
            if (projectListCache.length) await openProject(Number(projectListCache[0].id), true);
            else await createProject('Topologi baru', { format: 'NetCanvas', version: 2, projectName: 'Topologi baru', nodes: [], links: [], zones: [], strokes: [] });
          }
          toast('Proyek dihapus');
        } catch (err) {
          toast(err.message);
        }
      };
      actions.append(del);
    }
    row.append(info, actions);
    box.append(row);
  }
}

async function openProject(id, skipDirtyConfirm = false) {
  if (!skipDirtyConfirm && state.dirty && canEdit() && !(await uiConfirm('Ada perubahan belum disimpan. Tetap buka proyek lain?', { title: 'Buka proyek lain' }))) {
    return;
  }
  clearTimeout(autoSaveTimer);
  try {
    const d = await api('project', { query: `&id=${id}` });
    loadProjectIntoEditor(d.project);
    $id('projectsModal').classList.remove('open');
    applyUser();
    toast('Proyek dibuka dari server');
  } catch (e) {
    toast(e.message);
  }
}

async function createProject(name, content = null, meta = {}) {
  if (!canEdit()) return;
  clearTimeout(autoSaveTimer);
  try {
    const payload = content || { format: 'NetCanvas', version: 2, projectName: name, nodes: [], links: [], zones: [], strokes: [] };
    payload.projectName = name;
    const d = await api('project-save', {
      method: 'POST',
      body: {
        id: 0,
        name,
        description: meta.description || '',
        folder: meta.folder || '',
        tags: meta.tags || '',
        content: payload,
      },
    });
    loadProjectIntoEditor({
      id: d.id,
      name: d.name,
      description: d.description,
      folder: d.folder,
      tags: d.tags,
      version: d.version,
      updated_at: d.updated_at,
      content: payload,
    });
    await refreshProjects();
    $id('projectsModal').classList.remove('open');
    $id('templatesModal').classList.remove('open');
    toast('Proyek baru dibuat di database');
  } catch (e) {
    toast(e.message);
  }
}

async function sendPresenceHeartbeat() {
  if (!currentUser || !currentProjectId) return;
  try {
    const d = await api('project-presence', {
      method: 'POST',
      body: { project_id: currentProjectId, is_editing: state.dirty && canEdit() },
    });
    const bar = $id('presenceBar');
    if (!bar) return;
    const active = d.active || [];
    if (!active.length) {
      bar.innerHTML = '';
      return;
    }
    bar.innerHTML = active.slice(0, 3).map((u) => `
      <span class="presence-pill" title="${esc(u.display_name)} (${esc(roleName(u.role))}) ${u.is_editing ? 'sedang mengedit' : 'sedang melihat'}">
        <span class="presence-dot"></span>${esc(u.display_name)}${u.is_editing ? ' ✎' : ''}
      </span>
    `).join('');
  } catch {
    // Silent heartbeat failure
  }
}

function downloadFile(name, data, type = 'application/json') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function openVersionsModal() {
  if (!currentProjectId) { toast('Simpan proyek terlebih dahulu'); return; }
  const modal = $id('versionsModal');
  const list = $id('versionList');
  list.innerHTML = '<div class="prop-empty">Memuat riwayat versi…</div>';
  modal.classList.add('open');
  try {
    const d = await api('project-versions', { query: `&id=${currentProjectId}` });
    const versions = d.versions || [];
    if (!versions.length) {
      list.innerHTML = '<div class="prop-empty">Belum ada snapshot tersimpan.</div>';
      return;
    }
    list.innerHTML = '';
    for (const v of versions) {
      const row = document.createElement('div');
      row.className = 'manager-row';
      row.innerHTML = `
        <div class="manager-info">
          <strong>v${v.version_num} ${v.label ? `— ${esc(v.label)}` : '(Auto-snapshot)'}</strong>
          <small>${esc(new Date(v.created_at).toLocaleString('id-ID'))} · oleh ${esc(v.created_by_name || 'Sistem')}</small>
        </div>
        <div class="row-actions">
          <button type="button" class="sm" data-preview-ver="${v.id}">Pratinjau</button>
          ${canEdit() ? `<button type="button" class="sm primary" data-restore-ver="${v.id}" data-ver-num="${v.version_num}">Pulihkan</button>` : ''}
        </div>
      `;
      list.append(row);
    }
    list.querySelectorAll('[data-preview-ver]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const vd = await api('project-version', { query: `&id=${btn.dataset.previewVer}` });
          const c = vd.version.content || {};
          await uiAlert(
            `Versi: v${vd.version.version_num}\nLabel: ${vd.version.label || 'Auto-snapshot'}\nPerangkat: ${(c.nodes || []).length}\nKoneksi: ${(c.links || []).length}\nZona: ${(c.zones || []).length}`,
            { title: 'Ringkasan Snapshot' }
          );
        } catch (err) {
          toast(err.message);
        }
      };
    });
    list.querySelectorAll('[data-restore-ver]').forEach((btn) => {
      btn.onclick = async () => {
        const verNum = btn.dataset.verNum;
        if (!(await uiConfirm(`Pulihkan topologi ke v${verNum}? Keadaan saat ini akan di-backup otomatis sebelum dipulihkan.`, { title: 'Pulihkan Versi' }))) return;
        try {
          const rd = await api('project-restore', {
            method: 'POST',
            body: { project_id: currentProjectId, version_id: Number(btn.dataset.restoreVer) },
          });
          loadProjectIntoEditor(rd);
          modal.classList.remove('open');
          toast(`Berhasil dipulihkan dari v${verNum}`);
        } catch (err) {
          toast(err.message);
        }
      };
    });
  } catch (e) {
    list.innerHTML = `<div class="prop-empty">${esc(e.message)}</div>`;
  }
}

async function openAuditsModal() {
  const modal = $id('auditsModal');
  modal.classList.add('open');
  await loadAuditsPage(1);
}

async function loadAuditsPage(page) {
  auditPage = Math.max(1, page);
  const tbody = $id('auditTableBody');
  const meta = $id('auditPageMeta');
  const actionF = ($id('auditActionFilter')?.value || '').trim();
  const entityF = ($id('auditEntityFilter')?.value || '').trim();
  let query = `&page=${auditPage}&limit=25`;
  if (actionF) query += `&filter_action=${encodeURIComponent(actionF)}`;
  if (entityF) query += `&entity_type=${encodeURIComponent(entityF)}`;

  tbody.innerHTML = '<tr><td colspan="5">Memuat log audit…</td></tr>';
  try {
    const d = await api('audits', { query });
    const rows = d.audits || [];
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="5">Tidak ada data audit log.</td></tr>';
    } else {
      tbody.innerHTML = rows.map((a) => `
        <tr>
          <td>${esc(new Date(a.created_at).toLocaleString('id-ID'))}</td>
          <td>${esc(a.display_name || '—')}</td>
          <td><span class="role-chip">${esc(a.action)}</span></td>
          <td>${esc(a.entity_type)}${a.entity_id ? ` #${a.entity_id}` : ''}</td>
          <td><code>${esc(a.ip_address || '')}</code><br><small class="muted-detail">${esc(a.details_json || '')}</small></td>
        </tr>
      `).join('');
    }
    const totalPages = Math.max(1, Math.ceil((d.total || 0) / (d.limit || 25)));
    meta.textContent = `Halaman ${auditPage} / ${totalPages} (${d.total || 0} log)`;
    $id('auditPrevBtn').disabled = auditPage <= 1;
    $id('auditNextBtn').disabled = auditPage >= totalPages;
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="5">${esc(e.message)}</td></tr>`;
  }
}

async function refreshUsers() {
  const data = await api('users');
  const box = $id('userList');
  box.innerHTML = '';
  for (const u of data.users) {
    const row = document.createElement('div');
    row.className = 'manager-row';
    const info = document.createElement('div');
    info.className = 'manager-info';
    info.innerHTML = `<strong>${esc(u.display_name)}</strong><small>@${esc(u.username)} · ${u.is_active ? 'Aktif' : 'Nonaktif'}</small>`;
    const chip = document.createElement('span');
    chip.className = 'role-chip';
    chip.textContent = roleName(u.role);
    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const role = document.createElement('select');
    role.setAttribute('aria-label', 'Role');
    for (const [v, l] of [['admin', 'Admin'], ['editor', 'Editor'], ['viewer', 'Viewer']]) {
      const op = document.createElement('option');
      op.value = v;
      op.textContent = l;
      op.selected = v === u.role;
      role.append(op);
    }
    role.onchange = async () => {
      try {
        await api('user-update', { method: 'POST', body: { id: Number(u.id), role: role.value, is_active: Number(u.is_active) } });
        toast('Role pengguna diperbarui');
        await refreshUsers();
      } catch (e) {
        toast(e.message);
        await refreshUsers();
      }
    };
    actions.append(role);

    const active = document.createElement('button');
    active.textContent = u.is_active ? 'Nonaktifkan' : 'Aktifkan';
    active.onclick = async () => {
      try {
        await api('user-update', { method: 'POST', body: { id: Number(u.id), role: u.role, is_active: u.is_active ? 0 : 1 } });
        await refreshUsers();
        toast('Status pengguna diperbarui');
      } catch (e) {
        toast(e.message);
      }
    };
    actions.append(active);

    const reset = document.createElement('button');
    reset.textContent = 'Reset sandi';
    reset.onclick = async () => {
      const pw = await uiPrompt(`Password baru untuk ${u.username} (minimal 12 karakter):`, '', {
        title: 'Reset kata sandi',
        inputType: 'password',
        placeholder: 'Minimal 12 karakter',
      });
      if (!pw) return;
      try {
        await api('user-password', { method: 'POST', body: { id: Number(u.id), password: pw } });
        toast('Password diperbarui');
      } catch (e) {
        toast(e.message);
      }
    };
    actions.append(reset);
    row.append(info, chip, actions);
    box.append(row);
  }
}

function initTemplatesModal() {
  const grid = $id('templateGrid');
  if (!grid) return;
  grid.innerHTML = TEMPLATES.map((tpl) => `
    <button type="button" class="template-card" data-tpl-id="${esc(tpl.id)}">
      <strong>${esc(tpl.name)}</strong>
      <small>${esc(tpl.description)}</small>
      <small class="template-meta">${tpl.content.nodes.length} perangkat · ${tpl.content.links.length} koneksi</small>
    </button>
  `).join('');
  grid.querySelectorAll('[data-tpl-id]').forEach((btn) => {
    btn.onclick = async () => {
      const tpl = TEMPLATES.find((t) => t.id === btn.dataset.tplId);
      if (!tpl) return;
      const name = await uiPrompt('Nama proyek baru dari template:', tpl.name, { title: 'Buat dari Template' });
      if (!name || !name.trim()) return;
      const cloned = JSON.parse(JSON.stringify(tpl.content));
      await createProject(name.trim(), cloned);
    };
  });
}

function initPanelsAndTheme() {
  const workspaceEl = document.querySelector('.workspace');
  const setPanelVisibility = (which, visible, persist = true) => {
    const cls = which === 'left' ? 'hide-left' : 'hide-right';
    workspaceEl.classList.toggle(cls, !visible);
    const btn = $id(which === 'left' ? 'toggleDevices' : 'toggleProperties');
    if (btn) {
      btn.classList.toggle('active', !visible);
      btn.setAttribute('aria-pressed', String(!visible));
    }
    const cbtn = $id(which === 'left' ? 'canvasToggleDevices' : 'canvasToggleProperties');
    if (cbtn) cbtn.classList.toggle('active', !visible);
    if (persist) try { localStorage.setItem('netcanvas-panel-' + which, visible ? 'show' : 'hide'); } catch {}
    setTimeout(applyViewportTransform, 190);
  };

  try {
    setPanelVisibility('left', localStorage.getItem('netcanvas-panel-left') !== 'hide', false);
    setPanelVisibility('right', localStorage.getItem('netcanvas-panel-right') !== 'hide', false);
  } catch {}

  $id('toggleDevices')?.addEventListener('click', () => {
    if (window.innerWidth <= 700) { workspaceEl.classList.toggle('show-devices-drawer'); return; }
    setPanelVisibility('left', workspaceEl.classList.contains('hide-left'));
  });
  $id('canvasToggleDevices')?.addEventListener('click', () => {
    if (window.innerWidth <= 700) { workspaceEl.classList.toggle('show-devices-drawer'); return; }
    setPanelVisibility('left', workspaceEl.classList.contains('hide-left'));
  });
  $id('toggleProperties')?.addEventListener('click', () => {
    if (window.innerWidth <= 1050) { workspaceEl.classList.toggle('show-props-drawer'); return; }
    setPanelVisibility('right', workspaceEl.classList.contains('hide-right'));
  });
  $id('canvasToggleProperties')?.addEventListener('click', () => {
    if (window.innerWidth <= 1050) { workspaceEl.classList.toggle('show-props-drawer'); return; }
    setPanelVisibility('right', workspaceEl.classList.contains('hide-right'));
  });

  // Position left toggle cleanly below floating tools
  const placeDeviceToggle = () => {
    const wrap = $id('canvasWrap');
    const tools = wrap?.querySelector('.floating-tools');
    const toggle = $id('canvasToggleDevices');
    if (!wrap || !tools || !toggle) return;
    const wr = wrap.getBoundingClientRect();
    const tr = tools.getBoundingClientRect();
    toggle.style.setProperty('--device-toggle-top', Math.max(0, Math.round(tr.bottom - wr.top + 8)) + 'px');
  };
  placeDeviceToggle();
  window.addEventListener('resize', placeDeviceToggle, { passive: true });

  // Theme toggle
  const applyTheme = (theme) => {
    document.body.dataset.theme = theme;
    try { localStorage.setItem('netcanvas-theme', theme); } catch {}
    $id('themeToggle').innerHTML = (theme === 'dark' ? '☀️' : '🌙') + ' <span class="theme-toggle-label">' + (theme === 'dark' ? 'Light mode' : 'Dark mode') + '</span>';
  };
  try { applyTheme(localStorage.getItem('netcanvas-theme') || 'dark'); } catch { applyTheme('dark'); }
  $id('themeToggle').onclick = () => applyTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark');

  // Snap, Guides, Minimap, Layer toggles
  try {
    prefs.snapEnabled = localStorage.getItem('netcanvas-snap') !== '0';
    prefs.guidesEnabled = localStorage.getItem('netcanvas-guides') !== '0';
  } catch {}
  $id('snapToggleBtn')?.classList.toggle('active', prefs.snapEnabled);
  $id('guidesToggleBtn')?.classList.toggle('active', prefs.guidesEnabled);

  $id('snapToggleBtn').onclick = () => {
    prefs.snapEnabled = !prefs.snapEnabled;
    $id('snapToggleBtn').classList.toggle('active', prefs.snapEnabled);
    try { localStorage.setItem('netcanvas-snap', prefs.snapEnabled ? '1' : '0'); } catch {}
    toast(prefs.snapEnabled ? 'Snap ke grid aktif' : 'Snap ke grid nonaktif');
  };
  $id('guidesToggleBtn').onclick = () => {
    prefs.guidesEnabled = !prefs.guidesEnabled;
    $id('guidesToggleBtn').classList.toggle('active', prefs.guidesEnabled);
    try { localStorage.setItem('netcanvas-guides', prefs.guidesEnabled ? '1' : '0'); } catch {}
    toast(prefs.guidesEnabled ? 'Panduan alignment aktif' : 'Panduan alignment nonaktif');
  };
  $id('minimapToggleBtn').onclick = () => {
    $id('minimapWrap').classList.toggle('hidden');
    $id('minimapToggleBtn').classList.toggle('active', !$id('minimapWrap').classList.contains('hidden'));
    applyViewportTransform();
  };

  document.querySelectorAll('[data-layer]').forEach((chk) => {
    chk.checked = Boolean(layers[chk.dataset.layer]);
    chk.onchange = () => {
      layers[chk.dataset.layer] = chk.checked;
      draw();
    };
  });
}

function initKeyboardAndEditGrouping() {
  let editTimer = null;
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (el?.matches?.('input:not([type=button]):not([type=submit]):not([type=checkbox]),textarea,select')) {
      clearTimeout(editTimer);
      if (!el.closest('.modal-backdrop,#authGate')) {
        // Group form typing into one undo step
        setHistoryEditBefore(contentSnapshot());
      }
    }
  });
  document.addEventListener('focusout', (e) => {
    const el = e.target;
    if (!getHistoryEditBefore() || !el?.matches?.('input:not([type=button]):not([type=submit]):not([type=checkbox]),textarea,select')) return;
    editTimer = setTimeout(() => { flushPendingEditHistory(); }, 0);
  });

  document.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.top-menu[open],.account-menu[open]').forEach((m) => { m.open = false; });
      document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
      canvasSearchCtrl?.close();
    }

    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      canvasSearchCtrl?.open();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (canEdit()) saveServer(true);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      if (!canEdit()) return;
      if (e.shiftKey) redoLastChange();
      else undoLastChange();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) {
      e.preventDefault();
      if (canEdit()) redoLastChange();
      return;
    }
    if (typing) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      state.selectedNodes = state.nodes.map((n) => n.id);
      state.selectedZones = layers.zones ? state.zones.map((z) => z.id) : [];
      state.selectedLinks = state.links.map((_, i) => i);
      state.selectedStrokes = layers.annotations ? (state.strokes || []).map((_, i) => i) : [];
      const total = state.selectedNodes.length + state.selectedZones.length + state.selectedLinks.length + state.selectedStrokes.length;
      state.selected = total === 1 && state.selectedNodes.length === 1 ? state.selectedNodes[0] : null;
      state.selectedZone = total === 1 && state.selectedZones.length === 1 ? state.selectedZones[0] : null;
      state.selectedLink = total === 1 && state.selectedLinks.length === 1 ? state.selectedLinks[0] : null;
      state.selectedStroke = total === 1 && state.selectedStrokes.length === 1 ? state.selectedStrokes[0] : null;
      draw();
      if (total) toast(`${total} objek dipilih`);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelection(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); if (pasteSelection(canEdit())) draw(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); if (canEdit() && copySelection() && pasteSelection(true)) draw(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === '0') { e.preventDefault(); fit(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=')) { e.preventDefault(); setZoom(state.zoom + 0.1); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === '-') { e.preventDefault(); setZoom(state.zoom - 0.1); return; }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (!canEdit()) return;
      const totalMulti = state.selectedNodes.length + state.selectedZones.length + (state.selectedStrokes || []).length + (state.selectedLinks || []).length;
      if (totalMulti > 1) {
        if (!(await uiConfirm(`Hapus ${totalMulti} objek terpilih?`, { title: 'Hapus objek terpilih' }))) return;
        const ns = [...state.selectedNodes];
        const zs = [...state.selectedZones];
        const ss = [...(state.selectedStrokes || [])];
        const ls = [...(state.selectedLinks || [])];
        state.nodes = state.nodes.filter((n) => !ns.includes(n.id));
        state.links = state.links.filter((l, i) => !ls.includes(i) && !ns.includes(l.from) && !ns.includes(l.to));
        state.zones = state.zones.filter((z) => !zs.includes(z.id));
        state.strokes = (state.strokes || []).filter((_, i) => !ss.includes(i));
        clearSelection();
        markDirty(); draw();
        toast('Objek terpilih dihapus · Ctrl+Z untuk undo');
        return;
      }
      if (state.selectedStroke !== null && state.strokes?.[state.selectedStroke]) {
        state.strokes.splice(state.selectedStroke, 1);
        clearSelection(); markDirty(); draw();
        toast('Coretan dihapus');
      } else if (state.selectedLink !== null && state.links[state.selectedLink]) {
        await deleteSelectedLink();
      } else if (state.selectedZone) {
        await deleteZone(state.selectedZone);
      } else if (state.selected) {
        deleteNode(state.selected);
      }
      return;
    }

    if (e.key.toLowerCase() === 'v') setTool('select');
    else if (e.key.toLowerCase() === 'c') setTool('connect');
    else if (e.key.toLowerCase() === 'd') setTool('freehand');
    else if (e.key.toLowerCase() === 'e') setTool('eraser');
    else if (e.key === 'Escape') setTool('select');
  });

  window.addEventListener('beforeunload', (e) => {
    if (state.dirty && canEdit()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

function wireToolbarAndModals() {
  $id('appVersionPill').textContent = `v${NETCANVAS_VERSION}`;
  $id('fitBtn').onclick = fit;
  $id('zoomFit').onclick = fit;
  $id('zoomIn').onclick = () => setZoom(state.zoom + 0.1);
  $id('zoomOut').onclick = () => setZoom(state.zoom - 0.1);

  $id('toolSelect').onclick = () => setTool('select');
  $id('toolConnect').onclick = () => setTool('connect');
  $id('toolFreehand').onclick = () => setTool(state.tool === 'freehand' ? 'select' : 'freehand');
  $id('toolEraser').onclick = () => setTool(state.tool === 'eraser' ? 'select' : 'eraser');
  $id('connectModeBtn').onclick = () => setTool(state.connectMode ? 'select' : 'connect');
  $id('searchCanvasBtn').onclick = () => canvasSearchCtrl?.open();
  $id('linterBadgeBtn').onclick = openLinterModal;

  $id('autoLayoutBtn').onclick = () => {
    if (!canEdit()) return;
    autoLayoutTopology(state, 'TD', prefs.snapEnabled);
    markDirty();
    draw();
    fit();
    toast('Tata letak hierarki jaringan dirapikan');
  };

  $id('addZoneBtn').onclick = async () => {
    if (!canEdit()) return;
    const title = await uiPrompt('Masukkan nama untuk area/zona jaringan:', 'Area Jaringan Baru', { title: 'Tambah area' });
    if (!title || !title.trim()) return;
    const z = normalizeZone({
      id: nextZoneId(),
      title: title.trim(),
      x: 100 + state.zones.length * 60,
      y: 100 + state.zones.length * 40,
      w: 360,
      h: 260,
    });
    state.zones.push(z);
    clearSelection();
    state.selectedZone = z.id;
    state.selectedZones = [z.id];
    markDirty(); draw();
  };

  $id('addConnectionBtn').onclick = async () => {
    if (!canEdit()) return;
    if (state.nodes.length < 2) { toast('Tambahkan minimal dua perangkat'); return; }
    const listStr = state.nodes.map((n) => `${n.id}: ${n.title}`).join('\n');
    const from = await uiPrompt('ID atau nama perangkat sumber:\n' + listStr, state.selected || state.nodes[0].id, { title: 'Tambah Koneksi' });
    const a = state.nodes.find((n) => n.id === from || n.title === from);
    if (!a) return;
    const to = await uiPrompt('ID atau nama perangkat tujuan:\n' + listStr, '', { title: 'Tambah Koneksi' });
    const b = state.nodes.find((n) => n.id === to || n.title === to);
    if (!b || a.id === b.id) return;
    const label = await uiPrompt('Label port / koneksi (opsional):', '', { title: 'Label Koneksi' });
    if (label === null) return;
    state.links.push(normalizeLink({ id: nextLinkId(), from: a.id, to: b.id, label: label.trim(), media: 'copper' }));
    markDirty(); draw();
  };

  $id('projectName').oninput = (e) => {
    state.projectName = e.target.value;
    markDirty();
  };
  $id('saveBtn').onclick = () => saveServer(true);

  // Project Metadata Modal / Edit inside Projects Modal
  $id('projectMetaBtn').onclick = () => {
    $id('metaProjectName').value = state.projectName || '';
    $id('metaProjectFolder').value = state.projectFolder || '';
    $id('metaProjectTags').value = state.projectTags || '';
    $id('metaProjectDesc').value = state.projectDescription || '';
    $id('projectMetaModal').classList.add('open');
  };
  $id('projectMetaForm').onsubmit = async (e) => {
    e.preventDefault();
    state.projectName = $id('metaProjectName').value.trim() || 'Untitled network';
    state.projectFolder = $id('metaProjectFolder').value.trim();
    state.projectTags = $id('metaProjectTags').value.trim();
    state.projectDescription = $id('metaProjectDesc').value.trim();
    $id('projectName').value = state.projectName;
    $id('projectMetaModal').classList.remove('open');
    if (canEdit()) await saveServer(true);
  };

  // Snapshot & History
  $id('createSnapshotBtn').onclick = async () => {
    if (!canEdit()) return;
    const lbl = await uiPrompt('Label snapshot versi (mis. "v1.0 Sebelum Migrasi Core"):', '', {
      title: 'Buat Snapshot Versi',
      placeholder: 'Opsional',
    });
    if (lbl === null) return;
    await saveServer(true, false, { createSnapshot: true, snapshotLabel: lbl.trim() || 'Manual snapshot' });
  };
  $id('versionsBtn').onclick = openVersionsModal;

  // Projects Modal
  $id('projectsBtn').onclick = async () => {
    try {
      await refreshProjects();
      $id('projectsModal').classList.add('open');
    } catch (e) { toast(e.message); }
  };
  $id('projectSearchInput').oninput = () => refreshProjects();
  $id('projectFolderFilter').onchange = () => refreshProjects();
  $id('createProjectBtn').onclick = async () => {
    const name = await uiPrompt('Masukkan nama untuk proyek baru:', 'Topologi Jaringan Baru', { title: 'Buat proyek' });
    if (name && name.trim()) createProject(name.trim());
  };
  $id('newBtn').onclick = async () => {
    if (!canEdit()) return;
    if (state.dirty && !(await uiConfirm('Perubahan belum disimpan. Buat proyek baru?', { title: 'Buat proyek baru' }))) return;
    createProject('Topologi baru');
  };
  $id('templatesBtn').onclick = () => $id('templatesModal').classList.add('open');

  // Import & Export
  $id('importBtn').onclick = () => { $id('importModal').classList.add('open'); $id('mermaidInput').value = ''; };
  $id('loadSampleBtn').onclick = () => { $id('mermaidInput').value = SAMPLE_MERMAID; };
  $id('runImportBtn').onclick = () => {
    const src = $id('mermaidInput').value.trim();
    if (!src) { toast('Tempel kode Mermaid atau JSON terlebih dahulu'); return; }
    if (src.startsWith('{')) {
      try {
        const d = JSON.parse(src);
        if (!Array.isArray(d.nodes) || !Array.isArray(d.links)) throw new Error('Invalid');
        const before = contentSnapshot();
        loadNormalizedContent(d, d.projectName || state.projectName, true);
        $id('projectName').value = state.projectName;
        commitSnapshotBeforeChange(before);
        draw(); fit();
        $id('importModal').classList.remove('open');
        toast('Proyek JSON berhasil diimpor');
        return;
      } catch {
        toast('Format JSON proyek tidak valid');
        return;
      }
    }
    const parsed = parseMermaid(src);
    if (!parsed.nodes.length) { toast('Node tidak ditemukan. Periksa sintaks Mermaid.'); return; }
    const before = contentSnapshot();
    loadNormalizedContent({ ...parsed, projectName: state.projectName }, state.projectName, true);
    commitSnapshotBeforeChange(before);
    draw(); fit();
    $id('importModal').classList.remove('open');
    toast(`${state.nodes.length} perangkat dan ${state.links.length} koneksi diimpor`);
  };

  $id('exportBtn').onclick = () => {
    $id('exportText').value = JSON.stringify(serialize(), null, 2);
    $id('exportModal').classList.add('open');
  };
  $id('downloadJsonBtn').onclick = () => downloadFile('netcanvas-project.json', JSON.stringify(serialize(), null, 2));
  $id('downloadMermaidBtn').onclick = () => downloadFile('network-topology.mmd', toMermaid(serialize()), 'text/plain');
  $id('downloadSvgBtn').onclick = () => {
    const svg = buildCleanSvg(serialize(), { theme: document.body.dataset.theme || 'dark', includeLegend: true, nodeSizeFn: (n) => nodeSizeOf(n) });
    downloadFile('network-topology.svg', svg, 'image/svg+xml');
  };
  $id('downloadPngBtn').onclick = async () => {
    try {
      const svg = buildCleanSvg(serialize(), { theme: document.body.dataset.theme || 'dark', includeLegend: true, nodeSizeFn: (n) => nodeSizeOf(n) });
      const blob = await svgToPngBlob(svg, 2);
      downloadFile('network-topology@2x.png', blob, 'image/png');
    } catch (e) { toast(e.message); }
  };
  $id('downloadBomCsvBtn').onclick = () => downloadFile('device-inventory.csv', buildInventoryCsv(serialize()), 'text/csv;charset=utf-8');
  $id('downloadCableCsvBtn').onclick = () => downloadFile('cable-schedule.csv', buildCableScheduleCsv(serialize()), 'text/csv;charset=utf-8');
  $id('downloadDrawioBtn').onclick = () => downloadFile('network-topology.drawio', buildDrawioXml(serialize()), 'application/xml');
  $id('printReportBtn').onclick = () => {
    const svg = buildCleanSvg(serialize(), { theme: 'light', includeLegend: true, nodeSizeFn: (n) => nodeSizeOf(n) });
    const html = buildPrintReportHtml(serialize(), svg);
    const w = window.open('', '_blank', 'width=1050,height=780');
    if (w) { w.document.write(html); w.document.close(); }
    else toast('Popup diblokir browser — izinkan popup untuk mencetak PDF');
  };
  $id('copyExportBtn').onclick = async () => {
    try { await navigator.clipboard.writeText($id('exportText').value); toast('JSON disalin'); }
    catch { toast('Salin teks tidak tersedia'); }
  };

  // Users, Audits, Self Change Password
  $id('usersBtn').onclick = async () => {
    try { await refreshUsers(); $id('usersModal').classList.add('open'); }
    catch (e) { toast(e.message); }
  };
  $id('createUserForm').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = $id('userFormError');
    errEl.style.display = 'none';
    try {
      await api('user-create', {
        method: 'POST',
        body: {
          username: $id('newUsername').value.trim(),
          display_name: $id('newDisplayName').value.trim(),
          password: $id('newUserPassword').value,
          role: $id('newUserRole').value,
        },
      });
      $id('createUserForm').reset();
      await refreshUsers();
      toast('Pengguna berhasil dibuat');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  };

  $id('auditsMenuBtn').onclick = openAuditsModal;
  $id('auditActionFilter').onchange = () => loadAuditsPage(1);
  $id('auditEntityFilter').onchange = () => loadAuditsPage(1);
  $id('auditPrevBtn').onclick = () => loadAuditsPage(auditPage - 1);
  $id('auditNextBtn').onclick = () => loadAuditsPage(auditPage + 1);
  $id('auditPruneBtn').onclick = async () => {
    if (!(await uiConfirm('Hapus log audit yang lebih tua dari 180 hari?', { title: 'Bersihkan Log Audit', tone: 'danger', confirmText: 'Bersihkan' }))) return;
    try {
      const d = await api('audits-prune', { method: 'POST', body: { days: 180 } });
      toast(`${d.deleted} log audit lama dibersihkan`);
      loadAuditsPage(1);
    } catch (e) { toast(e.message); }
  };

  $id('changePassMenuBtn').onclick = () => {
    $id('changePassForm').reset();
    $id('changePassError').style.display = 'none';
    $id('changePassModal').classList.add('open');
  };
  $id('changePassForm').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = $id('changePassError');
    errEl.style.display = 'none';
    const cur = $id('curPassInput').value;
    const next = $id('newPassInput').value;
    const conf = $id('confPassInput').value;
    if (next !== conf) {
      errEl.textContent = 'Konfirmasi password baru tidak cocok.';
      errEl.style.display = 'block';
      return;
    }
    try {
      const d = await api('change-password', { method: 'POST', body: { current_password: cur, new_password: next } });
      if (d.csrf) setCsrf(d.csrf);
      $id('changePassModal').classList.remove('open');
      toast('Password Anda berhasil diperbarui');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  };

  // Close buttons & click outside
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => $id(b.dataset.close)?.classList.remove('open'));
  });
  document.querySelectorAll('.modal-backdrop').forEach((m) => {
    m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('open'); });
  });
  document.addEventListener('click', (e) => {
    document.querySelectorAll('.top-menu[open],.account-menu[open]').forEach((menu) => {
      if (!menu.contains(e.target)) menu.open = false;
    });
  });

  // Auth form & logout
  $id('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $id('loginSubmit');
    btn.disabled = true;
    btn.textContent = 'Memeriksa…';
    try {
      const d = await api('login', {
        method: 'POST',
        body: { username: $id('loginUsername').value.trim(), password: $id('loginPassword').value },
      });
      currentUser = d.user;
      setCsrf(d.csrf);
      hideLogin();
      applyUser();
      await bootProjects();
    } catch (err) {
      $id('loginError').textContent = err.message;
      $id('loginError').style.display = 'block';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Masuk ke NetCanvas';
    }
  };

  $id('logoutBtn').onclick = async () => {
    if (state.dirty && canEdit() && !(await uiConfirm('Ada perubahan belum disimpan. Keluar sekarang?', { title: 'Keluar dari NetCanvas' }))) return;
    try { await api('logout', { method: 'POST' }); } catch {}
    clearInterval(presenceTimer);
    currentUser = null;
    setCsrf('');
    currentProjectId = 0;
    $id('presenceBar').innerHTML = '';
    showLogin();
  };
}

async function bootProjects() {
  await refreshProjects();
  if (projectListCache.length) {
    await openProject(Number(projectListCache[0].id), true);
  } else if (canEdit()) {
    await createProject($id('projectName').value || 'Topologi kantor', serialize());
  }
  applyUser();
  clearInterval(presenceTimer);
  presenceTimer = setInterval(sendPresenceHeartbeat, 25000);
}

async function boot() {
  initDialogs();
  renderDevicePalette();
  initTemplatesModal();
  initPanelsAndTheme();

  registerStateHooks({
    onDirty: () => {
      if (!isRestoringHistory()) {
        setSaveStatus('Ada perubahan', 'dirty');
        scheduleAutoSave();
      }
      refreshLinterBadge();
    },
    onRestored: (label) => {
      $id('projectName').value = state.projectName;
      setSaveStatus('Ada perubahan', 'dirty');
      draw();
      refreshLinterBadge();
      toast(label);
      scheduleAutoSave();
    },
    onToast: toast,
  });

  setRendererDeps({
    canEdit,
    onSelectionChange: () => {
      renderProperties();
      renderConnections();
      refreshLinterBadge();
    },
  });
  setPanelsDeps({ canEdit });

  initPaletteInteractions();
  initCanvasInteractions();
  initContextMenu({
    onUndo: () => canEdit() && undoLastChange(),
    onRedo: () => canEdit() && redoLastChange(),
    onCopy: copySelection,
    onPaste: () => { if (pasteSelection(canEdit())) draw(); },
    onDuplicate: () => { if (canEdit() && copySelection() && pasteSelection(true)) draw(); },
    onDelete: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })),
  });
  canvasSearchCtrl = initCanvasSearch();
  initKeyboardAndEditGrouping();
  wireToolbarAndModals();

  try {
    const d = await api('me');
    if (d.user) {
      currentUser = d.user;
      setCsrf(d.csrf || '');
      hideLogin();
      applyUser();
      await bootProjects();
    } else {
      showLogin();
    }
  } catch (e) {
    showLogin(e.message + ' Pastikan database telah disiapkan oleh administrator.');
  }
}

boot();
