// Screenshot helper for the 3D prototype.
// Usage: node prototypes/3d/shoot.js "<query>" out.png [width height]
// Expects a static server on http://localhost:8765 serving the repo root.
const { chromium } = require('playwright');

(async () => {
  const [query, out, w = 1600, h = 1000] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: +w, height: +h } });
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(`http://localhost:8765/prototypes/3d/index.html?${query}`);
  try {
    await page.waitForFunction('window.__ready === true', null, { timeout: 180000 });
  } finally {
    if (errs.length) console.log(errs.slice(0, 8).join('\n'));
  }
  await page.screenshot({ path: out });
  await browser.close();
})();
