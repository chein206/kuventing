// @kuventing 예약 게시 — 승인된 칸 중 지금 올릴 때가 된 것만 올린다 (10-19)
//   node kuventing/sns/tools/post_due.mjs          (cld 폴더에서)  → 때가 된 칸 올리기
//   node kuventing/sns/tools/post_due.mjs --dry    → 무엇을 올릴지만 보여 주기
//
// 줄: kuventing/sns/weekly/queue.json 의 items
//   { id, type: carousel|reel, dir, files[], caption, cover?, ai?, slot(ISO +09:00), approved, approvedNote, status, url?, postedAt? }
//   status: draft(만드는 중) → ready(다 만듦) → posted / missed / failed
// 규칙
//   - approved === true && status === 'ready' 인 칸만 — approved 는 대표가 채팅으로 OK 한 칸에만 kuventing 세션이 적는다
//   - slot 이 지금보다 앞이고 90분 안쪽이면 올린다. 90분 넘게 지났으면 올리지 않고 missed 로 적는다(늦은 게시 대신 알림)
//   - 한 번에 2칸까지, 칸 사이 3분
//   - 올리기는 cld/blog-auto/pw/ig_post.mjs prep → share, 둘 다 --as=kuventing (계정이 다르면 전환, 못 하면 멈춤)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNS = path.join(HERE, '..');
const CLD = path.join(SNS, '..', '..');
const Q = path.join(SNS, 'weekly', 'queue.json');
const PW = path.join(CLD, 'blog-auto', 'pw');
const LOG = path.join(SNS, 'weekly', 'post-log');
const dry = process.argv.includes('--dry');
const LATE_MIN = 90;

// 한 번에 하나만 — 예약 작업이 겹치거나 손으로 같이 돌리면 같은 칸을 두 번 올릴 수 있다(아지 리뷰 11-16).
// 잠금이 30분 넘게 남아 있으면 앞 실행이 죽은 것으로 보고 치운다
const LOCK = path.join(SNS, 'weekly', '.post_due.lock');
const STALE_MIN = 30;
if (!dry) {
  try {
    if (fs.existsSync(LOCK) && Date.now() - fs.statSync(LOCK).mtimeMs > STALE_MIN * 60e3) fs.rmSync(LOCK, { force: true });
    fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
  } catch {
    console.log(`다른 post_due 가 도는 중(${LOCK}) — 이번엔 멈춤`);
    process.exit(0);
  }
  process.on('exit', () => { try { fs.rmSync(LOCK, { force: true }); } catch {} });
}

const q = JSON.parse(fs.readFileSync(Q, 'utf8'));
const now = Date.now();
// 임시 파일에 쓰고 바꿔 끼운다 — 쓰다 죽어도 queue.json 이 반쪽이 되지 않게
const save = () => { fs.writeFileSync(Q + '.tmp', JSON.stringify(q, null, 2) + '\n'); fs.renameSync(Q + '.tmp', Q); };

// 지난 실행이 「올리는 중」에서 죽은 칸 — 실제로 올라갔는지 모르니 다시 올리지 않고 알린다
for (const it of q.items.filter((x) => x.status === 'posting')) {
  console.log(`확인 필요 ${it.id}: 지난 실행이 올리는 중에 멈춤(${it.postingAt}) — 인스타에서 올라갔는지 보고 status 를 posted 나 ready 로 고칠 것`);
}

// 예약 작업이 도는 칸(화 · 목 12:30, 토 11:00 — 한국 시각)에 slot 이 맞는지 — 요일을 손으로 세다 하루 밀린 일이 있었다(10-19)
const RUNS = { 2: '12:30', 4: '12:30', 6: '11:00' };
for (const it of q.items.filter((x) => x.status !== 'posted' && x.status !== 'missed')) {
  const t = Date.parse(it.slot);
  // slot 이 비었거나 틀린 칸 하나 때문에 전체가 죽지 않게(toISOString 은 잘못된 날짜에 예외를 던진다)
  if (Number.isNaN(t)) { if (it.status === 'ready') console.log(`주의 ${it.id}: slot 이 비었거나 날짜가 아님(${it.slot ?? '없음'}) — 올라가지 않는다`); continue; }
  const d = new Date(t + 9 * 3600e3);   // 한국 시각
  const wd = d.getUTCDay(), hm = d.toISOString().slice(11, 16);
  if (RUNS[wd] !== hm) console.log(`주의 ${it.id}: slot ${it.slot} 는 예약 게시 시각(화 · 목 12:30, 토 11:00)이 아님 — 올라가지 않는다`);
}

