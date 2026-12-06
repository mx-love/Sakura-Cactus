import { renderMarkdown } from '@/features/posts/post.renderer';

const CODE_COPY_BUTTON_PATTERN = /<button\b[^>]*\bclass="sc-code-copy"[^>]*>[\s\S]*?<\/button>/gi;

function toAbsoluteSafeUrl(rawUrl: string, siteOrigin: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return trimmed;
  }

  // Only resolve site-relative paths like `/i/:token` or `/posts/slug`; never protocol-relative `//host`.
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    try {
      return new URL(trimmed, siteOrigin).toString();
    } catch {
      return trimmed;
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }

  return '';
}

/**
 * Rewrites site-relative href/src attributes (such as `/i/:token` images) to
 * absolute URLs and removes interactive UI controls before embedding HTML in RSS.
 */
export function renderRssContentHtml(markdown: string, siteOrigin: string): string {
  const rendered = renderMarkdown(markdown);
  if (!rendered.trim()) {
    return '';
  }

  const withoutControls = rendered.replace(CODE_COPY_BUTTON_PATTERN, '');

  return withoutControls.replace(
    /\b(src|href)="([^"]*)"/gi,
    (_match, attr: string, rawValue: string) => {
      const normalized = toAbsoluteSafeUrl(rawValue, siteOrigin);
      return `${attr}="${normalized}"`;
    }
  );
}
