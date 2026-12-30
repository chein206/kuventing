// node build.mjs — proposal.html · card.html → out/*.pdf + 확인용 png
// 글꼴 두 개는 깃에 안 넣는다(sales/fonts): BlackHanSans-Regular.ttf · PretendardVariable.woff2
import { chromium } from '../../shorts-lab/tools/pw/node_modules/playwright-core/index.mjs';
import { createRequire } from 'module'; import fs from 'fs'; import { pathToFileURL } from 'url';
const qrcode = createRequire(import.meta.url)('../app/node_modules/qrcode-generator');
const q = qrcode(0, 'M'); q.addData('https://kuventing.scpadlab.com/demo/beauty'); q.make();
const svg = q.createSvgTag({ scalable: true, margin: 0 });
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
for (const [n, W, H] of [['proposal', 794, 1123], ['card', 559, 794]]) {
  const html = fs.readFileSync(`${n}.html`, 'utf8').replace('__QR__', svg);
  fs.writeFileSync(`out/_${n}.html`, html.replace('<head>', '').replace('<meta charset="utf-8">', '<meta charset="utf-8"><base href="../">'));
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await p.goto(pathToFileURL(`out/_${n}.html`).href); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
  // 넘침 검사 — 잘린 글이 있으면 알려 준다
  const over = await p.evaluate(() => [...document.querySelectorAll('.pg')].map((g) => { const r = g.getBoundingClientRect(); return Math.round(Math.max(...[...g.querySelectorAll('*')].map((e) => e.getBoundingClientRect().bottom)) - r.bottom); }));
  await p.pdf({ path: `out/kuventing-${n}.pdf`, preferCSSPageSize: true, printBackground: true });
  const pg = await p.locator('.pg').all(); for (let i = 0; i < pg.length; i++) await pg[i].screenshot({ path: `out/${n}-${i + 1}.png` });
  console.log(n, '쪽', pg.length, '넘침(px, 0 이하 정상)', over);
}
await b.close();
