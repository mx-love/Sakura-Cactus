export type HighlightTokenKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'keyword'
  | 'number'
  | 'literal'
  | 'tag'
  | 'attr'
  | 'function'
  | 'operator';

export interface HighlightToken {
  kind: HighlightTokenKind;
  value: string;
}

const JS_KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'finally', 'for',
  'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface',
  'let', 'new', 'of', 'package', 'private', 'protected', 'public', 'readonly', 'return',
  'static', 'super', 'switch', 'this', 'throw', 'try', 'type', 'typeof', 'var', 'void',
  'while', 'with', 'yield', 'as', 'satisfies', 'keyof', 'infer'
]);

const PY_KEYWORDS = new Set([
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
  'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in',
  'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while',
  'with', 'yield', 'match', 'case'
]);

const SQL_KEYWORDS = new Set([
  'select', 'from', 'where', 'insert', 'into', 'values', 'update', 'set', 'delete',
  'create', 'table', 'index', 'drop', 'alter', 'join', 'inner', 'left', 'right', 'outer',
  'on', 'group', 'by', 'order', 'asc', 'desc', 'limit', 'offset', 'having', 'as', 'and',
  'or', 'not', 'in', 'is', 'null', 'distinct', 'union', 'all', 'case', 'when', 'then',
  'else', 'end', 'primary', 'key', 'foreign', 'references', 'exists', 'with', 'over',
  'partition', 'count', 'sum', 'min', 'max', 'avg'
]);

const SHELL_KEYWORDS = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'until',
  'case', 'esac', 'function', 'return', 'exit', 'export', 'local', 'readonly', 'set',
  'unset', 'shift', 'source', 'cd', 'echo', 'printf', 'grep', 'sed', 'awk', 'curl',
  'git', 'pnpm', 'npm', 'npx', 'node', 'wrangler', 'docker', 'sudo'
]);

const SYSTEMS_KEYWORDS = new Set([
  'auto', 'bool', 'break', 'case', 'catch', 'char', 'class', 'const', 'continue',
  'default', 'defer', 'do', 'double', 'else', 'enum', 'extern', 'final', 'float', 'fn',
  'for', 'func', 'go', 'goto', 'if', 'impl', 'import', 'in', 'int', 'interface', 'let',
  'long', 'loop', 'map', 'match', 'mod', 'mut', 'namespace', 'new', 'override', 'package',
  'private', 'protected', 'pub', 'public', 'range', 'ref', 'return', 'select', 'short',
  'signed', 'sizeof', 'static', 'struct', 'super', 'switch', 'template', 'this', 'throw',
  'trait', 'try', 'type', 'typedef', 'typename', 'unsafe', 'unsigned', 'use', 'using',
  'var', 'virtual', 'void', 'volatile', 'where', 'while'
]);

const COMMON_LITERALS = new Set([
  'true', 'false', 'null', 'undefined', 'NaN', 'Infinity', 'None', 'True', 'False', 'nil'
]);

type LanguageFamily = 'js' | 'py' | 'sql' | 'shell' | 'css' | 'html' | 'json' | 'yaml' | 'systems' | 'generic';

export function resolveHighlightFamily(classList: Iterable<string>): LanguageFamily | null {
  let raw = '';

  for (const item of classList) {
    if (item.startsWith('language-') && item.length > 'language-'.length) {
      raw = item.slice('language-'.length).toLowerCase();
      break;
    }
  }

  if (!raw || raw === 'text' || raw === 'plaintext' || raw === 'txt') {
    return null;
  }

  if (['js', 'javascript', 'mjs', 'cjs', 'ts', 'typescript', 'jsx', 'tsx'].includes(raw)) return 'js';
  if (['py', 'python'].includes(raw)) return 'py';
  if (['sql', 'sqlite', 'postgres', 'postgresql', 'mysql'].includes(raw)) return 'sql';
  if (['sh', 'bash', 'zsh', 'shell', 'powershell', 'ps1', 'env'].includes(raw)) return 'shell';
  if (['css', 'scss', 'less'].includes(raw)) return 'css';
  if (['html', 'xml', 'svg', 'astro', 'vue', 'svelte'].includes(raw)) return 'html';
  if (['json', 'jsonc'].includes(raw)) return 'json';
  if (['yaml', 'yml', 'toml'].includes(raw)) return 'yaml';
  if (['go', 'golang', 'rust', 'rs', 'java', 'c', 'cpp', 'c++', 'h', 'hpp', 'cs', 'csharp', 'kotlin', 'swift'].includes(raw)) {
    return 'systems';
  }

  return 'generic';
}

