interface PaperQuote {
  text: string;
  author: string;
  work: string;
}

function isPaperQuote(item: unknown): item is PaperQuote {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.text === 'string' &&
    candidate.text.trim().length > 0 &&
    typeof candidate.author === 'string' &&
    candidate.author.trim().length > 0 &&
    typeof candidate.work === 'string' &&
    candidate.work.trim().length > 0
  );
}

export function bindHomeQuotes(): void {
  const quoteRoot = document.querySelector<HTMLElement>('[data-paper-quotes]');
  const quoteBody = quoteRoot?.querySelector<HTMLElement>('[data-paper-quote-body]');
  const quoteContent = quoteRoot?.querySelector<HTMLElement>('[data-paper-quote-content]');
  const quoteText = quoteRoot?.querySelector<HTMLElement>('[data-paper-quote-text]');
  const quoteMeta = quoteRoot?.querySelector<HTMLElement>('[data-paper-quote-meta]');

  if (!quoteRoot || !quoteBody || !quoteContent || !quoteText || !quoteMeta) {
    return;
  }

  let quotes: PaperQuote[] = [];

  try {
    const parsed: unknown = JSON.parse(quoteRoot.dataset.paperQuotes || '[]');
    quotes = Array.isArray(parsed) ? parsed.filter(isPaperQuote) : [];
  } catch {
    quotes = [];
  }

  if (quotes.length === 0) {
    return;
  }

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const hoverPauseQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  const fadeDuration = 220;
  const initialPauseGuardUntil = Date.now() + 1200;
  let currentIndex = Math.floor(Math.random() * quotes.length);
  let rotationTimer = 0;
  let fadeTimer = 0;
  let resizeTimer = 0;
  let paused = false;
  let inView = !('IntersectionObserver' in window);

  function formatQuote(quote: PaperQuote): string {
    return `${quote.text} —— ${quote.author}《${quote.work}》`;
  }

  function clearTimers(): void {
    window.clearTimeout(rotationTimer);
    window.clearTimeout(fadeTimer);
    rotationTimer = 0;
    fadeTimer = 0;
  }

  function scheduleAdvance(delay: number): void {
    clearTimers();

    const shouldPause = paused || !inView || document.hidden;
    quoteRoot!.classList.toggle('is-paused', shouldPause);

    if (shouldPause) {
      return;
    }

    rotationTimer = window.setTimeout(() => {
      if (!reducedMotionQuery.matches) {
        quoteRoot!.classList.add('is-fading');
      }

      fadeTimer = window.setTimeout(() => {
        quoteRoot!.classList.remove('is-fading');
        applyQuote(currentIndex + 1);
      }, reducedMotionQuery.matches ? 0 : fadeDuration);
    }, delay);
  }

  function applyQuote(index: number): void {
    currentIndex = (index + quotes.length) % quotes.length;
    const current = quotes[currentIndex];
    quoteRoot!.classList.remove('is-fading');
    quoteRoot!.dataset.animate = 'false';
    quoteRoot!.style.removeProperty('--sc-quote-shift');
    quoteRoot!.style.removeProperty('--sc-quote-duration');
    quoteText!.textContent = current.text;
    quoteMeta!.textContent = ` —— ${current.author}《${current.work}》`;
    quoteContent!.setAttribute('aria-label', formatQuote(current));
    quoteContent!.dataset.paperQuoteFull = formatQuote(current);

    requestAnimationFrame(() => {
      const overflow = Math.max(0, Math.ceil(quoteContent!.scrollWidth - quoteBody!.clientWidth));
      const allowScroll = !reducedMotionQuery.matches && overflow > 12;
      let displayDuration = reducedMotionQuery.matches ? 10000 : 7800;

      if (allowScroll) {
        const distance = overflow + 32;
        const durationSeconds = Math.max(20, 7 + distance / 16);
        quoteRoot!.dataset.animate = 'true';
        quoteRoot!.style.setProperty('--sc-quote-shift', `-${distance}px`);
        quoteRoot!.style.setProperty('--sc-quote-duration', `${durationSeconds}s`);
        displayDuration = Math.round(durationSeconds * 1000 + 1200);
      }

      scheduleAdvance(displayDuration);
    });
  }

  function pauseQuotes(): void {
    if (!hoverPauseQuery.matches || Date.now() < initialPauseGuardUntil) {
      return;
    }

    paused = true;
    quoteRoot!.classList.add('is-paused');
    quoteRoot!.classList.remove('is-fading');
    clearTimers();
  }

  function resumeQuotes(): void {
    if (!hoverPauseQuery.matches) {
      return;
    }

    paused = false;
    quoteRoot!.classList.remove('is-paused');
    applyQuote(currentIndex);
  }

  function handleEnvironmentChange(): void {
    paused = false;
    quoteRoot!.classList.remove('is-paused', 'is-fading');
    clearTimers();
    applyQuote(currentIndex);
  }

  function syncPlayback(): void {
    if (paused || !inView || document.hidden) {
      quoteRoot!.classList.add('is-paused');
      quoteRoot!.classList.remove('is-fading');
      clearTimers();
      return;
    }

    quoteRoot!.classList.remove('is-paused');
    applyQuote(currentIndex);
  }

  function bindMediaChange(mediaQuery: MediaQueryList, handler: () => void): void {
    if ('addEventListener' in mediaQuery) {
      mediaQuery.addEventListener('change', handler);
      return;
    }

    (mediaQuery as unknown as { addListener: (cb: () => void) => void }).addListener(handler);
  }

  quoteRoot.addEventListener('mouseenter', pauseQuotes);
  quoteRoot.addEventListener('mouseleave', resumeQuotes);

  bindMediaChange(reducedMotionQuery, handleEnvironmentChange);
  bindMediaChange(hoverPauseQuery, handleEnvironmentChange);

  document.addEventListener('visibilitychange', syncPlayback);

  if ('IntersectionObserver' in window) {
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      syncPlayback();
    });
    visibilityObserver.observe(quoteRoot);
  }

  window.addEventListener('pagehide', () => {
    clearTimers();
    window.clearTimeout(resizeTimer);
  });
  window.addEventListener('pageshow', syncPlayback);

  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      quoteRoot.classList.remove('is-fading');
      clearTimers();
      applyQuote(currentIndex);
    }, 120);
  });

  applyQuote(currentIndex);
}
