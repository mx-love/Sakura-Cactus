import type { APIRoute } from 'astro';
import {
  deleteAdminTag,
  isTagValidationError,
  renameAdminTag
} from '@/features/tags/tag.service';
import { reportError } from '@/lib/logging';
import { capturePublicCacheState, invalidatePublicCache } from '@/lib/public-cache-invalidation';
import { jsonError, jsonOk } from '@/lib/response';

export const prerender = false;

export const PATCH: APIRoute = async (context) => {
  const id = context.params.id?.trim() ?? '';
  if (!id) {
    return jsonError('INVALID_TAG_ID', '缺少标签 ID。', { status: 400 });
  }

  let body: { name?: unknown };
  try {
    body = (await context.request.json()) as { name?: unknown };
  } catch {
    return jsonError('INVALID_JSON', '无效的 JSON 请求体。', { status: 400 });
  }

  const before = await capturePublicCacheState();

  try {
    const { tag, oldSlug } = await renameAdminTag(id, body?.name);
    await invalidatePublicCache(context, { tagSlugs: [oldSlug, tag.slug] }, before);
    return jsonOk({ tag });
  } catch (error) {
    if (isTagValidationError(error)) {
      const status = error.code === 'TAG_NOT_FOUND' ? 404 : error.code === 'TAG_NAME_EXISTS' ? 409 : 400;
      return jsonError(error.code, error.message, { status });
    }

    reportError('Rename admin tag failed.', error);
    return jsonError('TAG_RENAME_FAILED', '重命名标签失败。', { status: 500 });
  }
};

export const DELETE: APIRoute = async (context) => {
  const id = context.params.id?.trim() ?? '';
  if (!id) {
    return jsonError('INVALID_TAG_ID', '缺少标签 ID。', { status: 400 });
  }

  const before = await capturePublicCacheState();

  try {
    const deleted = await deleteAdminTag(id);
    await invalidatePublicCache(context, { tagSlugs: [deleted.slug] }, before);
    return jsonOk({ deleted });
  } catch (error) {
    if (isTagValidationError(error)) {
      const status = error.code === 'TAG_NOT_FOUND' ? 404 : 400;
      return jsonError(error.code, error.message, { status });
    }

    reportError('Delete admin tag failed.', error);
    return jsonError('TAG_DELETE_FAILED', '删除标签失败。', { status: 500 });
  }
};
