#!/usr/bin/env node
/*
 * probe.mjs - facts about the text of a spec set, for a spec review.
 *
 * The probe judges nothing. It reports facts (long sentences, links, keyword
 * uses, why-lines, near-duplicate sentences, ...) and the reviewing agent
 * decides, against the spec set's CURRENT spec.md, which fact is a defect.
 *
 * Every parameter that encodes a rule (word limit, non-requirement headings,
 * escape phrases, labels, reference files, keywords) is read from spec.md at
 * run time and printed with its source line. When spec.md changes a rule, the
 * probe follows without a code edit; when it cannot find a parameter it says
 * so, and the agent passes the value by flag.
 *
 * Usage:
 *   node probe.mjs <spec-dir> [--only p1,p2] [--spec spec.md]
 *        [--max-words N] [--nonreq "Context,About"]
 *        [--reference "README.md,glossary.md"] [--glossary glossary.md]
 *        [--escape "if necessary|where possible"] [--why "*Why:*"]
 *        [--pointer "*See also:*"] [--dup 0.6] [--long-line 100]
 *
 * Example lines keep the kind of their section; the duplicates probe skips them.
 *
 * Probes: params files outline sentences keywords why pointers emphasis
 *         escape tense passive pronouns condition glossary rule-refs
 *         markdown duplicates
 */
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------- args
function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) o[k] = true;
      else { o[k] = v; i++; }
    } else o._.push(a);
  }
  return o;
}
const opts = parseArgs(process.argv.slice(2));
if (!opts._[0] || opts.help) {
  console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
  process.exit(opts._[0] ? 0 : 2);
}
const dir = path.resolve(opts._[0]);
const only = opts.only ? new Set(String(opts.only).split(',')) : null;
const want = (p) => !only || only.has(p);
const read = (f) => fs.readFileSync(f, 'utf8');
const rel = (f) => path.relative(dir, f) || path.basename(f);

// ------------------------------------------------- derive rule parameters
const specFile = path.resolve(dir, opts.spec || 'spec.md'); // --spec may point outside the set
const specText = fs.existsSync(specFile) ? read(specFile) : '';
const specLines = specText.split('\n');
const params = [];

