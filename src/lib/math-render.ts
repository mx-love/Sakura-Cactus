const KATEX_VERSION = '0.16.22';
const KATEX_MIRRORS = [
  `https://cdn.jsdelivr.net/npm/katex@${KATEX_VERSION}/dist`,
  `https://unpkg.com/katex@${KATEX_VERSION}/dist`
] as const;

const KATEX_STYLE_ID = 'sakura-katex-styles';

interface KatexAutoRenderOptions {
  delimiters: Array<{ left: string; right: string; display: boolean }>;
  ignoredTags: string[];
  throwOnError: boolean;
  strict: boolean;
}

type RenderMathInElementFn = (element: HTMLElement, options: KatexAutoRenderOptions) => void;

declare global {
  interface Window {
    katex?: unknown;
    renderMathInElement?: RenderMathInElementFn;
  }
}

const MATH_DELIMITER_PATTERN = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<![\\$])\$(?!\s)(?:\\.|[^$\n\\])+?(?<!\s)\$(?!\d)/;

export function containsMathExpression(text: string): boolean {
  if (!text) return false;
  if (!text.includes('$') && !text.includes('\\(') && !text.includes('\\[')) {
    return false;
  }
  return MATH_DELIMITER_PATTERN.test(text);
}

function rootHasMathText(root: HTMLElement): boolean {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('code, pre, script, style, textarea, .katex')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let current = walker.nextNode();
  while (current) {
    if (containsMathExpression(current.textContent ?? '')) {
      return true;
    }
    current = walker.nextNode();
  }
  return false;
}

function loadStylesheet(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(KATEX_STYLE_ID);
    if (existing instanceof HTMLLinkElement && existing.sheet) {
      resolve();
      return;
    }

    const link = existing instanceof HTMLLinkElement ? existing : document.createElement('link');
    link.id = KATEX_STYLE_ID;
    link.rel = 'stylesheet';
    link.href = url;
    link.crossOrigin = 'anonymous';

    const timer = window.setTimeout(() => {
      link.remove();
      reject(new Error('KaTeX stylesheet timed out.'));
    }, 15_000);

    link.addEventListener(
      'load',
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
    link.addEventListener(
      'error',
      () => {
        window.clearTimeout(timer);
        link.remove();
        reject(new Error('KaTeX stylesheet failed to load.'));
      },
      { once: true }
    );

    if (!link.isConnected) {
      document.head.append(link);
    }
  });
}

function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.defer = true;
    script.crossOrigin = 'anonymous';

    const timer = window.setTimeout(() => {
      script.remove();
      reject(new Error(`Script timed out: ${url}`));
    }, 15_000);

    script.addEventListener(
      'load',
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
    script.addEventListener(
      'error',
      () => {
        window.clearTimeout(timer);
        script.remove();
        reject(new Error(`Script failed: ${url}`));
      },
      { once: true }
    );

    document.head.append(script);
  });
}

let katexLoaderPromise: Promise<RenderMathInElementFn> | null = null;

async function ensureKatexLoaded(): Promise<RenderMathInElementFn> {
  if (typeof window.renderMathInElement === 'function') {
    return window.renderMathInElement;
  }

  if (katexLoaderPromise) {
    return katexLoaderPromise;
  }

  katexLoaderPromise = (async () => {
    let lastError: unknown = new Error('Unable to load KaTeX.');

    for (const base of KATEX_MIRRORS) {
      try {
        await Promise.all([
          loadStylesheet(`${base}/katex.min.css`),
          loadScript(`${base}/katex.min.js`)
        ]);
        await loadScript(`${base}/contrib/auto-render.min.js`);

        if (typeof window.renderMathInElement === 'function') {
          return window.renderMathInElement;
        }
      } catch (error) {
        lastError = error;
      }
    }

    katexLoaderPromise = null;
    throw lastError;
  })();

  return katexLoaderPromise;
}

const KATEX_OPTIONS: KatexAutoRenderOptions = {
  delimiters: [
    { left: '$$', right: '$$', display: true },
    { left: '\\[', right: '\\]', display: true },
    { left: '$', right: '$', display: false },
    { left: '\\(', right: '\\)', display: false }
  ],
  ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option'],
  throwOnError: false,
  strict: false
};

export async function renderMathInProse(root: ParentNode = document): Promise<void> {
  const element = root instanceof HTMLElement ? root : document.body;
  if (!element || !rootHasMathText(element)) {
    return;
  }

  try {
    const renderMath = await ensureKatexLoaded();
    if (!element.isConnected) return;
    renderMath(element, KATEX_OPTIONS);
  } catch (error) {
    console.warn('KaTeX math rendering skipped.', error);
  }
}
