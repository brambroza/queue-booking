/**
 * Converts the generated English manuals (user-manual-{admin,customer}-en.html)
 * into Word files: public/docs/user-manual-{admin,customer}-en.docx.
 * Run through build-user-manual-en.sh, which supplies `docx` and `node-html-parser`
 * from a temporary folder (they are not dependencies of the app). Images are
 * cropped and converted with macOS `sips`, because Word cannot show WebP.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const D = require('docx');
const { parse } = require('node-html-parser');

const HERE = __dirname;
const OUT_DIR = path.join(HERE, '../../public/docs');
const TMP = process.argv[2];
if (!TMP) throw new Error('usage: node user-manual-docx.cjs <temp folder>');

const CONTENT_MM = 176;
const CONTENT_DXA = 9978;
const GREEN = '0A6B3D';
const MUTED = '56655D';
const LINE = 'D6E1DA';
const FONT = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Arial', cs: 'Tahoma' };
const mmPx = (mm) => Math.round((mm / 25.4) * 96);

const border = { style: D.BorderStyle.SINGLE, size: 4, color: LINE };
const none = { style: D.BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const allBorders = (b) => ({ top: b, bottom: b, left: b, right: b });
const margins = { top: 70, bottom: 70, left: 120, right: 120 };

let imageCount = 0;
/** Crops `file` to a box of `wMm` x `hMm` (offsets in mm at that width) and returns an ImageRun. */
function image(file, wMm, hMm, { up = 0, position = 'top', alt = '' } = {}) {
  const src = path.resolve(HERE, file);
  const info = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', src]).toString();
  const W = Number(/pixelWidth: (\d+)/.exec(info)[1]);
  const H = Number(/pixelHeight: (\d+)/.exec(info)[1]);
  const perMm = W / wMm;
  const top = Math.round(up * perMm);
  const cropH = Math.min(H - top, Math.round(hMm * perMm));
  const pct = /(\d+)%/.exec(position);
  const free = H - top - cropH;
  const offset = top + Math.round(position.startsWith('bottom') ? free : pct ? (free * Number(pct[1])) / 100 : 0);

  const id = ++imageCount;
  const full = path.join(TMP, `full-${id}.png`);
  const out = path.join(TMP, `img-${id}.jpg`);
  execFileSync('sips', ['-s', 'format', 'png', src, '--out', full]);
  if (cropH < H) execFileSync('sips', ['--cropOffset', String(offset), '0', '-c', String(cropH), String(W), full]);
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', '--resampleWidth', String(Math.min(W, 1500)), full, '--out', out]);
  return new D.ImageRun({
    type: 'jpg',
    data: fs.readFileSync(out),
    transformation: { width: mmPx(wMm), height: Math.round((mmPx(wMm) * cropH) / W) },
    altText: { title: alt, description: alt, name: `Figure ${id}` },
  });
}

/** Inline HTML → Word runs. Thai on-screen labels keep their green tint. */
function runs(node, style = {}) {
  return node.childNodes.flatMap((n) => {
    if (n.nodeType === 3) {
      const text = n.text.replace(/\s+/g, ' ');
      return text ? [new D.TextRun({ text, font: FONT, ...style })] : [];
    }
    if (n.classList?.contains('th')) {
      return runs(n, { ...style, color: GREEN, shading: { type: D.ShadingType.CLEAR, color: 'auto', fill: 'E4F5EC' } });
    }
    return runs(n, n.tagName === 'B' ? { ...style, bold: true, boldComplexScript: true } : style);
  });
}

const para = (node, opts = {}, style = {}) => new D.Paragraph({ spacing: { after: 120, line: 276 }, ...opts, children: runs(node, style) });

/** Single-cell shaded box for notes and warnings. */
const box = (node, fill, color) =>
  para(node, {
    shading: { type: D.ShadingType.CLEAR, color: 'auto', fill },
    border: allBorders({ style: D.BorderStyle.SINGLE, size: 4, color: fill, space: 6 }),
    indent: { left: 140, right: 140 },
    spacing: { before: 160, after: 200, line: 276 },
    keepLines: true,
  }, { color });

