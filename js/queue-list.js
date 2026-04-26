// ═══════════════════════════════════════════════════════
//  QUEUE LIST — Virtual-scrolling job table
// ═══════════════════════════════════════════════════════

import { state } from './state.js';
import { formatDuration, statusIcon, priorityLabel, statusClass } from './utils.js';

const ROW_HEIGHT = 48;
const BUFFER_ROWS = 10;

export class QueueList {
  constructor({ store, onSelect, onAction }) {
    this._store = store;
    this._onSelect = onSelect;
    this._onAction = onAction;
    this._filteredJobs = [];
    this._viewport = document.getElementById('queue-viewport');
    this._rowsEl = document.getElementById('queue-rows');
    this._spacerTop = document.getElementById('queue-spacer-top');
    this._spacerBottom = document.getElementById('queue-spacer-bottom');
    this._countEl = document.getElementById('queue-count');
    this._bulkBar = document.getElementById('bulk-bar');
    this._bulkCount = document.getElementById('bulk-count');
    this._selectAllCb = document.getElementById('select-all-cb');

    this._scrollTop = 0;
    this._viewportHeight = 0;
    this._dirtySelection = false;

    this._init();
  }

  _init() {
    this._viewport.addEventListener('scroll', () => {
      this._scrollTop = this._viewport.scrollTop;
      this._renderRows();
    }, { passive: true });

    // ResizeObserver for viewport height
    const ro = new ResizeObserver(entries => {
      for (const e of entries) {
        this._viewportHeight = e.contentRect.height;
        this._renderRows();
      }
    });
    ro.observe(this._viewport);

    // Select-all checkbox
    this._selectAllCb.addEventListener('change', (e) => {
      if (e.target.checked) {
        state.selectAll(this._filteredJobs.map(j => j.id));
      } else {
        state.clearSelection();
      }
    });

    // Bulk action buttons
    document.getElementById('bulk-pause-btn').addEventListener('click', () => {
      this._onAction({ type: 'bulk-pause', ids: state.selectionArray });
    });
    document.getElementById('bulk-retry-btn').addEventListener('click', () => {
      this._onAction({ type: 'bulk-retry', ids: state.selectionArray });
    });
    document.getElementById('bulk-cancel-btn').addEventListener('click', () => {
      this._onAction({ type: 'bulk-cancel', ids: state.selectionArray });
    });
    document.getElementById('bulk-clear-btn').addEventListener('click', () => {
      state.clearSelection();
    });

    state.on('selectedIds', () => this._updateBulkBar());

    // Keyboard navigation
    this._viewport.addEventListener('keydown', e => this._handleKey(e));
  }

  _handleKey(e) {
    const rows = this._rowsEl.querySelectorAll('.queue-row');
    const selected = this._rowsEl.querySelector('.queue-row.selected');
    if (!rows.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      let idx = selected ? [...rows].indexOf(selected) : -1;
      idx = e.key === 'ArrowDown' ? Math.min(idx + 1, rows.length - 1) : Math.max(idx - 1, 0);
      rows[idx]?.click();
      rows[idx]?.focus();
    }
    if (e.key === 'r' && selected) {
      const id = selected.dataset.id;
      this._onAction({ type: 'retry', id });
    }
  }

  setJobs(jobs) {
    this._filteredJobs = jobs;
    this._countEl.textContent = `${jobs.length} job${jobs.length !== 1 ? 's' : ''}`;
    this._renderRows();
  }

  _renderRows() {
    const total = this._filteredJobs.length;
    const totalHeight = total * ROW_HEIGHT;
    const start = Math.max(0, Math.floor(this._scrollTop / ROW_HEIGHT) - BUFFER_ROWS);
    const visible = Math.ceil(this._viewportHeight / ROW_HEIGHT) + BUFFER_ROWS * 2;
    const end = Math.min(total, start + visible);

    this._spacerTop.style.height = (start * ROW_HEIGHT) + 'px';
    this._spacerBottom.style.height = Math.max(0, (total - end) * ROW_HEIGHT) + 'px';

    const selectedId = state.get('selectedId');
    let html = '';
    for (let i = start; i < end; i++) {
      html += this._rowHTML(this._filteredJobs[i], selectedId);
    }
    this._rowsEl.innerHTML = html;
    this._attachRowListeners();
  }

