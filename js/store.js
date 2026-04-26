// ═══════════════════════════════════════════════════════
//  STORE — Job data, mutations, simulated WS updates
// ═══════════════════════════════════════════════════════

import { generateInitialJobs, makeJob, makeEvent, OPERATORS, ERROR_MESSAGES } from './mock-data.js';

class JobStore extends EventTarget {
  constructor() {
    super();
    this._jobs = new Map();
    this._events = [];
    this._maxEvents = 500;
  }

  seed(count = 200) {
    const jobs = generateInitialJobs(count);
    jobs.forEach(j => this._jobs.set(j.id, j));
    this._emit('init', { jobs });
  }

  getJob(id) { return this._jobs.get(id); }
  getAllJobs() { return [...this._jobs.values()]; }
  getEvents() { return [...this._events]; }

  _putJob(job, eventType, extra = {}) {
    job.updatedAt = Date.now();
    this._jobs.set(job.id, job);
    const ev = makeEvent(eventType, job, extra);
    this._events.unshift(ev);
    if (this._events.length > this._maxEvents) this._events.pop();
    this._emit('jobUpdate', { job, event: ev });
    this._emit('event', { event: ev });
    return ev;
  }

  addJob(job) {
    this._jobs.set(job.id, job);
    const ev = makeEvent('NEW_JOB_QUEUED', job);
    this._events.unshift(ev);
    this._emit('jobAdd', { job, event: ev });
    this._emit('event', { event: ev });
  }

  removeJob(id) {
    this._jobs.delete(id);
    this._emit('jobRemove', { id });
  }

  // ─── Actions (with optimistic UI) ────────────────────

  /**
   * Apply an optimistic mutation immediately, then simulate async resolution.
   * onConfirm(job) mutates job to final state.
   * onRollback(job) reverts on failure.
   * Returns a promise resolving to { success, event }.
   */
  async _optimisticAction(jobId, eventType, onConfirm, onRollback, extra = {}) {
    const job = this._jobs.get(jobId);
    if (!job) throw new Error('Job not found: ' + jobId);

    // Save prev state for rollback
    const prev = { ...job, steps: [...job.steps], logs: [...job.logs] };

    // Optimistic mutation
    job._optimistic = true;
    job._optimisticAction = eventType;
    onConfirm(job);
    this._emit('jobUpdate', { job, optimistic: true });

    // Simulate async (failure ~8% of the time)
    const delay = 600 + Math.random() * 800;
    await sleep(delay);

    const shouldFail = Math.random() < 0.08;
    if (shouldFail) {
      // Rollback
      Object.assign(job, prev);
      job._optimistic = false;
      job._optimisticAction = null;
      this._emit('jobUpdate', { job, rollback: true });
      const rollbackMsg = extra.rollbackMessage || 'Action failed — reverted to previous state';
      this._emit('actionFailed', { jobId, message: rollbackMsg });
      if (onRollback) onRollback(job);
      return { success: false };
    }

    // Confirm
    job._optimistic = false;
    job._optimisticAction = null;
    const ev = this._putJob(job, eventType, extra);
    return { success: true, event: ev };
  }

  async retryJob(jobId, actor) {
    return this._optimisticAction(
      jobId, 'JOB_RETRIED',
      (j) => {
        j.status = 'retrying';
        j.attempts += 1;
        j.progress = 0;
        j.error = null;
      },
      null,
      { actor, rollbackMessage: 'Retry request rejected by worker' }
    );
  }

  async pauseJob(jobId, actor) {
    return this._optimisticAction(
      jobId, 'JOB_PAUSED',
      (j) => { j.status = 'paused'; },
      null,
      { actor, rollbackMessage: 'Pause failed — job may have already completed' }
    );
  }

  async resumeJob(jobId, actor) {
    return this._optimisticAction(
      jobId, 'JOB_RESUMED',
      (j) => { j.status = 'running'; },
      null,
      { actor, rollbackMessage: 'Resume failed — job is locked' }
    );
  }

  async cancelJob(jobId, actor) {
    return this._optimisticAction(
      jobId, 'JOB_CANCELLED',
      (j) => { j.status = 'cancelled'; j.progress = 0; },
      null,
      { actor, rollbackMessage: 'Cancel request denied — job already in terminal state' }
    );
  }

  async assignJob(jobId, operatorId, actor) {
    const op = OPERATORS.find(o => o.id === operatorId) || OPERATORS.find(o => o.id === 'unassigned');
    return this._optimisticAction(
      jobId, 'JOB_ASSIGNED',
      (j) => { j.assignee = op; },
      null,
      { actor, message: `Assigned to ${op.name}`, rollbackMessage: 'Assignment failed — operator unavailable' }
    );
  }

  // ─── Bulk operations ─────────────────────────────────
  async bulkPause(ids, actor)  { return Promise.all(ids.map(id => this.pauseJob(id, actor))); }
  async bulkRetry(ids, actor)  { return Promise.all(ids.map(id => this.retryJob(id, actor))); }
  async bulkCancel(ids, actor) { return Promise.all(ids.map(id => this.cancelJob(id, actor))); }