/** Column widths (DXA) that add up to the content width. */
function widths(table, count) {
  const has = (c) => table.classList.contains(c);
  let w;
  if (has('roles')) w = [0, 1531, 1531, 1531];
  else if (has('three')) w = [2835, 3500, 0];
  else if (has('two')) w = [3515, 0];
  else if (has('words')) w = [2300, 2689, 2300, 0];
  else if (count === 2) w = [3700, 0];
  else w = [3000, 3900, 0];
  const rest = CONTENT_DXA - w.reduce((a, b) => a + b, 0);
  return w.map((x) => x || rest);
}

/** HTML data table → Word table with a repeating header row. */
function table(node) {
  const rows = node.querySelectorAll('tr');
  const cols = widths(node, rows[0].querySelectorAll('th').length);
  return new D.Table({
    width: { size: CONTENT_DXA, type: D.WidthType.DXA },
    columnWidths: cols,
    layout: D.TableLayoutType.FIXED,
    rows: rows.map((r, ri) => new D.TableRow({
      tableHeader: ri === 0,
      cantSplit: true,
      children: r.querySelectorAll('th,td').map((c, ci) => new D.TableCell({
        width: { size: cols[ci], type: D.WidthType.DXA },
        borders: allBorders(border),
        margins,
        shading: ri === 0 ? { type: D.ShadingType.CLEAR, color: 'auto', fill: GREEN } : undefined,
        children: [para(c, { spacing: { after: 0, line: 264 }, keepNext: ri === 0 }, { size: 20, sizeComplexScript: 20, ...(ri === 0 ? { bold: true, color: 'FFFFFF' } : {}) })],
      })),
    })),
  });
}

const caption = (node, opts = {}) => para(node, { spacing: { before: 60, after: 200 }, ...opts }, { size: 18, sizeComplexScript: 18, color: MUTED });
const spacer = () => new D.Paragraph({ spacing: { after: 80, line: 120, lineRule: D.LineRuleType.EXACT }, children: [] });

/** Wide screenshot with its caption. */
function figure(node) {
  const img = node.querySelector('img');
  const h = Number(/max-height:(\d+)mm/.exec(node.querySelector('.crop').getAttribute('style'))[1]);
  const up = Number(/margin-top:-(\d+)mm/.exec(img.getAttribute('style') ?? '')?.[1] ?? 0);
  const cap = node.querySelector('figcaption');
  return [
    new D.Paragraph({ keepNext: true, spacing: { before: 120, after: 0 }, children: [image(img.getAttribute('src'), CONTENT_MM, h, { up, alt: cap.text })] }),
    caption(cap),
  ];
}

/** Three phone screenshots side by side, captions in the same cells. */
function phones(node) {
  const figs = node.querySelectorAll('figure');
  const w = CONTENT_DXA / figs.length;
  return [new D.Table({
    width: { size: CONTENT_DXA, type: D.WidthType.DXA },
    columnWidths: figs.map(() => w),
    layout: D.TableLayoutType.FIXED,
    borders: { ...allBorders(none), insideHorizontal: none, insideVertical: none },
    rows: [new D.TableRow({
      cantSplit: true,
      children: figs.map((f) => {
        const img = f.querySelector('img');
        const cap = f.querySelector('figcaption');
        const position = /object-position:([^;]+)/.exec(img.getAttribute('style'))[1];
        return new D.TableCell({
          width: { size: w, type: D.WidthType.DXA },
          borders: allBorders(none),
          margins: { top: 60, bottom: 60, left: 60, right: 60 },
          children: [
            new D.Paragraph({ keepNext: true, spacing: { after: 0 }, children: [image(img.getAttribute('src'), 55, 115, { position, alt: cap.text })] }),
            caption(cap, { spacing: { before: 60, after: 0 } }),
          ],
        });
      }),
    })],
  }), spacer()];
}

