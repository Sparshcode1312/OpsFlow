// ═══════════════════════════════════════════════════════
//  DETAIL INSPECTOR — Job detail, steps, logs, config
// ═══════════════════════════════════════════════════════

import { state } from './state.js';
import { formatDuration, formatDateTs, formatTs, escHtml } from './utils.js';
import { OPERATORS } from './mock-data.js';

export class DetailInspector {
  constructor({ store, onAction }) {
    this._store = store;
    this._onAction = onAction;
    this._currentJob = null;
    this._logTail = true;
    this._liveDurationTimer = null;
    this._activeTab = state.get('activeTab') || 'overview';

    this._emptyEl = document.getElementById('detail-empty');
    this._contentEl = document.getElementById('detail-content');
    this._logStream = document.getElementById('log-stream');
    this._logLevelSelect = document.getElementById('log-level-select');
    this._logTailCb = document.getElementById('log-tail-cb');

    this._init();
  }

  _init() {
    // Tab switching
    document.querySelectorAll('.dtab').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        this._switchTab(tab);
        state.set('activeTab', tab);
      });
    });

    // Action buttons
    document.getElementById('act-retry').addEventListener('click',  () => this._action('retry'));
    document.getElementById('act-pause').addEventListener('click',  () => this._action('pause'));
    document.getElementById('act-resume').addEventListener('click', () => this._action('resume'));
    document.getElementById('act-cancel').addEventListener('click', () => this._action('cancel'));
    document.getElementById('act-assign').addEventListener('click', () => this._action('assign'));
    document.getElementById('act-copyid').addEventListener('click', () => {
      if (this._currentJob) {
        navigator.clipboard.writeText(this._currentJob.id).catch(() => {});
        showToast('ID copied to clipboard', 'info');
      }
    });

    // Log controls
    this._logLevelSelect.addEventListener('change', () => this._refreshLogs());
    this._logTailCb.addEventListener('change', (e) => {
      this._logTail = e.target.checked;
      if (this._logTail) this._scrollLogsToBottom();
    });
    document.getElementById('log-clear-btn').addEventListener('click', () => {
      this._logStream.innerHTML = '';
    });

    // Duration live ticker
    this._liveDurationTimer = setInterval(() => {
      if (this._currentJob && (this._currentJob.status === 'running' || this._currentJob.status === 'retrying')) {
        const ovDur = document.getElementById('ov-duration');
        if (ovDur) {
          ovDur.innerHTML = `${formatDuration(Date.now() - (this._currentJob.startedAt || Date.now()))} <span class="live-badge">LIVE</span>`;
        }
      }
    }, 1000);

    // Restore active tab from URL
    this._switchTab(this._activeTab);
  }

  show(jobId) {
    const job = this._store.getJob(jobId);
    if (!job) return;
    this._currentJob = job;
    this._emptyEl.classList.add('hidden');
    this._contentEl.classList.remove('hidden');
    this._render(job);
  }

  update(job) {
    if (!this._currentJob || this._currentJob.id !== job.id) return;
    this._currentJob = job;
    this._render(job);
  }

  hide() {
    this._currentJob = null;
    this._emptyEl.classList.remove('hidden');
    this._contentEl.classList.add('hidden');
  }

  _render(job) {
    // Header
    document.getElementById('dh-job-id').textContent = job.id;
    document.getElementById('dh-job-name').textContent = job.name;

    const badge = document.getElementById('dh-status-badge');
    badge.className = `dh-status-badge status-badge status-${job.status}`;
    badge.innerHTML = `<span class="status-dot${job.status === 'running' ? ' pulse' : ''}"></span>${statusLabel(job.status)}`;
    if (job._optimistic) badge.classList.add('optimistic-badge');

    const priEl = document.getElementById('dh-priority');
    priEl.textContent = `P${job.priority}`;
    priEl.className = `dh-priority priority-badge priority-${priorityTier(job.priority)}`;

    // Actions visibility
    const canRetry  = ['failed', 'cancelled'].includes(job.status);
    const canPause  = ['running', 'retrying', 'pending'].includes(job.status);
    const canResume = job.status === 'paused';
    const canCancel = ['running', 'retrying', 'pending', 'paused'].includes(job.status);
    this._setActionVisible('act-retry',  canRetry);
    this._setActionVisible('act-pause',  canPause);
    this._setActionVisible('act-resume', canResume);
    this._setActionVisible('act-cancel', canCancel);

    const disabled = !!job._optimistic;
    ['act-retry','act-pause','act-resume','act-cancel','act-assign'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });

    // Overview tab
    document.getElementById('ov-pipeline').textContent = job.pipeline;
    document.getElementById('ov-started').textContent = formatDateTs(job.startedAt);
    document.getElementById('ov-duration').innerHTML = job.startedAt
      ? `${formatDuration(Date.now() - job.startedAt)}${job.status === 'running' || job.status === 'retrying' ? ' <span class="live-badge">LIVE</span>' : ''}`
      : '—';
    document.getElementById('ov-assignee').textContent = job.assignee?.name ?? 'Unassigned';
    document.getElementById('ov-attempts').textContent = `${job.attempts} / ${job.maxAttempts}`;
    document.getElementById('ov-queue').textContent = job.queue;

    // Progress
    const progressSection = document.getElementById('progress-section');
    if (job.status === 'running' || job.status === 'retrying' || job.status === 'completed') {
      progressSection.classList.remove('hidden');
      document.getElementById('progress-fill').style.width = job.progress + '%';
      document.getElementById('progress-pct').textContent = Math.round(job.progress) + '%';
      const currentStep = job.steps.find(s => s.status === 'running');
      document.getElementById('progress-step-label').textContent = currentStep?.name ?? (job.status === 'completed' ? 'Completed' : 'Processing…');
    } else {
      progressSection.classList.add('hidden');
    }

    // Error panel
    const errorPanel = document.getElementById('error-panel');
    if (job.error) {
      errorPanel.classList.remove('hidden');
      document.getElementById('error-trace').textContent = job.error;
    } else {
      errorPanel.classList.add('hidden');
    }

    // Tags
    const tagsRow = document.getElementById('tags-row');
    tagsRow.innerHTML = (job.tags || []).map(t =>
      `<span class="tag">${escHtml(t)}</span>`
    ).join('');

    // Steps tab
    this._renderSteps(job);

    // Logs tab
    this._renderLogs(job);

    // Config tab
    document.getElementById('config-json').textContent = JSON.stringify(job.config, null, 2);
  }

  _renderSteps(job) {
    const el = document.getElementById('steps-list');
    if (!job.steps?.length) { el.innerHTML = '<p class="empty-hint">No step data available.</p>'; return; }
    el.innerHTML = job.steps.map((step, i) => `
      <div class="step-item step-${step.status}">
        <div class="step-indicator">
          <div class="step-dot step-dot-${step.status}">${stepIcon(step.status)}</div>
          ${i < job.steps.length - 1 ? '<div class="step-line"></div>' : ''}
        </div>
        <div class="step-body">
          <div class="step-header">
            <span class="step-name">${escHtml(step.name)}</span>
            ${step.duration ? `<span class="step-duration">${step.duration}</span>` : ''}
            ${step.status === 'running' ? '<span class="step-running-badge">running</span>' : ''}
          </div>
          ${step.error ? `<pre class="step-error">${escHtml(step.error)}</pre>` : ''}
        </div>
      </div>
    `).join('');
  }

  _renderLogs(job) {
    const level = this._logLevelSelect.value;
    const logs = (job.logs || []).filter(l => level === 'all' || l.level === level);
    this._logStream.innerHTML = logs.map(l => `
      <div class="log-line log-${l.level}">
        <span class="log-ts">${formatTs(l.ts)}</span>
        <span class="log-lvl">${l.level.toUpperCase()}</span>
        <span class="log-msg">${escHtml(l.msg)}</span>
      </div>
    `).join('');
    if (this._logTail) this._scrollLogsToBottom();
  }

  _refreshLogs() {
    if (this._currentJob) this._renderLogs(this._currentJob);
  }

  _scrollLogsToBottom() {
    this._logStream.scrollTop = this._logStream.scrollHeight;
  }

  _switchTab(tab) {
    this._activeTab = tab;
    document.querySelectorAll('.dtab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
      b.setAttribute('aria-selected', b.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-pane').forEach(p => {
      p.classList.toggle('active', p.id === `tab-${tab}`);
    });
  }

  _setActionVisible(id, visible) {
    const el = document.getElementById(id);
    if (el) el.style.display = visible ? '' : 'none';
  }

  _action(type) {
    if (!this._currentJob) return;
    this._onAction({ type, id: this._currentJob.id });
  }

  appendLog(jobId, logEntry) {
    if (!this._currentJob || this._currentJob.id !== jobId) return;
    const level = this._logLevelSelect.value;
    if (level !== 'all' && logEntry.level !== level) return;
    const div = document.createElement('div');
    div.className = `log-line log-${logEntry.level} log-new`;
    div.innerHTML = `
      <span class="log-ts">${formatTs(logEntry.ts)}</span>
      <span class="log-lvl">${logEntry.level.toUpperCase()}</span>
      <span class="log-msg">${escHtml(logEntry.msg)}</span>
    `;
    this._logStream.appendChild(div);
    if (this._logTail) this._scrollLogsToBottom();
  }
}