function getKeywords(family: LanguageFamily): Set<string> | null {
  switch (family) {
    case 'js':
      return JS_KEYWORDS;
    case 'py':
      return PY_KEYWORDS;
    case 'sql':
      return SQL_KEYWORDS;
    case 'shell':
      return SHELL_KEYWORDS;
    case 'systems':
      return SYSTEMS_KEYWORDS;
    default:
      return null;
  }
}

function readQuoted(source: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < source.length) {
    const ch = source[index];
    if (ch === '\\') {
      index += 2;
      continue;
    }
    if (ch === quote) {
      return index + 1;
    }
    if (ch === '\n' && quote !== '`') {
      return index;
    }
    index += 1;
  }
  return source.length;
}

function tokenizeHtml(source: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const pattern = /(<!--[\s\S]*?-->|<\/?[A-Za-z][A-Za-z0-9:_-]*|\/?>|\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?=\s*=)|"(?:\\.|[^"])*"|'(?:\\.|[^'])*')/g;
  let lastIndex = 0;

  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    const text = match[0];

    if (index > lastIndex) {
      tokens.push({ kind: 'plain', value: source.slice(lastIndex, index) });
    }

    if (text.startsWith('<!--')) {
      tokens.push({ kind: 'comment', value: text });
    } else if (text.startsWith('<') || text === '>' || text === '/>') {
      tokens.push({ kind: 'tag', value: text });
    } else if (text.startsWith('"') || text.startsWith("'")) {
      tokens.push({ kind: 'string', value: text });
    } else {
      const leadingSpaces = text.match(/^\s+/)?.[0] ?? '';
      if (leadingSpaces) {
        tokens.push({ kind: 'plain', value: leadingSpaces });
      }
      tokens.push({ kind: 'attr', value: text.slice(leadingSpaces.length) });
    }

    lastIndex = index + text.length;
  }

  if (lastIndex < source.length) {
    tokens.push({ kind: 'plain', value: source.slice(lastIndex) });
  }

  return tokens;
}

function tokenizeCss(source: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const pattern = /(\/\*[\s\S]*?\*\/|"(?:\\.|[^"\n])*"|'(?:\\.|[^'\n])*'|@[a-z-]+|#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|s|ms|deg|fr)?\b|[a-zA-Z_-][a-zA-Z0-9_-]*(?=\s*:))/g;
  let lastIndex = 0;

  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    const text = match[0];

    if (index > lastIndex) {
      tokens.push({ kind: 'plain', value: source.slice(lastIndex, index) });
    }

    if (text.startsWith('/*')) {
      tokens.push({ kind: 'comment', value: text });
    } else if (text.startsWith('"') || text.startsWith("'")) {
      tokens.push({ kind: 'string', value: text });
    } else if (text.startsWith('@')) {
      tokens.push({ kind: 'keyword', value: text });
    } else if (text.startsWith('#') || /^\d/.test(text)) {
      tokens.push({ kind: 'number', value: text });
    } else {
      tokens.push({ kind: 'attr', value: text });
    }

    lastIndex = index + text.length;
  }

  if (lastIndex < source.length) {
    tokens.push({ kind: 'plain', value: source.slice(lastIndex) });
  }

  return tokens;
}

function tokenizeYaml(source: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  const lines = source.split('\n');

  lines.forEach((line, lineIndex) => {
    const suffix = lineIndex < lines.length - 1 ? '\n' : '';
    const trimmed = line.trimStart();

    if (trimmed.startsWith('#')) {
      tokens.push({ kind: 'comment', value: `${line}${suffix}` });
      return;
    }

    const keyMatch = line.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(\s*:)(.*)$/);
    if (keyMatch) {
      const [, indent, key, colon, rest] = keyMatch;
      if (indent) tokens.push({ kind: 'plain', value: indent });
      tokens.push({ kind: 'attr', value: key });
      tokens.push({ kind: 'operator', value: colon });
      const restTrimmed = rest.trim();
      if (/^(?:true|false|null|~)$/i.test(restTrimmed)) {
        tokens.push({ kind: 'literal', value: `${rest}${suffix}` });
      } else if (/^-?\d+(?:\.\d+)?$/.test(restTrimmed)) {
        tokens.push({ kind: 'number', value: `${rest}${suffix}` });
      } else if (/^["'].*["']$/.test(restTrimmed)) {
        tokens.push({ kind: 'string', value: `${rest}${suffix}` });
      } else {
        tokens.push({ kind: 'plain', value: `${rest}${suffix}` });
      }
      return;
    }

    tokens.push({ kind: 'plain', value: `${line}${suffix}` });
  });

  return tokens;
}

