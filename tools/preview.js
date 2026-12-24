// Makes backend/Preview.html: the whole public page in one file, for the preview on MCEW Public's dev link (|S9-P22).
// Inside it the page asks the backend by google.script.run (window.MCEW_RUN), Leaflet comes from cdnjs, and the
// watersheds are in the page. Run: node tools/preview.js, then push to dev mode from backend/.
// Preview.html is in .gitignore: it never goes to GitHub, and it's taken out again before any Deploy.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const inline = s => s.replace(/<\/script/gi, '<\\/script');
let html = read('index.html');
const swap = (re, to) => { if (!re.test(html)) throw new Error('index.html has no ' + re); html = html.replace(re, () => to); };
const BAR = '.preview-bar { background: #fde68a; color: #422006; font-size: 0.85rem; line-height: 1.35; padding: 6px 16px; text-align: center; }';
swap(/<link rel="stylesheet" href="style\.css[^"]*">/, '<style>\n' + read('style.css') + '\n' + BAR + '\n</style>');
swap(/<script src="config\.js[^"]*"><\/script>/, '<script>\nwindow.MCEW_RUN = true;\nwindow.MCEW_LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";\n' +
  'window.MCEW_SHEDS = ' + inline(JSON.stringify(JSON.parse(read('watersheds.json')))) + ';\n</script>');
swap(/<script src="sheds\.js[^"]*"><\/script>/, '<script>\n' + inline(read('sheds.js')) + '\n</script>');
// The QR library (|Q1179), in the page too, since the preview has no files beside it.
swap(/<script src="app\.js[^"]*"><\/script>/, '<script>\n' + inline(read('vendor/qrcode-generator-1.4.4/qrcode.js')) + '\n</script>\n<script>\n' + inline(read('app.js')) + '\n</script>');
swap(/<body>/, '<body>\n<div class="preview-bar">Preview, on the dev link: only you can open it. It reads the live docket, and what you do here (a comment, a pin) goes in the live community Sheet.</div>');
const out = path.join(ROOT, 'backend', 'Preview.html');
fs.writeFileSync(out, html);
console.log('backend/Preview.html: ' + Buffer.byteLength(html) + ' bytes');
