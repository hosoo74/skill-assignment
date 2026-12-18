#!/usr/bin/env node
// 본문 HTML 조각을 디자인(CSS)에 끼워 PDF로 만든다. Chrome 또는 Edge 헤드리스를 사용한다.
//
// 사용법:
//   node build_pdf.js <body.html> <out.pdf> --type slides|script --title "제목"
//
// 환경 변수 CHROME_PATH로 브라우저 경로를 직접 지정할 수 있다.
// 끝나면 슬라이드 수 / 대본 글자 수와 예상 발표 시간을 출력하고, 기준을 벗어나면 경고한다.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const [, , bodyPath, outPdf, ...rest] = process.argv;
const arg = (k, d) => { const i = rest.indexOf(k); return i >= 0 && rest[i + 1] ? rest[i + 1] : d; };
const type = arg('--type', 'slides');
const title = arg('--title', '');
if (!bodyPath || !outPdf || !['slides', 'script'].includes(type)) {
  console.error('usage: node build_pdf.js <body.html> <out.pdf> --type slides|script --title "제목"');
  process.exit(1);
}

const body = fs.readFileSync(bodyPath, 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'assets', `${type}.css`), 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'build_pdf_'));
const htmlPath = path.join(tmp, 'doc.html');
fs.writeFileSync(htmlPath, html, 'utf8');

function findBrowser() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return c.find((p) => fs.existsSync(p));
}
const browser = findBrowser();
if (!browser) { console.error('Chrome/Edge를 찾지 못했다. CHROME_PATH를 지정하세요.'); process.exit(2); }

fs.mkdirSync(path.dirname(path.resolve(outPdf)), { recursive: true });
// 옛 PDF가 남아 있으면 "생성됨"으로 착각하므로 먼저 지운다. PDF 뷰어에서 열려 있으면 지울 수 없다.
try { fs.rmSync(outPdf, { force: true }); }
catch (e) {
  console.error(`기존 PDF를 덮어쓸 수 없다: ${outPdf}\nPDF 뷰어에서 이 파일을 닫은 뒤 다시 실행하세요. (${e.code || e.message})`);
  process.exit(4);
}
const r = spawnSync(browser, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-pdf-header-footer',
  `--user-data-dir=${path.join(tmp, 'profile')}`,
  `--print-to-pdf=${path.resolve(outPdf)}`,
  'file:///' + htmlPath.replace(/\\/g, '/'),
], { encoding: 'utf8', timeout: 120000 });
fs.rmSync(tmp, { recursive: true, force: true });

if (!fs.existsSync(outPdf)) { console.error('PDF 생성 실패', r.stderr || ''); process.exit(3); }
console.log(`생성: ${outPdf} (${Math.round(fs.statSync(outPdf).size / 1024)}KB)`);

// 슬라이드 글 넘침 검사: 같은 HTML을 열어 각 슬라이드 안 요소가 아래쪽 여백(666px, 쪽 번호 배지 위)을 넘는지 본다.
function overflowSlides() {
  const t2 = fs.mkdtempSync(path.join(os.tmpdir(), 'build_pdf_chk_'));
  const probe = `<script>window.addEventListener('load',function(){var r=[];document.querySelectorAll('.slide').forEach(function(s,i){var top=s.getBoundingClientRect().top;var m=0;s.querySelectorAll('*').forEach(function(e){if(e.closest('.source'))return;var b=e.getBoundingClientRect().bottom-top;if(b>m)m=b});if(m>666||s.scrollWidth>s.clientWidth+2)r.push((i+1)+'('+Math.round(m)+'px)')});document.body.innerHTML='<pre id="r">OVERFLOW['+r.join(',')+']</pre>'})</script>`;
  const p = path.join(t2, 'chk.html');
  fs.writeFileSync(p, html.replace('</body>', probe + '</body>'), 'utf8');
  const rr = spawnSync(browser, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--virtual-time-budget=4000', '--dump-dom',
    `--user-data-dir=${path.join(t2, 'profile')}`, 'file:///' + p.replace(/\\/g, '/'),
  ], { encoding: 'utf8', timeout: 120000 });
  fs.rmSync(t2, { recursive: true, force: true });
  const m = (rr.stdout || '').match(/OVERFLOW\[([^\]]*)\]/);
  return m ? m[1] : null;
}

// 분량 점검
if (type === 'slides') {
  const n = (body.match(/<section[^>]*class="[^"]*\bslide\b/g) || []).length;
  console.log(`슬라이드 ${n}장`);
  if (n < 9 || n > 12) console.warn(`경고: 슬라이드는 9~12장이어야 한다 (현재 ${n}장)`);
  const ov = overflowSlides();
  if (ov === null) console.warn('경고: 글 넘침 검사를 실행하지 못했다. 눈으로 확인해야 한다.');
  else if (ov) console.warn(`경고: 글이 아래 여백을 넘는 슬라이드: ${ov} → 글을 줄이거나 슬라이드를 나눈다.`);
  else console.log('글 넘침 검사: 통과');
} else {
  const text = body.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const n = text.length;
  const CPM = 300; // 격식체 발표 속도: 분당 약 300자(공백 포함)
  console.log(`대본 ${n}자, 예상 ${(n / CPM).toFixed(1)}분`);
  if (n > 3000) console.warn('경고: 10분(약 3,000자)을 넘는다. 줄여야 한다.');
  else if (n < 2000) console.warn('경고: 7분 미만이다. 필요하면 설명을 보강한다.');
}
