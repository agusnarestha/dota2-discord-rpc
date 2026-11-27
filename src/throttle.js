const DEFAULT_MIN_INTERVAL_MS = 15000;
const DEFAULT_MIN_DETAILS_INTERVAL_MS = 5000;

function isSameActivity(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function shouldSend({
  lastActivity,
  nextActivity,
  lastSentAt,
  nowMs,
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
  minDetailsIntervalMs = DEFAULT_MIN_DETAILS_INTERVAL_MS,
}) {
  if (lastSentAt === null || lastSentAt === undefined) return true;
  if (isSameActivity(lastActivity, nextActivity)) return false;

  const elapsed = nowMs - lastSentAt;
  if (elapsed >= minIntervalMs) return true;

  const detailsChanged = lastActivity && nextActivity &&
    lastActivity.details !== nextActivity.details;
  return Boolean(detailsChanged) && elapsed >= minDetailsIntervalMs;
}

function createSender({ sendActivity, now = Date.now }) {
  let lastActivity = null;
  let lastSentAt = null;

  function reset() {
    lastActivity = null;
    lastSentAt = null;
  }

  async function update(activity, { force = false } = {}) {
    const nowMs = now();
    if (!force && !shouldSend({ lastActivity, nextActivity: activity, lastSentAt, nowMs })) {
      return;
    }
    await sendActivity(activity);
    lastActivity = activity;
    lastSentAt = nowMs;
  }

  async function clear() {
    await sendActivity(null);
    reset();
  }

  return { update, clear, reset };
}

module.exports = { shouldSend, createSender };
