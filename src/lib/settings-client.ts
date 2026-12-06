interface ApiErrorBody {
  error?: { message?: string };
}

export function bindSettingsPage(): void {
  const message = document.getElementById('settings-message');
  const saveButton = document.getElementById('settings-save-button');
  const cleanupButton = document.getElementById('cleanup-assets-button');
  const friendHealthEnabled = document.getElementById('friend-health-enabled');
  const friendHealthCheckButton = document.getElementById('friend-health-check-button');

  function setMessage(text: string, isError = false): void {
    if (!message) {
      return;
    }

    message.textContent = text;
    message.dataset.state = isError ? 'error' : 'success';
  }

  function fieldValue(id: string): string {
    const field = document.getElementById(id);
    return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement
      ? field.value
      : '';
  }

  function checkedValue(id: string): boolean {
    const field = document.getElementById(id);
    return field instanceof HTMLInputElement ? field.checked : false;
  }

  function syncFriendHealthCheckButton(): void {
    if (friendHealthEnabled instanceof HTMLInputElement && friendHealthCheckButton instanceof HTMLButtonElement) {
      friendHealthCheckButton.disabled = !friendHealthEnabled.checked;
    }
  }

  async function readError(response: Response, fallback: string): Promise<string> {
    const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
    return payload?.error?.message || fallback;
  }

  if (saveButton instanceof HTMLButtonElement) {
    saveButton.addEventListener('click', async () => {
      saveButton.disabled = true;
      saveButton.textContent = '保存中...';
      setMessage('');

      try {
        const response = await fetch('/api/admin/settings', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json'
          },
          credentials: 'same-origin',
          body: JSON.stringify({
            friendApplyEnabled: checkedValue('friend-apply-enabled'),
            friendHealthEnabled: checkedValue('friend-health-enabled'),
            commentEnabled: checkedValue('comment-enabled'),
            viewCountEnabled: checkedValue('view-count-enabled'),
            atmosphereEnabled: checkedValue('atmosphere-enabled'),
            faviconUrl: fieldValue('favicon-url')
          })
        });

        if (!response.ok) {
          throw new Error(await readError(response, '保存失败。'));
        }

        setMessage('已保存');
      } catch (error) {
        setMessage(error instanceof Error ? error.message : '保存失败。', true);
      } finally {
        saveButton.disabled = false;
        saveButton.textContent = '保存设置';
      }
    });
  }

  friendHealthEnabled?.addEventListener('change', syncFriendHealthCheckButton);
  syncFriendHealthCheckButton();

  friendHealthCheckButton?.addEventListener('click', async (event) => {
    const button = event.currentTarget;

    if (!(button instanceof HTMLButtonElement)) {
      return;
    }

    button.disabled = true;
    button.textContent = '检查中...';
    setMessage('');

    try {
      const response = await fetch('/api/admin/friends/check-health', {
        method: 'POST',
        credentials: 'same-origin'
      });

      if (!response.ok) {
        throw new Error(await readError(response, '检查失败。'));
      }

      const payload = (await response.json()) as {
        data: { stats: { scanned: number; ok: number; warning: number; down: number } };
      };
      const stats = payload.data.stats;
      setMessage(`已检查 ${stats.scanned} 个：正常 ${stats.ok}，受限 ${stats.warning}，不可达 ${stats.down}。`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '检查失败。', true);
    } finally {
      button.textContent = '立即检查';
      syncFriendHealthCheckButton();
    }
  });

  if (cleanupButton instanceof HTMLButtonElement) {
    cleanupButton.addEventListener('click', async () => {
      cleanupButton.disabled = true;
      cleanupButton.textContent = '清理中...';
      setMessage('');

      try {
        const response = await fetch('/api/admin/maintenance/cleanup-assets', {
          method: 'POST',
          credentials: 'same-origin'
        });

        if (!response.ok) {
          throw new Error(await readError(response, '清理失败。'));
        }

        const payload = (await response.json()) as {
          data: { stats: { deleted: number; failed: number } };
        };
        setMessage(`已清理 ${payload.data.stats.deleted} 个，失败 ${payload.data.stats.failed} 个。`);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : '清理失败。', true);
      } finally {
        cleanupButton.disabled = false;
        cleanupButton.textContent = '清理过期图片';
      }
    });
  }
}
