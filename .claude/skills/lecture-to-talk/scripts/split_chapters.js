#!/usr/bin/env node
// 교안(.ipynb)을 장(최상위 제목) 단위로 나눠 마크다운 파일로 저장하고,
// 발표 대상 장 목록(chapters.json)을 만든다.
//
// 사용법:
//   node split_chapters.js <notebook.ipynb> <outDir> [--include 3,5] [--exclude 4]
//
// 장 번호는 노트북에 나온 순서(1부터)이다. 예: 1장=목차, 2장부터 본문.
// 기본 규칙: 1장(목차)과 제목에 '교양'·'과제'·'회고'·'출처'가 들어간 장은 발표 대상에서 뺀다.

const fs = require('fs');
const path = require('path');

const [, , nbPath, outDir, ...rest] = process.argv;
if (!nbPath || !outDir) {
  console.error('usage: node split_chapters.js <notebook.ipynb> <outDir> [--include N,N] [--exclude N,N]');
  process.exit(1);
}
const opt = (k) => {
  const i = rest.indexOf(k);
  return i >= 0 && rest[i + 1] ? rest[i + 1].split(',').map((s) => Number(s.trim())) : [];
};
const include = opt('--include');
const exclude = opt('--exclude');
const SKIP_TITLE = /교양|과제|회고|출처/;

const nb = JSON.parse(fs.readFileSync(nbPath, 'utf8'));
const cells = nb.cells || [];
const src = (c) => (Array.isArray(c.source) ? c.source.join('') : c.source || '');

// 셀을 하나의 줄 목록으로 편다. 코드 셀은 펜스로 감싸고, 텍스트 출력은 짧게 붙인다.
const lines = [];
for (const c of cells) {
  if (c.cell_type === 'markdown') {
    let inFence = false;
    for (const ln of src(c).split('\n')) {
      if (/^\s*```/.test(ln)) inFence = !inFence;
      lines.push({ text: ln, heading: !inFence && /^#{1,6}\s/.test(ln) });
    }
    lines.push({ text: '', heading: false });
  } else if (c.cell_type === 'code') {
    lines.push({ text: '```python', heading: false });
    src(c).split('\n').forEach((ln) => lines.push({ text: ln, heading: false }));
    lines.push({ text: '```', heading: false });
    for (const o of c.outputs || []) {
      const t = o.text ? [].concat(o.text).join('') : o.data && o.data['text/plain'] ? [].concat(o.data['text/plain']).join('') : '';
      if (t) {
        lines.push({ text: '(실행 결과)', heading: false });
        lines.push({ text: '```', heading: false });
        lines.push({ text: t.length > 600 ? t.slice(0, 600) + ' …' : t.trimEnd(), heading: false });
        lines.push({ text: '```', heading: false });
      }
    }
    lines.push({ text: '', heading: false });
  }
}

const levelOf = (t) => t.match(/^#+/)[0].length;
const counts = {};
lines.forEach((l) => {
  if (l.heading) counts[levelOf(l.text)] = (counts[levelOf(l.text)] || 0) + 1;
});
// 장 수준 = 제목이 3개 이상 나오는 가장 얕은 수준 (없으면 2)
const chapterLevel = Object.keys(counts).map(Number).sort((a, b) => a - b).find((lv) => counts[lv] >= 3) || 2;

const chapters = [];
let cur = null;
for (const l of lines) {
  if (l.heading && levelOf(l.text) <= chapterLevel) {
    if (levelOf(l.text) < chapterLevel) {
      cur = null; // 장보다 높은 수준(문서 제목)은 건너뛴다
      continue;
    }
    cur = { title: l.text.replace(/^#+\s*/, '').trim(), body: [], sections: [] };
    chapters.push(cur);
  } else if (cur) {
    if (l.heading && levelOf(l.text) === chapterLevel + 1) cur.sections.push(l.text.replace(/^#+\s*/, '').trim());
    cur.body.push(l.text);
  }
}

fs.mkdirSync(outDir, { recursive: true });
const slug = (s) => s.replace(/^[IVXLC]+\.\s*/i, '').replace(/\[[^\]]*\]/g, '').replace(/[^0-9A-Za-z가-힣]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);

const result = chapters.map((ch, i) => {
  const no = i + 1;
  let presentable = true;
  let reason = '';
  if (no === 1) { presentable = false; reason = '1장은 전체 목차'; }
  else if (SKIP_TITLE.test(ch.title)) { presentable = false; reason = '교양/과제/회고/출처 장'; }
  if (include.includes(no)) { presentable = true; reason = '--include'; }
  if (exclude.includes(no)) { presentable = false; reason = '--exclude'; }

  // 이미지는 태그 대신 표시만 남긴다 (스킬은 그림을 새로 그린다)
  const text = ch.body.join('\n').replace(/!\[([^\]]*)\]\([^)]*\)/g, '[그림: $1]').replace(/\n{3,}/g, '\n\n').trim();
  const file = `ch${String(no).padStart(2, '0')}.md`;
  fs.writeFileSync(path.join(outDir, file), `# ${ch.title}\n\n${text}\n`, 'utf8');
  return { no, title: ch.title, slug: slug(ch.title), presentable, reason, sections: ch.sections, chars: text.length, file };
});

fs.writeFileSync(path.join(outDir, 'chapters.json'), JSON.stringify(result, null, 2), 'utf8');
console.log(`장 수준: ${'#'.repeat(chapterLevel)} / 장 ${result.length}개`);
for (const r of result) {
  console.log(`${r.presentable ? '발표' : '제외'}  ${r.no}장  ${r.title}  (${r.chars}자, 절 ${r.sections.length}개)${r.reason ? '  - ' + r.reason : ''}`);
}
