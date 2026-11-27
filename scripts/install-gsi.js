const fs = require('node:fs');
const path = require('node:path');

const CFG_SOURCE = path.join(__dirname, '..', 'gsi', 'gamestate_integration_dota2rpc.cfg');
const CFG_NAME = 'gamestate_integration_dota2rpc.cfg';
const STEAM_ROOTS = [
  'C:\\Program Files (x86)\\Steam',
  'C:\\Program Files\\Steam',
];

function parseLibraryFolders(vdfText) {
  const paths = [];
  const pattern = /"path"\s+"([^"]+)"/g;
  let match;
  while ((match = pattern.exec(vdfText)) !== null) {
    paths.push(match[1].replace(/\\\\/g, '\\'));
  }
  return paths;
}

function dotaRootSuffix() {
  return path.join('steamapps', 'common', 'dota 2 beta');
}

function dotaCfgSuffix() {
  return path.join(dotaRootSuffix(), 'game', 'dota', 'cfg', 'gamestate_integration');
}

function findDotaCfgDir(libraryPaths, { exists = fs.existsSync } = {}) {
  const rootSuffix = dotaRootSuffix();
  const cfgSuffix = dotaCfgSuffix();
  for (const library of libraryPaths) {
    if (exists(path.join(library, rootSuffix))) {
      return path.join(library, cfgSuffix);
    }
  }
  return null;
}

function collectLibraries() {
  const libraries = [];
  for (const root of STEAM_ROOTS) {
    libraries.push(root);
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    try {
      const text = fs.readFileSync(vdf, 'utf8');
      libraries.push(...parseLibraryFolders(text));
    } catch (err) {
      // VDF is missing; the root is still a candidate.
    }
  }
  return [...new Set(libraries)];
}

function printManualInstructions(candidates) {
  console.error('[ERROR] Dota 2 installation was not found automatically.');
  console.error('Copy the following file manually:');
  console.error(`  ${CFG_SOURCE}`);
  console.error('into the gamestate_integration folder under one of these paths:');
  for (const candidate of candidates) {
    console.error(`  ${candidate}`);
  }
  console.error('Then restart Dota 2.');
}

function main() {
  const libraries = collectLibraries();
  const cfgDir = findDotaCfgDir(libraries);

  if (!cfgDir) {
    const candidates = libraries.length
      ? libraries.map((library) => path.join(library, dotaCfgSuffix()))
      : [path.join(STEAM_ROOTS[0], dotaCfgSuffix())];
    printManualInstructions(candidates);
    process.exit(1);
  }

  const target = path.join(cfgDir, CFG_NAME);

  try {
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.copyFileSync(CFG_SOURCE, target);
  } catch (err) {
    if (err.code === 'EPERM' || err.code === 'EACCES') {
      console.error('[ERROR] No permission to write to the Dota 2 folder.');
      console.error('Run the terminal as Administrator, or copy manually:');
      console.error(`  from: ${CFG_SOURCE}`);
      console.error(`  to:   ${target}`);
      process.exit(1);
    }
    throw err;
  }

  console.log(`[INFO] GSI config installed at ${target}`);
  console.log('[INFO] Restart Dota 2 so the config is picked up.');
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`[ERROR] ${err.message}`);
    process.exit(1);
  }
}

module.exports = { parseLibraryFolders, findDotaCfgDir };
