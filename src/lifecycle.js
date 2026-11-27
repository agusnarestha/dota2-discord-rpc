function decideStaleAction({
  nowMs,
  lastGsiAt,
  postGameUntil,
  dotaRunning,
  menuPresence,
  idleTimeoutSec = 30,
}) {
  if (!dotaRunning && (lastGsiAt === null || nowMs - lastGsiAt > 5000)) {
    return 'clear';
  }

  if (lastGsiAt !== null && nowMs - lastGsiAt <= idleTimeoutSec * 1000) {
    return 'none';
  }

  if (postGameUntil !== null && nowMs < postGameUntil) {
    return 'none';
  }

  if (dotaRunning && menuPresence) {
    return 'menu';
  }

  return 'clear';
}

module.exports = { decideStaleAction };
