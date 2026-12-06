import { useState, type SubmitEvent } from 'react';
import { compressImageForUpload, formatCompressionSummary } from '@/lib/image-compress';

interface ApiErrorResponse {
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export function MediaUploader() {
  const [file, setFile] = useState<File | null>(null);
  const [compressBeforeUpload, setCompressBeforeUpload] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!file) {
      setError('请先选择一张图片。');
      return;
    }

    setError(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      const prepared = await compressImageForUpload(file, { enabled: compressBeforeUpload });
      const summary = formatCompressionSummary([prepared]);
      if (summary) {
        setStatusMessage(summary);
      }

      const formData = new FormData();
      formData.append('file', prepared.file);

      const response = await fetch('/api/admin/assets/upload', {
        method: 'POST',
        credentials: 'same-origin',
        body: formData
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as ApiErrorResponse | null;
        setError(payload?.error.message ?? '图片上传失败，请重试。');
        return;
      }

      window.location.reload();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center" onSubmit={handleSubmit}>
      <label className="sc-media-dropzone group flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-[28px] border border-dashed border-[var(--color-border-strong)] px-5 py-6 text-center transition hover:border-[var(--color-primary)]">
        <span className="text-2xl font-light text-[var(--color-primary)]">+</span>
        <span className="mt-3 block text-sm font-black">选择要上传的图片</span>
        <span className="mt-1 block text-xs leading-5 text-[var(--color-muted)]">
          支持 WebP、JPG、PNG、GIF（单张上限 5 MiB），文件存于私有 R2。
        </span>
        <input
          accept="image/webp,image/jpeg,image/png,image/gif"
          className="mt-4 w-full max-w-sm text-sm text-[var(--color-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-[var(--color-primary-soft)] file:px-3 file:py-2 file:text-sm file:font-bold file:text-[var(--color-text)]"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          type="file"
        />
        {file ? <span className="mt-2 block text-xs font-bold text-[var(--color-text)]">{file.name}</span> : null}
      </label>
      <div className="space-y-3">
        <label className="flex items-center gap-2 text-xs text-[var(--color-muted)]">
          <input
            checked={compressBeforeUpload}
            onChange={(event) => setCompressBeforeUpload(event.target.checked)}
            type="checkbox"
          />
          <span>上传前自动压缩大图（转 WebP，保留 GIF 动图）</span>
        </label>
        <button
          className="sc-button sc-button-primary w-full disabled:opacity-60 lg:w-auto"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? '上传中...' : '上传图片'}
        </button>
        {statusMessage ? <p className="text-xs text-[var(--color-success)]">{statusMessage}</p> : null}
        {error ? <p className="sc-field-error max-w-sm">{error}</p> : null}
      </div>
    </form>
  );
}
