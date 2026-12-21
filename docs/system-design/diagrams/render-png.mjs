// Run after generating the SVGs. Use the same browser dependency as the E2E suite.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../../../e2e/package.json', import.meta.url))('playwright-core');
const executablePath = process.env.CHROMIUM_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  for (const name of ['erd', 'use-case', 'activity', 'sequence']) {
    const svg = fs.readFileSync(new URL(name + '.svg', import.meta.url), 'utf8');
    await page.setContent('<style>body{margin:0}</style>' + svg);
    const size = await page.locator('svg').evaluate(el => ({
      width: Math.ceil(el.width.baseVal.value), height: Math.ceil(el.height.baseVal.value)
    }));
    await page.setViewportSize(size);
    await page.evaluate(async () => {
      await document.fonts.ready;
      const labels = [...document.querySelectorAll('svg text')].filter(el => el.textContent.trim());
      const bounds = labels.map(el => el.getBoundingClientRect());
      for (const [i, a] of bounds.entries()) {
        if (a.left < -1 || a.right > innerWidth + 1 || a.top < -1 || a.bottom > innerHeight + 1)
          throw Error('Clipped label ' + labels[i].textContent);
        for (let j = 0; j < i; j++) {
          const b = bounds[j];
          if (Math.min(a.right,b.right) - Math.max(a.left,b.left) > 1 &&
              Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > 2)
            throw Error('Overlapping labels ' + labels[i].textContent + ' / ' + labels[j].textContent);
        }
      }
    });
    fs.writeFileSync(new URL(name + '.png', import.meta.url), await page.screenshot());
    console.log(name, size.width * 2, size.height * 2);
  }
} finally {
  await browser.close();
}
