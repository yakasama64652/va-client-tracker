// Runs only inside Vercel's build container (see vercel.json's
// "buildCommand") — minifies the top-level .html pages IN PLACE in that
// ephemeral checkout so what actually ships is a single dense line
// instead of the fully-commented, readable source. Never touches the
// git-tracked working copy: the build container is discarded after
// each deploy, so the repo (and every future edit) stays on the
// readable version.
const fs = require('fs');
const path = require('path');
const { minify } = require('html-minifier-terser');

const ROOT = path.join(__dirname, '..');

const MINIFY_OPTS = {
  collapseWhitespace: true,
  removeComments: true,
  removeRedundantAttributes: true,
  removeScriptTypeAttributes: true,
  removeStyleLinkTypeAttributes: true,
  useShortDoctype: true,
  minifyCSS: true,
  minifyJS: true,
};

async function run() {
  const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
  for (const file of files) {
    const filePath = path.join(ROOT, file);
    const src = fs.readFileSync(filePath, 'utf8');
    try {
      const min = await minify(src, MINIFY_OPTS);
      fs.writeFileSync(filePath, min, 'utf8');
      console.log(`minified ${file}: ${src.length} -> ${min.length} bytes`);
    } catch (e) {
      // Never let a minification hiccup take the site down — ship the
      // page unminified rather than fail the whole build.
      console.error(`minify failed for ${file}, shipping unminified:`, e.message);
    }
  }
}

run().catch(e => { console.error(e); process.exit(1); });