/** Support contact block at the end of each manual. */
function contact(node) {
  const [c1, c2, c3] = [1300, 3689, 1300];
  const cols = [c1, c2, c3, CONTENT_DXA - c1 - c2 - c3];
  const fill = { type: D.ShadingType.CLEAR, color: 'auto', fill: 'F1F7F3' };
  return [
    new D.Paragraph({ keepNext: true, spacing: { before: 280, after: 100 }, children: runs(node.querySelector('h2'), { bold: true, size: 26 }) }),
    new D.Table({
      width: { size: CONTENT_DXA, type: D.WidthType.DXA },
      columnWidths: cols,
      layout: D.TableLayoutType.FIXED,
      rows: node.querySelectorAll('tr').map((r) => new D.TableRow({
        cantSplit: true,
        children: r.querySelectorAll('td').map((c, i) => {
          const span = Number(c.getAttribute('colspan') ?? 1);
          return new D.TableCell({
            columnSpan: span,
            width: { size: cols.slice(i, i + span).reduce((a, b) => a + b, 0), type: D.WidthType.DXA },
            borders: allBorders(border),
            shading: fill,
            margins,
            children: [para(c, { spacing: { after: 0 } }, i % 2 === 0 ? { color: MUTED } : {})],
          });
        }),
      })),
    }),
  ];
}

let listInstance = 0;
/** One block-level HTML element → Word blocks. */
function block(node) {
  if (node.nodeType !== 1) return [];
  const is = (c) => node.classList.contains(c);
  if (node.tagName === 'H3') return [new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: runs(node) })];
  if (node.tagName === 'P') return [para(node)];
  if (node.tagName === 'OL' || node.tagName === 'UL') {
    const instance = ++listInstance;
    const reference = node.tagName === 'OL' ? 'steps' : 'bullets';
    return node.querySelectorAll('li').map((li) => para(li, { numbering: { reference, level: 0, instance }, spacing: { after: 70, line: 276 }, keepLines: true }));
  }
  if (is('sub-sec')) return node.childNodes.flatMap(block);
  if (is('note')) return [box(node, 'F1F7F3', '14211A')];
  if (is('warn')) return [box(node, 'FDF1DC', '6B3E03')];
  if (is('phones')) return phones(node);
  if (is('contact')) return contact(node);
  if (node.tagName === 'TABLE') return [table(node), spacer()];
  if (node.tagName === 'FIGURE') return figure(node);
  throw new Error(`No Word mapping for <${node.tagName} class="${node.getAttribute('class')}">`);
}

const line = (text, style, spacing = {}) => new D.Paragraph({ spacing, children: [new D.TextRun({ text, font: FONT, ...style })] });
const pageBreak = () => new D.Paragraph({ children: [new D.PageBreak()] });

