const fs = require('node:fs');
const path = require('node:path');

const SOURCE = 'https://raw.githubusercontent.com/odota/dotaconstants/master/build/heroes.json';
const OUT = path.join(__dirname, '..', 'data', 'heroes.json');

function transformHeroes(raw) {
  return Object.values(raw)
    .map((hero) => ({
      id: hero.id,
      name: hero.name,
      localized_name: hero.localized_name,
      img: String(hero.img).replace(/\?$/, ''),
      primary_attr: hero.primary_attr,
    }))
    .sort((a, b) => a.id - b.id);
}

async function main() {
  const res = await fetch(SOURCE);
  if (!res.ok) {
    throw new Error(`Failed to fetch the hero dataset: HTTP ${res.status}`);
  }
  const heroes = transformHeroes(await res.json());
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(heroes, null, 2)}\n`);
  console.log(`[INFO] ${heroes.length} heroes written to ${OUT}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`[ERROR] ${err.message}`);
    process.exit(1);
  });
}

module.exports = { transformHeroes };
