// ═══════════════════════════════════════════════════════
//  APP.JS — Main orchestration, wiring all modules
// ═══════════════════════════════════════════════════════

import { store, LiveSimulator } from './store.js';
import { state, presets } from './state.js';
import { QueueList } from './queue-list.js';
import { DetailInspector, showModal, showToast, showAssignModal } from './detail-inspector.js';
import { ActivityTimeline } from './timeline.js';
import { makeJob, makeEvent, ERROR_MESSAGES } from './mock-data.js';

// ─── Boot ─────────────────────────────────────────────
(function boot() {
  store.seed(220);

  const sim = new LiveSimulator(store);

  const timeline = new ActivityTimeline({
    onJobClick: (id) => selectJob(id),
  });

  const inspector = new DetailInspector({
    store,
    onAction: handleAction,
  });

  const queueList = new QueueList({
    store,
    onSelect: (id) => selectJob(id),
    onAction: handleAction,
  });

  // ─── Initial render ──────────────────────────────────
  renderPresets();
  applyFiltersAndRender();
  restoreURLSelection();
  syncUIFromState();

  // Seed some initial timeline events
  const initialEvents = store.getAllJobs()
    .filter(j => j.status === 'failed' || j.status === 'running')
    .slice(0, 20)
    .map(j => makeEvent(j.status === 'failed' ? 'JOB_FAILED' : 'JOB_STARTED', j));
  timeline.addEvents(initialEvents);

  // Start live simulation
  sim.start();

  // ─── Store listeners ─────────────────────────────────

  store.on('jobUpdate', ({ detail }) => {
    const { job, optimistic, rollback } = detail;
    applyFiltersAndRender();
    inspector.update(job);
    queueList.markJobUpdated(job.id);
    updateTopbarStats();
    if (rollback) {
      showToast(`Rolled back: ${job.name}`, 'rollback');
    }
  });

  store.on('jobAdd', ({ detail }) => {
    const { job, event } = detail;
    applyFiltersAndRender();
    timeline.addEvent(event);
    updateTopbarStats();
    showToast(`New job queued: ${job.name}`, 'info', 2500);
  });

  store.on('jobRemove', () => {
    applyFiltersAndRender();
    updateTopbarStats();
  });

  store.on('event', ({ detail }) => {
    timeline.addEvent(detail.event);
  });

  store.on('actionFailed', ({ detail }) => {
    showToast(detail.message, 'error');
  });

  store.on('connectionChange', ({ detail }) => {
    setConnectionState(detail.state);
  });

  // ─── State listeners ──────────────────────────────────

  state.on('filter', () => {
    syncQuickFilters();
    applyFiltersAndRender();
  });

  state.on('search', () => applyFiltersAndRender());
  state.on('sort',   () => applyFiltersAndRender());

  state.on('selectedId', ({ detail }) => {
    const id = detail.value;
    if (id) {
      inspector.show(id);
      timeline.highlightJob(id);
    } else {
      inspector.hide();
    }
  });

  // ─── Quick filter buttons ─────────────────────────────
  document.querySelectorAll('.qf-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.set('filter', btn.dataset.filter);
    });
  });

  // ─── Sort select ─────────────────────────────────────
  document.getElementById('sort-select').addEventListener('change', (e) => {
    state.set('sort', e.target.value);
  });

  // ─── Search ───────────────────────────────────────────
  const searchInput = document.getElementById('search-input');
  searchInput.value = state.get('search') || '';
  let searchTimer;
  searchInput.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => state.set('search', e.target.value.trim()), 250);
  });

  // Ctrl+K focus shortcut
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
    if (e.key === 'Escape') {
      if (!document.getElementById('modal-overlay').classList.contains('hidden')) return;
      state.set('selectedId', null);
      inspector.hide();
    }
  });

  // ─── Refresh button ───────────────────────────────────
  document.getElementById('refresh-btn').addEventListener('click', () => {
    applyFiltersAndRender();
    showToast('Queue refreshed', 'success', 1800);
    const btn = document.getElementById('refresh-btn');
    btn.classList.add('spinning');
    setTimeout(() => btn.classList.remove('spinning'), 600);
  });

  // ─── Save view ───────────────────────────────────────
  document.getElementById('save-view-btn').addEventListener('click', () => {
    showModal({
      icon: '📌',
      title: 'Save Current View',
      body: 'Give this view a name to save your current filters and sort order.',
      fields: `<input id="preset-name-input" class="search-input" placeholder="e.g. My Critical Jobs" style="width:100%;margin-top:8px" maxlength="30" />`,
      confirmText: 'Save View',
      confirmClass: 'btn-primary',
      onConfirm: () => {
        const name = document.getElementById('preset-name-input')?.value?.trim();
        if (!name) { showToast('Please enter a name', 'warning'); return; }
        presets.save(name, {
          filter: state.get('filter'),
          sort: state.get('sort'),
          search: state.get('search'),
        });
        renderPresets();
        showToast(`View "${name}" saved`, 'success');
      },
    });
    setTimeout(() => document.getElementById('preset-name-input')?.focus(), 100);
  });

  // ─── Timeline scope filter ────────────────────────────
  document.querySelectorAll('.tl-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tl-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  updateTopbarStats();

  // ─── Functions ────────────────────────────────────────

  function selectJob(id) {
    state.set('selectedId', id);
    inspector.show(id);
    timeline.highlightJob(id);
    // Scroll row into view
    setTimeout(() => {
      const row = document.querySelector(`.queue-row[data-id="${id}"]`);
      row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 50);
  }

  function applyFiltersAndRender() {
    let jobs = store.getAllJobs();

    // Filter by status
    const filter = state.get('filter');
    if (filter && filter !== 'all') {
      jobs = jobs.filter(j => j.status === filter);
    }

    // Search
    const search = (state.get('search') || '').toLowerCase();
    if (search) {
      jobs = jobs.filter(j =>
        j.name.toLowerCase().includes(search) ||
        j.pipeline.toLowerCase().includes(search) ||
        j.id.toLowerCase().includes(search) ||
        (j.assignee?.name || '').toLowerCase().includes(search) ||
        (j.tags || []).some(t => t.includes(search))
      );
    }

    // Sort
    const sort = state.get('sort') || 'priority-desc';
    jobs = sortJobs(jobs, sort);

    queueList.setJobs(jobs);
  }

  function sortJobs(jobs, sort) {
    return [...jobs].sort((a, b) => {
      switch (sort) {
        case 'priority-desc':  return b.priority - a.priority;
        case 'created-desc':   return b.createdAt - a.createdAt;
        case 'created-asc':    return a.createdAt - b.createdAt;
        case 'name-asc':       return a.name.localeCompare(b.name);
        case 'duration-desc':  return (b.duration || 0) - (a.duration || 0);
        default:               return 0;
      }
    });
  }

  function syncQuickFilters() {
    const filter = state.get('filter');
    document.querySelectorAll('.qf-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.filter === filter);
    });
  }

  function syncUIFromState() {
    const sort = state.get('sort');
    if (sort) document.getElementById('sort-select').value = sort;
    syncQuickFilters();
  }

  function restoreURLSelection() {
    const id = state.get('selectedId');
    if (id && store.getJob(id)) {
      inspector.show(id);
      timeline.highlightJob(id);
    }
  }

  function updateTopbarStats() {
    const all = store.getAllJobs();
    const counts = { running: 0, pending: 0, failed: 0, paused: 0 };
    all.forEach(j => {
      if (j.status in counts) counts[j.status]++;
    });
    document.getElementById('sv-running').textContent = counts.running;
    document.getElementById('sv-pending').textContent = counts.pending;
    document.getElementById('sv-failed').textContent  = counts.failed;
    document.getElementById('sv-paused').textContent  = counts.paused;

    // Pulse failed badge if there are failures
    document.getElementById('stat-failed').classList.toggle('has-failures', counts.failed > 0);
  }

  function renderPresets() {
    const list = document.getElementById('presets-list');
    list.innerHTML = presets.getAll().map(p => `
      <button class="preset-btn" data-id="${p.id}" data-filter="${p.filter}" data-sort="${p.sort}" data-search="${p.search || ''}">
        ${p.icon} ${p.name}
        ${p.custom ? `<span class="preset-del" data-id="${p.id}" title="Delete">×</span>` : ''}
      </button>
    `).join('');

    list.querySelectorAll('.preset-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        if (e.target.classList.contains('preset-del')) {
          presets.delete(e.target.dataset.id);
          renderPresets();
          return;
        }
        // Apply preset
        state.set('filter', btn.dataset.filter || 'all', { silent: true });
        state.set('sort',   btn.dataset.sort   || 'priority-desc', { silent: true });
        state.set('search', btn.dataset.search || '', { silent: true });
        document.getElementById('search-input').value = btn.dataset.search || '';
        document.getElementById('sort-select').value  = btn.dataset.sort || 'priority-desc';
        state._pushURL();
        syncQuickFilters();
        applyFiltersAndRender();

        list.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        showToast(`View: ${btn.textContent.trim().split('×')[0].trim()}`, 'info', 1500);
      });
    });
  }

  // ─── Action handler ───────────────────────────────────

  async function handleAction({ type, id, ids }) {
    switch (type) {

      case 'retry': {
        const job = store.getJob(id);
        if (!job) return;
        if (job.status === 'running' || job.status === 'retrying') {
          showToast(`${job.name} is already running`, 'warning'); return;
        }
        showModal({
          icon: '↺',
          title: 'Retry Job',
          body: `Retry <strong>${job.name}</strong>? This will reset progress and re-queue the job.`,
          confirmText: 'Retry',
          confirmClass: 'btn-primary',
          onConfirm: async () => {
            const res = await store.retryJob(id, 'Operator');
            if (res.success) showToast(`Retrying ${job.name}`, 'success');
          },
        });
        break;
      }

      case 'pause': {
        const job = store.getJob(id);
        if (!job) return;
        const res = await store.pauseJob(id, 'Operator');
        if (res.success) showToast(`Paused: ${job.name}`, 'warning');
        break;
      }

      case 'resume': {
        const job = store.getJob(id);
        if (!job) return;
        const res = await store.resumeJob(id, 'Operator');
        if (res.success) showToast(`Resumed: ${job.name}`, 'success');
        break;
      }

      case 'cancel': {
        const job = store.getJob(id);
        if (!job) return;
        showModal({
          icon: '✕',
          title: 'Cancel Job',
          body: `Cancel <strong>${job.name}</strong>? This cannot be undone automatically.`,
          confirmText: 'Cancel Job',
          danger: true,
          onConfirm: async () => {
            const res = await store.cancelJob(id, 'Operator');
            if (res.success) showToast(`Cancelled: ${job.name}`, 'error', 3000);
          },
        });
        break;
      }

      case 'assign': {
        const job = store.getJob(id);
        if (!job) return;
        showAssignModal(job, async (operatorId) => {
          const res = await store.assignJob(id, operatorId, 'Operator');
          if (res.success) {
            const op = store.getJob(id)?.assignee;
            showToast(`Assigned to ${op?.name ?? 'operator'}`, 'success');
          }
        });
        break;
      }

      // ── Bulk ───────────────────────────────────────────
      case 'bulk-pause': {
        if (!ids?.length) return;
        showModal({
          icon: '⏸',
          title: `Pause ${ids.length} Jobs`,
          body: `Pause ${ids.length} selected jobs?`,
          confirmText: 'Pause All',
          confirmClass: 'btn-warning',
          onConfirm: async () => {
            await store.bulkPause(ids, 'Operator');
            state.clearSelection();
            showToast(`Paused ${ids.length} jobs`, 'warning');
          },
        });
        break;
      }

      case 'bulk-retry': {
        if (!ids?.length) return;
        showModal({
          icon: '↺',
          title: `Retry ${ids.length} Jobs`,
          body: `Queue ${ids.length} selected jobs for retry?`,
          confirmText: 'Retry All',
          confirmClass: 'btn-primary',
          onConfirm: async () => {
            await store.bulkRetry(ids, 'Operator');
            state.clearSelection();
            showToast(`Retrying ${ids.length} jobs`, 'success');
          },
        });
        break;
      }

      case 'bulk-cancel': {
        if (!ids?.length) return;
        showModal({
          icon: '✕',
          title: `Cancel ${ids.length} Jobs`,
          body: `Cancel ${ids.length} selected jobs? This is destructive.`,
          confirmText: 'Cancel All',
          danger: true,
          onConfirm: async () => {
            await store.bulkCancel(ids, 'Operator');
            state.clearSelection();
            showToast(`Cancelled ${ids.length} jobs`, 'error');
          },
        });
        break;
      }
    }
  }

  // ─── Connection state ─────────────────────────────────
  function setConnectionState(connState) {
    const dot  = document.getElementById('conn-dot');
    const text = document.getElementById('conn-text');
    const banner = document.getElementById('connection-banner');

    dot.className  = `conn-dot conn-${connState}`;
    text.textContent = { connected: 'Live', reconnecting: 'Reconnecting…', offline: 'Offline' }[connState];

    if (connState === 'reconnecting') {
      banner.textContent = '⚡ Connection degraded — attempting to reconnect…';
      banner.className = 'connection-banner banner-warn';
      banner.classList.remove('hidden');
    } else if (connState === 'offline') {
      banner.textContent = '✕ Connection lost — displaying cached data';
      banner.className = 'connection-banner banner-error';
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }
})();
