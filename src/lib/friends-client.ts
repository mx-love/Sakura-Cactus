import { createDialogFocus } from '@/lib/dialog-focus';
import type { FriendHealthStatus, FriendLinkRow, FriendLinkStatus } from '@/lib/database.types';
import { formatSiteDateTime } from '@/lib/site-time-core';

interface ApiErrorBody {
  error?: { message?: string };
}

export function bindFriendsPage(): void {
  const isFriendAdmin = Boolean(document.getElementById('friend-add-button'));
  const dataElement = document.getElementById('sc-friends-data');
  let friendLinks: FriendLinkRow[] = [];

  try {
    friendLinks = dataElement ? (JSON.parse(dataElement.textContent || '[]') as FriendLinkRow[]) : [];
  } catch {
    friendLinks = [];
  }

  const gridRoot = document.getElementById('friend-grid-root');
  const addButton = document.getElementById('friend-add-button');
  const applyButton = document.getElementById('friend-apply-button');
  const applyButtons = Array.from(document.querySelectorAll<HTMLElement>('[data-friend-apply]'));
  const modal = document.getElementById('friend-modal');
  const form = document.getElementById('friend-form');
  const message = document.getElementById('friend-message');
  const saveButton = document.getElementById('friend-save-button');
  const modalTitle = document.getElementById('friend-modal-title');

  const idField = document.getElementById('friend-id');
  const nameField = document.getElementById('friend-name');
  const urlField = document.getElementById('friend-url');
  const avatarUrlField = document.getElementById('friend-avatar-url');
  const descriptionField = document.getElementById('friend-description');
  const statusField = document.getElementById('friend-status');

  const modalPanel = modal?.querySelector<HTMLElement>('.sc-friend-modal-panel') ?? null;
  let previousOverflow = '';

  function closeModal(): void {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.documentElement.style.overflow = previousOverflow;
    modalFocus?.deactivate();
    if (modal.contains(document.activeElement)) {
      (addButton || applyButton)?.focus({ preventScroll: true });
    }
  }

  const modalFocus = modalPanel
    ? createDialogFocus(modalPanel, {
        initialFocus: nameField instanceof HTMLElement ? nameField : null,
        onEscape: closeModal
      })
    : null;

  function getInitial(name: string): string {
    return String(name || '友').trim().slice(0, 1).toUpperCase() || '友';
  }

  function displayNumber(index: number): string {
    return `No. ${String(index + 1).padStart(2, '0')}`;
  }

  function getStatusText(status: FriendLinkStatus): string {
    if (status === 'pending') return '待审核';
    if (status === 'hidden') return '隐藏';
    return '显示';
  }

  function getHealthText(status: FriendHealthStatus): string {
    if (status === 'ok') return '正常';
    if (status === 'warning') return '检测受限';
    if (status === 'down') return '暂不可达';
    return '未检测';
  }

  function formatCheckedAt(value: string | null): string {
    return value ? formatSiteDateTime(value) : '尚未检测';
  }

  function escapeHtml(value: unknown): string {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function setMessage(text: string, isError = false): void {
    if (!message) return;
    message.textContent = text;
    message.dataset.state = isError ? 'error' : 'success';
  }

  function clearForm(): void {
    if (idField instanceof HTMLInputElement) idField.value = '';
    if (nameField instanceof HTMLInputElement) nameField.value = '';
    if (urlField instanceof HTMLInputElement) urlField.value = '';
    if (avatarUrlField instanceof HTMLInputElement) avatarUrlField.value = '';
    if (descriptionField instanceof HTMLTextAreaElement || descriptionField instanceof HTMLInputElement) {
      descriptionField.value = '';
    }
    if (statusField instanceof HTMLSelectElement) {
      statusField.value = 'approved';
    }

    if (saveButton) saveButton.textContent = isFriendAdmin ? '保存友链' : '提交申请';
    if (modalTitle) modalTitle.textContent = isFriendAdmin ? '添加友人' : '申请友链';
    setMessage('');
  }

  function openModal(friend: FriendLinkRow | null = null): void {
    if (!modal) return;
    clearForm();

    if (friend) {
      if (idField instanceof HTMLInputElement) idField.value = friend.id;
      if (nameField instanceof HTMLInputElement) nameField.value = friend.name;
      if (urlField instanceof HTMLInputElement) urlField.value = friend.url;
      if (avatarUrlField instanceof HTMLInputElement) avatarUrlField.value = friend.avatar_url || '';
      if (descriptionField instanceof HTMLTextAreaElement || descriptionField instanceof HTMLInputElement) {
        descriptionField.value = friend.description || '';
      }
      if (statusField instanceof HTMLSelectElement) {
        statusField.value = friend.status;
      }

      if (saveButton) saveButton.textContent = '更新友链';
      if (modalTitle) modalTitle.textContent = '编辑友人';
    }

    if (modal.hidden) {
      previousOverflow = document.documentElement.style.overflow;
    }
    modal.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    modalFocus?.activate();
  }

  function renderFriends(): void {
    if (!gridRoot || !isFriendAdmin) {
      return;
    }

    if (friendLinks.length === 0) {
      gridRoot.innerHTML = '<p class="sc-empty-state">还没有友链。</p>';
      return;
    }

    gridRoot.innerHTML = `
      <div class="sc-friend-grid">
        ${friendLinks
          .map((friend, index) => {
            const avatar = friend.avatar_url
              ? `<img class="sc-friend-avatar" src="${escapeHtml(friend.avatar_url)}" alt="" loading="lazy" />`
              : `<span class="sc-friend-avatar sc-friend-avatar-placeholder">${escapeHtml(getInitial(friend.name))}</span>`;
            const description = friend.description || friend.url;
            const statusBadge =
              friend.status !== 'approved'
                ? `<span class="sc-badge sc-badge-private">${getStatusText(friend.status)}</span>`
                : '';

            return `
              <article class="sc-friend-card ${friend.status !== 'approved' ? 'sc-friend-card-hidden' : ''} ${friend.health_status === 'down' ? 'sc-friend-card-down' : ''}">
                <a class="sc-friend-card-link" href="${escapeHtml(friend.url)}" target="_blank" rel="noreferrer">
                  ${avatar}
                  <span class="sc-friend-body">
                    <span class="sc-friend-number">${displayNumber(index)}</span>
                    <strong>${escapeHtml(friend.name)}</strong>
                    <span>${escapeHtml(description)}</span>
                  </span>
                </a>
                <div class="sc-friend-card-actions">
                  ${statusBadge}
                  <span class="sc-friend-health sc-friend-health-${escapeHtml(friend.health_status)}">${getHealthText(friend.health_status)}</span>
                  <span class="sc-friend-health-meta">${escapeHtml(formatCheckedAt(friend.last_checked_at))} · 失败 ${Number(friend.consecutive_failures || 0)}</span>
                  <button type="button" data-edit="${escapeHtml(friend.id)}">编辑</button>
                  <button type="button" data-toggle="${escapeHtml(friend.id)}">${friend.status === 'approved' ? '隐藏' : '显示'}</button>
                  <button type="button" data-delete="${escapeHtml(friend.id)}">删除</button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  }

  async function readError(response: Response, fallback: string): Promise<string> {
    const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
    return payload?.error?.message || fallback;
  }

  async function refreshFriends(): Promise<void> {
    const response = await fetch('/api/admin/friends', { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(await readError(response, '无法读取友链。'));
    }
    const payload = (await response.json()) as { data: { friends: FriendLinkRow[] } };
    friendLinks = payload.data.friends;
    renderFriends();
  }

  async function saveFriend(payload: Record<string, unknown>, id = ''): Promise<void> {
    const response = await fetch(id ? `/api/admin/friends/${encodeURIComponent(id)}` : '/api/admin/friends', {
      method: id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      throw new Error(await readError(response, '保存失败。'));
    }
  }

  async function applyFriend(payload: Record<string, unknown>): Promise<void> {
    const response = await fetch('/api/friends/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      throw new Error(await readError(response, '提交失败。'));
    }
  }

  addButton?.addEventListener('click', () => openModal());
  applyButtons.forEach((button) => button.addEventListener('click', () => openModal()));

  modal?.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.hasAttribute('data-close-modal')) {
      closeModal();
    }
  });

  if (form instanceof HTMLFormElement && saveButton instanceof HTMLButtonElement) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const currentId = idField instanceof HTMLInputElement ? idField.value : '';
      saveButton.disabled = true;
      saveButton.textContent = isFriendAdmin ? (currentId ? '更新中...' : '保存中...') : '提交中...';
      setMessage('');

      try {
        const payload = {
          name: nameField instanceof HTMLInputElement ? nameField.value : '',
          url: urlField instanceof HTMLInputElement ? urlField.value : '',
          avatarUrl: avatarUrlField instanceof HTMLInputElement ? avatarUrlField.value : '',
          description:
            descriptionField instanceof HTMLTextAreaElement || descriptionField instanceof HTMLInputElement
              ? descriptionField.value
              : '',
          status: statusField instanceof HTMLSelectElement ? statusField.value : undefined
        };

        if (isFriendAdmin) {
          await saveFriend(payload, currentId);
          await refreshFriends();
          closeModal();
        } else {
          await applyFriend(payload);
          setMessage('已提交，等待审核。');
          form.reset();
        }
      } catch (error) {
        setMessage(error instanceof Error ? error.message : '保存失败。', true);
      } finally {
        saveButton.disabled = false;
        const latestId = idField instanceof HTMLInputElement ? idField.value : '';
        saveButton.textContent = isFriendAdmin ? (latestId ? '更新友链' : '保存友链') : '提交申请';
      }
    });
  }

  gridRoot?.addEventListener('click', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !isFriendAdmin) {
      return;
    }

    const editId = target.dataset.edit;
    const toggleId = target.dataset.toggle;
    const deleteId = target.dataset.delete;

    if (editId) {
      const friend = friendLinks.find((item) => item.id === editId);
      if (friend) openModal(friend);
      return;
    }

    if (toggleId) {
      const friend = friendLinks.find((item) => item.id === toggleId);
      if (!friend) return;

      target.setAttribute('disabled', 'true');
      try {
        await saveFriend(
          {
            name: friend.name,
            url: friend.url,
            avatarUrl: friend.avatar_url || '',
            description: friend.description || '',
            status: friend.status === 'approved' ? 'hidden' : 'approved'
          },
          friend.id
        );
        await refreshFriends();
      } catch {
        target.removeAttribute('disabled');
      }
      return;
    }

    if (deleteId) {
      if (!window.confirm('确定删除这条友链吗？')) {
        return;
      }

      target.setAttribute('disabled', 'true');
      try {
        const response = await fetch(`/api/admin/friends/${encodeURIComponent(deleteId)}`, {
          method: 'DELETE',
          credentials: 'same-origin'
        });
        if (!response.ok) {
          throw new Error(await readError(response, '删除失败。'));
        }
        await refreshFriends();
      } catch {
        target.removeAttribute('disabled');
      }
    }
  });
}