// ─── Assign modal ───────────────────────────────────────
export function showAssignModal(job, onConfirm) {
  const options = OPERATORS.map(op =>
    `<option value="${op.id}" ${job.assignee?.id === op.id ? 'selected' : ''}>${op.name}</option>`
  ).join('');
  showModal({
    icon: '👤',
    title: 'Assign Operator',
    body: `Assign <strong>${escHtml(job.name)}</strong> to:`,
    fields: `<select id="assign-select" class="sort-select" style="width:100%">${options}</select>`,
    confirmText: 'Assign',
    confirmClass: 'btn-primary',
    onConfirm: () => {
      const sel = document.getElementById('assign-select');
      onConfirm(sel?.value);
    },
  });
}

function statusLabel(s) {
  return { running:'Running', pending:'Pending', failed:'Failed', paused:'Paused', completed:'Completed', retrying:'Retrying', cancelled:'Cancelled' }[s] || s;
}

function stepIcon(s) {
  return { completed:'✓', running:'●', failed:'✕', pending:'' }[s] || '';
}

function priorityTier(p) {
  if (p >= 8) return 'high';
  if (p >= 5) return 'mid';
  return 'low';
}

// ─── Re-exported modal helpers ───────────────────────────
export function showModal({ icon, title, body, fields, confirmText, confirmClass, onConfirm, danger }) {
  document.getElementById('modal-icon').textContent = icon || '';
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = body;
  document.getElementById('modal-fields').innerHTML = fields || '';
  const confirmBtn = document.getElementById('modal-confirm-btn');
  confirmBtn.textContent = confirmText || 'Confirm';
  confirmBtn.className = `btn ${confirmClass || (danger ? 'btn-danger' : 'btn-primary')}`;
  document.getElementById('modal-overlay').classList.remove('hidden');

  const cleanup = () => { document.getElementById('modal-overlay').classList.add('hidden'); };
  confirmBtn.onclick = () => { onConfirm(); cleanup(); };
  document.getElementById('modal-cancel-btn').onclick = cleanup;
  document.getElementById('modal-overlay').onclick = (e) => {
    if (e.target === document.getElementById('modal-overlay')) cleanup();
  };
}

export function showToast(msg, type = 'info', duration = 3500) {
  const container = document.getElementById('toast-container');
  const id = 'toast-' + Date.now();
  const toast = document.createElement('div');
  toast.id = id;
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${toastIcon(type)}</span>
    <span class="toast-msg">${escHtml(msg)}</span>
    <button class="toast-close" aria-label="Dismiss">×</button>
  `;
  container.prepend(toast);
  toast.querySelector('.toast-close').onclick = () => removeToast(id);
  setTimeout(() => {
    toast.classList.add('toast-fade');
    setTimeout(() => removeToast(id), 400);
  }, duration);
}

function removeToast(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

function toastIcon(type) {
  return { success:'✓', error:'✕', warning:'⚠', info:'ℹ', rollback:'↺' }[type] || '·';
}