  _rowHTML(job, selectedId) {
    const isSelected = job.id === selectedId;
    const isChecked = state.isSelected(job.id);
    const sc = statusClass(job.status);
    const optClass = job._optimistic ? ' optimistic' : '';
    const dur = job.startedAt ? formatDuration(Date.now() - job.startedAt) : '—';

    return `<div
      class="queue-row ${sc}${isSelected ? ' selected' : ''}${optClass}"
      data-id="${job.id}"
      data-status="${job.status}"
      role="option"
      aria-selected="${isSelected}"
      tabindex="-1"
    >
      <div class="ql-check" onclick="event.stopPropagation()">
        <input type="checkbox" class="row-cb" data-id="${job.id}" ${isChecked ? 'checked' : ''} aria-label="Select ${job.name}" />
      </div>
      <div class="ql-col ql-status">
        <span class="status-badge status-${job.status}">
          <span class="status-dot${job.status === 'running' ? ' pulse' : ''}"></span>
          ${statusIcon(job.status)}
        </span>
        ${job._optimistic ? `<span class="opt-badge">${job._optimisticAction?.replace('JOB_','').toLowerCase()}</span>` : ''}
      </div>
      <div class="ql-col ql-name">
        <span class="row-name">${escHtml(job.name)}</span>
        <span class="row-pipeline">${escHtml(job.pipeline)} · ${escHtml(job.queue)}</span>
      </div>
      <div class="ql-col ql-pri">
        <span class="priority-badge priority-${priorityTier(job.priority)}">${job.priority}</span>
      </div>
      <div class="ql-col ql-duration">
        <span class="duration-val">${dur}</span>
        ${job.status === 'running' || job.status === 'retrying'
          ? `<div class="mini-progress"><div class="mini-fill" style="width:${job.progress}%"></div></div>`
          : ''}
      </div>
      <div class="ql-col ql-assignee">
        ${job.assignee && job.assignee.id !== 'unassigned'
          ? `<span class="avatar-sm" title="${escHtml(job.assignee.name)}">${escHtml(job.assignee.avatar)}</span>`
          : `<span class="avatar-sm unassigned" title="Unassigned">--</span>`}
      </div>
      <div class="ql-col ql-action" onclick="event.stopPropagation()">
        ${rowActions(job)}
      </div>
    </div>`;
  }

  _attachRowListeners() {
    // Row clicks → select
    this._rowsEl.querySelectorAll('.queue-row').forEach(row => {
      row.addEventListener('click', () => {
        const id = row.dataset.id;
        state.set('selectedId', id);
        this._renderRows();
        this._onSelect(id);
      });
    });

    // Checkboxes
    this._rowsEl.querySelectorAll('.row-cb').forEach(cb => {
      cb.addEventListener('change', () => {
        state.toggleSelect(cb.dataset.id);
        const row = cb.closest('.queue-row');
        if (state.isSelected(cb.dataset.id)) {
          cb.checked = true;
        } else {
          cb.checked = false;
        }
      });
    });

    // Row inline actions
    this._rowsEl.querySelectorAll('.row-action-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this._onAction({ type: btn.dataset.action, id: btn.dataset.id });
      });
    });
  }

  _updateBulkBar() {
    const count = state.selectionCount;
    if (count > 0) {
      this._bulkBar.classList.remove('hidden');
      this._bulkCount.textContent = `${count} selected`;
    } else {
      this._bulkBar.classList.add('hidden');
    }
    this._selectAllCb.indeterminate = count > 0 && count < this._filteredJobs.length;
    this._selectAllCb.checked = count === this._filteredJobs.length && count > 0;
  }

  markJobUpdated(jobId) {
    const row = this._rowsEl.querySelector(`.queue-row[data-id="${jobId}"]`);
    if (row) {
      row.classList.add('flash-update');
      setTimeout(() => row.classList.remove('flash-update'), 800);
    }
  }

  refresh(selectedId) {
    if (selectedId !== undefined) {
      // Rerender without full reset
    }
    this._renderRows();
  }
}

function rowActions(job) {
  const btns = [];
  const id = job.id;
  if (job.status === 'failed' || job.status === 'cancelled') {
    btns.push(`<button class="row-action-btn rab-retry" data-action="retry" data-id="${id}" title="Retry">↺</button>`);
  }
  if (job.status === 'running' || job.status === 'retrying' || job.status === 'pending') {
    btns.push(`<button class="row-action-btn rab-pause" data-action="pause" data-id="${id}" title="Pause">⏸</button>`);
    btns.push(`<button class="row-action-btn rab-cancel" data-action="cancel" data-id="${id}" title="Cancel">✕</button>`);
  }
  if (job.status === 'paused') {
    btns.push(`<button class="row-action-btn rab-resume" data-action="resume" data-id="${id}" title="Resume">▶</button>`);
    btns.push(`<button class="row-action-btn rab-cancel" data-action="cancel" data-id="${id}" title="Cancel">✕</button>`);
  }
  return `<div class="row-actions-wrap">${btns.join('')}</div>`;
}

function priorityTier(p) {
  if (p >= 8) return 'high';
  if (p >= 5) return 'mid';
  return 'low';
}

function escHtml(str) {
  return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
