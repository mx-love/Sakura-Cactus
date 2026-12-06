import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getPublicFeedPosts } from '@/features/posts/post.service';
import { decodeHtmlEntities } from '@/features/posts/post.renderer';
import { renderRssContentHtml } from '@/lib/rss-content';
import { getSiteOrigin } from '@/lib/seo';

export const prerender = false;

const SITE_LANGUAGE = 'zh-CN';

function readSiteIdentity() {
  return {
    name: env.SITE_NAME?.trim() || 'Sakura Cactus',
    description: env.SITE_DESCRIPTION?.trim() || '一些文章、笔记，以及慢慢整理的想法。'
  };
}

function absoluteUrl(path: string, siteUrl: string): string {
  return new URL(path, siteUrl).toString();
}

function escapeXml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toRssDate(value: string | null | undefined): string {
  if (!value) {
    return '';
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toUTCString();
}

export const GET: APIRoute = async () => {
  const siteUrl = getSiteOrigin();
  const siteIdentity = readSiteIdentity();
  const feedUrl = absoluteUrl('/rss.xml', siteUrl);
  const posts = await getPublicFeedPosts(30);

  const items = posts
    .map((post) => {
      const postUrl = absoluteUrl(`/posts/${post.slug}`, siteUrl);
      const excerpt = post.excerpt ? decodeHtmlEntities(post.excerpt) : '';
      const fullContentHtml = renderRssContentHtml(post.content_markdown ?? '', siteUrl) || excerpt;
      const pubDate = toRssDate(post.published_at);

      return `    <item>
      <title>${escapeXml(decodeHtmlEntities(post.title))}</title>
      <link>${escapeXml(postUrl)}</link>
      <guid isPermaLink="true">${escapeXml(postUrl)}</guid>
      ${pubDate ? `<pubDate>${escapeXml(pubDate)}</pubDate>` : ''}
      <description>${escapeXml(excerpt)}</description>
      <content:encoded>${escapeXml(fullContentHtml)}</content:encoded>
    </item>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${escapeXml(siteIdentity.name)}</title>
    <description>${escapeXml(siteIdentity.description)}</description>
    <link>${escapeXml(siteUrl)}</link>
    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />
    <language>${escapeXml(SITE_LANGUAGE)}</language>
    <ttl>60</ttl>
    <lastBuildDate>${escapeXml(new Date().toUTCString())}</lastBuildDate>
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8'
    }
  });
};
