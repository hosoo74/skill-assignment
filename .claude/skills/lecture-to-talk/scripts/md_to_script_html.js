#!/usr/bin/env node
// 대본 마크다운(윤문을 마친 것)을 대본 PDF용 HTML 조각으로 바꾼다.
//
// 사용법:
//   node md_to_script_html.js <script.md> <out.html> --kicker "2장 발표 대본" [--expect-sections 11]
//
// 입력 형식:
//   # 장 제목
//
//   ## 슬라이드 1 | 표지 | 약 30초
//   첫 문단
//
//   둘째 문단
//
// --expect-sections N: 슬라이드 구간이 N개가 아니면 실패한다.
//   윤문 과정에서 "## 슬라이드 N" 줄이 사라지거나 합쳐졌는지 잡는 용도이다.

const fs = require('fs');

const [, , mdPath, outPath, ...rest] = process.argv;
const arg = (k, d) => { const i = rest.indexOf(k); return i >= 0 && rest[i + 1] ? rest[i + 1] : d; };
if (!mdPath || !outPath) {
  console.error('usage: node md_to_script_html.js <script.md> <out.html> --kicker "..." [--expect-sections N]');
  process.exit(1);
}
const kicker = arg('--kicker', '발표 대본');
const expect = arg('--expect-sections', null);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// 윤문 결과에 섞이는 마크다운 강조·주석을 걷어 낸다.
const clean = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');

const raw = clean(fs.readFileSync(mdPath, 'utf8')).replace(/\r\n/g, '\n');
let title = '';
const sections = [];
let cur = null;
let para = [];
const flush = () => {
  if (cur && para.length) cur.paras.push(para.join(' ').replace(/\s+/g, ' ').trim());
  para = [];
};
for (const line of raw.split('\n')) {
  if (/^#\s/.test(line) && !title) { title = line.replace(/^#\s+/, '').trim(); continue; }
  if (/^##\s/.test(line)) {
    flush();
    const parts = line.replace(/^##\s+/, '').split('|').map((s) => s.trim());
    const no = (parts[0].match(/슬라이드\s*(\d+)/) || [])[1];
    if (!no) { console.error(`슬라이드 번호를 읽지 못했다: ${line}`); process.exit(2); }
    cur = { no: Number(no), title: parts[1] || '', time: parts[2] || '', paras: [] };
    sections.push(cur);
    continue;
  }
  if (!cur) continue;
  if (line.trim() === '') flush(); else para.push(line.trim());
}
flush();

if (!sections.length) { console.error('슬라이드 구간(## 슬라이드 N | …)이 없다.'); process.exit(2); }
if (expect && Number(expect) !== sections.length) {
  console.error(`슬라이드 구간이 ${sections.length}개다. ${expect}개여야 한다. 윤문 중 "## 슬라이드 N" 줄이 바뀌었는지 확인하세요.`);
  process.exit(3);
}
sections.forEach((s, i) => {
  if (s.no !== i + 1) { console.error(`슬라이드 번호가 순서대로가 아니다: ${i + 1}번째 구간이 "슬라이드 ${s.no}"`); process.exit(3); }
  if (!s.paras.length) { console.error(`슬라이드 ${s.no}에 본문이 없다.`); process.exit(3); }
});

const total = sections.reduce((n, s) => n + s.paras.join('').length, 0);
const minutes = Math.max(1, Math.round(total / 300));
const html = [
  '<header class="doc">',
  `  <div class="kicker">${esc(kicker)}</div>`,
  `  <h1>${esc(title)}</h1>`,
  `  <div class="meta">슬라이드 ${sections.length}장 · 약 ${minutes}분</div>`,
  '</header>',
  ...sections.map((s) => [
    '<section class="note">',
    `  <h2><span><span class="no">슬라이드 ${s.no}</span>${esc(s.title)}</span><span class="time">${esc(s.time)}</span></h2>`,
    ...s.paras.map((p) => `  <p>${esc(p)}</p>`),
    '</section>',
  ].join('\n')),
].join('\n') + '\n';

fs.writeFileSync(outPath, html, 'utf8');
console.log(`대본 HTML: ${outPath} (슬라이드 ${sections.length}개 구간, 본문 ${total}자)`);
