export interface ImageCompressionOptions {
  enabled?: boolean;
  maxDimension?: number;
  minBytesToCompress?: number;
  quality?: number;
}

export interface ImageCompressionResult {
  file: File;
  compressed: boolean;
  originalSize: number;
  finalSize: number;
  savedBytes: number;
  savedPercent: number;
}

export const DEFAULT_MAX_DIMENSION = 2048;
export const DEFAULT_MIN_BYTES_TO_COMPRESS = 120 * 1024;
export const DEFAULT_COMPRESSION_QUALITY = 0.84;

export function shouldSkipCompression(file: Pick<File, 'type' | 'size'>, minBytes = DEFAULT_MIN_BYTES_TO_COMPRESS): boolean {
  if (!file.type.startsWith('image/')) return true;
  // Preserve GIF animation and skip unsupported vector types.
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return true;
  // Skip tiny already-optimized images (especially tiny WebP).
  if (file.type === 'image/webp' && file.size < minBytes) return true;
  if (file.size < minBytes) return true;
  return false;
}

export function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension = DEFAULT_MAX_DIMENSION
): { width: number; height: number; resized: boolean } {
  if (width <= 0 || height <= 0) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)), resized: false };
  }

  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width: Math.round(width), height: Math.round(height), resized: false };
  }

  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true
  };
}

export function replaceFileExtension(name: string, nextExtension: string): string {
  const cleanExt = nextExtension.replace(/^\.+/, '');
  const base = name.replace(/\.[^.\/\\]+$/, '') || 'image';
  return `${base}.${cleanExt}`;
}

export function formatBytesShort(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatCompressionSummary(results: ImageCompressionResult[]): string | null {
  const compressedItems = results.filter((item) => item.compressed && item.savedBytes > 0);
  if (compressedItems.length === 0) return null;

  const originalTotal = compressedItems.reduce((sum, item) => sum + item.originalSize, 0);
  const finalTotal = compressedItems.reduce((sum, item) => sum + item.finalSize, 0);
  const savedPercent = originalTotal > 0 ? Math.round(((originalTotal - finalTotal) / originalTotal) * 100) : 0;

  return `已自动压缩 ${formatBytesShort(originalTotal)} → ${formatBytesShort(finalTotal)}（节省 ${savedPercent}%）`;
}

function loadHtmlImage(file: File): Promise<{ image: HTMLImageElement; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve({ image, cleanup: () => URL.revokeObjectURL(objectUrl) });
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unable to decode image for compression.'));
    };
    image.src = objectUrl;
  });
}

function encodeCanvasBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

export async function compressImageForUpload(
  file: File,
  options: ImageCompressionOptions = {}
): Promise<ImageCompressionResult> {
  const fallback: ImageCompressionResult = {
    file,
    compressed: false,
    originalSize: file.size,
    finalSize: file.size,
    savedBytes: 0,
    savedPercent: 0
  };

  if (options.enabled === false || typeof document === 'undefined') {
    return fallback;
  }

  const minBytes = options.minBytesToCompress ?? DEFAULT_MIN_BYTES_TO_COMPRESS;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options.quality ?? DEFAULT_COMPRESSION_QUALITY;

  if (shouldSkipCompression(file, minBytes)) {
    return fallback;
  }

  try {
    const { image, cleanup } = await loadHtmlImage(file);
    try {
      const target = computeTargetDimensions(image.naturalWidth, image.naturalHeight, maxDimension);
      const canvas = document.createElement('canvas');
      canvas.width = target.width;
      canvas.height = target.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return fallback;

      ctx.drawImage(image, 0, 0, target.width, target.height);

      // Prefer WebP for best size/quality ratio (including alpha transparency); fall back to JPEG for opaque photos.
      let blob = await encodeCanvasBlob(canvas, 'image/webp', quality);
      let nextMime = 'image/webp';
      let nextExt = 'webp';

      if (!blob || blob.type !== 'image/webp') {
        if (file.type === 'image/jpeg') {
          blob = await encodeCanvasBlob(canvas, 'image/jpeg', quality);
          nextMime = 'image/jpeg';
          nextExt = 'jpg';
        } else {
          return fallback;
        }
      }

      if (!blob || blob.size >= file.size) {
        return fallback;
      }

      const nextFile = new File([blob], replaceFileExtension(file.name, nextExt), {
        type: nextMime,
        lastModified: file.lastModified
      });

      const savedBytes = file.size - nextFile.size;
      const savedPercent = file.size > 0 ? Math.round((savedBytes / file.size) * 100) : 0;

      return {
        file: nextFile,
        compressed: true,
        originalSize: file.size,
        finalSize: nextFile.size,
        savedBytes,
        savedPercent
      };
    } finally {
      cleanup();
    }
  } catch {
    // Compression is strictly best-effort; always fall back to the original file.
    return fallback;
  }
}
