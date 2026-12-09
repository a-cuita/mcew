// Makes backend/Sheds.js from watersheds.json: the 37 watersheds' outlines for the backend, so it can say which
// watershed an item's pin is in (a watershed's documents show on every agenda item pinned in it, |S9-P25).
// Run: node tools/sheds-backend.js, whenever watersheds.json changes.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'watersheds.json'), 'utf8'));
const out = {};
d.features.forEach(f => {
  const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  out[f.properties.huc12] = { n: f.properties.name, p: polys };
});
const js = '// Made by tools/sheds-backend.js from watersheds.json (USGS\'s Watershed Boundary Dataset). Don\'t edit by hand.\n' +
  'var SHEDS = ' + JSON.stringify(out) + ';\n';
fs.writeFileSync(path.join(ROOT, 'backend', 'Sheds.js'), js);
console.log('backend/Sheds.js: ' + Object.keys(out).length + ' watersheds, ' + Buffer.byteLength(js) + ' bytes');