export function tokenizeCode(source: string, family: LanguageFamily): HighlightToken[] {
  if (!source) return [];
  if (family === 'html') return tokenizeHtml(source);
  if (family === 'css') return tokenizeCss(source);
  if (family === 'yaml') return tokenizeYaml(source);

  const tokens: HighlightToken[] = [];
  const keywords = getKeywords(family);
  const supportsSlashComments = family === 'js' || family === 'systems' || family === 'json' || family === 'generic';
  const supportsHashComments = family === 'py' || family === 'shell';
  const supportsDashComments = family === 'sql';

  let index = 0;
  let plainStart = 0;

  const flushPlain = (end: number) => {
    if (end > plainStart) {
      tokens.push({ kind: 'plain', value: source.slice(plainStart, end) });
    }
  };

  while (index < source.length) {
    const ch = source[index];
    const next = source[index + 1] ?? '';

    if (supportsSlashComments && ch === '/' && next === '/') {
      flushPlain(index);
      const nl = source.indexOf('\n', index + 2);
      const end = nl === -1 ? source.length : nl;
      tokens.push({ kind: 'comment', value: source.slice(index, end) });
      index = end;
      plainStart = index;
      continue;
    }

    if (supportsSlashComments && ch === '/' && next === '*') {
      flushPlain(index);
      const close = source.indexOf('*/', index + 2);
      const end = close === -1 ? source.length : close + 2;
      tokens.push({ kind: 'comment', value: source.slice(index, end) });
      index = end;
      plainStart = index;
      continue;
    }

    if (supportsHashComments && ch === '#') {
      flushPlain(index);
      const nl = source.indexOf('\n', index + 1);
      const end = nl === -1 ? source.length : nl;
      tokens.push({ kind: 'comment', value: source.slice(index, end) });
      index = end;
      plainStart = index;
      continue;
    }

    if (supportsDashComments && ch === '-' && next === '-') {
      flushPlain(index);
      const nl = source.indexOf('\n', index + 2);
      const end = nl === -1 ? source.length : nl;
      tokens.push({ kind: 'comment', value: source.slice(index, end) });
      index = end;
      plainStart = index;
      continue;
    }

    if (ch === '"' || ch === "'" || (ch === '`' && (family === 'js' || family === 'shell'))) {
      flushPlain(index);
      const end = readQuoted(source, index, ch);
      const literal = source.slice(index, end);
      let isJsonKey = false;
      if (family === 'json' && ch === '"') {
        let lookahead = end;
        while (lookahead < source.length && (source[lookahead] === ' ' || source[lookahead] === '\t')) {
          lookahead += 1;
        }
        isJsonKey = source[lookahead] === ':';
      }
      tokens.push({ kind: isJsonKey ? 'attr' : 'string', value: literal });
      index = end;
      plainStart = index;
      continue;
    }

    if (/[0-9]/.test(ch) && (index === 0 || !/[A-Za-z0-9_$]/.test(source[index - 1]))) {
      const rest = source.slice(index);
      const numMatch = rest.match(/^(?:0[xXbBoO][0-9a-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)/);
      if (numMatch) {
        flushPlain(index);
        tokens.push({ kind: 'number', value: numMatch[0] });
        index += numMatch[0].length;
        plainStart = index;
        continue;
      }
    }

    if (/[A-Za-z_$]/.test(ch)) {
      let end = index + 1;
      while (end < source.length && /[A-Za-z0-9_$-]/.test(source[end])) {
        if (source[end] === '-' && family !== 'shell') break;
        end += 1;
      }
      const word = source.slice(index, end);
      const lookup = family === 'sql' ? word.toLowerCase() : word;

      let kind: HighlightTokenKind | null = null;
      if (COMMON_LITERALS.has(word)) {
        kind = 'literal';
      } else if (keywords?.has(lookup)) {
        kind = 'keyword';
      } else if (source[end] === '(' && family !== 'json') {
        kind = 'function';
      }

      if (kind) {
        flushPlain(index);
        tokens.push({ kind, value: word });
        index = end;
        plainStart = index;
        continue;
      }

      index = end;
      continue;
    }

    index += 1;
  }

  flushPlain(source.length);
  return tokens;
}

const MAX_HIGHLIGHT_LENGTH = 24_000;

export function highlightCodeBlock(codeElement: HTMLElement): void {
  const family = resolveHighlightFamily(codeElement.classList);
  if (!family) return;

  const raw = codeElement.textContent ?? '';
  if (!raw || raw.length > MAX_HIGHLIGHT_LENGTH) return;

  if (codeElement.dataset.scHighlightedSource === raw) {
    return;
  }

  const tokens = tokenizeCode(raw, family);
  if (tokens.length === 0) return;

  const fragment = document.createDocumentFragment();
  for (const token of tokens) {
    if (token.kind === 'plain') {
      fragment.append(document.createTextNode(token.value));
    } else {
      const span = document.createElement('span');
      span.className = `sc-tok-${token.kind}`;
      span.textContent = token.value;
      fragment.append(span);
    }
  }

  codeElement.replaceChildren(fragment);
  codeElement.dataset.scHighlightedSource = raw;
}
