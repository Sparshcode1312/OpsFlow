// ═══════════════════════════════════════════════════════
//  ACTIVITY TIMELINE — Live event feed
// ═══════════════════════════════════════════════════════

import { state } from './state.js';
import { formatTs, escHtml } from './utils.js';

const MAX_TIMELINE_ITEMS = 200;

export class ActivityTimeline {
  constructor({ onJobClick }) {
    this._onJobClick = onJobClick;
    this._scope = 'all';
    this._stream = document.getElementById('timeline-stream');
    this._eventCount = 0;

    this._init();
  }

  _init() {
    // Scope filter buttons
    document.querySelectorAll('.tl-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tl-filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this._scope = btn.dataset.scope;
        // Re-filter existing visible items
        this._refilter();
      });
    });
  }

  addEvent(ev) {
    if (this._eventCount >= MAX_TIMELINE_ITEMS) {
      // Remove oldest
      const last = this._stream.lastElementChild;
      if (last) last.remove();
    }

    const item = this._buildItem(ev);
    this._stream.prepend(item);
    this._eventCount = Math.min(this._eventCount + 1, MAX_TIMELINE_ITEMS);

    // Let the new item slide in
    requestAnimationFrame(() => item.classList.add('tl-item-visible'));
  }

  addEvents(events) {
    // Batch load (reversed so newest is first)
    const sorted = [...events].sort((a, b) => b.ts - a.ts).slice(0, 50);
    sorted.reverse().forEach(ev => {
      const item = this._buildItem(ev);
      this._stream.prepend(item);
      item.classList.add('tl-item-visible');
    });
  }

  _buildItem(ev) {
    const item = document.createElement('div');
    item.className = `tl-item tl-${ev.color} tl-scope-${ev.scope}`;
    item.dataset.scope = ev.scope;
    item.dataset.jobId = ev.jobId || '';

    const isHidden = this._scope !== 'all' && ev.scope !== this._scope;
    if (isHidden) item.classList.add('tl-hidden');

    const selectedId = state.get('selectedId');
    if (ev.jobId && ev.jobId === selectedId) item.classList.add('tl-highlighted');

    item.innerHTML = `
      <div class="tl-icon">${ev.icon}</div>
      <div class="tl-body">
        <span class="tl-msg">${escHtml(ev.message)}</span>
        ${ev.jobId ? `<button class="tl-job-link" data-id="${ev.jobId}">${escHtml(ev.jobId)}</button>` : ''}
        ${ev.actor ? `<span class="tl-actor">by ${escHtml(ev.actor)}</span>` : ''}
      </div>
      <div class="tl-ts">${formatTs(ev.ts)}</div>
    `;

    // Click job link
    item.querySelector('.tl-job-link')?.addEventListener('click', () => {
      if (ev.jobId) this._onJobClick(ev.jobId);
    });

    return item;
  }

  _refilter() {
    this._stream.querySelectorAll('.tl-item').forEach(item => {
      if (this._scope === 'all' || item.dataset.scope === this._scope) {
        item.classList.remove('tl-hidden');
      } else {
        item.classList.add('tl-hidden');
      }
    });
  }

  /**
   * Highlight all timeline items belonging to a specific job.
   */
  highlightJob(jobId) {
    this._stream.querySelectorAll('.tl-item').forEach(item => {
      item.classList.toggle('tl-highlighted', item.dataset.jobId === jobId);
    });
  }
}
