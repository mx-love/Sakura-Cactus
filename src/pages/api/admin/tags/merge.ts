import type { APIRoute } from 'astro';
import { isTagValidationError, mergeAdminTags } from '@/features/tags/tag.service';
import { reportError } from '@/lib/logging';
import { capturePublicCacheState, invalidatePublicCache } from '@/lib/public-cache-invalidation';
import { jsonError, jsonOk } from '@/lib/response';

export const prerender = false;

export const POST: APIRoute = async (context) => {
  let body: { sourceId?: unknown; targetId?: unknown };

  try {
    body = (await context.request.json()) as { sourceId?: unknown; targetId?: unknown };
  } catch {
    return jsonError('INVALID_JSON', '无效的 JSON 请求体。', { status: 400 });
  }

  const sourceId = typeof body?.sourceId === 'string' ? body.sourceId.trim() : '';
  const targetId = typeof body?.targetId === 'string' ? body.targetId.trim() : '';
  const before = await capturePublicCacheState();

  try {
    const result = await mergeAdminTags(sourceId, targetId);
    await invalidatePublicCache(context, { tagSlugs: [result.source.slug, result.target.slug] }, before);
    return jsonOk(result);
  } catch (error) {
    if (isTagValidationError(error)) {
      const status = error.code === 'TAG_NOT_FOUND' ? 404 : 400;
      return jsonError(error.code, error.message, { status });
    }

    reportError('Merge admin tags failed.', error);
    return jsonError('TAG_MERGE_FAILED', '合并标签失败。', { status: 500 });
  }
};
