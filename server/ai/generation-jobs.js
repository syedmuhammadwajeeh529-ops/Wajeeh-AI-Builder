const jobs = new Map();
const JOB_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TRACKED_JOBS = 10_000;

function keyFor(ownerId, jobId) {
  return `${String(ownerId)}:${String(jobId)}`;
}

function pruneJobs(now = Date.now()) {
  for (const [key, entry] of jobs) {
    if (entry.expiresAt <= now) jobs.delete(key);
  }
  while (jobs.size >= MAX_TRACKED_JOBS) {
    const idleEntry = [...jobs.entries()].find(([, entry]) => !entry.controller);
    if (!idleEntry) break;
    jobs.delete(idleEntry[0]);
  }
}

export function generationCancelledError() {
  return Object.assign(new Error("Generation was paused by the user."), {
    status: 409,
    code: "AI_GENERATION_CANCELLED",
    retryable: false,
  });
}

export function startGenerationJob(ownerId, jobId) {
  const key = keyFor(ownerId, jobId);
  pruneJobs();
  const entry = jobs.get(key) || { cancelled: false, controller: null, expiresAt: 0 };
  if (entry.cancelled) throw generationCancelledError();
  if (entry.controller && !entry.controller.signal.aborted) {
    throw Object.assign(new Error("This generation batch is already running."), {
      status: 409,
      code: "GENERATION_BATCH_ALREADY_ACTIVE",
      retryable: false,
    });
  }
  const controller = new AbortController();
  entry.controller = controller;
  entry.expiresAt = Date.now() + JOB_TTL_MS;
  jobs.set(key, entry);
  return {
    signal: controller.signal,
    release() {
      const current = jobs.get(key);
      if (current?.controller === controller) {
        current.controller = null;
        current.expiresAt = Date.now() + JOB_TTL_MS;
      }
    },
  };
}

export function cancelGenerationJob(ownerId, jobId) {
  const key = keyFor(ownerId, jobId);
  pruneJobs();
  const entry = jobs.get(key) || { cancelled: false, controller: null, expiresAt: 0 };
  const active = Boolean(entry.controller && !entry.controller.signal.aborted);
  entry.cancelled = true;
  entry.controller?.abort();
  entry.expiresAt = Date.now() + JOB_TTL_MS;
  jobs.set(key, entry);
  return { cancelled: true, active };
}
