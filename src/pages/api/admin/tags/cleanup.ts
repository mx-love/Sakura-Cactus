import type { APIRoute } from 'astro';
import { cleanupAdminUnusedTags } from '@/features/tags/tag.service';
import { reportError } from '@/lib/logging';
import { capturePublicCacheState, invalidatePublicCache } from '@/lib/public-cache-invalidation';
import { jsonError, jsonOk } from '@/lib/response';

export const prerender = false;

export const POST: APIRoute = async (context) => {
  const before = await capturePublicCacheState();

  try {
    const result = await cleanupAdminUnusedTags();
    if (result.deletedCount > 0) {
      await invalidatePublicCache(context, { settings: true }, before);
    }
    return jsonOk(result);
  } catch (error) {
    reportError('Cleanup unused tags failed.', error);
    return jsonError('TAG_CLEANUP_FAILED', '清理未引用标签失败。', { status: 500 });
  }
};
