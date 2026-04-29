/* ─────────────────────────────────────────────────────────────
   Oracle Environment Manager – Frontend
   ───────────────────────────────────────────────────────────── */
'use strict';

// ── State ──────────────────────────────────────────────────────
let allEnvironments = [];
let allCommands     = [];
let allServers      = [];
let activeEnvId     = null;   // env currently open in command modal

// ── Init ───────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  lucide.createIcons();
  setupNav();
  setupModals();
  setupAddEnvBtn();
  setupEnvForm();
  setupAddServerBtn();
  setupServerForm();
  loadEnvironments();
  loadCommands();
  loadServers();
  loadLog(); // preload for quick tab switch

  document.getElementById('btn-refresh').addEventListener('click', loadEnvironments);
  document.getElementById('btn-refresh-log').addEventListener('click', loadLog);
  document.getElementById('btn-refresh-servers').addEventListener('click', loadServers);
  document.getElementById('search-input').addEventListener('input', renderEnvironments);
  document.getElementById('filter-type').addEventListener('change', renderEnvironments);
});

// ── Navigation ─────────────────────────────────────────────────
function setupNav() {
  document.querySelectorAll('.nav-btn[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      showView(btn.dataset.view);
      if (btn.dataset.view === 'log') loadLog();
    });
  });
}
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${name}`).classList.add('active');
}

// ── Modals ─────────────────────────────────────────────────────
function setupModals() {
  // Close buttons inside modals
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  // Click backdrop to close
  document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
    backdrop.addEventListener('click', e => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });
}
function openModal(id)  { document.getElementById(id).classList.remove('hidden'); lucide.createIcons(); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

// ── Load data from API ─────────────────────────────────────────
async function loadEnvironments() {
  const grid = document.getElementById('env-grid');
  grid.innerHTML = `<div class="loading-state">
    <i data-lucide="loader-circle" class="spin"></i><span>Loading environments…</span>
  </div>`;
  lucide.createIcons();

  try {
    const res = await fetch('/api/environments');
    allEnvironments = await res.json();
    renderEnvironments();
  } catch (err) {
    grid.innerHTML = errorState('Failed to load environments', err.message);
    lucide.createIcons();
  }
}

async function loadCommands() {
  try {
    const res = await fetch('/api/commands');
    allCommands = await res.json();
  } catch (_) { /* non-fatal */ }
}

async function loadLog() {
  const tbody = document.getElementById('log-body');
  tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Loading…</td></tr>`;
  try {
    const res  = await fetch('/api/command-log?limit=100');
    const logs = await res.json();
    if (!logs.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No activity yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = logs.map(l => `
      <tr>
        <td class="log-mono">${l.run_at}</td>
        <td>${esc(l.customer_name)}</td>
        <td>${esc(l.env_name)}</td>
        <td>${esc(l.cmd_name || l.ad_hoc_sql || '—')}</td>
        <td><span class="log-${l.status}">${l.status}</span></td>
        <td class="log-mono">${l.duration_ms != null ? l.duration_ms + ' ms' : '—'}</td>
      </tr>`).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">Error loading log.</td></tr>`;
  }
}