// Numbered rules of spec.md: number -> {line, text}
const numberedRules = new Map();
{
  let cur = null;
  specLines.forEach((l, i) => {
    const m = l.match(/^\s{0,3}(\d+)\.\s+(.*)$/);
    if (m) { cur = { n: +m[1], line: i + 1, text: m[2] }; numberedRules.set(cur.n, cur); return; }
    if (/^#/.test(l)) { cur = null; return; }
    if (cur && l.trim()) cur.text += ' ' + l.trim();
  });
}
function findInSpec(re) {
  for (const [, r] of numberedRules) { const m = r.text.match(re); if (m) return { m, line: r.line, rule: r.n }; }
  for (let i = 0; i < specLines.length; i++) { const m = specLines[i].match(re); if (m) return { m, line: i + 1 }; }
  return null;
}
function param(name, flag, derive, fallback) {
  if (opts[flag] !== undefined && opts[flag] !== true) {
    params.push({ name, value: opts[flag], source: `--${flag}` }); return opts[flag];
  }
  const d = specText ? derive() : null;
  if (d && d.value !== undefined && d.value !== null && !(Array.isArray(d.value) && !d.value.length)) {
    params.push({ name, value: d.value, source: `${rel(specFile)}:${d.line}${d.rule ? ` (rule ${d.rule})` : ''}` });
    return d.value;
  }
  params.push({ name, value: fallback, source: fallback == null ? 'NOT FOUND - probe skipped, pass the flag' : 'NOT FOUND - default used, verify against spec.md' });
  return fallback;
}

const maxWords = (() => {
  const v = param('max words per sentence', 'max-words', () => {
    const f = findInSpec(/\bover\s+(\d+)\s+words\b/i) || findInSpec(/\b(\d+)\s+words\b/i);
    return f && { value: +f.m[1], line: f.line, rule: f.rule };
  }, null);
  return v == null ? null : +v;
})();
const nonreq = (() => {
  const v = param('non-requirement headings', 'nonreq', () => {
    const vals = []; let line;
    specLines.forEach((l, i) => { for (const m of l.matchAll(/headed\s+`([^`]+)`/gi)) { if (!vals.includes(m[1])) vals.push(m[1]); line ??= i + 1; } });
    return { value: vals, line };
  }, ['Context', 'About']);
  return (Array.isArray(v) ? v : String(v).split(',')).map((s) => s.trim().toLowerCase());
})();
const referenceFiles = (() => {
  const v = param('reference files', 'reference', () => {
    const f = findInSpec(/reference files?/i);
    if (!f || f.rule === undefined) return null;
    const r = numberedRules.get(f.rule);
    const vals = [...new Set([...r.text.matchAll(/\b([A-Za-z0-9_-]+\.md)\b/g)].map((m) => m[1]))];
    return { value: vals, line: r.line, rule: r.n };
  }, ['README.md', 'glossary.md']);
  return Array.isArray(v) ? v : String(v).split(',').map((s) => s.trim());
})();
// A label is read from the sentence that names its line kind ("why-line", "example line").
function labelFor(kind) {
  const re = new RegExp(`${kind}[^.]*?labell?ed\\s+\`([^\`]+)\``, 'i');
  return () => { const f = findInSpec(re); return f && { value: f.m[1], line: f.line, rule: f.rule }; };
}
const whyLabel = param('why-line label', 'why', labelFor('why-line'), '*Why:*');
const exampleLabel = param('example line label', 'example', labelFor('example line'), null);
const pointerFormat = param('pointer line format', 'pointer', () => {
  const f = findInSpec(/reading\s+`([^`]+)`/i);
  return f && { value: f.m[1], line: f.line, rule: f.rule };
}, '*See also:* [Title](./file.md)');
const pointerLabel = String(pointerFormat).split(' [')[0];
const escapes = (() => {
  const v = param('escape phrases', 'escape', () => {
    const f = findInSpec(/escape/i);
    if (!f) return null;
    const text = f.rule !== undefined ? numberedRules.get(f.rule).text : specLines[f.line - 1];
    const vals = [...text.matchAll(/(?<![*\w])\*([^*\n]+?)\*(?![*\w])/g)].map((m) => m[1].trim());
    return { value: vals, line: f.line, rule: f.rule };
  }, []);
  return (Array.isArray(v) ? v : String(v).split('|')).map((s) => s.trim()).filter(Boolean);
})();
const keywordDefs = (() => {
  const v = param('keywords defined', 'keywords', () => {
    const vals = []; let line;
    let inKw = false;
    specLines.forEach((l, i) => {
      if (/^#+\s/.test(l)) inKw = /keyword/i.test(l);
      const m = inKw && l.match(/^\s*-\s*`([A-Z][A-Z ]*[A-Z])`/);
      if (m) { vals.push(m[1]); line ??= i + 1; }
    });
    return { value: vals, line };
  }, ['MUST', 'MUST NOT', 'SHOULD', 'SHOULD NOT', 'MAY']);
  return Array.isArray(v) ? v : String(v).split(',').map((s) => s.trim());
})();
const glossaryName = opts.glossary || referenceFiles.find((f) => /gloss/i.test(f)) || 'glossary.md';
const readmeName = referenceFiles.find((f) => /readme/i.test(f)) || 'README.md';
const dupThreshold = +(opts.dup || 0.6);
const longLine = +(opts['long-line'] || 100);

// ------------------------------------------------------------- parsing
const mdFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
const nested = [];
for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
  if (e.isDirectory()) {
    const walk = (d) => { for (const x of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, x.name); if (x.isDirectory()) walk(p); else if (x.name.endsWith('.md')) nested.push(rel(p)); } };
    walk(path.join(dir, e.name));
  }
}
const isRef = (f) => referenceFiles.includes(f);

function codeRanges(text) {
  const r = []; const re = /`[^`]*`/g; let m;
  while ((m = re.exec(text))) r.push([m.index, m.index + m[0].length]);
  return r;
}
const inRanges = (i, rs) => rs.some(([a, b]) => i >= a && i < b);

function sectionKind(file, stack) {
  if (isRef(file)) return 'ref';
  return stack.some((s) => nonreq.includes(s.text.trim().toLowerCase())) ? 'non-req' : 'req';
}

const files = {};
for (const f of mdFiles) {
  const full = path.join(dir, f);
  const lines = read(full).split('\n');
  const blocks = []; const headings = []; const structure = [];
  let stack = []; let cur = null; let fence = false; let lastOrdered = null; let prevBlank = false;
  const flush = () => { if (cur) { blocks.push(cur); cur = null; } };
  const mk = (type, n, text, extra = {}) => ({ type, file: f, start: n, lines: [{ n, text }], path: stack.map((s) => s.text), kind: sectionKind(f, stack), ...extra });
  lines.forEach((raw, i) => {
    const n = i + 1;
    if (/^\s*(```|~~~)/.test(raw)) { flush(); fence = !fence; prevBlank = false; return; }
    if (fence) return;
    if (!raw.trim()) { flush(); prevBlank = true; return; }
    const h = raw.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      flush(); lastOrdered = null;
      const level = h[1].length;
      stack = stack.filter((s) => s.level < level); stack.push({ level, text: h[2], line: n });
      headings.push({ level, text: h[2], line: n, kind: sectionKind(f, stack) });
      prevBlank = false; return;
    }
    const t = raw.trim();
    const indent = raw.match(/^\s*/)[0].length;
    if (lastOrdered && indent > 0 && indent < lastOrdered.offset && (/^([-*+]|\d+[.)])\s/.test(t) || prevBlank)) {
      structure.push({ n, msg: `indented ${indent} space(s), item ${lastOrdered.num} at line ${lastOrdered.line} needs ${lastOrdered.offset}: this line renders outside that item${/^([-*+])\s/.test(t) ? ' and starts a new list' : ''}` });
    }
    prevBlank = false;
    if (t.startsWith('|')) {
      flush();
      if (/^\|[\s:|-]+\|?$/.test(t) && t.includes('-')) return;
      t.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).forEach((c, ci) => { if (c.trim()) blocks.push(mk('cell', n, c.trim(), { col: ci })); });
      return;
    }
    if (t.startsWith(whyLabel)) { flush(); cur = mk('why', n, t); cur.kind = cur.kind === 'ref' ? 'ref' : 'why'; return; }
    if (exampleLabel && t.startsWith(exampleLabel)) { flush(); cur = mk('example', n, t); return; } // keeps its section's kind
    if (t.startsWith(pointerLabel)) { flush(); blocks.push(mk('pointer', n, t)); return; }
    if (t.startsWith('>')) {
      const c = t.replace(/^>\s?/, '');
      if (!c.trim()) { flush(); return; }
      if (cur && cur.type === 'quote') cur.lines.push({ n, text: c }); else { flush(); cur = mk('quote', n, c); }
      return;
    }
    const li = raw.match(/^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/);
    if (li) {
      flush(); cur = mk('item', n, li[4], { marker: li[2] });
      if (li[3]) lastOrdered = { num: li[3], line: n, offset: li[1].length + li[2].length + 1 };
      return;
    }
    if (cur) cur.lines.push({ n, text: t }); else cur = mk('para', n, t);
  });
  flush();
  for (const b of blocks) {
    let text = ''; b.offsets = [];
    for (const l of b.lines) { b.offsets.push({ at: text.length, n: l.n }); text += (text ? ' ' : '') + l.text; if (b.offsets.length > 1) b.offsets[b.offsets.length - 1].at = text.length - l.text.length; }
    b.text = text; b.code = codeRanges(text);
  }
  files[f] = { lines, blocks, headings, structure, title: (headings.find((h) => h.level === 1) || {}).text };
}

// ----------------------------------------------------------- sentences
const ABBR = /\b(e\.g|i\.e|etc|vs|cf|approx)\.$/i;
function sentencesOf(b) {
  const out = []; const re = /([.!?])(["'”’)\]*_`]*)\s+(?=[A-Z0-9`"“'(*[_>→])/g;
  let start = 0; let m;
  while ((m = re.exec(b.text))) {
    if (inRanges(m.index, b.code)) continue;
    const end = m.index + m[1].length + m[2].length;
    const s = b.text.slice(start, end);
    if (ABBR.test(s.trim())) continue;
    out.push({ at: start, text: s.trim() }); start = end;
  }
  if (b.text.slice(start).trim()) out.push({ at: start, text: b.text.slice(start).trim() });
  return out.map((s) => ({ ...s, n: lineAt(b, s.at), block: b }));
}
function lineAt(b, at) { let n = b.start; for (const o of b.offsets) if (o.at <= at) n = o.n; return n; }
const words = (s) => s.replace(/\]\([^)]*\)/g, ']').replace(/[`*_[\]]/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const allBlocks = Object.values(files).flatMap((x) => x.blocks);
const allSentences = allBlocks.filter((b) => b.type !== 'pointer').flatMap(sentencesOf);
const snip = (s, k = 14) => { const w = s.split(/\s+/); return w.length > k ? w.slice(0, k).join(' ') + ' ...' : s; };
const loc = (x) => `${x.block ? x.block.file : x.file}:${x.n ?? x.start}`;
const ruleSentences = allSentences.filter((s) => s.block.kind === 'req' && s.block.type !== 'cell' || s.block.kind === 'req' && s.block.type === 'cell');
const reqSentences = allSentences.filter((s) => s.block.kind === 'req');

// --------------------------------------------------------------- output
function section(name, what) { console.log(`\n== ${name} - ${what}`); }
function line(...a) { console.log('  ' + a.join('  ')); }

if (want('params')) {
  section('params', 'rule parameters read from the current spec.md (verify each against its source line)');
  line(`spec dir: ${dir}`);
  for (const p of params) line(`${p.name}: ${JSON.stringify(p.value)}  <- ${p.source}`);
  line(`numbered rules found in ${rel(specFile)}: ${numberedRules.size ? [...numberedRules.keys()].join(', ') : 'none'}`);
}

if (want('files')) {
  section('files', 'files, links and reachability from the README');
  const edges = {}; const broken = []; const outside = [];
  for (const f of mdFiles) {
    edges[f] = [];
    for (const b of files[f].blocks) {
      for (const m of b.text.matchAll(/\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g)) {
        if (inRanges(m.index, b.code)) continue; // an example inside `code` is not a link
        const target = m[2].split('#')[0];
        const at = `${f}:${lineAt(b, m.index)}`;
        if (!target || /^[a-z]+:/i.test(target)) continue;
        const abs = path.resolve(dir, target);
        if (!fs.existsSync(abs)) broken.push(`${at} -> ${m[2]}`);
        else if (path.dirname(abs) === dir && abs.endsWith('.md')) edges[f].push(path.basename(abs));
        else outside.push(`${at} -> ${m[2]}`);
      }
    }
  }
  for (const f of mdFiles) line(`${f}  ${files[f].lines.length} lines  ${isRef(f) ? 'reference file' : 'requirement file'}  title: ${files[f].title ?? '(no H1)'}`);
  const seen = new Set(); const q = mdFiles.includes(readmeName) ? [readmeName] : [];
  while (q.length) { const f = q.shift(); if (seen.has(f)) continue; seen.add(f); q.push(...edges[f]); }
  const unreached = mdFiles.filter((f) => !seen.has(f));
  line(`reachable from ${readmeName}: ${[...seen].join(', ') || 'none (README missing?)'}`);
  line(`NOT reachable: ${unreached.join(', ') || 'none'}`);
  line(`broken links: ${broken.length ? '' : 'none'}`); broken.forEach((b) => line('  ' + b));
  line(`links leaving the folder: ${outside.length ? '' : 'none'}`); outside.forEach((b) => line('  ' + b));
  if (nested.length) line(`.md files in subfolders (not scanned): ${nested.join(', ')}`);
  for (const r of referenceFiles) if (!mdFiles.includes(r)) line(`reference file missing: ${r}`);
}

if (want('outline')) {
  section('outline', 'headings and the section kind the probe assigned (req / non-req / ref)');
  for (const f of mdFiles) {
    line(`${f}`);
    for (const h of files[f].headings) line(`  ${String(h.line).padStart(4)} ${'#'.repeat(h.level)} ${h.text}  [${h.kind}]`);
    const underH1 = files[f].blocks.filter((b) => b.path.length === 1 && b.kind === 'req');
    for (const b of underH1) line(`  text directly under the H1 (a requirement section unless headed otherwise): ${b.file}:${b.start}  "${snip(b.text, 10)}"`);
  }
}

if (want('sentences')) {
  section('sentences', maxWords ? `sentences over ${maxWords} words (tables: per cell; why-lines and quotes included)` : 'SKIPPED: no word limit found, pass --max-words');
  if (maxWords) {
    const long = allSentences.filter((s) => s.block.kind !== 'ref' && words(s.text).length > maxWords);
    if (!long.length) line('none');
    for (const s of long) line(`${loc(s)}  ${words(s.text).length} words  [${s.block.kind}/${s.block.type}]  "${snip(s.text, 16)}"`);
    const near = allSentences.filter((s) => s.block.kind !== 'ref' && words(s.text).length > maxWords - 4 && words(s.text).length <= maxWords);
    if (near.length) { line(`within 4 words of the limit (count by hand if the splitter may be wrong):`); near.forEach((s) => line(`  ${loc(s)}  ${words(s.text).length} words  "${snip(s.text, 12)}"`)); }
    const refLong = allSentences.filter((s) => s.block.kind === 'ref' && words(s.text).length > maxWords);
    if (refLong.length) { line(`in reference files (check whether the limit binds them):`); refLong.forEach((s) => line(`  ${loc(s)}  ${words(s.text).length} words  "${snip(s.text, 12)}"`)); }
  }
}

if (want('keywords')) {
  section('keywords', 'capitalised keywords (use vs `mention`) and lowercase modal verbs in requirement sections');
  const caps = /\b(MUST NOT|MUST|SHOULD NOT|SHOULD|MAY NOT|MAY|SHALL NOT|SHALL|REQUIRED|NOT RECOMMENDED|RECOMMENDED|OPTIONAL)\b/g;
  const counts = {};
  for (const b of allBlocks) {
    for (const m of b.text.matchAll(caps)) {
      const mention = inRanges(m.index, b.code);
      const k = `${b.file} ${m[1]}${mention ? ' (mention)' : ''}`; counts[k] = (counts[k] || 0) + 1;
      if (!mention && (b.kind !== 'req' || !keywordDefs.includes(m[1]))) line(`${b.file}:${lineAt(b, m.index)}  ${m[1]} used in a ${b.kind} block (${b.type})${keywordDefs.includes(m[1]) ? '' : ' - not a keyword spec.md defines'}  "${snip(b.text.slice(Math.max(0, m.index - 40), m.index + 60), 14)}"`);
    }
  }
  line('counts:'); Object.entries(counts).sort().forEach(([k, v]) => line(`  ${k}: ${v}`));
  line('lowercase modal verbs in requirement sections (lowercase carries no keyword meaning; check intent):');
  const low = /\b(must|should|may|shall|required|optional|cannot|can|need to|needs to|has to|have to)\b/g;
  for (const s of reqSentences) {
    const cr = codeRanges(s.text);
    const hits = [...s.text.matchAll(low)].filter((m) => !inRanges(m.index, cr)).map((m) => m[1]);
    if (hits.length) line(`  ${loc(s)}  [${[...new Set(hits)].join(', ')}]  "${snip(s.text, 16)}"`);
  }
}

if (want('why')) {
  section('why', `every ${whyLabel} line: where it sits, what precedes it, how long it is`);
  for (const f of mdFiles) {
    const bs = files[f].blocks;
    bs.forEach((b, i) => {
      if (b.type !== 'why') return;
      const prev = bs[i - 1];
      const adjacent = prev && prev.lines[prev.lines.length - 1].n === b.start - 1;
      const parentKind = sectionKind(f, b.path.map((t) => ({ text: t })));
      const sents = sentencesOf(b).length;
      line(`${f}:${b.start}  in ${parentKind} section "${b.path.slice(-1)[0] ?? ''}"  after ${prev ? `${prev.type}@${prev.start}${adjacent ? '' : ' (blank line between)'}` : 'nothing'}  ${b.lines.length} source line(s), ${sents} sentence(s)`);
    });
    const inline = files[f].lines.map((l, i) => ({ l, n: i + 1 }))
      .filter(({ l }) => l.includes(whyLabel) && !l.trim().startsWith(whyLabel))
      .filter(({ l }) => { const at = l.indexOf(whyLabel); return !inRanges(at, codeRanges(l)); }); // `*Why:*` in code is a mention
    inline.forEach(({ n }) => line(`${f}:${n}  ${whyLabel} not at the start of its line`));
  }
}

if (want('pointers')) {
  section('pointers', `pointer lines (format ${pointerFormat}) and links in requirement files outside pointer lines`);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('^' + esc(pointerLabel) + ' \\[([^\\]]+)\\]\\((\\./)?([^)]+)\\)$');
  for (const b of allBlocks.filter((x) => x.type === 'pointer')) {
    const m = b.text.match(re);
    if (!m) { line(`${b.file}:${b.start}  malformed: "${b.text}"`); continue; }
    const target = m[3]; const tf = files[target];
    const title = tf ? tf.title : null;
    const issues = [];
    if (!m[2]) issues.push('no ./ prefix');
    if (!tf) issues.push('target not in the set');
    else if (title !== m[1]) issues.push(`title "${m[1]}" but target H1 is "${title}"`);
    line(`${b.file}:${b.start}  -> ${target}  in "${b.path.slice(-1)[0] ?? ''}" [${b.kind}]${issues.length ? '  ' + issues.join('; ') : ''}`);
  }
  const dupes = {};
  allBlocks.filter((x) => x.type === 'pointer').forEach((b) => { const k = b.file + ' ' + b.text; (dupes[k] ||= []).push(b.start); });
  Object.entries(dupes).filter(([, v]) => v.length > 1).forEach(([k, v]) => line(`same pointer line repeated in ${k.split(' ')[0]} at lines ${v.join(', ')}`));
  for (const b of allBlocks.filter((x) => x.type !== 'pointer' && !isRef(x.file))) {
    for (const m of b.text.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)/g)) if (!inRanges(m.index, b.code)) line(`${b.file}:${lineAt(b, m.index)}  link outside a pointer line: ${m[0]}`);
  }
  line('file names mentioned in text (not links) - check against the linking rule:');
  for (const b of allBlocks.filter((x) => x.type !== 'pointer' && !isRef(x.file))) {
    for (const m of b.text.matchAll(/`([A-Za-z0-9_-]+\.md)`/g)) if (mdFiles.includes(m[1])) line(`  ${b.file}:${lineAt(b, m.index)}  mentions ${m[1]}  [${b.kind}]`);
  }
}

// glossary (needed by several probes)
const gloss = [];
if (files[glossaryName]) {
  for (const b of files[glossaryName].blocks.filter((x) => x.type === 'cell')) {
    if (b.col === 0) gloss.push({ term: b.text.replace(/[`*]/g, '').trim(), line: b.start, def: '', rules: '' });
    else if (gloss.length && gloss[gloss.length - 1].line === b.start) { if (b.col === 1) gloss[gloss.length - 1].def = b.text; if (b.col === 2) gloss[gloss.length - 1].rules = b.text; }
  }
  if (gloss.length && /^term$/i.test(gloss[0].term)) gloss.shift();
}
const termRe = (t) => new RegExp(`(?<![\\w-])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+')}(?:s|es)?(?![\\w-])`, 'gi');
const isTerm = (s) => gloss.some((g) => termRe(g.term).test(s.trim()) && s.trim().length <= g.term.length + 2);

if (want('emphasis')) {
  section('emphasis', 'bold and italic spans, with section kind and whether the text is a glossary term');
  for (const b of allBlocks) {
    for (const m of b.text.matchAll(/\*\*([^*]+)\*\*/g)) {
      const after = b.text.slice(m.index + m[0].length, m.index + m[0].length + 3);
      const label = /^\s*(—|-|:)/.test(after) || /:$/.test(m[1]) || m.index === 0;
      line(`${b.file}:${lineAt(b, m.index)}  bold "${m[1]}"  [${b.kind}]  ${isTerm(m[1]) ? 'glossary term' : label ? 'label-like' : 'NOT a glossary term or label-like'}`);
    }
    const stripped = b.text.replace(/\*\*[^*]+\*\*/g, (x) => ' '.repeat(x.length));
    for (const m of stripped.matchAll(/(?<![*\w`])\*(?!\*)([^*\n]+?)\*(?![*\w])/g)) {
      if (inRanges(m.index, b.code)) continue;
      const lbl = `*${m[1]}*`;
      if (lbl === whyLabel || lbl === pointerLabel || lbl === exampleLabel) continue;
      line(`${b.file}:${lineAt(b, m.index)}  italic "${m[1]}"  [${b.kind}]`);
    }
  }
}

if (want('escape')) {
  section('escape', escapes.length ? `escape phrases from spec.md: ${escapes.join(' | ')}` : 'SKIPPED: no escape phrases found, pass --escape');
  for (const s of allSentences) {
    for (const p of escapes) {
      const pat = p.includes(' ') ? new RegExp(`\\b${p}\\b`, 'i') : new RegExp(`\\b${p}\\w*`, 'i');
      if (pat.test(s.text)) line(`${loc(s)}  "${p}"  [${s.block.kind}]  "${snip(s.text, 14)}"`);
    }
  }
}

if (want('tense')) {
  section('tense', 'non-present tense candidates in requirement sections');
  const re = /\b(will|would|was|were|had|did|has been|have been|took|became|went|used to)\b/gi;
  for (const s of reqSentences) {
    const cr = codeRanges(s.text);
    const hits = [...s.text.matchAll(re)]
      .filter((m) => !inRanges(m.index, cr))
      .filter((m) => !(/^will$/i.test(m[1]) && /\bat\s$/i.test(s.text.slice(Math.max(0, m.index - 3), m.index)))) // "at will" is an idiom
      .map((m) => m[1]);
    if (hits.length) line(`${loc(s)}  [${hits.join(', ')}]  "${snip(s.text, 16)}"`);
  }
}

if (want('passive')) {
  section('passive', 'passive-voice candidates in requirement sections (judge each; adjectives also match)');
  const re = /\b(is|are|was|were|be|been|being|gets?|got)\s+(?:\w+ly\s+)?(\w+ed|\w+en|made|written|sent|kept|done|known|shown|taken|given|found|held|built|set|put|run|read|left|lost|told|brought|meant)\b/gi;
  for (const s of reqSentences) {
    const cr = codeRanges(s.text);
    const hits = [...s.text.matchAll(re)].filter((m) => !inRanges(m.index, cr) && !/^(open|even|often|seen|been|when|then|than|token)$/i.test(m[2])).map((m) => m[0]);
    if (hits.length) line(`${loc(s)}  [${hits.join('; ')}]  "${snip(s.text, 16)}"`);
  }
}

if (want('pronouns')) {
  section('pronouns', 'requirement sentences that open with a pronoun or a back-reference, and sentences holding it/its/they/them/their');
  const opener = /^(it|its|they|them|their|this|that|these|those|such|then|therefore|thus|hence|otherwise|the rest|both)\b/i;
  const inner = /\b(it|its|they|them|their)\b/g;
  for (const s of reqSentences) {
    const plain = s.text.replace(/^[*_`\s]+/, '');
    if (opener.test(plain)) line(`${loc(s)}  OPENS WITH "${plain.match(opener)[1]}"  "${snip(s.text, 14)}"`);
  }
  for (const s of reqSentences) {
    const cr = codeRanges(s.text);
    const hits = [...s.text.matchAll(inner)].filter((m) => !inRanges(m.index, cr)).map((m) => m[1]);
    if (hits.length) line(`${loc(s)}  [${hits.join(', ')}]  "${snip(s.text, 18)}"`);
  }
}

if (want('condition')) {
  section('condition', 'requirement sentences with a condition after the main clause (when/if/while/before/after/until/unless/once)');
  const re = /\b(when|whenever|if|unless|while|before|after|until|once|as soon as)\b/i;
  for (const s of reqSentences) {
    const plain = s.text.replace(/`[^`]*`/g, 'X');
    const w = plain.split(/\s+/);
    const idx = w.findIndex((x) => re.test(x));
    if (idx >= 3 && !re.test(w[0])) line(`${loc(s)}  "${w[idx]}" at word ${idx + 1}  "${snip(s.text, 18)}"`);
  }
}

if (want('glossary')) {
  section('glossary', `${glossaryName}: rows, their link column, and use of each term elsewhere`);
  if (!gloss.length) line('no glossary table found');
  const sorted = [...gloss].map((g) => g.term.toLowerCase());
  const order = sorted.every((t, i) => i === 0 || sorted[i - 1].localeCompare(t) <= 0);
  line(`${gloss.length} rows, alphabetical: ${order ? 'yes' : 'no'}`);
  if (!order) sorted.forEach((t, i) => { if (i && sorted[i - 1].localeCompare(t) > 0) line(`  out of order: "${sorted[i - 1]}" before "${t}"`); });
  const counts = {};
  for (const g of gloss) {
    counts[g.term] = {};
    for (const f of mdFiles.filter((x) => x !== glossaryName)) {
      const c = (files[f].lines.join('\n').match(termRe(g.term)) || []).length;
      if (c) counts[g.term][f] = c;
    }
    const links = [...g.rules.matchAll(/\]\(\.\/([^)]+)\)/g)].map((m) => m[1]);
    const missing = links.filter((l) => !files[l]);
    const refs = [...g.rules.matchAll(/rules?\s+(\d+)(?:\s*[–-]\s*(\d+))?/g)];
    const badRefs = refs.flatMap((m) => { const a = +m[1]; const z = m[2] ? +m[2] : a; const bad = []; for (let k = a; k <= z; k++) if (!numberedRules.has(k)) bad.push(k); return bad; });
    const use = Object.entries(counts[g.term]).map(([f, c]) => `${f}:${c}`).join(' ');
    line(`${glossaryName}:${g.line}  ${g.term}  -> ${g.rules || '(empty)'}${missing.length ? '  MISSING FILE ' + missing.join(',') : ''}${badRefs.length ? '  NO SUCH RULE ' + badRefs.join(',') : ''}  | used: ${use || 'NOWHERE outside the glossary'}`);
    if (links.length && !links.some((l) => counts[g.term][l])) line(`  note: the linked file never uses "${g.term}"`);
  }
  line('bold spans in requirement files that are not glossary terms are listed by the emphasis probe.');
}

if (want('rule-refs')) {
  section('rule-refs', `citations of numbered rules, with the text the number points at in ${rel(specFile)} today`);
  for (const b of allBlocks) {
    for (const m of b.text.matchAll(/\brules?\s+(\d+)(?:\s*(?:–|-|to|and)\s*(\d+))?/gi)) {
      if (b.file === rel(specFile) && b.type === 'item' && b.marker && /^\d/.test(b.marker) && m.index === 0) continue;
      const a = +m[1]; const z = m[2] ? +m[2] : a;
      for (let k = a; k <= z; k++) {
        const r = numberedRules.get(k);
        line(`${b.file}:${lineAt(b, m.index)}  rule ${k} -> ${r ? `"${snip(r.text, 10)}"` : 'NO SUCH RULE'}  (cited as "${snip(b.text.slice(Math.max(0, m.index - 30), m.index + 30), 12)}")`);
      }
    }
  }
}

if (want('markdown')) {
  section('markdown', `list structure, trailing whitespace, lines over ${longLine} characters`);
  for (const f of mdFiles) {
    files[f].structure.forEach((s) => line(`${f}:${s.n}  ${s.msg}`));
    files[f].lines.forEach((l, i) => { if (/[ \t]+$/.test(l) && l.trim()) line(`${f}:${i + 1}  trailing whitespace`); if (/\t/.test(l)) line(`${f}:${i + 1}  tab character`); });
    const long = files[f].lines.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => l.length > longLine && !l.trim().startsWith('|'));
    if (long.length) line(`${f}: ${long.length} line(s) over ${longLine} chars (tables excluded): ${long.map((x) => `${x.n}(${x.l.length})`).join(' ')}`);
  }
}

if (want('duplicates')) {
  section('duplicates', `sentence pairs with token overlap >= ${dupThreshold} (candidates for a fact stated twice)`);
  const stop = new Set('a an the of to in on for and or is are be by with that this it its as at from no not every each one any only than then there their they them when while if into out over under can does do has have was were will would s'.split(' '));
  const toks = (s) => new Set(s.toLowerCase().replace(/[`*_[\]()]/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !stop.has(w)).map((w) => (w.length > 4 ? w.replace(/(es|s)$/, '') : w)));
  const pool = allSentences.filter((s) => s.block.kind !== 'non-req' && s.block.type !== 'pointer' && s.block.type !== 'example').map((s) => ({ s, t: toks(s.text) })).filter((x) => x.t.size >= 4);
  const pairs = [];
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const A = pool[i].t; const B = pool[j].t; let inter = 0; for (const w of A) if (B.has(w)) inter++;
    const jac = inter / (A.size + B.size - inter);
    if (jac >= dupThreshold && pool[i].s.text !== pool[j].s.text) pairs.push({ jac, a: pool[i].s, b: pool[j].s });
    else if (pool[i].s.text === pool[j].s.text) pairs.push({ jac: 1, a: pool[i].s, b: pool[j].s });
  }
  pairs.sort((x, y) => y.jac - x.jac).slice(0, 80).forEach((p) => line(`${p.jac.toFixed(2)}  ${loc(p.a)} [${p.a.block.kind}] "${snip(p.a.text, 12)}"\n        ${loc(p.b)} [${p.b.block.kind}] "${snip(p.b.text, 12)}"`));
  if (!pairs.length) line('none');
}
console.log('\nThe probe reports facts only. Decide each one against the current spec.md, in context.');
