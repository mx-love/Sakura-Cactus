import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { AssetRow } from '@/features/assets/asset.types';
import type { PostRow } from '@/features/posts/post.types';
import { compressImageForUpload, formatCompressionSummary, type ImageCompressionResult } from '@/lib/image-compress';
import { bindCodeCopyControls } from '@/lib/prose-controls';
import { createEditorLeaveGuard, type EditorLeaveGuard } from '@/lib/editor-leave-guard';
import {
  buildWriterAutosaveSnapshot,
  clearWriterAutosaveSnapshot,
  createWriterAutosaveComparable,
  formatWriterAutosaveTime,
  getWriterAutosaveKey,
  hasMeaningfulWriterContent,
  readWriterAutosaveSnapshot,
  writeWriterAutosaveSnapshot,
  type WriterAutosaveSnapshot
} from './postEditorAutosave';

const AUTOSAVE_DEBOUNCE_MS = 5_000;
const AUTOSAVE_CHECKPOINT_MS = 90_000;
const PREVIEW_DEBOUNCE_MS = 160;
const ASSET_TOKEN_EXTRACT_PATTERN = /(?:asset:|\/i\/)([A-Za-z0-9_-]{24,64})/g;

type RenderMarkdownFn = (markdown: string) => string;
let cachedRendererPromise: Promise<RenderMarkdownFn> | null = null;

function loadMarkdownRenderer(): Promise<RenderMarkdownFn> {
  if (!cachedRendererPromise) {
    cachedRendererPromise = import('@/features/posts/post.renderer').then((mod) => mod.renderMarkdown);
  }
  return cachedRendererPromise;
}

function extractClientAssetTokens(markdown: string): string[] {
  const tokens = new Set<string>();
  for (const match of markdown.matchAll(ASSET_TOKEN_EXTRACT_PATTERN)) {
    if (match[1]) tokens.add(match[1]);
  }
  return [...tokens];
}

