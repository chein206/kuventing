// node shots.mjs — 제안서에 넣을 실제 데모 화면(뷰티)을 찍는다. 대기 · 경품 목록 · 고르기 · 결과
import { chromium } from '../../shorts-lab/tools/pw/node_modules/playwright-core/index.mjs';
const slug = process.argv[2] || 'beauty';
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 800, height: 1280 }, deviceScaleFactor: 1.5 });
p.on('pageerror', (e) => console.log('ERR', e.message));
const shot = (n) => p.screenshot({ path: `shots/${slug}-${n}.png` });
await p.goto(`https://kuventing.scpadlab.com/demo/${slug}?shoot=1`);
await p.waitForSelector('.touch'); await p.waitForTimeout(3500); await shot('1ad');
await p.click('.touch'); await p.waitForSelector('.page .big.cd'); await p.waitForTimeout(2500); await shot('2list');
await p.click('.page .big.cd'); await p.waitForSelector('.tgrid'); await p.waitForTimeout(2500);
await p.locator('.tk2:not(.used)').nth(12).click(); await p.waitForTimeout(1200); await shot('3pick');
await p.click('.rowbtn .big.cd'); await p.waitForSelector('.op3wrap .tslot.grip:not(.off)', { timeout: 15000 }); await p.waitForTimeout(500);
await p.locator('button:has-text("바로 열기")').click(); await p.waitForSelector('.res3', { timeout: 15000 }); await p.waitForTimeout(3500); await shot('4result');
await b.close();
