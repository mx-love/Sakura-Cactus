import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { resolveHighlightFamily, tokenizeCode } from '../src/lib/code-highlight.ts';
import { renderRssContentHtml } from '../src/lib/rss-content.ts';
import {
  computeTargetDimensions,
  formatCompressionSummary,
  replaceFileExtension,
  shouldSkipCompression
} from '../src/lib/image-compress.ts';
import { normalizeSingleTagName, TagValidationError } from '../src/features/tags/tag.service.ts';
import { generateArticleCoda, generateArticlePrelude, generateHomeMotif } from '../src/lib/math-motifs.ts';
import { containsMathExpression } from '../src/lib/math-render.ts';

test('lightweight code highlighter tokenizes common languages without altering source text', () => {
  assert.equal(resolveHighlightFamily(['language-ts']), 'js');
  assert.equal(resolveHighlightFamily(['language-python']), 'py');
  assert.equal(resolveHighlightFamily(['language-html']), 'html');
  assert.equal(resolveHighlightFamily(['language-plaintext']), null);
  assert.equal(resolveHighlightFamily([]), null);

  const samples: Array<[string, Parameters<typeof tokenizeCode>[1]]> = [
    ['const count = 42; // 注释\nfunction greet(name) { return `hi ${name}`; }', 'js'],
    ['def hello(x):\n    # comment\n    return True if x > 0 else None', 'py'],
    ['SELECT id, title FROM posts WHERE status = \'published\' -- ok', 'sql'],
    ['<article class="card"><!-- note --><h1>Title</h1></article>', 'html'],
    ['/* style */\n.box { color: #d96f91; margin: 1.5rem; }', 'css'],
    ['# config\nname: sakura\nenabled: true\ncount: 3', 'yaml']
  ];

  for (const [source, family] of samples) {
    const tokens = tokenizeCode(source, family);
    assert.equal(tokens.map((token) => token.value).join(''), source, `round-trip failed for ${family}`);
    assert.ok(tokens.some((token) => token.kind !== 'plain'), `expected highlighted tokens for ${family}`);
  }
});

test('full-content RSS rewrites private-proxy asset URLs to absolute HTTPS, strips copy buttons, and blocks XSS', () => {
  const markdown = [
    '## 标题',
    '',
    '![封面](asset:abcdefghij1234567890abcd)',
    '',
    '[站内链接](/articles)',
    '',
    '<script>alert(1)</script>',
    '',
    '```ts',
    'const x = 1;',
    '```'
  ].join('\n');

  const html = renderRssContentHtml(markdown, 'https://blog.example.com');
  assert.match(html, /src="https:\/\/blog\.example\.com\/i\/abcdefghij1234567890abcd"/);
  assert.doesNotMatch(html, /sc-code-copy/, 'interactive copy button should not appear in RSS');
  assert.doesNotMatch(html, /<script/i, 'raw script tags must stay escaped/sanitized');
});

test('browser image compression helpers preserve GIFs, skip small files, and scale oversized dimensions', () => {
  assert.equal(shouldSkipCompression({ type: 'image/gif', size: 2_000_000 }), true);
  assert.equal(shouldSkipCompression({ type: 'image/png', size: 80_000 }), true);
  assert.equal(shouldSkipCompression({ type: 'image/png', size: 500_000 }), false);

  assert.deepEqual(computeTargetDimensions(4000, 2000, 2048), { width: 2048, height: 1024, resized: true });
  assert.deepEqual(computeTargetDimensions(1200, 800, 2048), { width: 1200, height: 800, resized: false });
  assert.equal(replaceFileExtension('photo.PNG', 'webp'), 'photo.webp');

  const summary = formatCompressionSummary([
    {
      file: {} as File,
      compressed: true,
      originalSize: 2 * 1024 * 1024,
      finalSize: 300 * 1024,
      savedBytes: 2 * 1024 * 1024 - 300 * 1024,
      savedPercent: 85
    }
  ]);
  assert.ok(summary && summary.includes('2.0 MB') && summary.includes('300 KB') && summary.includes('85%'));
});

test('single tag name validation enforces clean non-empty names', () => {
  assert.equal(normalizeSingleTagName('  #前端笔记  '), '前端笔记');
  assert.throws(() => normalizeSingleTagName('   '), TagValidationError);
  assert.throws(() => normalizeSingleTagName('a,b'), TagValidationError);
  assert.throws(() => normalizeSingleTagName('x'.repeat(41)), TagValidationError);
});

test('no legacy @ts-nocheck directives remain under src/', () => {
  const srcRoot = new URL('../src', import.meta.url);
  const violations: string[] = [];

  function walk(dirPath: string) {
    for (const entry of readdirSync(dirPath)) {
      const fullPath = join(dirPath, entry);
      if (statSync(fullPath).isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx|astro|js|mjs)$/.test(entry)) {
        const content = readFileSync(fullPath, 'utf8');
        if (content.includes('@ts-nocheck')) {
          violations.push(fullPath);
        }
      }
    }
  }

  walk(srcRoot.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  assert.deepEqual(violations, [], `Found unexpected @ts-nocheck files: ${violations.join(', ')}`);
});

test('deterministic math motifs produce clean finite SVG curves and stable output per slug', () => {
  const a1 = generateArticlePrelude('sakura-math-essay');
  const a2 = generateArticlePrelude('sakura-math-essay');
  assert.deepEqual(a1, a2, 'same slug must always generate the exact same prelude motif');
  assert.ok(a1.curves.length >= 1);
  for (const curve of a1.curves) {
    assert.ok(curve.d.startsWith('M') && !curve.d.includes('NaN') && !curve.d.includes('Infinity'));
  }

  const coda = generateArticleCoda('sakura-math-essay');
  assert.equal(coda.kind, 'coda');
  assert.ok(coda.curves.length >= 1);
  assert.ok(!coda.curves[0].d.includes('NaN'));

  const home = generateHomeMotif('2026-12');
  assert.ok(home.label.includes('2026-12'));
  assert.ok(home.curves.length >= 5);
});

test('LaTeX math detector catches inline/display math and ignores plain prose or currency', () => {
  assert.equal(containsMathExpression('质能方程 $E = mc^2$ 很简洁'), true);
  assert.equal(containsMathExpression('$$\n\\int_0^1 x^2 dx = \\frac{1}{3}\n$$'), true);
  assert.equal(containsMathExpression('行内公式 \\(a^2 + b^2 = c^2\\)'), true);
  assert.equal(containsMathExpression('普通中文段落，没有数学公式。'), false);
  assert.equal(containsMathExpression('这件商品售价 $100 元。'), false);
});

test('atmosphere toggle lives in /settings rather than the public header', () => {
  const header = readFileSync(new URL('../src/components/layout/SiteHeader.astro', import.meta.url), 'utf8');
  const settings = readFileSync(new URL('../src/pages/settings.astro', import.meta.url), 'utf8');
  assert.doesNotMatch(header, /data-atmosphere-toggle/);
  assert.match(settings, /id="atmosphere-enabled"/);
});
