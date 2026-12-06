const FONT_SCALE_KEY = 'sc-reading-font-scale';
const SCALES = ['compact', 'normal', 'large'] as const;
type ReadingFontScale = (typeof SCALES)[number];

function readSavedScale(): ReadingFontScale {
  try {
    const value = window.localStorage.getItem(FONT_SCALE_KEY);
    if (value && (SCALES as readonly string[]).includes(value)) {
      return value as ReadingFontScale;
    }
  } catch {
    return 'normal';
  }
  return 'normal';
}

function saveScale(scale: ReadingFontScale): void {
  try {
    window.localStorage.setItem(FONT_SCALE_KEY, scale);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

export function bindArticleReadingControls(): void {
  const toolbar = document.querySelector<HTMLElement>('[data-reading-controls]');
  if (!toolbar) return;

  const decreaseBtn = toolbar.querySelector<HTMLButtonElement>('[data-font-decrease]');
  const increaseBtn = toolbar.querySelector<HTMLButtonElement>('[data-font-increase]');
  const focusBtn = toolbar.querySelector<HTMLButtonElement>('[data-reading-focus]');
  const root = document.documentElement;

  let currentIndex = SCALES.indexOf(readSavedScale());
  if (currentIndex < 0) currentIndex = 1;

  function applyScale(persist = false): void {
    const scale = SCALES[currentIndex];
    root.dataset.readingScale = scale;
    if (persist) saveScale(scale);
    if (decreaseBtn) decreaseBtn.disabled = currentIndex === 0;
    if (increaseBtn) increaseBtn.disabled = currentIndex === SCALES.length - 1;
  }

  function setFocusMode(active: boolean): void {
    root.classList.toggle('sc-reading-focus', active);
    if (focusBtn) {
      focusBtn.setAttribute('aria-pressed', String(active));
      focusBtn.textContent = active ? '退出专注' : '专注';
    }
  }

  applyScale(false);

  decreaseBtn?.addEventListener('click', () => {
    if (currentIndex > 0) {
      currentIndex -= 1;
      applyScale(true);
    }
  });

  increaseBtn?.addEventListener('click', () => {
    if (currentIndex < SCALES.length - 1) {
      currentIndex += 1;
      applyScale(true);
    }
  });

  focusBtn?.addEventListener('click', () => {
    setFocusMode(!root.classList.contains('sc-reading-focus'));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && root.classList.contains('sc-reading-focus')) {
      setFocusMode(false);
    }
  });

  window.addEventListener('pagehide', () => {
    setFocusMode(false);
  });
}
