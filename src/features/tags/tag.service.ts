import { randomBytes } from '@/features/auth/crypto.service';
import { getDb, nowIso } from '@/lib/db';
import type { TagRow } from '@/lib/database.types';
import {
  findTagById,
  findTagByName,
  getPostTagReplacementStatements,
  listAdminTags,
  listPublicPostsByTagSlug,
  listPublicTags,
  findFirstPublicPostDate,
  listPublicTagYearCounts,
  listLatestPublicPostsForTags,
  mergeTagsInDb,
  deleteTagById,
  deleteUnusedTags,
  replacePostTags,
  tagSlugExists,
  createTag,
  listTagsForPost,
  updateTagNameAndSlug,
  type AdminTagSummary
} from './tag.repo';
import { decodeHtmlEntities } from '@/features/posts/post.renderer';
import { getSiteDateParts, getSiteMonthRange } from '@/lib/site-time';
import { buildSubjectRows, selectVisibleTags, tagSeriesYears, type SubjectRow } from './tag-index';
import { toPublicPostSummary, type PublicPostSummary } from '@/features/posts/post.types';

const TAG_SLUG_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MAX_TAGS_PER_POST = 12;
const MAX_TAG_LENGTH = 40;

function randomTagSlug(): string {
  const bytes = randomBytes(8);
  let slug = 't-';

  for (const byte of bytes) {
    slug += TAG_SLUG_ALPHABET[byte % TAG_SLUG_ALPHABET.length];
  }

  return slug;
}

function slugifyTagName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 48);
}

