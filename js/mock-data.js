// ═══════════════════════════════════════════════════════
//  MOCK DATA — Jobs, Events, Logs
// ═══════════════════════════════════════════════════════

export const STATUSES = ['running', 'pending', 'failed', 'paused', 'completed', 'retrying', 'cancelled'];
export const PIPELINES = [
  'data-ingestion', 'ml-training', 'report-export', 'etl-transform',
  'invoice-gen', 'email-campaign', 'image-resize', 'backup-sync',
  'fraud-detection', 'anomaly-scan', 'notification-dispatch', 'db-migration',
  'log-aggregation', 'metric-rollup', 'cache-warmup',
];
export const QUEUES = ['default', 'critical', 'batch', 'low-priority', 'gpu'];
export const OPERATORS = [
  { id: 'op1', name: 'Maya Patel', avatar: 'MP' },
  { id: 'op2', name: 'Tao Chen', avatar: 'TC' },
  { id: 'op3', name: 'Sara Kim', avatar: 'SK' },
  { id: 'op4', name: 'Leo Diaz', avatar: 'LD' },
  { id: 'unassigned', name: 'Unassigned', avatar: '--' },
];

const STEP_NAMES = [
  'Initialize', 'Validate Input', 'Fetch Dependencies', 'Transform Data',
  'Apply Business Logic', 'Write Output', 'Notify Downstream', 'Cleanup',
];

export const ERROR_MESSAGES = [
  'Connection timeout after 30s\nat socket.connect (/app/net.js:142)\nat pipeline.run (/app/pipe.js:87)',
  'Validation failed: schema mismatch on field "amount"\n  Expected: number, Got: string\n  at validator.check (/app/schema.js:33)',
  'Out of memory: heap limit exceeded\n  FATAL ERROR: CALL_AND_RETRY_LAST Allocation failed',
  'External API responded with 503 Service Unavailable\n  Retry budget exhausted (3/3 attempts)',
  'Database deadlock detected on table "transactions"\n  Rolling back… transaction aborted',
  'Permission denied: cannot write to /data/output/\n  Check IAM role assignment for this worker',
];

const LOG_LINES = [
  ['info', '▸ Job initialized with config v2.4'],
  ['info', '▸ Acquiring worker slot from pool…'],
  ['info', '✓ Worker slot acquired (worker-07)'],
  ['debug', '  Loading dependency graph…'],
  ['debug', '  Resolved 14 dependencies in 42ms'],
  ['info', '▸ Running step: Validate Input'],
  ['warn', '  ⚠ Deprecated field "legacy_id" detected — skipping'],
  ['info', '✓ Input validation passed'],
  ['info', '▸ Fetching upstream data from S3…'],
  ['debug', '  GET s3://data-lake/raw/2026/04/26/batch-1.parquet'],
  ['info', '✓ 1.2 GB fetched in 3.4s'],
  ['info', '▸ Starting transformation pipeline'],
  ['debug', '  Partition 1/8: applying filters…'],
  ['debug', '  Partition 2/8: applying filters…'],
  ['warn', '  ⚠ Null values found in 3 rows — imputing with median'],
  ['info', '✓ Transform complete: 1,204,321 rows processed'],
  ['info', '▸ Writing to destination…'],
  ['error', '✕ Write failed: disk quota exceeded on /data/tmp'],
  ['info', '  Attempting fallback path /data/scratch…'],
  ['info', '✓ Fallback write succeeded'],
  ['info', '▸ Notifying downstream services…'],
  ['debug', '  POST https://api.internal/events/pipeline_complete'],
  ['info', '✓ Downstream notified (2 listeners)'],
  ['info', '▸ Cleanup: removing temp files…'],
  ['info', '✓ Cleanup complete. Job finished in 47.2s'],
];

let _jobIdCounter = 1000;
let _eventIdCounter = 0;

function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function randFloat(min, max) { return Math.random() * (max - min) + min; }
function uid() { return 'job-' + (++_jobIdCounter); }
function eid() { return 'ev-' + (++_eventIdCounter); }

function makeSteps(status) {
  const count = randInt(3, 8);
  const names = STEP_NAMES.slice(0, count);
  let completedCount = 0;
  if (status === 'completed') completedCount = count;
  else if (status === 'running' || status === 'retrying') completedCount = randInt(1, count - 1);
  else if (status === 'failed') completedCount = randInt(0, count - 1);
  else completedCount = 0;

  return names.map((name, i) => {
    let s = 'pending';
    if (i < completedCount) s = 'completed';
    else if (i === completedCount) {
      if (status === 'failed') s = 'failed';
      else if (status === 'running' || status === 'retrying') s = 'running';
    }
    return {
      name,
      status: s,
      duration: s === 'completed' ? randFloat(0.5, 30).toFixed(1) + 's' : null,
      error: s === 'failed' ? rand(ERROR_MESSAGES) : null,
    };
  });
}

function makeLogs(status) {
  const lines = [];
  const now = Date.now();
  const base = now - randInt(5000, 120000);
  let logCount = randInt(5, LOG_LINES.length);
  if (status === 'failed') {
    logCount = Math.min(logCount, 18);
  }
  for (let i = 0; i < logCount; i++) {
    const [level, msg] = LOG_LINES[i];
    lines.push({ id: eid(), ts: base + i * randInt(200, 3000), level, msg });
  }
  return lines;
}

