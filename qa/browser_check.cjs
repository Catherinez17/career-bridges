const { chromium } = require('/Users/zyq/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
  await page.goto('http://127.0.0.1:8765/site/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !document.querySelector('#answer-title').textContent.includes('Loading'));

  const desktop = await page.evaluate(() => ({
    title: document.title,
    answer: document.querySelector('#answer-title').textContent,
    routes: document.querySelectorAll('.route-row').length,
    tradeoffMarks: document.querySelectorAll('#tradeoff-chart .mark').length,
    matrixCells: document.querySelectorAll('.matrix-cell').length,
    sensitivityLines: document.querySelectorAll('#sensitivity-chart polyline').length,
    bodyOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  await page.screenshot({ path: 'qa/desktop.png', fullPage: true });

  await page.locator('.target-tab').nth(1).click();
  const selectedTarget = await page.locator('.target-tab[aria-selected="true"]').textContent();
  const updatedAnswer = await page.locator('#answer-title').textContent();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const mobile = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    routeGridOverflow: Math.max(...[...document.querySelectorAll('.route-graphic')].map((el) => el.scrollWidth - el.clientWidth)),
  }));
  await page.screenshot({ path: 'qa/mobile.png', fullPage: true });

  console.log(JSON.stringify({ desktop, selectedTarget, updatedAnswer, mobile, errors }, null, 2));
  await browser.close();
  if (errors.length || desktop.routes !== 3 || desktop.tradeoffMarks < 2 || desktop.matrixCells < 12 || desktop.sensitivityLines < 2 || mobile.bodyOverflow > 1) {
    process.exitCode = 1;
  }
})();