// ── Render environment grid ────────────────────────────────────
function renderEnvironments() {
  const grid   = document.getElementById('env-grid');
  const search = document.getElementById('search-input').value.toLowerCase();
  const type   = document.getElementById('filter-type').value;

  let filtered = allEnvironments.filter(e => {
    const matchSearch = !search ||
      e.customer_name.toLowerCase().includes(search) ||
      e.env_name.toLowerCase().includes(search) ||
      e.db_host.toLowerCase().includes(search) ||
      (e.tags || '').toLowerCase().includes(search);
    const matchType = !type || e.env_type === type;
    return matchSearch && matchType;
  });

  // Update summary bar
  updateSummary(filtered);

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state">
      <i data-lucide="inbox"></i>
      <h3>No environments found</h3>
      <p>Try adjusting your search or add a new environment.</p>
    </div>`;
    lucide.createIcons();
    return;
  }

  // Group by customer
  const groups = {};
  for (const env of filtered) {
    if (!groups[env.customer_name]) groups[env.customer_name] = [];
    groups[env.customer_name].push(env);
  }

  grid.innerHTML = Object.keys(groups).sort().map(customer => {
    const envs = groups[customer];
    const initial = customer.slice(0,2).toUpperCase();
    return `
      <div class="customer-group">
        <div class="customer-header">
          <div class="customer-avatar">${esc(initial)}</div>
          <span class="customer-name">${esc(customer)}</span>
          <span class="customer-count">${envs.length} environment${envs.length !== 1 ? 's' : ''}</span>
        </div>
        <div class="env-cards">
          ${envs.map(renderEnvCard).join('')}
        </div>
      </div>`;
  }).join('');

  lucide.createIcons();
  attachCardEvents();
}

function renderEnvCard(env) {
  const tags = (env.tags || '').split(',').map(t => t.trim()).filter(Boolean);
  return `
    <div class="env-card" data-type="${esc(env.env_type)}" data-env-id="${env.env_id}">
      <div class="card-head">
        <div class="card-env-name">${esc(env.env_name)}</div>
        <div class="card-actions">
          <button class="card-icon-btn btn-ping" title="Ping" data-env-id="${env.env_id}">
            <i data-lucide="wifi"></i>
          </button>
          <button class="card-icon-btn btn-edit" title="Edit" data-env-id="${env.env_id}">
            <i data-lucide="pencil"></i>
          </button>
          <button class="card-icon-btn delete btn-delete" title="Delete" data-env-id="${env.env_id}">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
      </div>

      <div class="card-meta">
        <div class="card-meta-row">
          <i data-lucide="server"></i>
          <strong>${esc(env.db_host)}</strong><span style="color:var(--text-dim)">:${env.db_port}</span>
        </div>
        <div class="card-meta-row">
          <i data-lucide="plug"></i>
          <span>${esc(env.service_name)}</span>
        </div>
        ${env.description ? `
        <div class="card-meta-row">
          <i data-lucide="info"></i>
          <span>${esc(env.description)}</span>
        </div>` : ''}
      </div>

      <div class="card-badges">
        <span class="badge badge-${esc(env.env_type)}">${esc(env.env_type)}</span>
        <span class="badge badge-unknown status-badge" id="status-${env.env_id}">
          <span class="status-dot"></span> unknown
        </span>
        ${tags.map(t => `<span class="badge badge-tag">${esc(t)}</span>`).join('')}
      </div>

      <div class="card-footer">
        <button class="btn-run-cmd" data-env-id="${env.env_id}">
          <i data-lucide="terminal"></i> Run Command
        </button>
      </div>
    </div>`;
}

function attachCardEvents() {
  document.querySelectorAll('.btn-run-cmd').forEach(btn => {
    btn.addEventListener('click', () => openCommandModal(parseInt(btn.dataset.envId)));
  });
  document.querySelectorAll('.btn-ping').forEach(btn => {
    btn.addEventListener('click', () => pingEnv(parseInt(btn.dataset.envId)));
  });
  document.querySelectorAll('.btn-edit').forEach(btn => {
    btn.addEventListener('click', () => openEditModal(parseInt(btn.dataset.envId)));
  });
  document.querySelectorAll('.btn-delete').forEach(btn => {
    btn.addEventListener('click', () => deleteEnv(parseInt(btn.dataset.envId)));
  });
}

function updateSummary(envs) {
  const bar = document.getElementById('summary-bar');
  if (!envs.length) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');

  const types = {};
  envs.forEach(e => { types[e.env_type] = (types[e.env_type] || 0) + 1; });
  document.getElementById('summary-total').innerHTML =
    `<strong>${envs.length}</strong> environment${envs.length !== 1 ? 's' : ''}`;
  document.getElementById('summary-types').textContent =
    Object.entries(types).map(([k,v]) => `${v} ${k}`).join(' · ');
}

// ── Ping ───────────────────────────────────────────────────────
async function pingEnv(envId) {
  const badge = document.getElementById(`status-${envId}`);
  if (badge) {
    badge.className = 'badge badge-checking status-badge';
    badge.innerHTML = `<span class="status-dot"></span> checking…`;
  }
  try {
    const res  = await fetch(`/api/environments/${envId}/ping`, { method: 'POST' });
    const data = await res.json();
    if (badge) {
      const cls = data.status === 'online' ? 'online' : 'offline';
      badge.className = `badge badge-${cls} status-badge`;
      badge.innerHTML = `<span class="status-dot"></span> ${data.status}${data.duration_ms ? ' · '+data.duration_ms+'ms' : ''}`;
    }
  } catch (_) {
    if (badge) {
      badge.className = 'badge badge-offline status-badge';
      badge.innerHTML = `<span class="status-dot"></span> offline`;
    }
  }
}

// ── Command modal ──────────────────────────────────────────────
function openCommandModal(envId) {
  activeEnvId = envId;
  const env = allEnvironments.find(e => e.env_id === envId);
  if (!env) return;

  document.getElementById('cmd-modal-title').textContent = `${env.customer_name} – ${env.env_name}`;
  document.getElementById('cmd-modal-subtitle').textContent =
    `${env.db_host}:${env.db_port} / ${env.service_name}`;

  // Render command buttons
  const container = document.getElementById('cmd-buttons');
  if (!allCommands.length) {
    container.innerHTML = `<span style="color:var(--text-muted);font-size:.8rem">No commands loaded.</span>`;
  } else {
    container.innerHTML = allCommands.map(cmd => `
      <button class="btn btn-${esc(cmd.btn_style)} cmd-btn-item" data-cmd-id="${cmd.cmd_id}" title="${esc(cmd.description||'')}">
        <i data-lucide="${esc(cmd.icon||'terminal')}"></i>
        ${esc(cmd.cmd_name)}
      </button>`).join('');
    container.querySelectorAll('[data-cmd-id]').forEach(btn => {
      btn.addEventListener('click', () => runCommand(parseInt(btn.dataset.cmdId)));
    });
  }

  // Reset result & SQL editor
  document.getElementById('result-panel').classList.add('hidden');
  document.getElementById('adhoc-sql').value = '';

  // Setup ad-hoc run
  document.getElementById('btn-run-adhoc').onclick = () => {
    const sql = document.getElementById('adhoc-sql').value.trim();
    if (!sql) { toast('Enter a SQL query first', 'error'); return; }
    runAdHocSql(sql);
  };
  document.getElementById('btn-close-result').onclick = () =>
    document.getElementById('result-panel').classList.add('hidden');

  openModal('modal-command');
}

async function runCommand(cmdId) {
  if (!activeEnvId) return;
  const btn = document.querySelector(`[data-cmd-id="${cmdId}"]`);
  setLoading(btn, true);
  try {
    const res  = await fetch(`/api/environments/${activeEnvId}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd_id: cmdId }),
    });
    const data = await res.json();
    showResult(data);
  } catch (err) {
    showResult({ error: err.message });
  } finally {
    setLoading(btn, false);
  }
}

