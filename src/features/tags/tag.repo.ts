import { createRandomId } from '@/features/auth/crypto.service';
import { nowIso } from '@/lib/db';
import type { PostRow, TagRow } from '@/lib/database.types';

export interface PublicTagSummary extends TagRow {
  post_count: number;
}

const POST_SELECT = `SELECT posts.id, posts.slug, posts.title, posts.excerpt, posts.content_markdown,
  NULL AS content_html, posts.cover_asset_id, posts.status, posts.visibility, NULL AS seo_title,
  NULL AS seo_description, posts.reading_time_minutes, posts.word_count, posts.published_at,
  posts.pinned_at, posts.created_at, posts.updated_at,
  cover_assets.token AS cover_asset_token`;

// Shared filter for every public tag aggregate: only published, public,
// already-live posts count, and the about page never does.
const PUBLIC_TAGGED_POST_CONDITIONS = `posts.status = 'published'
         AND posts.visibility = 'public'
         AND posts.published_at IS NOT NULL
         AND posts.published_at <= ?
         AND posts.slug != 'about'`;

export async function findTagByName(db: D1Database, name: string): Promise<TagRow | null> {
  return db
    .prepare('SELECT id, name, slug, color, created_at, updated_at FROM tags WHERE name = ? LIMIT 1')
    .bind(name)
    .first<TagRow>();
}

export async function findTagBySlug(db: D1Database, slug: string): Promise<TagRow | null> {
  return db
    .prepare('SELECT id, name, slug, color, created_at, updated_at FROM tags WHERE slug = ? LIMIT 1')
    .bind(slug)
    .first<TagRow>();
}

export async function tagSlugExists(db: D1Database, slug: string): Promise<boolean> {
  const row = await db.prepare('SELECT id FROM tags WHERE slug = ? LIMIT 1').bind(slug).first<{ id: string }>();
  return Boolean(row);
}

export async function createTag(db: D1Database, name: string, slug: string): Promise<TagRow> {
  const now = nowIso();
  const tag: TagRow = {
    id: createRandomId('tag'),
    name,
    slug,
    color: null,
    created_at: now,
    updated_at: now
  };

  await db
    .prepare('INSERT INTO tags (id, name, slug, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(tag.id, tag.name, tag.slug, tag.color, tag.created_at, tag.updated_at)
    .run();

  return tag;
}

export async function replacePostTags(db: D1Database, postId: string, tagIds: string[]): Promise<void> {
  await db.batch(getPostTagReplacementStatements(db, postId, tagIds));
}

export function getPostTagReplacementStatements(db: D1Database, postId: string, tagIds: string[]): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM post_tags WHERE post_id = ?').bind(postId),
    ...[...new Set(tagIds)].map((tagId) => db.prepare('INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?)').bind(postId, tagId))
  ];
}

export async function listTagsForPost(db: D1Database, postId: string): Promise<TagRow[]> {
  const result = await db
    .prepare(
      `SELECT tags.id, tags.name, tags.slug, tags.color, tags.created_at, tags.updated_at
       FROM tags
       INNER JOIN post_tags ON post_tags.tag_id = tags.id
       WHERE post_tags.post_id = ?
       ORDER BY tags.name ASC`
    )
    .bind(postId)
    .all<TagRow>();

  return result.results ?? [];
}

export async function listPublicTags(db: D1Database, now: string): Promise<PublicTagSummary[]> {
  const result = await db
    .prepare(
      `SELECT tags.id, tags.name, tags.slug, tags.color, tags.created_at, tags.updated_at,
        COUNT(posts.id) AS post_count
       FROM tags
       INNER JOIN post_tags ON post_tags.tag_id = tags.id
       INNER JOIN posts ON posts.id = post_tags.post_id
       WHERE ${PUBLIC_TAGGED_POST_CONDITIONS}
       GROUP BY tags.id
       ORDER BY tags.name ASC`
    )
    .bind(now)
    .all<PublicTagSummary>();

  return result.results ?? [];
}

export async function listPublicPostsByTagSlug(db: D1Database, slug: string, now: string): Promise<PostRow[]> {
  const result = await db
    .prepare(
      `${POST_SELECT}
       FROM posts
       LEFT JOIN assets cover_assets ON cover_assets.id = posts.cover_asset_id
         AND cover_assets.deleted_at IS NULL
         AND cover_assets.visibility != 'deleted'
         AND cover_assets.mime_type != 'image/svg+xml'
       INNER JOIN post_tags ON post_tags.post_id = posts.id
       INNER JOIN tags ON tags.id = post_tags.tag_id
       WHERE tags.slug = ?
         AND posts.status = 'published'
         AND posts.visibility = 'public'
         AND posts.published_at IS NOT NULL
         AND posts.published_at <= ?
         AND posts.slug != 'about'
       ORDER BY posts.published_at DESC, posts.updated_at DESC
       LIMIT 50`
    )
    .bind(slug, now)
    .all<PostRow>();

  return result.results ?? [];
}

export interface PublicTagYearCountRow {
  tag_id: string;
  year: number;
  post_count: number;
}

export interface PublicTagLatestPostRow {
  tag_id: string;
  slug: string;
  title: string;
  published_at: string;
}