export function makeJob(overrides = {}) {
  const status = overrides.status || rand(['running', 'running', 'running', 'pending', 'failed', 'paused', 'completed', 'retrying']);
  const createdAt = Date.now() - randInt(0, 3600000);
  const startedAt = status !== 'pending' ? createdAt + randInt(500, 5000) : null;
  const idStr = uid();
  const pipeline = rand(PIPELINES);
  const progress = status === 'running' || status === 'retrying'
    ? randInt(5, 95)
    : status === 'completed' ? 100
    : status === 'failed' ? randInt(0, 80)
    : 0;

  return {
    id: idStr,
    name: `${pipeline}:${randInt(100, 999)}`,
    pipeline,
    status,
    priority: randInt(1, 10),
    queue: rand(QUEUES),
    createdAt,
    startedAt,
    updatedAt: Date.now(),
    duration: startedAt ? Date.now() - startedAt : 0,
    progress,
    attempts: status === 'retrying' ? randInt(2, 4) : status === 'failed' ? randInt(1, 3) : 1,
    maxAttempts: 3,
    assignee: rand(OPERATORS),
    tags: Array.from({ length: randInt(0, 4) }, () => rand(['urgent', 'prod', 'nightly', 'manual', 'scheduled', 'debug', 'hot'])),
    error: (status === 'failed' || status === 'retrying') ? rand(ERROR_MESSAGES) : null,
    steps: makeSteps(status),
    logs: makeLogs(status),
    config: {
      retryPolicy: { maxAttempts: 3, backoff: 'exponential', baseDelay: 5 },
      timeout: 3600,
      environment: 'production',
      resources: { cpu: `${randInt(1, 8)}`, memory: `${rand(['512Mi', '1Gi', '2Gi', '4Gi'])}` },
      trigger: rand(['scheduler', 'webhook', 'manual', 'upstream-dependency']),
      version: `${randInt(1, 5)}.${randInt(0, 9)}.${randInt(0, 9)}`,
    },
    _optimistic: false,
    _optimisticAction: null,
    ...overrides,
  };
}

export function generateInitialJobs(count = 200) {
  return Array.from({ length: count }, () => makeJob());
}

// ─── Event factory ────────────────────────────────────────────
export const EVENT_TYPES = {
  JOB_STARTED: { icon: '▶', color: 'blue', scope: 'events' },
  JOB_COMPLETED: { icon: '✓', color: 'green', scope: 'events' },
  JOB_FAILED: { icon: '✕', color: 'red', scope: 'errors' },
  JOB_PAUSED: { icon: '⏸', color: 'amber', scope: 'actions' },
  JOB_RESUMED: { icon: '▶', color: 'blue', scope: 'actions' },
  JOB_RETRIED: { icon: '↺', color: 'purple', scope: 'actions' },
  JOB_CANCELLED: { icon: '✕', color: 'gray', scope: 'actions' },
  JOB_ASSIGNED: { icon: '👤', color: 'teal', scope: 'actions' },
  NEW_JOB_QUEUED: { icon: '◌', color: 'gray', scope: 'events' },
  PROGRESS_UPDATE: { icon: '→', color: 'blue', scope: 'events' },
  WARNING_RAISED: { icon: '⚠', color: 'amber', scope: 'errors' },
  WORKER_OFFLINE: { icon: '⚡', color: 'red', scope: 'errors' },
};

export function makeEvent(type, job, extra = {}) {
  const meta = EVENT_TYPES[type] || { icon: '·', color: 'gray', scope: 'events' };
  return {
    id: eid(),
    type,
    jobId: job?.id || null,
    jobName: job?.name || null,
    ts: Date.now(),
    icon: meta.icon,
    color: meta.color,
    scope: meta.scope,
    message: extra.message || defaultMessage(type, job),
    actor: extra.actor || null,
  };
}

function defaultMessage(type, job) {
  const jn = job?.name ?? 'unknown';
  switch (type) {
    case 'JOB_STARTED':    return `${jn} started`;
    case 'JOB_COMPLETED':  return `${jn} completed successfully`;
    case 'JOB_FAILED':     return `${jn} failed — ${job?.error?.split('\n')[0] ?? 'unknown error'}`;
    case 'JOB_PAUSED':     return `${jn} paused by operator`;
    case 'JOB_RESUMED':    return `${jn} resumed`;
    case 'JOB_RETRIED':    return `${jn} queued for retry (attempt ${job?.attempts ?? '?'})`;
    case 'JOB_CANCELLED':  return `${jn} cancelled`;
    case 'JOB_ASSIGNED':   return `${jn} assigned`;
    case 'NEW_JOB_QUEUED': return `${jn} added to queue`;
    case 'PROGRESS_UPDATE':return `${jn} progress: ${job?.progress ?? 0}%`;
    case 'WARNING_RAISED': return `Warning raised on ${jn}`;
    case 'WORKER_OFFLINE': return `Worker node went offline`;
    default: return `Event on ${jn}`;
  }
}
