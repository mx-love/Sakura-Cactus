import type { PostRow, PostStatus, PostVisibility } from '@/lib/database.types';
import { decodeHtmlEntities, extractFirstImageUrl, renderMarkdown } from './post.renderer';

export type { PostRow, PostStatus, PostVisibility };

export interface PublicPostTag {
  name: string;
  slug: string;
}

export interface PostInput {
  title: string;
  excerpt?: string | null;
  contentMarkdown: string;
  status?: PostStatus;
  visibility?: PostVisibility;
  publishedAt?: string | null;
  tags?: string[] | string | null;
}

export interface CreatePostInput extends PostInput {
  status?: PostStatus;
}

export interface UpdatePostInput extends PostInput {
  status: PostStatus;
}

export interface PostListFilters {
  status?: PostStatus;
  visibility?: PostVisibility;
}

export interface MonthlyPostStatsRange {
  monthStart: string;
  nextMonthStart: string;
  currentTime: string;
}

export interface MonthlyPostStats {
  postCount: number;
  wordCount: number;
}

export interface PublicPostSummary {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  coverImageUrl: string | null;
  tags: PublicPostTag[];
  publishedAt: string | null;
  pinnedAt: string | null;
  updatedAt: string;
}

export interface PublicPostDetail extends PublicPostSummary {
  contentHtml: string;
  wordCount: number;
  readingTimeMinutes: number;
  seoTitle: string | null;
  seoDescription: string | null;
  status: PostStatus;
  visibility: PostVisibility;
}

type PostWithCoverProjection = PostRow & {
  cover_asset_token?: string | null;
};

export function resolvePostCoverImageUrl(post: PostWithCoverProjection): string | null {
  if (post.cover_asset_id && post.cover_asset_token) {
    return `/i/${post.cover_asset_token}`;
  }

  return extractFirstImageUrl(post.content_markdown);
}

export function toPublicPostSummary(post: PostRow, tags: PublicPostTag[] = []): PublicPostSummary {
  return {
    id: post.id,
    slug: post.slug,
    title: decodeHtmlEntities(post.title),
    excerpt: post.excerpt ? decodeHtmlEntities(post.excerpt) : null,
    coverImageUrl: resolvePostCoverImageUrl(post),
    tags: tags.map((tag) => ({ name: decodeHtmlEntities(tag.name), slug: tag.slug })),
    publishedAt: post.published_at,
    pinnedAt: post.pinned_at,
    updatedAt: post.updated_at
  };
}

export function toPublicPostDetail(post: PostRow, tags: PublicPostTag[] = []): PublicPostDetail {
  return {
    ...toPublicPostSummary(post, tags),
    // Re-render from Markdown on read so legacy/stale stored HTML always uses the current sanitizer policy.
    contentHtml: renderMarkdown(post.content_markdown),
    wordCount: Math.max(0, Number(post.word_count) || 0),
    readingTimeMinutes: Math.max(1, Number(post.reading_time_minutes) || 1),
    seoTitle: post.seo_title ? decodeHtmlEntities(post.seo_title) : null,
    seoDescription: post.seo_description ? decodeHtmlEntities(post.seo_description) : null,
    status: post.status,
    visibility: post.visibility
  };
}
