import type { APIRoute } from 'astro';
import { getAdminRuntimeStatus } from '@/features/settings/status.service';
import { reportError } from '@/lib/logging';
import { jsonError, jsonOk } from '@/lib/response';

export const prerender = false;

export const GET: APIRoute = async () => {
  try {
    const status = await getAdminRuntimeStatus();
    return jsonOk(status);
  } catch (error) {
    reportError('Read admin runtime status failed.', error);
    return jsonError('STATUS_READ_FAILED', '无法读取站点运行状态。', { status: 500 });
  }
};
