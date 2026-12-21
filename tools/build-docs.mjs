#!/usr/bin/env node
// Собирает веб-страницы инструкций из docs/*.md.
//   docs/operator-guide.md -> cloudflare/help.html (+ картинки в cloudflare/help-img/)
//   docs/manager-guide.md  -> apps-script/ManagerGuide.html (картинки встраиваются base64, наружу не публикуются)
// Запуск из корня репозитория: node tools/build-docs.mjs
// Без внешних зависимостей: понимает заголовки, списки (в т.ч. вложенные), таблицы,
// **жирный**, _курсив_, `код`, [ссылки](url) и ![картинки](img/x.png).

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DOCS = path.join(ROOT, 'docs');

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(text, imgSrc) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  const escs = [];
  s = s.replace(/\\([\\`*_{}\[\]()#+\-.!|])/g, (_, c) => { escs.push(c); return `\u0001${escs.length - 1}\u0001`; });
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) =>
    `<img src="${esc(imgSrc(src))}" alt="${alt}" loading="lazy">`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) =>
    /^(https?:|mailto:|#)/.test(href) ? `<a href="${href}" target="_blank" rel="noopener">${t}</a>` : t);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  s = s.replace(/(^|[\s(«])_([^_]+)_(?=$|[\s.,;:!?)»])/g, '$1<i>$2</i>');
  s = s.replace(/(^|[\s(«:])\*([^*]+)\*(?=$|[\s.,;:!?)»])/g, '$1<i>$2</i>');
  s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => esc(escs[+i]));
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
  return s;
}

function slug(t, used) {
  let base = t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section';
  let s = base, n = 2;
  while (used.has(s)) s = `${base}-${n++}`;
  used.add(s);
  return s;
}

function render(md, imgSrc) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  const toc = [];
  const used = new Set();
  let i = 0;
  let title = '';

  const listRe = /^(\s*)(\d+\.|[-*])\s+(.*)$/;
  function parseList(indent) {
    const first = lines[i].match(listRe);
    const tag = /\d/.test(first[2]) ? 'ol' : 'ul';
    const items = [];
    while (i < lines.length) {
      const m = lines[i].match(listRe);
      if (!m || m[1].length < indent) break;
      if (m[1].length > indent) { items[items.length - 1] += parseList(m[1].length); continue; }
      items.push(inline(m[3], imgSrc));
      i++;
      while (i < lines.length && lines[i].trim() === '' && listRe.test(lines[i + 1] || '') &&
             (lines[i + 1].match(listRe)[1].length >= indent)) i++;
    }
    return `<${tag}>` + items.map(x => `<li>${x}</li>`).join('') + `</${tag}>`;
  }

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      const level = m[1].length;
      if (level === 1 && !title) { title = m[2].trim(); i++; continue; }
      const id = slug(m[2], used);
      if (level === 2) toc.push({ id, text: m[2] });
      out.push(`<h${level} id="${id}">${inline(m[2], imgSrc)}</h${level}>`);
      i++; continue;
    }
    if (listRe.test(line)) { out.push(parseList(line.match(listRe)[1].length)); continue; }
    if (line.trim().startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        if (!cells.every(c => /^:?-+:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      out.push('<div class="tbl"><table><thead><tr>' + head.map(c => `<th>${inline(c, imgSrc)}</th>`).join('') +
        '</tr></thead><tbody>' + body.map(r => '<tr>' + r.map(c => `<td>${inline(c, imgSrc)}</td>`).join('') + '</tr>').join('') +
        '</tbody></table></div>');
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*\|)/.test(lines[i]) && !listRe.test(lines[i])) para.push(lines[i++].trim());
    const text = para.join(' ');
    if (/^[_*]📷/.test(text)) out.push(`<p class="shot">${inline(text.replace(/^[_*]|[_*]$/g, ''), imgSrc)}</p>`);
    else if (/^!\[[^\]]*\]\([^)]+\)$/.test(text)) out.push(`<figure>${inline(text, imgSrc)}</figure>`);
    else out.push(`<p>${inline(text, imgSrc)}</p>`);
  }
  return { title, toc, html: out.join('\n') };
}

const CSS = `
.guide { max-width: 720px; margin: 0 auto; color: #333; line-height: 1.5; font-size: 14px; }
.guide h1 { font-size: 20px; margin: 4px 0 2px; }
.guide h2 { font-size: 17px; margin: 26px 0 8px; padding-top: 10px; border-top: 1px solid #e4e8ec; }
.guide h3 { font-size: 14px; margin: 16px 0 6px; color: #4A52F6; }
.guide p { margin: 6px 0; }
.guide ol, .guide ul { margin: 6px 0; padding-left: 22px; }
.guide li { margin: 3px 0; }
.guide code { background: #eef0f3; padding: 1px 4px; border-radius: 4px; font-size: 12px; }
.guide img { max-width: 100%; border: 1px solid #e4e8ec; border-radius: 8px; margin: 6px 0; }
.guide figure { margin: 8px 0; }
.guide .shot { color: #8a6d00; background: #fff8e1; border: 1px dashed #e0c060; border-radius: 8px; padding: 6px 10px; font-size: 12px; }
.guide .meta { color: #777; font-size: 12px; }
.guide .toc { background: #fff; border: 1px solid #e4e8ec; border-radius: 10px; padding: 8px 12px; margin: 12px 0; }
.guide .toc a { display: block; padding: 3px 0; color: #4A52F6; text-decoration: none; font-size: 13px; }
.guide .tbl { overflow-x: auto; }
.guide table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 13px; }
.guide th, .guide td { border: 1px solid #e4e8ec; padding: 6px 8px; text-align: left; vertical-align: top; }
.guide th { background: #f4f6f8; }
`;

function tocHtml(toc, prefix) {
  return '<nav class="toc">' + toc.map(t => `<a href="#${t.id}" data-target="${t.id}">${esc(t.text)}</a>`).join('') + '</nav>';
}

function splitMeta(html) {
  // первая строка-абзац с версией -> мелкий шрифт
  return html.replace(/^<p>(?:<i>)?(Версия[^<]*?)(?:<\/i>)?<\/p>/, '<p class="meta">$1</p>');
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

// ---------- Оператор: cloudflare/help.html ----------
{
  const outImg = path.join(ROOT, 'cloudflare', 'help-img');
  fs.rmSync(outImg, { recursive: true, force: true });
  const copied = [];
  const imgSrc = src => {
    if (/^https?:/.test(src)) return src;
    const file = path.join(DOCS, src);
    if (!fs.existsSync(file)) { console.warn('Нет картинки:', src); return src; }
    fs.mkdirSync(outImg, { recursive: true });
    const name = path.basename(src);
    fs.copyFileSync(file, path.join(outImg, name));
    copied.push(name);
    return 'help-img/' + name;
  };
  const { title, toc, html } = render(fs.readFileSync(path.join(DOCS, 'operator-guide.md'), 'utf8'), imgSrc);
  const page = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f4f6f8; margin: 0; padding: 12px; }
.back { display: inline-block; margin-bottom: 6px; color: #4A52F6; font-weight: 600; font-size: 13px; text-decoration: none; }
${CSS}
</style>
</head>
<body>
<!-- Собрано из docs/operator-guide.md командой node tools/build-docs.mjs. Не править руками. -->
<div class="guide">
<a class="back" href="info.html">← Back</a>
<h1>${esc(title)}</h1>
${tocHtml(toc)}
${splitMeta(html)}
<p style="margin-top:24px"><a class="back" href="info.html">← Back</a></p>
</div>
<script>
  if (window.Telegram && Telegram.WebApp) { Telegram.WebApp.ready(); Telegram.WebApp.expand(); }
</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(ROOT, 'cloudflare', 'help.html'), page);
  console.log('cloudflare/help.html', page.length, 'байт, картинок:', copied.length);
}

// ---------- Менеджер: apps-script/ManagerGuide.html ----------
{
  let n = 0;
  const imgSrc = src => {
    if (/^https?:/.test(src)) return src;
    const file = path.join(DOCS, src);
    if (!fs.existsSync(file)) { console.warn('Нет картинки:', src); return src; }
    n++;
    return `data:${MIME[path.extname(file).toLowerCase()] || 'image/png'};base64,` + fs.readFileSync(file).toString('base64');
  };
  const { title, toc, html } = render(fs.readFileSync(path.join(DOCS, 'manager-guide.md'), 'utf8'), imgSrc);
  // Внутри портала якорные ссылки не меняют адрес (iframe Apps Script), поэтому прокручиваем скриптом.
  const part = `<!-- Собрано из docs/manager-guide.md командой node tools/build-docs.mjs. Не править руками. -->
<style>
${CSS.replace(/\.guide/g, '#view-guide .guide')}
</style>
<div class="view" id="view-guide">
  <div class="card guide">
    <h1>${esc(title)}</h1>
    ${tocHtml(toc)}
    ${splitMeta(html)}
  </div>
</div>
<script>
  document.querySelectorAll('#view-guide .toc a').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var el = document.getElementById(a.getAttribute('data-target'));
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
</script>
`;
  fs.writeFileSync(path.join(ROOT, 'apps-script', 'ManagerGuide.html'), part);
  console.log('apps-script/ManagerGuide.html', part.length, 'байт, картинок:', n);
  if (part.length > 4_000_000) console.warn('Внимание: файл больше 4 МБ, уменьшите скриншоты.');
}
