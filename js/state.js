// ═══════════════════════════════════════════════════════
//  STATE — URL sync, filter, selection, presets
// ═══════════════════════════════════════════════════════

class AppState extends EventTarget {
  constructor() {
    super();
    this._state = {
      filter: 'all',
      search: '',
      sort: 'priority-desc',
      selectedId: null,
      activeTab: 'overview',
      selectedIds: new Set(),
      timelineScope: 'all',
    };
    // Read initial state from URL
    this._readURL();
  }

  _readURL() {
    const p = new URLSearchParams(window.location.search);
    if (p.has('filter'))   this._state.filter = p.get('filter');
    if (p.has('search'))   this._state.search = p.get('search');
    if (p.has('sort'))     this._state.sort = p.get('sort');
    if (p.has('job'))      this._state.selectedId = p.get('job');
    if (p.has('tab'))      this._state.activeTab = p.get('tab');
  }

  _pushURL() {
    const p = new URLSearchParams();
    const s = this._state;
    if (s.filter && s.filter !== 'all') p.set('filter', s.filter);
    if (s.search) p.set('search', s.search);
    if (s.sort && s.sort !== 'priority-desc') p.set('sort', s.sort);
    if (s.selectedId) p.set('job', s.selectedId);
    if (s.activeTab && s.activeTab !== 'overview') p.set('tab', s.activeTab);
    const qs = p.toString();
    const url = qs ? `?${qs}` : window.location.pathname;
    history.pushState(null, '', url);
  }

  get(key) { return this._state[key]; }

  set(key, value, opts = {}) {
    const old = this._state[key];
    if (old === value) return;
    this._state[key] = value;
    if (!opts.silent) this._pushURL();
    this.dispatch(key, { key, value, old });
  }

  dispatch(event, detail) {
    this.dispatchEvent(new CustomEvent(event, { detail }));
    this.dispatchEvent(new CustomEvent('change', { detail: { key: event, ...detail } }));
  }

  on(event, cb) { this.addEventListener(event, cb); }
  off(event, cb) { this.removeEventListener(event, cb); }

  // Multi-select helpers
  toggleSelect(id) {
    const s = new Set(this._state.selectedIds);
    if (s.has(id)) s.delete(id); else s.add(id);
    this._state.selectedIds = s;
    this.dispatch('selectedIds', { value: s });
  }

  clearSelection() {
    this._state.selectedIds = new Set();
    this.dispatch('selectedIds', { value: new Set() });
  }

  selectAll(ids) {
    this._state.selectedIds = new Set(ids);
    this.dispatch('selectedIds', { value: this._state.selectedIds });
  }

  isSelected(id) { return this._state.selectedIds.has(id); }
  get selectionCount() { return this._state.selectedIds.size; }
  get selectionArray() { return [...this._state.selectedIds]; }
}

// ─── Presets ─────────────────────────────────────────────────
const PRESETS_KEY = 'opsflow-presets-v1';
const BUILTIN_PRESETS = [
  { id: 'p-all',      name: 'All Jobs',   icon: '⬡', filter: 'all',     sort: 'priority-desc', search: '' },
  { id: 'p-hot',      name: 'Incidents',  icon: '🔥', filter: 'failed',  sort: 'priority-desc', search: '' },
  { id: 'p-running',  name: 'Live',       icon: '▶',  filter: 'running', sort: 'duration-desc', search: '' },
  { id: 'p-paused',   name: 'Paused',     icon: '⏸',  filter: 'paused',  sort: 'created-desc',  search: '' },
  { id: 'p-ml',       name: 'ML Jobs',    icon: '🤖', filter: 'all',     sort: 'priority-desc', search: 'ml-training' },
];

class PresetManager {
  constructor() {
    this._custom = this._load();
  }

  _load() {
    try { return JSON.parse(localStorage.getItem(PRESETS_KEY)) || []; }
    catch { return []; }
  }

  _save() {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(this._custom));
  }

  getAll() { return [...BUILTIN_PRESETS, ...this._custom]; }

  save(name, stateSnapshot) {
    const id = 'p-' + Date.now();
    const preset = { id, name, icon: '📌', ...stateSnapshot, custom: true };
    this._custom.push(preset);
    this._save();
    return preset;
  }

  delete(id) {
    this._custom = this._custom.filter(p => p.id !== id);
    this._save();
  }
}

export const state = new AppState();
export const presets = new PresetManager();
