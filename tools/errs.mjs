// usage: node tools/errs.mjs <url> [waitMs] — load a page headless and print errors with their stacks, and the page's ready state
import { chromium } from 'playwright';
const [url, wait = '15000'] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 600)); });
p.on('pageerror', e => console.log('[pageerror]', String(e.stack || e).slice(0, 1500)));
await p.goto(url); await p.waitForTimeout(+wait);
console.log('ready:', await p.evaluate(() => window.__demo?.ready));
await b.close();
