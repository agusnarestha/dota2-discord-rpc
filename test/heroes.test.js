const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getHero, heroImageUrl, attributeIconUrl } = require('../src/heroes');

test('heroImageUrl uses the vertical portrait like the hero grid', () => {
  assert.equal(
    heroImageUrl(getHero('npc_dota_hero_juggernaut')),
    'https://cdn.stratz.com/images/dota2/heroes/juggernaut_vert.png'
  );
});

test('getHero returns null for an unknown hero', () => {
  assert.equal(getHero('npc_dota_hero_does_not_exist'), null);
  assert.equal(getHero(undefined), null);
});

test('attributeIconUrl maps all four attributes', () => {
  const base = 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/icons/';
  assert.equal(attributeIconUrl('str'), base + 'hero_strength.png');
  assert.equal(attributeIconUrl('agi'), base + 'hero_agility.png');
  assert.equal(attributeIconUrl('int'), base + 'hero_intelligence.png');
  assert.equal(attributeIconUrl('all'), base + 'hero_universal.png');
  assert.equal(attributeIconUrl('unknown'), null);
});

test('the dataset contains at least 100 heroes with complete fields', () => {
  const heroes = require('../data/heroes.json');
  assert.ok(heroes.length >= 100);
  for (const h of heroes) {
    assert.equal(typeof h.id, 'number');
    assert.match(h.name, /^npc_dota_hero_/);
    assert.ok(h.localized_name && h.img && h.primary_attr);
  }
});