const ready = q.items.filter((it) => it.approved === true && it.status === 'ready');
const due = [], missed = [];
for (const it of ready) {
  const t = Date.parse(it.slot);
  if (Number.isNaN(t)) continue;
  if (t > now + 5 * 60e3) continue;                 // 아직
  if (now - t > LATE_MIN * 60e3) missed.push(it); else due.push(it);
}
due.sort((a, z) => Date.parse(a.slot) - Date.parse(z.slot));

for (const it of missed) {
  console.log(`놓침 ${it.id} (예정 ${it.slot}) — 올리지 않음`);
  if (!dry) { it.status = 'missed'; it.missedAt = new Date().toISOString(); }
}
if (!dry) save();
if (!due.length) { console.log('올릴 칸 없음'); process.exit(0); }

fs.mkdirSync(LOG, { recursive: true });
let n = 0;
for (const it of due.slice(0, 2)) {
  const dir = path.join(CLD, it.dir);
  const files = it.files.map((f) => path.join(dir, f));
  const cap = path.join(dir, it.caption);
  for (const f of [cap, ...files, ...(it.cover ? [path.join(dir, it.cover)] : [])]) {
    if (!fs.existsSync(f)) { console.log(`파일 없음 ${f} — ${it.id} 건너뜀`); it.status = 'failed'; it.error = 'missing ' + f; save(); continue; }
  }
  if (it.status === 'failed') continue;
  console.log(`${dry ? '[연습] ' : ''}올림 ${it.id} · ${it.type} · ${files.length}개 · 예정 ${it.slot}`);
  if (dry) continue;
  if (n++ > 0) await new Promise((r) => setTimeout(r, 180e3));
  const env = { ...process.env, IG_SHOT: path.join(LOG, `${it.id}`) };
  const extra = ['--as=kuventing', ...(it.ai ? ['--ai'] : []), ...(it.cover ? [`--cover=${path.join(dir, it.cover)}`] : [])];
  // 올리기 전에 「올리는 중」으로 적어 둔다 — 공유 직후 죽어도 다음 실행이 ready 로 보고 또 올리지 않게
  it.status = 'posting'; it.postingAt = new Date().toISOString(); save();
  try {
    const a = execFileSync('node', ['ig_post.mjs', 'prep', cap, ...files, ...extra], { cwd: PW, env, encoding: 'utf8', timeout: 6 * 60e3 });
    console.log(a.trim().split('\n').slice(-4).join('\n'));
    const s = execFileSync('node', ['ig_post.mjs', 'share', '--as=kuventing'], { cwd: PW, env, encoding: 'utf8', timeout: 6 * 60e3 });
    console.log(s.trim().split('\n').slice(-4).join('\n'));
    const ok = /공유됨 true/.test(s);
    // 프로필 링크는 /kuventing/reel/… 처럼 아이디가 앞에 붙는다(10-22 릴스 10 주소를 못 적었음)
    const url = (s.match(/첫 게시물 (\/(?:[^\s/]+\/)?(?:p|reel)\/[^\s/]+\/?)/) || [])[1];
    it.status = ok ? 'posted' : 'failed';
    // 실패면 주소를 적지 않는다 — 「첫 게시물」은 직전 게시물일 수 있다(아지 리뷰 11-16)
    if (ok) { it.postedAt = new Date().toISOString(); if (url) it.url = 'https://www.instagram.com' + url; }
    else it.error = 'share 완료 문구 못 봄 — 인스타에서 올라갔는지 확인';
  } catch (e) {
    it.status = 'failed';
    it.error = String(e.stderr || e.message).split('\n').filter(Boolean).slice(-3).join(' / ');
    console.log('실패', it.id, it.error);
  }
  save();
  console.log(`결과 ${it.id}: ${it.status}${it.url ? ' ' + it.url : ''}`);
}