  _emit(event, detail) {
    this.dispatchEvent(new CustomEvent(event, { detail }));
  }

  on(event, cb) { this.addEventListener(event, cb); }
  off(event, cb) { this.removeEventListener(event, cb); }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── Simulated live updates ───────────────────────────

export class LiveSimulator {
  constructor(store) {
    this._store = store;
    this._timers = [];
    this._connectionState = 'connected'; // connected | reconnecting | offline
  }

  start() {
    // Progress ticks for running jobs
    this._timers.push(setInterval(() => this._tickProgress(), 2000));
    // State transitions
    this._timers.push(setInterval(() => this._randomTransition(), 3500));
    // New jobs arriving
    this._timers.push(setInterval(() => this._maybeAddJob(), 7000));
    // Complete some jobs
    this._timers.push(setInterval(() => this._maybeComplete(), 5000));
    // Network disruption simulation
    this._timers.push(setInterval(() => this._simulateNetworkEvent(), 30000));
    // Occasional warning events
    this._timers.push(setInterval(() => this._raiseWarning(), 12000));
  }

  stop() { this._timers.forEach(clearInterval); this._timers = []; }

  _tickProgress() {
    if (this._connectionState === 'offline') return;
    const running = this._store.getAllJobs().filter(j => j.status === 'running' || j.status === 'retrying');
    const picks = pickRandom(running, Math.min(6, running.length));
    picks.forEach(job => {
      const j = { ...job, steps: [...job.steps], logs: [...job.logs] };
      const delta = Math.random() * 4;
      j.progress = Math.min(99, j.progress + delta);
      j.duration = Date.now() - (j.startedAt || Date.now());
      j.updatedAt = Date.now();
      this._store._jobs.set(j.id, j);
      const ev = makeEvent('PROGRESS_UPDATE', j);
      this._store._events.unshift(ev);
      this._store._emit('jobUpdate', { job: j });
    });
  }

  _randomTransition() {
    if (this._connectionState === 'offline') return;
    const jobs = this._store.getAllJobs();
    if (!jobs.length) return;
    const job = { ...rand(jobs) };
    // Occasionally have a pending job start running
    if (job.status === 'pending' && Math.random() < 0.4) {
      job.status = 'running';
      job.startedAt = Date.now();
      job.updatedAt = Date.now();
      this._store._jobs.set(job.id, job);
      const ev = makeEvent('JOB_STARTED', job);
      this._store._events.unshift(ev);
      this._store._emit('jobUpdate', { job });
      this._store._emit('event', { event: ev });
    }
    // Occasionally a running job fails
    if (job.status === 'running' && Math.random() < 0.06) {
      job.status = 'failed';
      job.error = rand(ERROR_MESSAGES);
      job.updatedAt = Date.now();
      this._store._jobs.set(job.id, job);
      const ev = makeEvent('JOB_FAILED', job);
      this._store._events.unshift(ev);
      this._store._emit('jobUpdate', { job });
      this._store._emit('event', { event: ev });
    }
  }

  _maybeAddJob() {
    if (this._connectionState === 'offline') return;
    if (Math.random() < 0.5) {
      const job = makeJob({ status: 'pending' });
      this._store.addJob(job);
    }
  }

  _maybeComplete() {
    if (this._connectionState === 'offline') return;
    const running = this._store.getAllJobs().filter(j =>
      (j.status === 'running' || j.status === 'retrying') && j.progress > 70
    );
    if (!running.length) return;
    const job = { ...rand(running) };
    if (Math.random() < 0.35) {
      job.status = 'completed';
      job.progress = 100;
      job.updatedAt = Date.now();
      this._store._jobs.set(job.id, job);
      const ev = makeEvent('JOB_COMPLETED', job);
      this._store._events.unshift(ev);
      this._store._emit('jobUpdate', { job });
      this._store._emit('event', { event: ev });
    }
  }

  _simulateNetworkEvent() {
    if (Math.random() < 0.2) {
      // Go offline briefly
      this._connectionState = 'reconnecting';
      this._store._emit('connectionChange', { state: 'reconnecting' });
      setTimeout(() => {
        this._connectionState = 'connected';
        this._store._emit('connectionChange', { state: 'connected' });
      }, 3000 + Math.random() * 4000);
    }
  }

  _raiseWarning() {
    if (this._connectionState === 'offline') return;
    const running = this._store.getAllJobs().filter(j => j.status === 'running');
    if (!running.length) return;
    const job = rand(running);
    const ev = makeEvent('WARNING_RAISED', job, { message: `Warning: high memory usage on ${job.name}` });
    this._store._events.unshift(ev);
    if (this._store._events.length > this._store._maxEvents) this._store._events.pop();
    this._store._emit('event', { event: ev });
  }
}

function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function pickRandom(arr, n) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, n);
}

export const store = new JobStore();
