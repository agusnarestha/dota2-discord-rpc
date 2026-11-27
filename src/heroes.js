const path = require('node:path');

const heroes = require(path.join(__dirname, '..', 'data', 'heroes.json'));

const CDN = 'https://cdn.cloudflare.steamstatic.com';
const STRATZ_HEROES = 'https://cdn.stratz.com/images/dota2/heroes';
const ATTR_ICONS = {
  str: 'hero_strength.png',
  agi: 'hero_agility.png',
  int: 'hero_intelligence.png',
  all: 'hero_universal.png',
};

function buildHeroIndex(list) {
  const index = new Map();
  for (const hero of list) {
    index.set(hero.name, hero);
  }
  return index;
}

const index = buildHeroIndex(heroes);

function getHero(npcName) {
  if (!npcName) return null;
  return index.get(npcName) ?? null;
}

function heroImageUrl(hero) {
  const slug = hero.img.split('/').pop().replace(/\.png$/, '');
  return `${STRATZ_HEROES}/${slug}_vert.png`;
}

function attributeIconUrl(primaryAttr) {
  const icon = ATTR_ICONS[primaryAttr];
  return icon ? `${CDN}/apps/dota2/images/dota_react/icons/${icon}` : null;
}

module.exports = { buildHeroIndex, getHero, heroImageUrl, attributeIconUrl };