interface ApiErrorResponse {
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

interface PostEditorProps {
  post?: (PostRow & { tags?: Array<{ name: string }> }) | null;
  aboutMode?: boolean;
}

type PostFormState = {
  title: string;
  excerpt: string;
  tagInput: string;
  publishedAt: string;
  contentMarkdown: string;
};

type SubmitAction = 'publish' | 'delete';
type SaveFeedback = 'idle' | 'success' | 'error';

type FormSnapshot = {
  title: string;
  excerpt: string;
  contentMarkdown: string;
  publishedAt: string;
  tags: string[];
};

function toDateTimeLocal(value: string | null | undefined): string {
  const date = value ? new Date(value) : new Date();

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function toIsoDateTime(value: string): string | null {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function postToState(post?: (PostRow & { tags?: Array<{ name: string }> }) | null): PostFormState {
  return {
    title: post?.title ?? '',
    excerpt: post?.excerpt ?? '',
    tagInput: post?.tags?.map((tag) => tag.name).join(', ') ?? '',
    publishedAt: toDateTimeLocal(post?.published_at),
    contentMarkdown: post?.content_markdown ?? ''
  };
}

function normalizeTagInput(value: string): string[] {
  return value
    .split(/[,，#\s]+/)
    .map((tag) => tag.trim().replace(/^#+/, ''))
    .filter(Boolean)
    .map((tag) => tag.toLocaleLowerCase())
    .sort();
}

function createSnapshot(form: PostFormState): FormSnapshot {
  return {
    title: form.title.trim(),
    excerpt: form.excerpt.trim(),
    contentMarkdown: form.contentMarkdown,
    publishedAt: form.publishedAt,
    tags: normalizeTagInput(form.tagInput)
  };
}

function snapshotsEqual(saved: FormSnapshot | null, current: FormSnapshot): boolean {
  if (!saved) {
    return false;
  }

  return (
    saved.title === current.title &&
    saved.excerpt === current.excerpt &&
    saved.contentMarkdown === current.contentMarkdown &&
    saved.publishedAt === current.publishedAt &&
    saved.tags.length === current.tags.length &&
    saved.tags.every((tag, index) => tag === current.tags[index])
  );
}

function isImageUrl(value: string): boolean {
  const trimmed = value.trim();

  if (!/^https?:\/\//i.test(trimmed)) {
    return false;
  }

  try {
    const url = new URL(trimmed);
    return /\.(jpe?g|png|webp|gif)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function estimateEditorStats(markdown: string): { words: number; minutes: number } {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]/g, ' ');
  const cjkCount = (plain.match(/[\u4E00-\u9FFF\u3400-\u4DBF]/g) ?? []).length;
  const latinCount = (plain.replace(/[\u4E00-\u9FFF\u3400-\u4DBF]/g, ' ').match(/[A-Za-z0-9_]+/g) ?? []).length;
  const words = cjkCount + latinCount;
  return { words, minutes: words > 0 ? Math.max(1, Math.ceil(words / 300)) : 0 };
}

export function PostEditor({ post, aboutMode = false }: PostEditorProps) {
  const [form, setForm] = useState<PostFormState>(() => postToState(post));
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const excerptInputRef = useRef<HTMLInputElement | null>(null);
  const tagInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const splitPreviewRef = useRef<HTMLDivElement | null>(null);
  const sessionUploadedTokensRef = useRef<Set<string>>(new Set());
  const latestFormRef = useRef<PostFormState>(form);
  const latestPostIdRef = useRef<string | null>(post?.id ?? null);
  const latestSlugRef = useRef(post?.slug ?? '');
  const isRestorePromptOpenRef = useRef(false);
  const autosaveDebounceTimerRef = useRef<number | null>(null);
  const autosaveCheckpointTimerRef = useRef<number | null>(null);
  const lastAutosaveComparableRef = useRef<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<FormSnapshot>(() => createSnapshot(form));
  const savedSnapshotRef = useRef(savedSnapshot);
  const leaveGuardRef = useRef<EditorLeaveGuard | null>(null);
  const [postId, setPostId] = useState(post?.id ?? null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitAction, setSubmitAction] = useState<SubmitAction | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<SaveFeedback>('idle');
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [compressUploads, setCompressUploads] = useState(true);
  const [editorMode, setEditorMode] = useState<'edit' | 'preview' | 'split'>('edit');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showPreviewTop, setShowPreviewTop] = useState(false);
  const [temporaryPaper, setTemporaryPaper] = useState<WriterAutosaveSnapshot | null>(null);
  const [pendingLocalRevision, setPendingLocalRevision] = useState<WriterAutosaveSnapshot | null>(null);
  const [isEditorReady, setIsEditorReady] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
  const [autosaveSavedAt, setAutosaveSavedAt] = useState<number | null>(null);
  const [autosaveRecoveryNotice, setAutosaveRecoveryNotice] = useState<string | null>(null);
  const isExisting = useMemo(() => Boolean(postId), [postId]);
  const isRecoveryPending = Boolean(temporaryPaper || pendingLocalRevision);
  const currentSnapshot = useMemo(() => createSnapshot(form), [form]);
  const isDirty = useMemo(() => !snapshotsEqual(savedSnapshot, currentSnapshot), [savedSnapshot, currentSnapshot]);
  // Keep the prop identity stable during autosave/status renders. React otherwise
  // rewrites innerHTML and removes the client-enhanced code toolbar labels.
  const previewMarkup = useMemo(() => ({ __html: previewHtml }), [previewHtml]);
  const isBusy = isSubmitting || isUploadingImage;
  const isCleanExistingPost = isExisting && !isDirty && saveFeedback !== 'error';
  const mainActionLabel = isExisting ? '保存修订' : '收录';
  const storageHintText = isExisting
    ? '本地修改只保存在当前浏览器；点击“保存修订”后才会同步到公开文章。'
    : '临时纸页只保存在当前浏览器；收录后会进入博客公开内容。';
  const autosaveStatusText = useMemo(() => {
    if (autosaveState === 'dirty') {
      return '有未暂存的更改';
    }

    if (autosaveState === 'saving') {
      return '正在自动暂存...';
    }

    if (autosaveState === 'saved' && autosaveSavedAt) {
      return `已自动暂存 ${formatWriterAutosaveTime(autosaveSavedAt)}`;
    }

    if (autosaveState === 'error') {
      return '自动暂存失败';
    }

    return null;
  }, [autosaveSavedAt, autosaveState]);

  useEffect(() => {
    setIsEditorReady(true);
  }, []);

  // Lazy-load the unified Markdown pipeline only when Preview or Split mode is opened,
  // and debounce updates so typing in pure Edit mode has zero AST overhead.
  useEffect(() => {
    if (editorMode === 'edit') {
      return;
    }

    let cancelled = false;
    setIsRenderingPreview(true);
    const delay = editorMode === 'split' ? PREVIEW_DEBOUNCE_MS : 0;
    const timer = window.setTimeout(() => {
      void loadMarkdownRenderer()
        .then((renderFn) => {
          if (cancelled) return;
          setPreviewHtml(renderFn(form.contentMarkdown));
          setIsRenderingPreview(false);
        })
        .catch(() => {
          if (!cancelled) setIsRenderingPreview(false);
        });
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editorMode, form.contentMarkdown]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);

  useEffect(() => {
    const guard = createEditorLeaveGuard(window);
    leaveGuardRef.current = guard;
    guard.setDirty(!snapshotsEqual(savedSnapshotRef.current, createSnapshot(latestFormRef.current)));
    return () => {
      guard.dispose();
      if (leaveGuardRef.current === guard) leaveGuardRef.current = null;
    };
  }, []);

  useEffect(() => {
    leaveGuardRef.current?.setDirty(isDirty);
  }, [currentSnapshot, savedSnapshot, isDirty]);

  useEffect(() => {
    latestFormRef.current = form;
  }, [form]);

  useEffect(() => {
    latestPostIdRef.current = postId;
  }, [postId]);

  useEffect(() => {
    latestSlugRef.current = post?.slug ?? '';
  }, [post?.slug]);

  useEffect(() => {
    isRestorePromptOpenRef.current = Boolean(temporaryPaper || pendingLocalRevision);
  }, [pendingLocalRevision, temporaryPaper]);

  useEffect(() => {
    isRestorePromptOpenRef.current = false;
    setAutosaveRecoveryNotice(null);
    setTemporaryPaper(null);
    setPendingLocalRevision(null);
    setAutosaveState('idle');
    setAutosaveSavedAt(null);

    if (!isEditorReady) {
      return;
    }

    if (postId) {
      const storageKey = getWriterAutosaveKey(postId);
      const result = readWriterAutosaveSnapshot(storageKey);
      const serverUpdatedAt = post?.updated_at ? new Date(post.updated_at).getTime() : Number.NaN;
      const serverComparable = createWriterAutosaveComparable(
        buildWriterAutosaveSnapshot({
          postId,
          slug: post?.slug ?? '',
          title: post?.title ?? '',
          excerpt: post?.excerpt ?? '',
          contentMarkdown: post?.content_markdown ?? '',
          tagInput: post?.tags?.map((tag) => tag.name).join(', ') ?? '',
          coverImage: '',
          aboutMode
        })
      );

      lastAutosaveComparableRef.current = serverComparable;

      if (result.error) {
        setAutosaveRecoveryNotice('发现一份无法恢复的本地暂存，已跳过恢复。');
        return;
      }

      if (!result.snapshot) {
        return;
      }

      const localComparable = createWriterAutosaveComparable(result.snapshot);
      if (localComparable === serverComparable) {
        clearWriterAutosaveSnapshot(storageKey);
        return;
      }

      const shouldPrompt = Number.isNaN(serverUpdatedAt) || result.snapshot.updatedAt > serverUpdatedAt;

      if (shouldPrompt) {
        isRestorePromptOpenRef.current = true;
        setPendingLocalRevision(result.snapshot);
        lastAutosaveComparableRef.current = localComparable;
        setAutosaveSavedAt(result.snapshot.updatedAt);
      }

      return;
    }

    const storageKey = getWriterAutosaveKey(null, aboutMode);
    const result = readWriterAutosaveSnapshot(storageKey);

    if (result.error) {
      setAutosaveRecoveryNotice('发现一份无法恢复的本地暂存，已跳过恢复。');
      lastAutosaveComparableRef.current = null;
      return;
    }

    if (!result.snapshot) {
      lastAutosaveComparableRef.current = null;
      return;
    }

    setTemporaryPaper(result.snapshot);
    lastAutosaveComparableRef.current = createWriterAutosaveComparable(result.snapshot);
    setAutosaveSavedAt(result.snapshot.updatedAt);
  }, [aboutMode, isEditorReady, post, postId]);

  useEffect(() => {
    if (previewRef.current) {
      bindCodeCopyControls(previewRef.current);
    }

    if (splitPreviewRef.current) {
      bindCodeCopyControls(splitPreviewRef.current);
    }
  }, [previewHtml, editorMode]);

  useEffect(() => {
    const preview = editorMode === 'split' ? splitPreviewRef.current : editorMode === 'preview' ? previewRef.current : null;

    if (!preview) {
      setShowPreviewTop(false);
      return;
    }

    const syncPreviewTop = () => {
      setShowPreviewTop(preview.scrollTop > 240);
    };

    preview.addEventListener('scroll', syncPreviewTop, { passive: true });
    syncPreviewTop();

    return () => {
      preview.removeEventListener('scroll', syncPreviewTop);
    };
  }, [editorMode, previewHtml]);

  useEffect(() => {
    if (!isEditorReady || isRestorePromptOpenRef.current) {
      clearAutosaveTimers();
      return;
    }

    const snapshot = buildCurrentAutosaveSnapshot();

    if (!snapshot) {
      clearAutosaveTimers();
      setAutosaveState('idle');
      return;
    }

    const comparable = createWriterAutosaveComparable(snapshot);

    if (comparable === lastAutosaveComparableRef.current) {
      clearAutosaveTimers();
      return;
    }

    setAutosaveState((current) => (current === 'saving' ? current : 'dirty'));
    scheduleAutosave();
  }, [form.contentMarkdown, form.excerpt, form.tagInput, form.title, isEditorReady, pendingLocalRevision, postId, temporaryPaper]);

  useEffect(() => {
    if (!isEditorReady) {
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        writeAutosaveSnapshot();
      }
    };
    const handlePageHide = () => {
      writeAutosaveSnapshot();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [isEditorReady]);

  useEffect(() => {
    return () => {
      clearAutosaveTimers();
    };
  }, []);

  function updateField<K extends keyof PostFormState>(field: K, value: PostFormState[K]) {
    setSaveFeedback('idle');
    setSubmitAction(null);
    setError(null);
    const next = { ...latestFormRef.current, [field]: value };
    latestFormRef.current = next;
    leaveGuardRef.current?.setDirty(!snapshotsEqual(savedSnapshotRef.current, createSnapshot(next)));
    setForm(next);
  }

  function resetLeaveBaseline(nextForm: PostFormState) {
    const snapshot = createSnapshot(nextForm);
    savedSnapshotRef.current = snapshot;
    setSavedSnapshot(snapshot);
    // Do this synchronously: navigation can precede React's next effect cleanup.
    leaveGuardRef.current?.setDirty(false);
  }

  function clearAutosaveTimers() {
    if (autosaveDebounceTimerRef.current !== null) {
      window.clearTimeout(autosaveDebounceTimerRef.current);
      autosaveDebounceTimerRef.current = null;
    }

    if (autosaveCheckpointTimerRef.current !== null) {
      window.clearTimeout(autosaveCheckpointTimerRef.current);
      autosaveCheckpointTimerRef.current = null;
    }
  }

  function readLiveFormState(): PostFormState {
    const current = latestFormRef.current;

    return {
      ...current,
      title: titleInputRef.current?.value ?? current.title,
      excerpt: excerptInputRef.current?.value ?? current.excerpt,
      tagInput: tagInputRef.current?.value ?? current.tagInput,
      contentMarkdown: textareaRef.current?.value ?? current.contentMarkdown
    };
  }

  function syncFormFromInputs() {
    const next = readLiveFormState();
    const current = latestFormRef.current;

    if (
      next.title !== current.title ||
      next.excerpt !== current.excerpt ||
      next.tagInput !== current.tagInput ||
      next.contentMarkdown !== current.contentMarkdown
    ) {
      setSaveFeedback('idle');
      setSubmitAction(null);
      setError(null);
      latestFormRef.current = next;
      leaveGuardRef.current?.setDirty(!snapshotsEqual(savedSnapshotRef.current, createSnapshot(next)));
      setForm((formState) =>
        formState.title === next.title &&
        formState.excerpt === next.excerpt &&
        formState.tagInput === next.tagInput &&
        formState.contentMarkdown === next.contentMarkdown
          ? formState
          : {
              ...formState,
              title: next.title,
              excerpt: next.excerpt,
              tagInput: next.tagInput,
              contentMarkdown: next.contentMarkdown
            }
      );
    }

    return next;
  }

  function buildCurrentAutosaveSnapshot(updatedAt = Date.now()): WriterAutosaveSnapshot | null {
    const liveForm = readLiveFormState();
    const snapshot = buildWriterAutosaveSnapshot({
      postId: latestPostIdRef.current,
      slug: latestSlugRef.current,
      title: liveForm.title,
      excerpt: liveForm.excerpt,
      contentMarkdown: liveForm.contentMarkdown,
      tagInput: liveForm.tagInput,
      coverImage: '',
      updatedAt,
      aboutMode
    });

    return hasMeaningfulWriterContent(snapshot) ? snapshot : null;
  }

  function createCurrentComparableFromLiveForm() {
    const liveForm = readLiveFormState();

    return createWriterAutosaveComparable({
      postId: latestPostIdRef.current,
      slug: latestSlugRef.current,
      title: liveForm.title,
      excerpt: liveForm.excerpt,
      contentMarkdown: liveForm.contentMarkdown,
      tagInput: liveForm.tagInput,
      coverImage: ''
    });
  }

  function updateAutosaveSavedState(snapshot: WriterAutosaveSnapshot) {
    lastAutosaveComparableRef.current = createWriterAutosaveComparable(snapshot);
    setAutosaveSavedAt(snapshot.updatedAt);
    setAutosaveRecoveryNotice(null);
    setAutosaveState('saved');
  }

  function writeAutosaveSnapshot(options: { force?: boolean } = {}) {
    if (!isEditorReady || isRestorePromptOpenRef.current) {
      return false;
    }

    const snapshot = buildCurrentAutosaveSnapshot();

    if (!snapshot) {
      clearAutosaveTimers();
      setAutosaveState('idle');
      return false;
    }

    const comparable = createWriterAutosaveComparable(snapshot);

    if (!options.force && comparable === lastAutosaveComparableRef.current) {
      clearAutosaveTimers();
      return false;
    }

    setAutosaveState('saving');
    const saved = writeWriterAutosaveSnapshot(snapshot.draftKey, snapshot);

    if (!saved) {
      clearAutosaveTimers();
      setAutosaveState('error');
      return false;
    }

    clearAutosaveTimers();
    updateAutosaveSavedState(snapshot);
    return true;
  }

  function scheduleAutosave() {
    clearAutosaveTimers();
    autosaveDebounceTimerRef.current = window.setTimeout(() => {
      writeAutosaveSnapshot();
    }, AUTOSAVE_DEBOUNCE_MS);
    autosaveCheckpointTimerRef.current = window.setTimeout(() => {
      writeAutosaveSnapshot();
    }, AUTOSAVE_CHECKPOINT_MS);
  }

  function focusContentEditor() {
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }

  // Read once from the live textarea before saving so we never submit a known-stale body.
  function syncContentFromTextarea() {
    return syncFormFromInputs().contentMarkdown;
  }

  function validatePublishedContent(contentMarkdown: string) {
    if (contentMarkdown.trim().length > 0) {
      return true;
    }

    setMessage(null);
    setSaveFeedback('error');
    setSubmitAction(null);
    setError('正文不能为空，请先填写内容。');
    focusContentEditor();
    return false;
  }

  async function readError(response: Response, fallback: string): Promise<string> {
    const payload = (await response.json().catch(() => null)) as ApiErrorResponse | null;
    return payload?.error.message ?? fallback;
  }

  function insertMarkdown(markdown: string) {
    const textarea = textareaRef.current;
    const currentContent = syncContentFromTextarea();
    const selectionStart = textarea?.selectionStart ?? currentContent.length;
    const selectionEnd = textarea?.selectionEnd ?? currentContent.length;
    const prefix = currentContent.slice(0, selectionStart);
    const suffix = currentContent.slice(selectionEnd);
    const spacerBefore = prefix.length > 0 && !prefix.endsWith('\n') ? '\n\n' : '';
    const spacerAfter = suffix.length > 0 && !suffix.startsWith('\n') ? '\n\n' : '';
    const insertion = `${spacerBefore}${markdown}${spacerAfter}`;

    updateField('contentMarkdown', `${prefix}${insertion}${suffix}`);

    window.requestAnimationFrame(() => {
      textarea?.focus();
      const cursor = selectionStart + insertion.length;
      textarea?.setSelectionRange(cursor, cursor);
    });
  }

  function wrapSelection(before: string, after: string, placeholder: string) {
    const textarea = textareaRef.current;
    const currentContent = syncContentFromTextarea();
    const start = textarea?.selectionStart ?? currentContent.length;
    const end = textarea?.selectionEnd ?? currentContent.length;
    const selected = currentContent.slice(start, end) || placeholder;
    const nextContent = `${currentContent.slice(0, start)}${before}${selected}${after}${currentContent.slice(end)}`;
    updateField('contentMarkdown', nextContent);

    window.requestAnimationFrame(() => {
      textarea?.focus();
      const selStart = start + before.length;
      textarea?.setSelectionRange(selStart, selStart + selected.length);
    });
  }

  function handleEditorScroll() {
    if (editorMode !== 'split') return;
    const textarea = textareaRef.current;
    const preview = splitPreviewRef.current;
    if (!textarea || !preview) return;
    const maxEditorScroll = textarea.scrollHeight - textarea.clientHeight;
    const maxPreviewScroll = preview.scrollHeight - preview.clientHeight;
    if (maxEditorScroll <= 0 || maxPreviewScroll <= 0) return;
    const ratio = textarea.scrollTop / maxEditorScroll;
    preview.scrollTop = Math.round(ratio * maxPreviewScroll);
  }

  function handleEditorKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    const textarea = textareaRef.current;

    if (event.key === 'Tab' && textarea) {
      event.preventDefault();
      const current = syncContentFromTextarea();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;

      if (start === end && !event.shiftKey) {
        const next = `${current.slice(0, start)}  ${current.slice(end)}`;
        updateField('contentMarkdown', next);
        window.requestAnimationFrame(() => {
          textarea.focus();
          textarea.setSelectionRange(start + 2, start + 2);
        });
        return;
      }

      const lineStart = current.lastIndexOf('\n', start - 1) + 1;
      const selectedBlock = current.slice(lineStart, end);
      const lines = selectedBlock.split('\n');
      let deltaFirst = 0;
      let deltaTotal = 0;
      const transformed = lines.map((line, index) => {
        if (event.shiftKey) {
          const removed = line.startsWith('  ') ? 2 : line.startsWith('\t') || line.startsWith(' ') ? 1 : 0;
          if (index === 0) deltaFirst = -removed;
          deltaTotal -= removed;
          return line.slice(removed);
        }
        if (index === 0) deltaFirst = 2;
        deltaTotal += 2;
        return `  ${line}`;
      });
      const next = `${current.slice(0, lineStart)}${transformed.join('\n')}${current.slice(end)}`;
      updateField('contentMarkdown', next);
      window.requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(Math.max(lineStart, start + deltaFirst), Math.max(lineStart, end + deltaTotal));
      });
      return;
    }

    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && textarea) {
      const current = syncContentFromTextarea();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      if (start === end) {
        const lineStart = current.lastIndexOf('\n', start - 1) + 1;
        const currentLine = current.slice(lineStart, start);
        const listMatch = currentLine.match(/^(\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|(\d+)\.\s+|>\s+))(.*)$/);
        if (listMatch) {
          event.preventDefault();
          const [, prefix, orderedNum, content] = listMatch;
          if (!content.trim()) {
            // Empty list/quote item: exit the list cleanly.
            const next = `${current.slice(0, lineStart)}${current.slice(end)}`;
            updateField('contentMarkdown', next);
            window.requestAnimationFrame(() => {
              textarea.focus();
              textarea.setSelectionRange(lineStart, lineStart);
            });
            return;
          }
          const nextPrefix = orderedNum
            ? prefix.replace(`${orderedNum}.`, `${Number(orderedNum) + 1}.`)
            : prefix.replace(/\[[xX]\]/, '[ ]');
          const insertion = `\n${nextPrefix}`;
          const next = `${current.slice(0, start)}${insertion}${current.slice(end)}`;
          updateField('contentMarkdown', next);
          window.requestAnimationFrame(() => {
            textarea.focus();
            const cursor = start + insertion.length;
            textarea.setSelectionRange(cursor, cursor);
          });
          return;
        }
      }
    }

    if (!(event.ctrlKey || event.metaKey) || event.altKey) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === 'b') {
      event.preventDefault();
      wrapSelection('**', '**', '加粗文字');
    } else if (key === 'i') {
      event.preventDefault();
      wrapSelection('*', '*', '斜体文字');
    } else if (key === 'k') {
      event.preventDefault();
      wrapSelection('[', '](https://)', '链接文字');
    } else if (key === 's') {
      event.preventDefault();
      if (!isExisting && !isRecoveryPending) {
        saveTemporaryPaper();
      } else if (isEditorReady && !isRecoveryPending) {
        const snapshot = buildCurrentAutosaveSnapshot();
        if (snapshot && writeWriterAutosaveSnapshot(snapshot.draftKey, snapshot)) {
          clearAutosaveTimers();
          updateAutosaveSavedState(snapshot);
          setMessage('已立即写入本地暂存。');
        }
      }
    }
  }

  async function uploadImageFile(file: File) {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch('/api/admin/assets/upload', {
      method: 'POST',
      credentials: 'same-origin',
      body: formData
    });

    if (!response.ok) {
      throw new Error(await readError(response, 'Unable to upload image.'));
    }

    const payload = (await response.json()) as {
      ok: true;
      data: { asset: AssetRow; url: string; created: boolean; reused: boolean };
    };
    return payload.data;
  }

  async function uploadAndInsertImages(files: File[]) {
    const images = files.filter((file) => file.type.startsWith('image/'));

    if (images.length === 0) {
      return;
    }

    setError(null);
    setMessage(null);
    setIsUploadingImage(true);

    try {
      const snippets: string[] = [];
      const compressionResults: ImageCompressionResult[] = [];

      for (const image of images) {
        const prepared = await compressImageForUpload(image, { enabled: compressUploads });
        compressionResults.push(prepared);
        const upload = await uploadImageFile(prepared.file);
        const { asset } = upload;

        if (upload.created) {
          sessionUploadedTokensRef.current.add(asset.token);
        }

        snippets.push(`![图片说明](asset:${asset.token})`);
      }

      insertMarkdown(snippets.join('\n\n'));
      const compressionNote = formatCompressionSummary(compressionResults);
      const baseText = images.length > 1 ? `已插入 ${images.length} 张图片` : '已插入图片';
      setMessage(compressionNote ? `${baseText}（${compressionNote}）` : `${baseText}。`);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Unable to upload image.');
    } finally {
      setIsUploadingImage(false);
    }
  }

  async function handlePaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    const text = event.clipboardData.getData('text/plain');
    const html = event.clipboardData.getData('text/html');
    const hasTextContent = text.trim().length > 0 || html.trim().length > 0;

    if (files.length > 0) {
      if (hasTextContent) {
        setError(null);
        setSaveFeedback('idle');
        setSubmitAction(null);
        setMessage('检测到文字和图片，已优先保留文字；图片未自动插入，请单独粘贴图片。');
        return;
      }

      event.preventDefault();
      await uploadAndInsertImages(files);
      return;
    }

    if (isImageUrl(text)) {
      event.preventDefault();
      insertMarkdown(`![图片说明](${text.trim()})`);
    }
  }

  async function handleDrop(event: React.DragEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith('image/'));

    if (files.length === 0) {
      return;
    }

    event.preventDefault();
    await uploadAndInsertImages(files);
  }

  function markSavedAssetTokens(markdown: string) {
    for (const token of extractClientAssetTokens(markdown)) {
      sessionUploadedTokensRef.current.delete(token);
    }
  }

  function cleanupUnsavedSessionUploads() {
    const tokens = [...sessionUploadedTokensRef.current];

    if (tokens.length === 0) {
      return;
    }

    sessionUploadedTokensRef.current.clear();

    const payload = JSON.stringify({ tokens });
    const endpoint = '/api/admin/assets/cleanup-unsaved';

    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' });

      if (navigator.sendBeacon(endpoint, blob)) {
        return;
      }
    }

    void fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      credentials: 'same-origin',
      body: payload,
      keepalive: true
    }).catch(() => undefined);
  }

  function applyAutosaveSnapshot(snapshot: WriterAutosaveSnapshot) {
    const nextForm = {
      ...latestFormRef.current,
      title: snapshot.title,
      excerpt: snapshot.excerpt,
      tagInput: snapshot.tagInput,
      contentMarkdown: snapshot.contentMarkdown
    };

    latestFormRef.current = nextForm;
    leaveGuardRef.current?.setDirty(!snapshotsEqual(savedSnapshotRef.current, createSnapshot(nextForm)));
    setForm(nextForm);
    updateAutosaveSavedState(snapshot);
    setAutosaveRecoveryNotice(null);
    setMessage(null);
    setError(null);
  }

  function restoreTemporaryPaper() {
    if (!temporaryPaper) {
      setMessage(null);
      return;
    }

    isRestorePromptOpenRef.current = false;
    applyAutosaveSnapshot(temporaryPaper);
    setTemporaryPaper(null);

    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }

  function clearTemporaryPaper() {
    resetLeaveBaseline(latestFormRef.current);
    isRestorePromptOpenRef.current = false;
    cleanupUnsavedSessionUploads();
    clearWriterAutosaveSnapshot(getWriterAutosaveKey(null, aboutMode));
    clearAutosaveTimers();
    lastAutosaveComparableRef.current = createCurrentComparableFromLiveForm();
    setTemporaryPaper(null);
    setAutosaveState('idle');
    setAutosaveSavedAt(null);
    setAutosaveRecoveryNotice(null);
    setMessage(null);
    setError(null);
  }

  function restoreLocalRevision() {
    if (!pendingLocalRevision) {
      return;
    }

    isRestorePromptOpenRef.current = false;
    applyAutosaveSnapshot(pendingLocalRevision);
    setPendingLocalRevision(null);

    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }

  function ignoreLocalRevision() {
    if (!pendingLocalRevision) {
      return;
    }

    resetLeaveBaseline(latestFormRef.current);

    isRestorePromptOpenRef.current = false;
    cleanupUnsavedSessionUploads();
    clearWriterAutosaveSnapshot(getWriterAutosaveKey(pendingLocalRevision.postId));
    clearAutosaveTimers();
    lastAutosaveComparableRef.current = createCurrentComparableFromLiveForm();
    setPendingLocalRevision(null);
    setAutosaveState('idle');
    setAutosaveSavedAt(null);
    setAutosaveRecoveryNotice(null);
  }

  function saveTemporaryPaper() {
    if (isExisting || isRecoveryPending) {
      return;
    }

    if (!isEditorReady) {
      setMessage(null);
      setError('编辑器准备中，请稍候。');
      return;
    }

    const liveForm = syncFormFromInputs();
    const snapshot = buildWriterAutosaveSnapshot({
      postId: null,
      slug: latestSlugRef.current,
      title: liveForm.title,
      excerpt: liveForm.excerpt,
      contentMarkdown: liveForm.contentMarkdown,
      tagInput: liveForm.tagInput,
      coverImage: '',
      aboutMode
    });

    setError(null);
    setSaveFeedback('idle');
    setSubmitAction(null);

    if (!hasMeaningfulWriterContent(snapshot)) {
      setMessage(null);
      setError('当前没有可暂存的内容。');
      return;
    }

    if (!writeWriterAutosaveSnapshot(snapshot.draftKey, snapshot)) {
      setMessage(null);
      setError('当前浏览器无法暂存临时纸页。');
      setAutosaveState('error');
      return;
    }

    clearAutosaveTimers();
    updateAutosaveSavedState(snapshot);
    setMessage('已暂存为临时纸页，24 小时内可继续写。');
  }

  async function collectPost() {
    if (!isEditorReady) {
      setMessage(null);
      setError('编辑器准备中，请稍候。');
      return;
    }

    const liveForm = syncFormFromInputs();
    const contentMarkdown = liveForm.contentMarkdown;

    if (!validatePublishedContent(contentMarkdown)) {
      return;
    }

    const wasCollected = isExisting;
    const publishedAt = postId ? toIsoDateTime(liveForm.publishedAt) : null;
    const autosaveKey = getWriterAutosaveKey(postId, aboutMode);
    setError(null);
    setMessage(null);
    setSaveFeedback('idle');
    setSubmitAction('publish');
    setIsSubmitting(true);

    try {
      const endpoint = postId ? `/api/admin/posts/${postId}` : '/api/admin/posts';
      const response = await fetch(endpoint, {
        method: postId ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          title: liveForm.title,
          excerpt: liveForm.excerpt,
          contentMarkdown,
          status: 'published',
          visibility: 'public',
          publishedAt,
          tags: liveForm.tagInput,
          type: aboutMode ? 'about' : undefined
        })
      });

      if (!response.ok) {
        setError(await readError(response, 'Unable to save post.'));
        setSaveFeedback('error');
        return;
      }

      const payload = (await response.json()) as { ok: true; data: { post: PostRow & { tags?: Array<{ name: string }> } } };
      const savedPost = payload.data.post;
      const nextForm = postToState(payload.data.post);
      clearWriterAutosaveSnapshot(autosaveKey);
      clearAutosaveTimers();
      lastAutosaveComparableRef.current = createWriterAutosaveComparable(
        buildWriterAutosaveSnapshot({
          postId: savedPost.id,
          slug: savedPost.slug,
          title: nextForm.title,
          excerpt: nextForm.excerpt,
          contentMarkdown: nextForm.contentMarkdown,
          tagInput: nextForm.tagInput,
          coverImage: '',
          updatedAt: Date.now(),
          aboutMode
        })
      );
      setPostId(savedPost.id);
      latestPostIdRef.current = savedPost.id;
      latestSlugRef.current = savedPost.slug;
      latestFormRef.current = nextForm;
      setForm(nextForm);
      resetLeaveBaseline(nextForm);
      markSavedAssetTokens(savedPost.content_markdown);
      cleanupUnsavedSessionUploads();
      setTemporaryPaper(null);
      setPendingLocalRevision(null);
      setAutosaveState('idle');
      setAutosaveSavedAt(null);
      setMessage(wasCollected ? '修订已保存。' : '已收录到博客。');
      setSaveFeedback('success');

      if (!aboutMode && !wasCollected) {
        window.location.assign(`/posts/${encodeURIComponent(savedPost.slug)}`);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function deletePost() {
    if (!postId) {
      setError('Save the post before deleting.');
      return;
    }

    if (!window.confirm('Delete this post permanently?')) {
      return;
    }

    setError(null);
    setMessage(null);
    setSubmitAction('delete');
    setIsSubmitting(true);

    try {
      const response = await fetch(`/api/admin/posts/${postId}`, {
        method: 'DELETE',
        credentials: 'same-origin'
      });

      if (!response.ok) {
        setError(await readError(response, 'Unable to delete post.'));
        return;
      }

      cleanupUnsavedSessionUploads();
      clearWriterAutosaveSnapshot(getWriterAutosaveKey(postId, aboutMode));
      leaveGuardRef.current?.setDirty(false);
      window.location.assign(aboutMode ? '/about?fresh=1' : '/articles');
    } finally {
      setIsSubmitting(false);
      setSubmitAction(null);
    }
  }

  function primaryButtonText() {
    if (submitAction === 'publish' && isSubmitting) {
      return isExisting ? '保存中...' : '收录中...';
    }

    if (submitAction === 'publish' && saveFeedback === 'error') {
      return '保存失败，重试';
    }

    return mainActionLabel;
  }

  function scrollPreviewToTop() {
    const preview = editorMode === 'split' ? splitPreviewRef.current : editorMode === 'preview' ? previewRef.current : null;

    if (!preview) {
      return;
    }

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    preview.scrollTo({
      top: 0,
      behavior: reduceMotion ? 'auto' : 'smooth'
    });
  }

  function toggleStudioTheme(event: React.MouseEvent<HTMLButtonElement>) {
    const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    const controller = (window as unknown as {
      __scThemeController?: {
        apply?: (value: string, persist?: boolean) => void;
        applyWithTransition?: (value: string, originEvent?: MouseEvent) => void;
      };
    }).__scThemeController;
    if (controller?.applyWithTransition) {
      controller.applyWithTransition(next, event.nativeEvent);
      return;
    }
    if (controller?.apply) {
      controller.apply(next, true);
      return;
    }
    document.documentElement.dataset.theme = next;
    document.documentElement.dataset.themePreference = next;
  }

  function renderPreview(ref: RefObject<HTMLDivElement | null>, includeHeader = false) {
    const previewTags = form.tagInput
      .split(/[,，、\n\r\t ]+/)
      .map((item) => item.trim().replace(/^#+/, ''))
      .filter(Boolean);

    return (
      <div className="sc-writer-preview-wrap">
        <div ref={ref} className="sc-writer-preview">
          {includeHeader ? (
            <header className="sc-studio-preview-header">
              <p className="sc-label">{aboutMode ? 'About · 关于页预览' : 'Preview · 纸页预览'}</p>
              <h1>{form.title.trim() || '未命名稿件'}</h1>
              {form.excerpt.trim() ? <p className="sc-studio-preview-excerpt">{form.excerpt.trim()}</p> : null}
              {previewTags.length > 0 ? (
                <div className="sc-studio-preview-tags">
                  {previewTags.map((tag) => (
                    <span key={tag}>#{tag}</span>
                  ))}
                </div>
              ) : null}
            </header>
          ) : null}
          <div className="sc-prose prose-content" dangerouslySetInnerHTML={previewMarkup} />
        </div>
        <button
          className={`sc-preview-top-button ${showPreviewTop ? 'sc-preview-top-button-visible' : ''}`}
          onClick={scrollPreviewToTop}
          type="button"
          aria-label="返回预览顶部"
          aria-hidden={!showPreviewTop}
          tabIndex={showPreviewTop ? 0 : -1}
        >
          ↑ 顶部
        </button>
      </div>
    );
  }

  const liveStats = estimateEditorStats(form.contentMarkdown);

  return (
    <form className={`sc-studio sc-studio-mode-${editorMode}`} onSubmit={(event) => event.preventDefault()}>
      <header className="sc-studio-bar">
        <div className="sc-studio-bar-left">
          <a className="sc-studio-back" href={aboutMode ? '/about' : '/articles'}>
            {aboutMode ? '← 关于' : '← 文章'}
          </a>
          <span className="sc-studio-divider" aria-hidden="true"></span>
          <div className="sc-studio-modes" role="tablist" aria-label="视图模式">
            <button
              className={`sc-studio-mode-btn ${editorMode === 'edit' ? 'is-active' : ''}`}
              onClick={() => setEditorMode('edit')}
              role="tab"
              aria-selected={editorMode === 'edit'}
              type="button"
            >
              编辑
            </button>
            <button
              className={`sc-studio-mode-btn ${editorMode === 'split' ? 'is-active' : ''}`}
              onClick={() => setEditorMode('split')}
              role="tab"
              aria-selected={editorMode === 'split'}
              type="button"
            >
              分屏
            </button>
            <button
              className={`sc-studio-mode-btn ${editorMode === 'preview' ? 'is-active' : ''}`}
              onClick={() => setEditorMode('preview')}
              role="tab"
              aria-selected={editorMode === 'preview'}
              type="button"
            >
              预览
            </button>
          </div>
        </div>

        <div className="sc-studio-bar-center">
          {liveStats.words > 0 ? (
            <span className="sc-studio-stat">
              {new Intl.NumberFormat('zh-CN').format(liveStats.words)} 字 · 约 {liveStats.minutes} 分钟
            </span>
          ) : (
            <span className="sc-studio-stat">{aboutMode ? 'About · 关于页' : isExisting ? '修订稿' : '新稿件'}</span>
          )}
          {!isRecoveryPending && autosaveStatusText ? (
            <span className="sc-studio-stat sc-studio-stat-muted">· {autosaveStatusText}</span>
          ) : null}
          {isRenderingPreview ? <span className="sc-studio-stat sc-studio-stat-muted">· 渲染中…</span> : null}
          {isUploadingImage ? <span className="sc-studio-stat sc-studio-stat-accent">· 上传图片中…</span> : null}
        </div>

        <div className="sc-studio-bar-right">
          <button
            className="sc-studio-icon-btn"
            type="button"
            title="切换白昼 / 夜间纸页"
            aria-label="切换白昼或夜间纸页"
            onClick={toggleStudioTheme}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42" />
            </svg>
          </button>
          <button
            className={`sc-studio-ghost-btn ${settingsOpen ? 'is-active' : ''}`}
            type="button"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((prev) => !prev)}
          >
            设置
          </button>
          {!isExisting ? (
            <button
              className="sc-studio-ghost-btn"
              disabled={isBusy || !isEditorReady || isRecoveryPending}
              onClick={saveTemporaryPaper}
              type="button"
            >
              暂存
            </button>
          ) : null}
          <button
            className="sc-studio-publish-btn"
            disabled={!isEditorReady || isBusy || isCleanExistingPost || isRecoveryPending}
            onClick={collectPost}
            type="button"
          >
            {primaryButtonText()}
          </button>
        </div>
      </header>

      <div className="sc-studio-stage">
        <div className="sc-studio-alerts">
          {temporaryPaper ? (
            <div className="sc-studio-banner" role="status">
              <div>
                <strong>{aboutMode ? '发现未发表的关于页本地暂存' : '发现一张尚未完成的临时纸页'}</strong>
                <p>请先选择继续写或舍弃旧暂存，确认后即可开始编辑。</p>
              </div>
              <div className="sc-studio-banner-actions">
                <button className="sc-studio-publish-btn" type="button" onClick={restoreTemporaryPaper}>继续写</button>
                <button className="sc-studio-ghost-btn" type="button" onClick={clearTemporaryPaper}>舍弃暂存</button>
              </div>
            </div>
          ) : null}

          {pendingLocalRevision ? (
            <div className="sc-studio-banner" role="status">
              <div>
                <strong>发现未提交的本地修改</strong>
                <p>请先选择恢复本地修改或舍弃，确认后即可继续编辑。</p>
              </div>
              <div className="sc-studio-banner-actions">
                <button className="sc-studio-publish-btn" type="button" onClick={restoreLocalRevision}>恢复修改</button>
                <button className="sc-studio-ghost-btn" type="button" onClick={ignoreLocalRevision}>舍弃修改</button>
              </div>
            </div>
          ) : null}

          {error ? <p className="sc-studio-toast sc-studio-toast-error" role="alert">{error}</p> : null}
          {!error && (message || autosaveRecoveryNotice) ? (
            <p className="sc-studio-toast" role="status">{message ?? autosaveRecoveryNotice}</p>
          ) : null}
        </div>

        <div className={`sc-studio-sheet ${editorMode === 'split' ? 'sc-studio-sheet-split' : ''}`}>
          {editorMode !== 'preview' ? (
            <div className="sc-studio-pane sc-studio-editor-pane">
              <div className="sc-studio-frontmatter">
                <p className="sc-label sc-studio-eyebrow">
                  {aboutMode ? 'ABOUT · 关于页' : isExisting ? 'MANUSCRIPT · 修订稿' : 'MANUSCRIPT · 新稿件'}
                </p>
                <input
                  ref={titleInputRef}
                  aria-label="Post title"
                  className="sc-studio-title-input"
                  placeholder={aboutMode ? '关于页标题' : '在这里写下文章标题…'}
                  value={form.title}
                  disabled={isRecoveryPending}
                  onChange={(event) => updateField('title', event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      textareaRef.current?.focus();
                    }
                  }}
                  required
                />
                <div className="sc-studio-meta-inputs">
                  <label className="sc-studio-meta-field">
                    <span className="sc-studio-meta-prefix" aria-hidden="true">#</span>
                    <input
                      ref={tagInputRef}
                      className="sc-studio-meta-input"
                      placeholder="添加标签（逗号或空格分隔，如：数学, 随笔）"
                      value={form.tagInput}
                      disabled={isRecoveryPending}
                      onChange={(event) => updateField('tagInput', event.target.value)}
                    />
                  </label>
                  <label className="sc-studio-meta-field">
                    <span className="sc-studio-meta-prefix" aria-hidden="true">引</span>
                    <input
                      ref={excerptInputRef}
                      aria-label="Post excerpt"
                      className="sc-studio-meta-input"
                      placeholder="写一句简短导语，用于列表摘要与 SEO（选填）"
                      value={form.excerpt}
                      disabled={isRecoveryPending}
                      onChange={(event) => updateField('excerpt', event.target.value)}
                    />
                  </label>
                </div>
              </div>

              <div className="sc-studio-toolbar" role="toolbar" aria-label="Markdown 快捷插入">
                <div className="sc-studio-tool-group">
                  <button type="button" title="二级标题" disabled={!isEditorReady || isRecoveryPending} onClick={() => wrapSelection('## ', '', '章节标题')}>H2</button>
                  <button type="button" title="三级标题" disabled={!isEditorReady || isRecoveryPending} onClick={() => wrapSelection('### ', '', '小节标题')}>H3</button>
                  <button type="button" title="加粗 (Ctrl+B)" disabled={!isEditorReady || isRecoveryPending} onClick={() => wrapSelection('**', '**', '加粗文字')}><strong>B</strong></button>
                  <button type="button" title="斜体 (Ctrl+I)" disabled={!isEditorReady || isRecoveryPending} onClick={() => wrapSelection('*', '*', '斜体文字')}><em>I</em></button>
                </div>
                <span className="sc-studio-tool-sep" aria-hidden="true"></span>
                <div className="sc-studio-tool-group">
                  <button type="button" title="行内代码" disabled={!isEditorReady || isRecoveryPending} onClick={() => wrapSelection('`', '`', 'code')}>&lt;/&gt;</button>
                  <button type="button" title="代码块" disabled={!isEditorReady || isRecoveryPending} onClick={() => insertMarkdown('```ts\n// 在此输入代码\n```')}>代码</button>
                  <button type="button" title="行内数学公式" disabled={!isEditorReady || isRecoveryPending} onClick={() => wrapSelection('$', '$', 'E = mc^2')}>$公式$</button>
                  <button type="button" title="块级数学公式" disabled={!isEditorReady || isRecoveryPending} onClick={() => insertMarkdown('$$\n\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}\n$$')}>$$块$$</button>
                </div>
                <span className="sc-studio-tool-sep" aria-hidden="true"></span>
                <div className="sc-studio-tool-group">
                  <button type="button" title="引用" disabled={!isEditorReady || isRecoveryPending} onClick={() => wrapSelection('> ', '', '引用内容')}>引用</button>
                  <button type="button" title="提示块" disabled={!isEditorReady || isRecoveryPending} onClick={() => insertMarkdown('> [!TIP]\n> 在这里写一段提示或补充说明。')}>提示</button>
                  <button type="button" title="链接 (Ctrl+K)" disabled={!isEditorReady || isRecoveryPending} onClick={() => wrapSelection('[', '](https://)', '链接文字')}>链接</button>
                  <button type="button" title="表格" disabled={!isEditorReady || isRecoveryPending} onClick={() => insertMarkdown('| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |')}>表格</button>
                  <button type="button" title="分割线" disabled={!isEditorReady || isRecoveryPending} onClick={() => insertMarkdown('---')}>—</button>
                  <button type="button" title="上传本地图片并插入" disabled={!isEditorReady || isRecoveryPending || isUploadingImage} onClick={() => imageInputRef.current?.click()}>插图</button>
                </div>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/webp,image/jpeg,image/png,image/gif"
                  multiple
                  hidden
                  onChange={(event) => {
                    const selected = Array.from(event.target.files ?? []);
                    event.target.value = '';
                    if (selected.length > 0) {
                      void uploadAndInsertImages(selected);
                    }
                  }}
                />
              </div>

              <textarea
                ref={textareaRef}
                className="sc-studio-textarea"
                placeholder="从这里开始写正文… 支持 Markdown、$LaTeX$ 数学公式、Tab 缩进、回车续写列表，直接粘贴或拖入图片即可自动压缩上传。"
                value={form.contentMarkdown}
                disabled={isRecoveryPending}
                onInput={(event) => updateField('contentMarkdown', event.currentTarget.value)}
                onKeyDown={handleEditorKeyDown}
                onScroll={handleEditorScroll}
                onDragOver={(event) => event.preventDefault()}
                onDrop={handleDrop}
                onPaste={handlePaste}
                required
              />
            </div>
          ) : null}

          {editorMode === 'split' ? (
            <div className="sc-studio-pane sc-studio-preview-pane">
              {renderPreview(splitPreviewRef, true)}
            </div>
          ) : null}

          {editorMode === 'preview' ? (
            <div className="sc-studio-pane sc-studio-preview-pane sc-studio-preview-full">
              {renderPreview(previewRef, true)}
            </div>
          ) : null}
        </div>
      </div>

      {settingsOpen ? (
        <div className="sc-studio-drawer-overlay">
          <button
            className="sc-studio-drawer-backdrop"
            type="button"
            aria-label="关闭文章设置"
            onClick={() => setSettingsOpen(false)}
          ></button>
          <aside className="sc-studio-drawer" role="dialog" aria-modal="true" aria-label="文章设置">
            <header className="sc-studio-drawer-head">
              <div>
                <p className="sc-label">Settings</p>
                <h2>文章设置</h2>
              </div>
              <button className="sc-studio-ghost-btn" type="button" onClick={() => setSettingsOpen(false)}>关闭</button>
            </header>

            <div className="sc-studio-drawer-body">
              {!aboutMode ? (
                <label className="sc-studio-drawer-field">
                  <span>发布时间</span>
                  <input
                    type="datetime-local"
                    className="sc-input sc-writer-control"
                    value={form.publishedAt}
                    disabled={isRecoveryPending}
                    onChange={(event) => updateField('publishedAt', event.target.value)}
                  />
                </label>
              ) : null}

              <label className="sc-writer-compress-option">
                <input
                  type="checkbox"
                  checked={compressUploads}
                  onChange={(event) => setCompressUploads(event.target.checked)}
                />
                <span>上传前自动压缩大图（转 WebP，保留 GIF 动图）</span>
              </label>

              <p className="sc-writer-note">{storageHintText}</p>
              <p className="sc-writer-note">
                快捷键：Ctrl+B 加粗 · Ctrl+I 斜体 · Ctrl+K 链接 · Ctrl+S 立即暂存 · Tab 缩进。
              </p>

              {isExisting ? (
                <div className="sc-studio-drawer-danger">
                  <h3>纸页整理</h3>
                  <p className="sc-writer-note">永久删除本文及其不再被引用的私有图片，删除后无法恢复。</p>
                  <button
                    className="sc-button sc-button-danger sc-writer-secondary-action disabled:opacity-60"
                    disabled={isSubmitting}
                    onClick={deletePost}
                    type="button"
                  >
                    删除文章
                  </button>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </form>
  );
}
