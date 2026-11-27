const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseLibraryFolders, findDotaCfgDir } = require('../scripts/install-gsi');

const VDF = `"libraryfolders"
{
    "0"
    {
        "path"      "C:\\\\Program Files (x86)\\\\Steam"
        "apps" { "570" "123" }
    }
    "1"
    {
        "path"      "D:\\\\SteamLibrary"
    }
}`;

test('parseLibraryFolders returns all paths and unescapes them', () => {
  assert.deepEqual(parseLibraryFolders(VDF), [
    'C:\\Program Files (x86)\\Steam',
    'D:\\SteamLibrary',
  ]);
});

test('findDotaCfgDir detects a Dota install even if the cfg folder does not exist yet', () => {
  const dotaRoot = 'D:\\SteamLibrary\\steamapps\\common\\dota 2 beta';
  const wanted = 'D:\\SteamLibrary\\steamapps\\common\\dota 2 beta\\game\\dota\\cfg\\gamestate_integration';
  const exists = (p) => p === dotaRoot;
  assert.equal(findDotaCfgDir(['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary'], { exists }), wanted);
});

test('findDotaCfgDir returns null when none exists', () => {
  assert.equal(findDotaCfgDir(['C:\\Steam'], { exists: () => false }), null);
});