export function parseTagNames(value: unknown): string[] {
  if (value == null) {
    return [];
  }

  const raw = Array.isArray(value) ? value.join(',') : String(value);
  const names = raw
    .split(/[,，、\n\r\t ]+/)
    .map((tag) => tag.trim().replace(/^#+/, '').trim())
    .filter(Boolean)
    .map((tag) => tag.slice(0, MAX_TAG_LENGTH));

  return [...new Set(names)].slice(0, MAX_TAGS_PER_POST);
}

async function createUniqueTagSlug(db: D1Database, name: string): Promise<string> {
  const baseSlug = slugifyTagName(name);

  if (baseSlug && !(await tagSlugExists(db, baseSlug))) {
    return baseSlug;
  }

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const slug = randomTagSlug();

    if (!(await tagSlugExists(db, slug))) {
      return slug;
    }
  }

  throw new Error('Unable to generate tag slug.');
}

export async function syncPostTags(db: D1Database, postId: string, tagNames: string[]): Promise<TagRow[]> {
  const { tags } = await preparePostTags(db, tagNames);

  await replacePostTags(db, postId, tags.map((tag) => tag.id));
  return tags;
}

export async function preparePostTags(db: D1Database, tagNames: string[]): Promise<{ tags: TagRow[]; tagIds: string[] }> {
  const tags: TagRow[] = [];

  for (const name of tagNames) {
    const existing = await findTagByName(db, name);
    const tag = existing ?? (await createTag(db, name, await createUniqueTagSlug(db, name)));
    tags.push(tag);
  }

  return { tags, tagIds: tags.map((tag) => tag.id) };
}

export function getPostTagSyncStatements(db: D1Database, postId: string, tagIds: string[]): D1PreparedStatement[] {
  return getPostTagReplacementStatements(db, postId, tagIds);
}

export async function getPostTags(db: D1Database, postId: string): Promise<TagRow[]> {
  return listTagsForPost(db, postId);
}

export async function getPublicTags() {
  return listPublicTags(getDb(), nowIso());
}

export async function getPublicPostsByTagSlug(slug: string): Promise<PublicPostSummary[]> {
  const posts = await listPublicPostsByTagSlug(getDb(), slug, nowIso());
  return posts.map((post) => toPublicPostSummary(post));
}

export interface PublicTagIndex {
  total: number;
  years: number[];
  subjects: SubjectRow[];
}

/**
 * Everything /tags renders, from four aggregate queries whatever the number of
 * tags: visible tag counts, the first public post date, per-tag yearly counts
 * and the latest post per tag. Every visible tag gets a row, busiest first.
 */
export async function getPublicTagIndex(db: D1Database = getDb(), now = nowIso()): Promise<PublicTagIndex> {
  const tags = selectVisibleTags(await listPublicTags(db, now));
  if (tags.length === 0) return { total: 0, years: [], subjects: [] };

  const firstPublished = await findFirstPublicPostDate(db, now);
  const years = tagSeriesYears(firstPublished ? getSiteDateParts(firstPublished).year : null, getSiteDateParts(now).year);
  // Each local year starts at the site-time-zone January 1st, expressed as a UTC instant.
  const yearStarts = years.map((year) => ({ year, start: getSiteMonthRange(Date.UTC(year, 0, 15)).monthStart }));
  const [yearCounts, latestPosts] = await Promise.all([
    listPublicTagYearCounts(db, yearStarts, now),
    listLatestPublicPostsForTags(db, now)
  ]);

  return {
    total: tags.length,
    years,
    subjects: buildSubjectRows(tags, years, yearCounts, latestPosts).map((tag) => ({
      ...tag,
      latest: tag.latest ? { ...tag.latest, title: decodeHtmlEntities(tag.latest.title) } : null
    }))
  };
}

export class TagValidationError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function isTagValidationError(error: unknown): error is TagValidationError {
  return error instanceof TagValidationError;
}

export function normalizeSingleTagName(value: unknown): string {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/^#+/, '')
    .trim();

  if (!cleaned) {
    throw new TagValidationError('INVALID_TAG_NAME', '标签名称不能为空。');
  }

  if (cleaned.length > MAX_TAG_LENGTH) {
    throw new TagValidationError('TAG_NAME_TOO_LONG', `标签名称最多 ${MAX_TAG_LENGTH} 个字符。`);
  }

  if (/[,，、\n\r\t]/.test(cleaned)) {
    throw new TagValidationError('INVALID_TAG_NAME', '单个标签名称不能包含逗号或换行符。');
  }

  return cleaned;
}

export async function getAdminTags(db: D1Database = getDb()): Promise<AdminTagSummary[]> {
  const tags = await listAdminTags(db);
  return tags.map((tag) => ({
    ...tag,
    name: decodeHtmlEntities(tag.name),
    post_count: Number(tag.post_count) || 0
  }));
}

export async function renameAdminTag(
  id: string,
  rawName: unknown,
  db: D1Database = getDb()
): Promise<{ tag: TagRow; oldSlug: string }> {
  const existing = await findTagById(db, id);
  if (!existing) {
    throw new TagValidationError('TAG_NOT_FOUND', '未找到该标签。');
  }

  const nextName = normalizeSingleTagName(rawName);
  if (nextName === existing.name) {
    return { tag: existing, oldSlug: existing.slug };
  }

  const duplicate = await findTagByName(db, nextName);
  if (duplicate && duplicate.id !== id) {
    throw new TagValidationError('TAG_NAME_EXISTS', `标签「${nextName}」已存在，请使用“合并”功能。`);
  }

  const candidateSlug = slugifyTagName(nextName);
  const nextSlug =
    candidateSlug && (candidateSlug === existing.slug || !(await tagSlugExists(db, candidateSlug)))
      ? candidateSlug
      : await createUniqueTagSlug(db, nextName);

  const updated = await updateTagNameAndSlug(db, id, nextName, nextSlug);
  if (!updated) {
    throw new TagValidationError('TAG_NOT_FOUND', '未找到该标签。');
  }

  return { tag: updated, oldSlug: existing.slug };
}

export async function mergeAdminTags(
  sourceId: string,
  targetId: string,
  db: D1Database = getDb()
): Promise<{ source: TagRow; target: TagRow }> {
  if (!sourceId || !targetId) {
    throw new TagValidationError('INVALID_TAG_MERGE', '请选择源标签与目标标签。');
  }

  if (sourceId === targetId) {
    throw new TagValidationError('INVALID_TAG_MERGE', '不能将标签合并到自身。');
  }

  const [source, target] = await Promise.all([findTagById(db, sourceId), findTagById(db, targetId)]);
  if (!source || !target) {
    throw new TagValidationError('TAG_NOT_FOUND', '源标签或目标标签不存在。');
  }

  await mergeTagsInDb(db, source.id, target.id);
  return { source, target };
}

export async function deleteAdminTag(id: string, db: D1Database = getDb()): Promise<TagRow> {
  const existing = await findTagById(db, id);
  if (!existing) {
    throw new TagValidationError('TAG_NOT_FOUND', '未找到该标签。');
  }

  await deleteTagById(db, id);
  return existing;
}

export async function cleanupAdminUnusedTags(db: D1Database = getDb()): Promise<{ deletedCount: number }> {
  const deletedCount = await deleteUnusedTags(db);
  return { deletedCount };
}