async function runAdHocSql(sql) {
  if (!activeEnvId) return;
  const btn = document.getElementById('btn-run-adhoc');
  setLoading(btn, true);
  try {
    const res  = await fetch(`/api/environments/${activeEnvId}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql }),
    });
    const data = await res.json();
    showResult(data);
  } catch (err) {
    showResult({ error: err.message });
  } finally {
    setLoading(btn, false);
  }
}

function showResult(data) {
  const panel = document.getElementById('result-panel');
  const body  = document.getElementById('result-body');
  const meta  = document.getElementById('result-meta');
  panel.classList.remove('hidden');

  if (data.error) {
    meta.textContent = '';
    body.innerHTML = `<div class="result-message error">${esc(data.error)}</div>`;
    toast('Command failed', 'error');
    return;
  }

  // Tabular result
  if (data.columns) {
    meta.textContent = `${data.row_count} row${data.row_count !== 1 ? 's' : ''} · ${data.duration_ms}ms`;
    if (data.rows.length === 0) {
      body.innerHTML = `<div class="result-message success">Query returned no rows.</div>`;
    } else {
      body.innerHTML = `<table class="result-table">
        <thead><tr>${data.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>${data.rows.map(row =>
          `<tr>${row.map(cell => `<td>${cell != null ? esc(String(cell)) : '<span style="color:var(--text-dim)">NULL</span>'}</td>`).join('')}</tr>`
        ).join('')}</tbody>
      </table>`;
    }
    toast(`${data.row_count} rows returned`, 'success');
    return;
  }

  // Lifecycle message
  if (data.message) {
    meta.textContent = data.duration_ms ? `${data.duration_ms}ms` : '';
    body.innerHTML = `<div class="result-message success"><strong>✓</strong> ${esc(data.message)}</div>`;
    toast('Command executed successfully', 'success');
    return;
  }

  meta.textContent = '';
  body.innerHTML = `<div class="result-message success">${esc(JSON.stringify(data, null, 2))}</div>`;
}

// ── Add / Edit Environment ──────────────────────────────────────
function setupAddEnvBtn() {
  document.getElementById('btn-add-env').addEventListener('click', () => {
    resetEnvForm(null);
    document.getElementById('env-modal-title').textContent = 'Add Environment';
    document.getElementById('f-pass-hint').classList.add('hidden');
    document.getElementById('f-pass').required = true;
    openModal('modal-env');
  });
}

function openEditModal(envId) {
  const env = allEnvironments.find(e => e.env_id === envId);
  if (!env) return;
  resetEnvForm(env);
  document.getElementById('env-modal-title').textContent = `Edit – ${env.customer_name} / ${env.env_name}`;
  document.getElementById('f-pass-hint').classList.remove('hidden');
  document.getElementById('f-pass').required = false;
  openModal('modal-env');
}

function resetEnvForm(env) {
  document.getElementById('form-env-id').value     = env?.env_id   || '';
  document.getElementById('f-customer').value      = env?.customer_name || '';
  document.getElementById('f-envname').value       = env?.env_name      || '';
  document.getElementById('f-envtype').value       = env?.env_type      || 'production';
  document.getElementById('f-db-server').value     = '';  // reset dropdown
  document.getElementById('f-host').value          = env?.db_host       || '';
  document.getElementById('f-port').value          = env?.db_port       || 1521;
  document.getElementById('f-service').value       = env?.service_name  || '';
  document.getElementById('f-pdb').value           = env?.pdb_name      || '';
  document.getElementById('f-user').value          = env?.db_username   || '';
  document.getElementById('f-pass').value          = '';
  document.getElementById('f-desc').value          = env?.description   || '';
  document.getElementById('f-tags').value          = env?.tags          || '';
  
  // Populate database server dropdown
  const dropdown = document.getElementById('f-db-server');
  dropdown.innerHTML = '<option value="">-- Manual entry --</option>';
  dropdown.innerHTML += allServers.map(s =>
    `<option value="${s.db_server_id}">${esc(s.server_name)}</option>`
  ).join('');
}

function setupEnvForm() {
  // Server selector auto-fill
  document.getElementById('f-db-server').addEventListener('change', e => {
    if (!e.target.value) return; // manual entry
    const srv = allServers.find(s => s.db_server_id === parseInt(e.target.value));
    if (srv) {
      document.getElementById('f-host').value = srv.db_host;
      document.getElementById('f-port').value = srv.db_port;
      document.getElementById('f-service').value = srv.service_name;
      document.getElementById('f-pdb').value = srv.pdb_name || '';
    }
  });

  document.getElementById('env-form').addEventListener('submit', async e => {
    e.preventDefault();
    const envId   = document.getElementById('form-env-id').value;
    const isEdit  = !!envId;
    const payload = {
      customer_name: document.getElementById('f-customer').value,
      env_name:      document.getElementById('f-envname').value,
      env_type:      document.getElementById('f-envtype').value,
      db_host:       document.getElementById('f-host').value,
      db_port:       document.getElementById('f-port').value,
      service_name:  document.getElementById('f-service').value,
      pdb_name:      document.getElementById('f-pdb').value,
      db_username:   document.getElementById('f-user').value,
      description:   document.getElementById('f-desc').value,
      tags:          document.getElementById('f-tags').value,
    };
    const pass = document.getElementById('f-pass').value;
    if (pass) payload.db_password = pass;
    if (!isEdit) payload.db_password = pass; // required on create

    const btn = document.getElementById('btn-save-env');
    setLoading(btn, true);
    try {
      const url    = isEdit ? `/api/environments/${envId}` : '/api/environments';
      const method = isEdit ? 'PUT' : 'POST';
      const res    = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.error) { toast(data.error, 'error'); return; }
      closeModal('modal-env');
      toast(isEdit ? 'Environment updated' : 'Environment added', 'success');
      await loadEnvironments();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(btn, false);
    }
  });
}

// ── Delete ────────────────────────────────────────────────────
async function deleteEnv(envId) {
  const env = allEnvironments.find(e => e.env_id === envId);
  if (!confirm(`Delete "${env?.customer_name} – ${env?.env_name}"? This cannot be undone.`)) return;
  try {
    const res  = await fetch(`/api/environments/${envId}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.error) { toast(data.error, 'error'); return; }
    toast('Environment deleted', 'info');
    await loadEnvironments();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ── Utilities ─────────────────────────────────────────────────
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setLoading(btn, isLoading) {
  if (!btn) return;
  btn.disabled = isLoading;
  if (isLoading) {
    btn._origHTML = btn.innerHTML;
    btn.innerHTML = `<i data-lucide="loader-circle" class="spin"></i> Running…`;
    lucide.createIcons();
  } else {
    btn.innerHTML = btn._origHTML || btn.innerHTML;
    lucide.createIcons();
  }
}

function errorState(title, detail) {
  return `<div class="empty-state">
    <i data-lucide="alert-circle"></i>
    <h3>${esc(title)}</h3>
    <p>${esc(detail || '')}</p>
  </div>`;
}

function toast(message, type = 'info') {
  const icons = { success: 'check-circle', error: 'x-circle', info: 'info' };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<i data-lucide="${icons[type] || 'info'}"></i><span>${esc(message)}</span>`;
  document.getElementById('toast-container').appendChild(el);
  lucide.createIcons();
  setTimeout(() => el.remove(), 4000);
}

// ── Database Servers ───────────────────────────────────────────
async function loadServers() {
  const grid = document.getElementById('servers-grid');
  grid.innerHTML = `<div class="loading-state">
    <i data-lucide="loader-circle" class="spin"></i><span>Loading servers…</span>
  </div>`;
  lucide.createIcons();

  try {
    const res = await fetch('/api/database-servers');
    allServers = await res.json();
    renderServers();
  } catch (err) {
    grid.innerHTML = errorState('Failed to load servers', err.message);
    lucide.createIcons();
  }
}

function renderServers() {
  const grid = document.getElementById('servers-grid');
  if (!allServers.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1/-1">
      <i data-lucide="inbox"></i>
      <h3>No database servers yet</h3>
      <p>Add a server template to reuse across multiple environments.</p>
    </div>`;
    lucide.createIcons();
    return;
  }

  grid.innerHTML = allServers.map(srv => `
    <div class="server-card">
      <div class="server-card-head">
        <div class="server-card-name">${esc(srv.server_name)}</div>
        <div class="server-card-actions">
          <button class="card-icon-btn btn-edit-server" title="Edit" data-server-id="${srv.db_server_id}">
            <i data-lucide="pencil"></i>
          </button>
          <button class="card-icon-btn delete btn-delete-server" title="Delete" data-server-id="${srv.db_server_id}">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
      </div>

      <div class="server-card-meta">
        <div class="server-card-meta-row">
          <i data-lucide="server"></i>
          <strong>${esc(srv.db_host)}</strong><span style="color:var(--text-dim)">:${srv.db_port}</span>
        </div>
        <div class="server-card-meta-row">
          <i data-lucide="plug"></i>
          <span>${esc(srv.service_name)}</span>
        </div>
        ${srv.description ? `
        <div class="server-card-meta-row">
          <i data-lucide="info"></i>
          <span>${esc(srv.description)}</span>
        </div>` : ''}
      </div>
    </div>`).join('');

  lucide.createIcons();
  attachServerCardEvents();
}

function attachServerCardEvents() {
  document.querySelectorAll('.btn-edit-server').forEach(btn => {
    btn.addEventListener('click', () => openEditServerModal(parseInt(btn.dataset.serverId)));
  });
  document.querySelectorAll('.btn-delete-server').forEach(btn => {
    btn.addEventListener('click', () => deleteServer(parseInt(btn.dataset.serverId)));
  });
}

function setupAddServerBtn() {
  document.getElementById('btn-add-server').addEventListener('click', () => {
    resetServerForm(null);
    document.getElementById('server-modal-title').textContent = 'Add Database Server';
    openModal('modal-server');
  });
}

function openEditServerModal(serverId) {
  const srv = allServers.find(s => s.db_server_id === serverId);
  if (!srv) return;
  resetServerForm(srv);
  document.getElementById('server-modal-title').textContent = `Edit – ${srv.server_name}`;
  openModal('modal-server');
}

function resetServerForm(srv) {
  document.getElementById('form-server-id').value = srv?.db_server_id || '';
  document.getElementById('f-server-name').value = srv?.server_name || '';
  document.getElementById('f-server-desc').value = srv?.description || '';
  document.getElementById('f-server-host').value = srv?.db_host || '';
  document.getElementById('f-server-port').value = srv?.db_port || 1521;
  document.getElementById('f-server-service').value = srv?.service_name || '';
  document.getElementById('f-server-pdb').value = srv?.pdb_name || '';
  document.getElementById('f-server-tags').value = srv?.tags || '';
}

function setupServerForm() {
  document.getElementById('server-form').addEventListener('submit', async e => {
    e.preventDefault();
    const serverId = document.getElementById('form-server-id').value;
    const isEdit = !!serverId;
    const payload = {
      server_name: document.getElementById('f-server-name').value,
      description: document.getElementById('f-server-desc').value,
      db_host: document.getElementById('f-server-host').value,
      db_port: document.getElementById('f-server-port').value,
      service_name: document.getElementById('f-server-service').value,
      pdb_name: document.getElementById('f-server-pdb').value,
      tags: document.getElementById('f-server-tags').value,
    };

    const btn = document.getElementById('btn-save-server');
    setLoading(btn, true);
    try {
      const url = isEdit ? `/api/database-servers/${serverId}` : '/api/database-servers';
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.error) { toast(data.error, 'error'); return; }
      closeModal('modal-server');
      toast(isEdit ? 'Server updated' : 'Server added', 'success');
      await loadServers();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(btn, false);
    }
  });
}

async function deleteServer(serverId) {
  const srv = allServers.find(s => s.db_server_id === serverId);
  if (!confirm(`Delete database server "${srv?.server_name}"? This cannot be undone.`)) return;
  try {
    const res = await fetch(`/api/database-servers/${serverId}`, { method: 'DELETE' });
    const data = await res.json();
    if (data.error) { toast(data.error, 'error'); return; }
    toast('Server deleted', 'info');
    await loadServers();
  } catch (err) {
    toast(err.message, 'error');
  }
}