/** Earliest publication instant among public posts, used as the start of yearly series. */
export async function findFirstPublicPostDate(db: D1Database, now: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT MIN(posts.published_at) AS first_published_at FROM posts WHERE ${PUBLIC_TAGGED_POST_CONDITIONS}`)
    .bind(now)
    .first<{ first_published_at: string | null }>();
  return row?.first_published_at ?? null;
}

/**
 * Post counts per tag and site-local year for every tag, in one aggregate
 * query. Years are bucketed with precomputed UTC instants for each local
 * January 1st, newest first, so the SQL stays independent of the configured
 * time zone. No tag id list is bound, which keeps the query under D1's bound
 * parameter limit however many tags exist.
 */
export async function listPublicTagYearCounts(
  db: D1Database,
  yearStarts: Array<{ year: number; start: string }>,
  now: string
): Promise<PublicTagYearCountRow[]> {
  if (yearStarts.length === 0) return [];
  const ordered = [...yearStarts].sort((a, b) => b.year - a.year);
  const bucket = `CASE ${ordered.map(() => 'WHEN posts.published_at >= ? THEN ?').join(' ')} ELSE NULL END`;
  const result = await db
    .prepare(
      `SELECT post_tags.tag_id AS tag_id, ${bucket} AS year, COUNT(*) AS post_count
       FROM post_tags
       INNER JOIN posts ON posts.id = post_tags.post_id
       WHERE ${PUBLIC_TAGGED_POST_CONDITIONS}
       GROUP BY post_tags.tag_id, year`
    )
    .bind(...ordered.flatMap(({ year, start }) => [start, year]), now)
    .all<PublicTagYearCountRow>();
  return (result.results ?? []).filter((row) => row.year !== null);
}

/** The newest public post for every tag, in one windowed query. */
export async function listLatestPublicPostsForTags(db: D1Database, now: string): Promise<PublicTagLatestPostRow[]> {
  const result = await db
    .prepare(
      `SELECT tag_id, slug, title, published_at FROM (
         SELECT post_tags.tag_id AS tag_id, posts.slug AS slug, posts.title AS title, posts.published_at AS published_at,
           ROW_NUMBER() OVER (PARTITION BY post_tags.tag_id ORDER BY posts.published_at DESC, posts.updated_at DESC) AS position
         FROM post_tags
         INNER JOIN posts ON posts.id = post_tags.post_id
         WHERE ${PUBLIC_TAGGED_POST_CONDITIONS}
       ) WHERE position = 1`
    )
    .bind(now)
    .all<PublicTagLatestPostRow>();
  return result.results ?? [];
}

export interface AdminTagSummary extends TagRow {
  post_count: number;
}

export async function findTagById(db: D1Database, id: string): Promise<TagRow | null> {
  return db
    .prepare('SELECT id, name, slug, color, created_at, updated_at FROM tags WHERE id = ? LIMIT 1')
    .bind(id)
    .first<TagRow>();
}

export async function listAdminTags(db: D1Database): Promise<AdminTagSummary[]> {
  const result = await db
    .prepare(
      `SELECT tags.id, tags.name, tags.slug, tags.color, tags.created_at, tags.updated_at,
        COUNT(post_tags.post_id) AS post_count
       FROM tags
       LEFT JOIN post_tags ON post_tags.tag_id = tags.id
       GROUP BY tags.id
       ORDER BY post_count DESC, tags.name ASC`
    )
    .all<AdminTagSummary>();
  return result.results ?? [];
}

export async function updateTagNameAndSlug(db: D1Database, id: string, name: string, slug: string): Promise<TagRow | null> {
  const now = nowIso();
  await db
    .prepare('UPDATE tags SET name = ?, slug = ?, updated_at = ? WHERE id = ?')
    .bind(name, slug, now, id)
    .run();
  return findTagById(db, id);
}

export async function mergeTagsInDb(db: D1Database, sourceId: string, targetId: string): Promise<void> {
  const now = nowIso();
  await db.batch([
    db
      .prepare('INSERT OR IGNORE INTO post_tags (post_id, tag_id) SELECT post_id, ? FROM post_tags WHERE tag_id = ?')
      .bind(targetId, sourceId),
    db.prepare('DELETE FROM post_tags WHERE tag_id = ?').bind(sourceId),
    db.prepare('DELETE FROM tags WHERE id = ?').bind(sourceId),
    db.prepare('UPDATE tags SET updated_at = ? WHERE id = ?').bind(now, targetId)
  ]);
}

export async function deleteTagById(db: D1Database, id: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM post_tags WHERE tag_id = ?').bind(id),
    db.prepare('DELETE FROM tags WHERE id = ?').bind(id)
  ]);
}

export async function deleteUnusedTags(db: D1Database): Promise<number> {
  const unused = await db
    .prepare(
      `SELECT tags.id FROM tags
       LEFT JOIN post_tags ON post_tags.tag_id = tags.id
       WHERE post_tags.post_id IS NULL`
    )
    .all<{ id: string }>();

  const ids = (unused.results ?? []).map((row) => row.id);
  if (ids.length === 0) return 0;

  await db.batch(ids.map((id) => db.prepare('DELETE FROM tags WHERE id = ?').bind(id)));
  return ids.length;
}
