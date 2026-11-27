const { test } = require('node:test');
const assert = require('node:assert/strict');
const { transformHeroes } = require('../scripts/generate-heroes');

test('transformHeroes only keeps the fields used and strips the query string', () => {
  const raw = {
    '2': { id: 2, name: 'npc_dota_hero_axe', localized_name: 'Axe',
           img: '/apps/dota2/images/dota_react/heroes/axe.png?', primary_attr: 'str' },
    '1': { id: 1, name: 'npc_dota_hero_antimage', localized_name: 'Anti-Mage',
           img: '/apps/dota2/images/dota_react/heroes/antimage.png?', primary_attr: 'agi' },
  };
  assert.deepEqual(transformHeroes(raw), [
    { id: 1, name: 'npc_dota_hero_antimage', localized_name: 'Anti-Mage',
      img: '/apps/dota2/images/dota_react/heroes/antimage.png', primary_attr: 'agi' },
    { id: 2, name: 'npc_dota_hero_axe', localized_name: 'Axe',
      img: '/apps/dota2/images/dota_react/heroes/axe.png', primary_attr: 'str' },
  ]);
});
