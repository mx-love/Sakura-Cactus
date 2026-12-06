interface ApiErrorBody {
  ok: false;
  error?: { message?: string };
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
  return payload?.error?.message || fallback;
}

export function bindTagsAdminPage(): void {
  const messageEl = document.getElementById('tags-admin-message');
  const cleanupButton = document.getElementById('cleanup-unused-tags-button');
  const mergeForm = document.getElementById('merge-tags-form');
  const mergeSource = document.getElementById('merge-source-tag');
  const mergeTarget = document.getElementById('merge-target-tag');
  const mergeButton = document.getElementById('merge-tags-submit');
  const listEl = document.getElementById('tags-admin-list');

  function setStatus(text: string, isError = false): void {
    if (!messageEl) return;
    messageEl.textContent = text;
    messageEl.classList.toggle('sc-field-error', isError);
  }

  if (cleanupButton instanceof HTMLButtonElement) {
    cleanupButton.addEventListener('click', async () => {
      cleanupButton.disabled = true;
      setStatus('正在清理未引用标签……');
      try {
        const response = await fetch('/api/admin/tags/cleanup', {
          method: 'POST',
          credentials: 'same-origin'
        });
        if (!response.ok) {
          setStatus(await readErrorMessage(response, '清理失败。'), true);
          return;
        }
        const payload = (await response.json()) as { ok: true; data: { deletedCount: number } };
        const count = payload.data.deletedCount;
        setStatus(count > 0 ? `已清理 ${count} 个未引用标签，正在刷新……` : '当前没有未引用的空标签。');
        if (count > 0) {
          window.location.reload();
        }
      } catch {
        setStatus('网络异常，清理失败。', true);
      } finally {
        cleanupButton.disabled = false;
      }
    });
  }

  if (
    mergeForm instanceof HTMLFormElement &&
    mergeSource instanceof HTMLSelectElement &&
    mergeTarget instanceof HTMLSelectElement &&
    mergeButton instanceof HTMLButtonElement
  ) {
    mergeForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const sourceId = mergeSource.value;
      const targetId = mergeTarget.value;
      if (!sourceId || !targetId) {
        setStatus('请选择需要合并的源标签与目标标签。', true);
        return;
      }
      if (sourceId === targetId) {
        setStatus('源标签与目标标签不能相同。', true);
        return;
      }

      const sourceLabel = mergeSource.selectedOptions[0]?.textContent?.trim() ?? sourceId;
      const targetLabel = mergeTarget.selectedOptions[0]?.textContent?.trim() ?? targetId;
      if (!window.confirm(`确定将「${sourceLabel}」合并入「${targetLabel}」？源标签会被删除，关联文章将转移至目标标签。`)) {
        return;
      }

      mergeButton.disabled = true;
      setStatus('正在合并标签……');
      try {
        const response = await fetch('/api/admin/tags/merge', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceId, targetId })
        });
        if (!response.ok) {
          setStatus(await readErrorMessage(response, '合并失败。'), true);
          return;
        }
        setStatus('标签已合并，正在刷新……');
        window.location.reload();
      } catch {
        setStatus('网络异常，合并失败。', true);
      } finally {
        mergeButton.disabled = false;
      }
    });
  }

  if (listEl) {
    listEl.addEventListener('click', async (event) => {
      const target = event.target instanceof Element ? event.target.closest('button[data-tag-action]') : null;
      if (!(target instanceof HTMLButtonElement)) return;

      const action = target.dataset.tagAction;
      const tagId = target.dataset.tagId ?? '';
      const row = target.closest<HTMLElement>('[data-tag-row]');
      if (!tagId || !row) return;

      if (action === 'rename') {
        const input = row.querySelector<HTMLInputElement>('[data-tag-name-input]');
        const nextName = input?.value.trim() ?? '';
        if (!nextName) {
          setStatus('标签名称不能为空。', true);
          input?.focus();
          return;
        }
        target.disabled = true;
        setStatus('正在保存标签名称……');
        try {
          const response = await fetch(`/api/admin/tags/${encodeURIComponent(tagId)}`, {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: nextName })
          });
          if (!response.ok) {
            setStatus(await readErrorMessage(response, '重命名失败。'), true);
            return;
          }
          setStatus('标签名称已更新，正在刷新……');
          window.location.reload();
        } catch {
          setStatus('网络异常，重命名失败。', true);
        } finally {
          target.disabled = false;
        }
      } else if (action === 'delete') {
        const name = target.dataset.tagName ?? tagId;
        if (!window.confirm(`确定删除标签「${name}」？不会删除任何文章，只会解除该标签与文章的关联。`)) {
          return;
        }
        target.disabled = true;
        setStatus('正在删除标签……');
        try {
          const response = await fetch(`/api/admin/tags/${encodeURIComponent(tagId)}`, {
            method: 'DELETE',
            credentials: 'same-origin'
          });
          if (!response.ok) {
            setStatus(await readErrorMessage(response, '删除失败。'), true);
            return;
          }
          setStatus('标签已删除，正在刷新……');
          window.location.reload();
        } catch {
          setStatus('网络异常，删除失败。', true);
        } finally {
          target.disabled = false;
        }
      }
    });
  }
}
