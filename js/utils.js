// ═══════════════════════════════════════════════════════
//  UTILS — shared helpers
// ═══════════════════════════════════════════════════════

export function formatDuration(ms) {
  if (ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatTs(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDateTs(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${date} ${time}`;
}

export function statusIcon(status) {
  switch (status) {
    case 'running':   return '●';
    case 'pending':   return '◌';
    case 'failed':    return '✕';
    case 'paused':    return '⏸';
    case 'completed': return '✓';
    case 'retrying':  return '↺';
    case 'cancelled': return '✗';
    default:          return '·';
  }
}

export function statusClass(status) {
  return `status-row-${status}`;
}

export function priorityLabel(p) {
  if (p >= 8) return 'HIGH';
  if (p >= 5) return 'MED';
  return 'LOW';
}

export function escHtml(str) {
  return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

export function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
