interface ApiErrorBody {
  error?: { message?: string };
}

interface InspectPayload {
  data: {
    inspect: {
      importPlanToken?: string;
      file: {
        articles?: number;
        tags?: number;
        media?: number;
        friends?: number;
      };
      availableSections: {
        articles: boolean;
        media: boolean;
        friends: boolean;
      };
    };
  };
}

interface ImportPayload {
  data: {
    result: {
      articles: { created: number; overwritten: number; skipped: number };
      tags: { created: number; reused: number };
      media: { uploaded: number; reused: number; failed: number };
      friends: { created: number; updated: number; skipped: number };
    };
  };
}

export function bindDataPortabilityPage(): void {
  const exportArticles = document.getElementById('export-articles');
  const exportMedia = document.getElementById('export-media');
  const exportFriends = document.getElementById('export-friends');
  const exportButton = document.getElementById('export-button');
  const exportMessage = document.getElementById('export-message');
  const exportMediaNote = document.getElementById('export-media-note');
  const importFile = document.getElementById('import-file');
  const inspectMessage = document.getElementById('inspect-message');
  const fileSummary = document.getElementById('file-summary');
  const importControls = document.getElementById('import-controls');
  const importArticles = document.getElementById('import-articles');
  const importMedia = document.getElementById('import-media');
  const importFriends = document.getElementById('import-friends');
  const articleConflict = document.getElementById('article-conflict');
  const friendConflict = document.getElementById('friend-conflict');
  const importButton = document.getElementById('import-button');
  const importResult = document.getElementById('import-result');

  let importPlanToken = '';
  let inspectedFile: File | null = null;

  function checked(input: HTMLElement | null): boolean {
    return input instanceof HTMLInputElement ? input.checked : false;
  }

  function setText(id: string, value: string | number): void {
    const node = document.getElementById(id);
    if (node) {
      node.textContent = String(value);
    }
  }

  function setMessage(node: HTMLElement | null, text: string, isError = false): void {
    if (!node) return;
    node.textContent = text;
    node.dataset.state = isError ? 'error' : 'success';
  }

  async function readApiError(response: Response, fallback: string): Promise<string> {
    const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
    return payload?.error?.message || fallback;
  }

  function syncExportControls(): void {
    if (exportMedia instanceof HTMLInputElement) {
      exportMedia.disabled = !checked(exportArticles);
      if (exportMedia.disabled) {
        exportMedia.checked = false;
      }
    }

    if (exportMediaNote) {
      exportMediaNote.hidden = checked(exportMedia) || !checked(exportArticles);
    }
  }

  function syncImportControls(): void {
    if (importMedia instanceof HTMLInputElement) {
      importMedia.disabled = !checked(importArticles) || importMedia.dataset.available !== 'true';
      if (importMedia.disabled) {
        importMedia.checked = false;
      }
    }

    if (importButton instanceof HTMLButtonElement) {
      importButton.disabled = !checked(importArticles) && !checked(importFriends);
    }
  }

  exportArticles?.addEventListener('change', syncExportControls);
  exportMedia?.addEventListener('change', syncExportControls);
  syncExportControls();

  if (exportButton instanceof HTMLButtonElement) {
    exportButton.addEventListener('click', async () => {
      exportButton.disabled = true;
      setMessage(exportMessage, '正在导出……');

      try {
        const response = await fetch('/api/admin/data-portability/export', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            articles: checked(exportArticles),
            media: checked(exportMedia),
            friends: checked(exportFriends)
          })
        });

        if (!response.ok) {
          throw new Error(await readApiError(response, '导出失败。'));
        }

        const blob = await response.blob();
        const disposition = response.headers.get('Content-Disposition') || '';
        const match = /filename="([^"]+)"/.exec(disposition);
        const filename = match?.[1] || 'sakura-cactus-data.json';
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
        setMessage(exportMessage, '已生成博客数据文件。');
      } catch (error) {
        setMessage(exportMessage, error instanceof Error ? error.message : '导出失败。', true);
      } finally {
        exportButton.disabled = false;
      }
    });
  }

  importArticles?.addEventListener('change', syncImportControls);
  importMedia?.addEventListener('change', syncImportControls);
  importFriends?.addEventListener('change', syncImportControls);

  if (importFile instanceof HTMLInputElement) {
    importFile.addEventListener('change', async () => {
      const file = importFile.files?.[0] ?? null;
      inspectedFile = null;
      importPlanToken = '';
      if (fileSummary) fileSummary.hidden = true;
      if (importControls) importControls.hidden = true;
      if (importResult) importResult.hidden = true;

      if (!file) {
        setMessage(inspectMessage, '支持 JSON 和 ZIP');
        return;
      }

      setMessage(inspectMessage, '正在读取文件……');

      try {
        const formData = new FormData();
        formData.append('file', file);
        setMessage(inspectMessage, '正在检查文件……');
        const response = await fetch('/api/admin/data-portability/inspect', {
          method: 'POST',
          credentials: 'same-origin',
          body: formData
        });

        if (!response.ok) {
          throw new Error(await readApiError(response, '文件不完整、已损坏或格式不受支持。'));
        }

        const payload = (await response.json()) as InspectPayload;
        const inspect = payload.data.inspect;
        inspectedFile = file;
        importPlanToken = inspect.importPlanToken || '';
        setText('file-articles', inspect.file.articles || '未包含');
        setText('file-tags', inspect.file.tags || '未包含');
        setText('file-media', inspect.file.media || '未包含');
        setText('file-friends', inspect.file.friends || '未包含');
        if (importArticles instanceof HTMLInputElement) {
          importArticles.checked = Boolean(inspect.availableSections.articles);
          importArticles.disabled = !inspect.availableSections.articles;
        }
        if (importMedia instanceof HTMLInputElement) {
          importMedia.checked = Boolean(inspect.availableSections.media);
          importMedia.dataset.available = inspect.availableSections.media ? 'true' : 'false';
        }
        if (importFriends instanceof HTMLInputElement) {
          importFriends.checked = Boolean(inspect.availableSections.friends);
          importFriends.disabled = !inspect.availableSections.friends;
        }
        if (fileSummary) fileSummary.hidden = false;
        if (importControls) importControls.hidden = false;
        syncImportControls();
        setMessage(inspectMessage, '文件可用，可以导入。');
      } catch (error) {
        setMessage(inspectMessage, error instanceof Error ? error.message : '文件不完整、已损坏或格式不受支持。', true);
      }
    });
  }

  if (importButton instanceof HTMLButtonElement) {
    importButton.addEventListener('click', async () => {
      if (!inspectedFile || !importPlanToken) {
        setMessage(inspectMessage, '请选择导入文件。', true);
        return;
      }

      importButton.disabled = true;
      setMessage(inspectMessage, '正在导入……');

      try {
        const formData = new FormData();
        formData.append('file', inspectedFile);
        formData.append(
          'options',
          JSON.stringify({
            importPlanToken,
            sections: {
              articles: checked(importArticles),
              media: checked(importMedia),
              friends: checked(importFriends)
            },
            articleConflictStrategy: articleConflict instanceof HTMLSelectElement ? articleConflict.value : 'skip',
            friendConflictStrategy: friendConflict instanceof HTMLSelectElement ? friendConflict.value : 'skip'
          })
        );
        const response = await fetch('/api/admin/data-portability/import', {
          method: 'POST',
          credentials: 'same-origin',
          body: formData
        });

        if (!response.ok) {
          throw new Error(await readApiError(response, '导入失败。'));
        }

        const payload = (await response.json()) as ImportPayload;
        const result = payload.data.result;
        setText(
          'result-articles',
          `新建 ${result.articles.created}，覆盖 ${result.articles.overwritten}，跳过 ${result.articles.skipped}`
        );
        setText('result-tags', `新建 ${result.tags.created}，沿用 ${result.tags.reused}`);
        setText('result-media', `上传 ${result.media.uploaded}，复用 ${result.media.reused}，失败 ${result.media.failed}`);
        setText(
          'result-friends',
          `新建 ${result.friends.created}，更新 ${result.friends.updated}，跳过 ${result.friends.skipped}`
        );
        if (importResult) importResult.hidden = false;
        setMessage(inspectMessage, '本次导入完成。');
      } catch (error) {
        setMessage(inspectMessage, error instanceof Error ? error.message : '导入失败。', true);
      } finally {
        syncImportControls();
      }
    });
  }
}