/** Builds one manual and writes the .docx. */
async function build(who) {
  const root = parse(fs.readFileSync(path.join(HERE, `user-manual-${who}-en.html`), 'utf8'));
  const cover = root.querySelector('.cover');
  const text = (sel) => cover.querySelector(sel).text;
  const title = text('h1');
  const toc = root.querySelector('.toc');

  const children = [
    new D.Paragraph({ children: [image(cover.querySelector('img').getAttribute('src'), 30, 30, { alt: 'GoAlong logo' })] }),
    line(text('.name'), { bold: true, size: 26 }, { before: 120 }),
    new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: [new D.TextRun({ text: title, font: FONT })] }),
    line(text('.product'), { bold: true, size: 30, color: GREEN }),
    line(text('.sub'), { size: 28, color: MUTED }, { before: 120, after: 700 }),
    ...cover.querySelectorAll('.intro p').map((x) => para(x)),
    new D.Paragraph({
      spacing: { before: 2800 },
      border: { top: { style: D.BorderStyle.SINGLE, size: 4, color: LINE, space: 8 } },
      tabStops: [{ type: D.TabStopType.RIGHT, position: CONTENT_DXA }],
      children: cover.querySelectorAll('.foot span').map((s, i) => new D.TextRun({ text: `${i ? '\t' : ''}${s.text}`, font: FONT, color: MUTED })),
    }),
    pageBreak(),
    line('Contents', { bold: true, size: 40, color: GREEN }, { after: 160 }),
    ...toc.querySelectorAll('li').flatMap((li) => {
      const a = li.querySelector('a');
      return [
        new D.Paragraph({ keepNext: true, spacing: { before: 160, after: 30 }, children: [new D.InternalHyperlink({ anchor: a.getAttribute('href').slice(1), children: [new D.TextRun({ text: a.text, font: FONT, bold: true, size: 24 })] })] }),
        para(li.querySelector('p'), { spacing: { after: 80 } }, { color: MUTED, size: 20 }),
      ];
    }),
    ...toc.childNodes.filter((n) => n.tagName === 'P').map((n) => para(n, { spacing: { before: 300 } }, { color: MUTED, size: 20 })),
    ...root.querySelectorAll('section.ch').flatMap((ch, index) => [
      new D.Paragraph({
        heading: D.HeadingLevel.HEADING_1,
        pageBreakBefore: index === 0, // later chapters flow on, so no page is left nearly empty
        children: [new D.Bookmark({ id: ch.getAttribute('id'), children: runs(ch.querySelector('h2')) })],
      }),
      ...ch.childNodes.filter((n) => n.tagName !== 'H2').flatMap(block),
    ]),
  ];

  const heading = (size, color, before, after) => ({
    run: { font: FONT, size, bold: true, color },
    paragraph: { spacing: { before, after }, keepNext: true },
  });
  const level = (format, symbol) => [{ level: 0, format, text: symbol, alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 440, hanging: 340 } } } }];
  const doc = new D.Document({
    title: `QueueBooking ${title}`,
    creator: 'GoAlong Co., Ltd.',
    lastModifiedBy: 'GoAlong Co., Ltd.',
    description: text('.sub'),
    styles: {
      default: {
        document: { run: { font: FONT, size: 22, color: '14211A', language: { value: 'en-GB', bidirectional: 'th-TH' } } },
        title: heading(72, '14211A', 1900, 60),
        heading1: heading(40, GREEN, 480, 200),
        heading2: heading(26, '14211A', 260, 100),
      },
    },
    numbering: { config: [
      { reference: 'steps', levels: level(D.LevelFormat.DECIMAL, '%1.') },
      { reference: 'bullets', levels: level(D.LevelFormat.BULLET, '•') },
    ] },
    sections: [{
      properties: { titlePage: true, page: { size: { width: 11906, height: 16838 }, margin: { top: 964, bottom: 1021, left: 964, right: 964, footer: 480 } } },
      footers: {
        first: new D.Footer({ children: [new D.Paragraph({ children: [] })] }),
        default: new D.Footer({ children: [new D.Paragraph({
          tabStops: [{ type: D.TabStopType.RIGHT, position: CONTENT_DXA }],
          children: [
            new D.TextRun({ text: 'GoAlong Co., Ltd. · QueueBooking', font: FONT, size: 17, color: MUTED }),
            new D.TextRun({ children: ['\t', D.PageNumber.CURRENT], font: FONT, size: 17, color: MUTED }),
          ],
        })] }),
      },
      children,
    }],
  });
  const out = path.join(OUT_DIR, `user-manual-${who}-en.docx`);
  fs.writeFileSync(out, await D.Packer.toBuffer(doc));
  console.log(`wrote public/docs/${path.basename(out)} (${(fs.statSync(out).size / 1e6).toFixed(1)}M)`);
}

(async () => {
  for (const who of ['admin', 'customer']) await build(who);
})();
