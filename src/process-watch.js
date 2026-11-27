const { execFile } = require('node:child_process');

const START_TIME_SCRIPT =
  '$p = Get-Process -Name dota2 -ErrorAction SilentlyContinue | Select-Object -First 1; ' +
  'if ($p) { [DateTimeOffset]::new($p.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds() }';

function parseTasklist(stdout) {
  return /^\s*dota2\.exe\s/im.test(stdout || '');
}

function defaultExec(file, args, cb) {
  return execFile(file, args, { windowsHide: true }, cb);
}

function isDotaRunning({ exec = defaultExec } = {}) {
  return new Promise((resolve, reject) => {
    exec('tasklist', ['/FI', 'IMAGENAME eq dota2.exe', '/NH'], (err, stdout) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(parseTasklist(stdout));
    });
  });
}

function parseProcessStartTime(stdout) {
  const text = String(stdout || '').trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function getDotaStartTime({ exec = defaultExec } = {}) {
  return new Promise((resolve, reject) => {
    exec(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', START_TIME_SCRIPT],
      (err, stdout) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(parseProcessStartTime(stdout));
      }
    );
  });
}

module.exports = { parseTasklist, isDotaRunning, parseProcessStartTime, getDotaStartTime };
