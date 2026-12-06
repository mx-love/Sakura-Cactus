import { createDialogFocus } from '@/lib/dialog-focus';
import { bindCodeCopyControls } from '@/lib/prose-controls';

interface SavedTriggerPosition {
  ratio?: number;
  side?: 'left' | 'right';
}

export function bindArticleCodeControls(): void {
  const bind = () => {
    bindCodeCopyControls(document.querySelector<HTMLElement>('.sc-article-prose, .prose-content') ?? document);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind, { once: true });
  } else {
    bind();
  }

  window.addEventListener('pageshow', bind);
}

export function bindArticleToc(): void {
  const tocLinks = Array.from(document.querySelectorAll<HTMLElement>('[data-toc-link]'));
  const headingsById = new Map<string, HTMLElement>();

  tocLinks.forEach((link) => {
    const id = link.dataset.tocLink ?? '';
    const heading = id ? document.getElementById(id) : null;
    if (id && heading) {
      headingsById.set(id, heading);
    }
  });

  const headings = Array.from(headingsById.values());
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mobileTocTrigger = document.querySelector<HTMLButtonElement>('[data-mobile-toc-trigger]');
  const mobileTocOverlay = document.querySelector<HTMLElement>('[data-mobile-toc-overlay]');
  const mobileTocSheet = mobileTocOverlay?.querySelector<HTMLElement>('.sc-mobile-toc-sheet') ?? null;
  const siteFooter = document.querySelector<HTMLElement>('.sc-site-footer');
  const mobileTocCloseControls = Array.from(document.querySelectorAll<HTMLElement>('[data-mobile-toc-close]'));
  let activeHeadingId = '';
  let tocFrame = 0;

  function closeMobileToc(restoreFocus = true): void {
    if (!mobileTocOverlay) return;
    mobileTocOverlay.hidden = true;
    document.documentElement.classList.remove('sc-mobile-toc-open');
    mobileTocFocus?.deactivate({ restoreFocus });
    if (mobileTocTrigger) {
      mobileTocTrigger.setAttribute('aria-expanded', 'false');
    }
  }

  const mobileTocFocus = mobileTocSheet
    ? createDialogFocus(mobileTocSheet, {
        initialFocus: mobileTocSheet.querySelector<HTMLElement>('.sc-mobile-toc-close'),
        onEscape: () => closeMobileToc()
      })
    : null;

  function getTocOffset(): number {
    const header = document.querySelector<HTMLElement>('.sc-site-header');
    const headerHeight = header ? header.getBoundingClientRect().height : 0;
    return Math.max(96, headerHeight + 28);
  }

  function scrollActiveTocLinksIntoView(): void {
    document.querySelectorAll<HTMLElement>('.sc-toc-link-active').forEach((link) => {
      const container = link.closest<HTMLElement>('.sc-article-toc nav, .sc-mobile-toc-sheet');
      if (!container) return;
      const containerRect = container.getBoundingClientRect();
      const linkRect = link.getBoundingClientRect();
      if (linkRect.top < containerRect.top || linkRect.bottom > containerRect.bottom) {
        link.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function setActiveToc(id: string): void {
    activeHeadingId = id || '';

    tocLinks.forEach((link) => {
      const isActive = Boolean(activeHeadingId) && link.dataset.tocLink === activeHeadingId;
      link.classList.toggle('sc-toc-link-active', isActive);
      if (isActive) {
        link.setAttribute('aria-current', 'location');
      } else {
        link.removeAttribute('aria-current');
      }
    });

    scrollActiveTocLinksIntoView();
  }

  function updateActiveHeading(): void {
    if (headings.length === 0) return;

    const offset = getTocOffset();
    const documentElement = document.documentElement;
    const nearBottom = window.innerHeight + window.scrollY >= documentElement.scrollHeight - 8;
    let current = headings[0];

    if (nearBottom) {
      setActiveToc(headings[headings.length - 1].id);
      return;
    }

    for (const heading of headings) {
      if (heading.getBoundingClientRect().top <= offset) {
        current = heading;
      } else {
        break;
      }
    }

    setActiveToc(current.id);
  }

  function syncMobileTocTrigger(): void {
    if (!mobileTocTrigger) return;
    mobileTocTrigger.hidden = false;
    if (!window.matchMedia('(max-width: 1535px)').matches) {
      closeMobileToc(false);
    }
    const footerIsVisible = Boolean(siteFooter && siteFooter.getBoundingClientRect().top < window.innerHeight);
    mobileTocTrigger.classList.toggle('sc-mobile-toc-trigger-visible', window.scrollY > 240 && !footerIsVisible);
  }

  function scheduleActiveUpdate(): void {
    if (tocFrame) return;
    tocFrame = window.requestAnimationFrame(() => {
      tocFrame = 0;
      syncMobileTocTrigger();
      updateActiveHeading();
    });
  }

  function openMobileToc(): void {
    if (!mobileTocOverlay) return;
    mobileTocOverlay.hidden = false;
    document.documentElement.classList.add('sc-mobile-toc-open');
    if (mobileTocTrigger) {
      mobileTocTrigger.setAttribute('aria-expanded', 'true');
    }
    updateActiveHeading();
    mobileTocFocus?.activate(mobileTocTrigger ?? undefined);
    const activeMobileLink = mobileTocSheet?.querySelector<HTMLElement>('.sc-toc-link-active');
    if (activeMobileLink) {
      activeMobileLink.scrollIntoView({ block: 'center' });
    }
  }

  tocLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      const target = event.currentTarget;
      if (!(target instanceof HTMLAnchorElement)) return;

      const id = decodeURIComponent(target.hash.slice(1));
      const heading = document.getElementById(id);
      if (!heading) return;

      event.preventDefault();
      closeMobileToc(false);
      heading.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      const hadTabIndex = heading.hasAttribute('tabindex');
      if (!hadTabIndex) heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
      if (!hadTabIndex) heading.addEventListener('blur', () => heading.removeAttribute('tabindex'), { once: true });
      history.pushState(null, '', target.hash);
      setActiveToc(id);
    });
  });

  if (mobileTocTrigger) {
    mobileTocTrigger.addEventListener('click', () => {
      if (mobileTocOverlay && !mobileTocOverlay.hidden) {
        closeMobileToc();
        return;
      }
      openMobileToc();
    });
  }

  mobileTocCloseControls.forEach((control) => {
    control.addEventListener('click', () => closeMobileToc());
  });

  if (mobileTocTrigger) {
    const POSITION_KEY = 'sc-mobile-toc-trigger-position';
    let suppressClick = false;
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startTop = 0;
    let moved = false;

    const clampTop = (top: number): number => {
      const min = 72;
      const max = window.innerHeight - mobileTocTrigger.offsetHeight - 16;
      return Math.min(Math.max(top, min), Math.max(min, max));
    };

    const applyPosition = (position: SavedTriggerPosition | null): void => {
      if (!position || typeof position.ratio !== 'number') return;
      const top = clampTop(position.ratio * window.innerHeight);
      mobileTocTrigger.style.top = `${top}px`;
      mobileTocTrigger.classList.add('sc-mobile-toc-trigger-placed');
      mobileTocTrigger.classList.toggle('sc-mobile-toc-trigger-left', position.side === 'left');
    };

    try {
      applyPosition(JSON.parse(localStorage.getItem(POSITION_KEY) ?? 'null') as SavedTriggerPosition | null);
    } catch {
      // Ignore unreadable saved position.
    }

    mobileTocTrigger.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      startTop = mobileTocTrigger.getBoundingClientRect().top;
      moved = false;
    });

    window.addEventListener('pointermove', (event) => {
      if (pointerId !== event.pointerId) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 8) return;
      if (!moved) {
        moved = true;
        mobileTocTrigger.classList.add('sc-mobile-toc-trigger-placed', 'is-dragging');
      }
      event.preventDefault();
      mobileTocTrigger.style.top = `${clampTop(startTop + dy)}px`;
      mobileTocTrigger.classList.toggle('sc-mobile-toc-trigger-left', event.clientX < window.innerWidth / 2);
    });

    const finishDrag = (event: PointerEvent) => {
      if (pointerId !== event.pointerId) return;
      pointerId = null;
      mobileTocTrigger.classList.remove('is-dragging');
      if (!moved) return;
      suppressClick = true;
      window.setTimeout(() => {
        suppressClick = false;
      }, 350);
      const top = mobileTocTrigger.getBoundingClientRect().top;
      const position: SavedTriggerPosition = {
        ratio: top / window.innerHeight,
        side: mobileTocTrigger.classList.contains('sc-mobile-toc-trigger-left') ? 'left' : 'right'
      };
      try {
        localStorage.setItem(POSITION_KEY, JSON.stringify(position));
      } catch {
        // Storage may be unavailable in private mode.
      }
    };

    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    mobileTocTrigger.addEventListener(
      'click',
      (event) => {
        if (suppressClick) {
          event.preventDefault();
          event.stopImmediatePropagation();
          suppressClick = false;
        }
      },
      true
    );
    window.addEventListener('resize', () => {
      if (!mobileTocTrigger.classList.contains('sc-mobile-toc-trigger-placed')) return;
      mobileTocTrigger.style.top = `${clampTop(mobileTocTrigger.getBoundingClientRect().top)}px`;
    });
  }

  if (mobileTocSheet) {
    const tocList = mobileTocSheet.querySelector<HTMLElement>('nav');
    let dragStartY = 0;
    let dragStartTime = 0;
    let dragOffset = 0;
    let dragging = false;

    const beginDrag = (event: TouchEvent) => {
      const touch = event.touches?.[0];
      if (!touch) return;
      const fromHandle =
        event.target instanceof Element && event.target.closest('.sc-mobile-toc-handle, .sc-mobile-toc-head') !== null;
      const listAtTop = !tocList || tocList.scrollTop <= 0;
      if (!fromHandle && !listAtTop) return;
      dragging = true;
      dragStartY = touch.clientY;
      dragStartTime = performance.now();
      dragOffset = 0;
      mobileTocSheet.classList.add('is-dragging');
    };

    const moveDrag = (event: TouchEvent) => {
      if (!dragging) return;
      const touch = event.touches?.[0];
      if (!touch) return;
      dragOffset = Math.max(0, touch.clientY - dragStartY);
      if (dragOffset > 0 && event.cancelable) event.preventDefault();
      mobileTocSheet.style.transform = `translateY(${dragOffset}px)`;
    };

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      mobileTocSheet.classList.remove('is-dragging');
      const velocity = dragOffset / Math.max(1, performance.now() - dragStartTime);
      const shouldClose = dragOffset > Math.min(140, mobileTocSheet.offsetHeight * 0.3) || velocity > 0.6;
      mobileTocSheet.style.transform = '';
      if (shouldClose) closeMobileToc();
    };

    mobileTocSheet.addEventListener('touchstart', beginDrag, { passive: true });
    mobileTocSheet.addEventListener('touchmove', moveDrag, { passive: false });
    mobileTocSheet.addEventListener('touchend', endDrag);
    mobileTocSheet.addEventListener('touchcancel', endDrag);
  }

  window.addEventListener('scroll', scheduleActiveUpdate, { passive: true });
  window.addEventListener('resize', scheduleActiveUpdate);
  window.addEventListener('hashchange', () => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id && headingsById.has(id)) {
      setActiveToc(id);
      return;
    }
    scheduleActiveUpdate();
  });

  syncMobileTocTrigger();
  if (window.location.hash) {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id && headingsById.has(id)) {
      setActiveToc(id);
    } else {
      updateActiveHeading();
    }
  } else {
    updateActiveHeading();
  }
}
