import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type WheelEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Brain,
  Camera,
  ChevronDown,
  ChevronRight,
  ImagePlus,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiAction,
  AiApplyResponse,
  AiChatMessage,
  AiImageAttachment,
  AiThinkingLevel,
  Quiz,
  Student,
} from '../types/gradebook';
import { AI_MAX_IMAGES, compressImageFile } from '../utils/imageCompress';
import {
  appendNewTopicDivider,
  canStartNewTopic,
  deleteTurnFromMessages,
  extractAiContextHistory,
  formatAiMessageTime,
  getAiChatStorageKey,
  groupMessagesIntoTurns,
  loadAiChatHistory,
  saveAiChatHistory,
} from '../utils/aiChatStorage';
import { retryUntilSameErrorLimit } from '../utils/aiRetry';
import {
  shouldInterruptAutoScrollOnUserScroll,
  shouldInterruptAutoScrollOnWheel,
  type ScrollMetrics,
} from '../utils/aiAutoScroll';
import { SafeMarkdown } from './SafeMarkdown';
import { ThinkingSlider } from './ThinkingSlider';
import { AiActionCard } from './AiActionCard';
import { AiDiffApprovalView } from './AiDiffApprovalView';
import { ApiError, proposeAiEditsStreamApi } from '../services/apiClient';

interface AiModeViewProps {
  classId: string;
  className: string;
  students: Student[];
  quizzes: Quiz[];
  storageMode: 'cloudflare' | 'local';
  resolvedTheme?: 'light' | 'dark';
  onApplyActions: (actions: AiAction[]) => Promise<AiApplyResponse | null>;
  onAuthExpired: () => void;
  onExit: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ThinkingProcessBlock({
  reasoning,
  durationSec,
  streaming = false,
  autoCollapsed = true,
}: {
  reasoning: string;
  durationSec?: number;
  streaming?: boolean;
  autoCollapsed?: boolean;
}) {
  const [expanded, setExpanded] = useState(!autoCollapsed);
  const reasoningBoxRef = useRef<HTMLDivElement | null>(null);
  const innerScrollInterruptedRef = useRef(false);
  const innerProgrammaticScrollRef = useRef(false);
  const innerPrevMetricsRef = useRef<ScrollMetrics>({
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
  });

  useEffect(() => {
    setExpanded(!autoCollapsed);
  }, [autoCollapsed]);

  useEffect(() => {
    if (streaming) {
      innerScrollInterruptedRef.current = false;
    }
  }, [streaming]);

  useEffect(() => {
    const el = reasoningBoxRef.current;
    if (!el || !streaming || !expanded || innerScrollInterruptedRef.current) return;
    innerProgrammaticScrollRef.current = true;
    el.scrollTop = el.scrollHeight;
    innerPrevMetricsRef.current = {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
    const raf = window.requestAnimationFrame(() => {
      innerProgrammaticScrollRef.current = false;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [reasoning, streaming, expanded]);

  function handleReasoningWheel(e: WheelEvent<HTMLDivElement>) {
    if (streaming && shouldInterruptAutoScrollOnWheel(e.deltaY)) {
      innerScrollInterruptedRef.current = true;
    }
  }

  function handleReasoningScroll() {
    const el = reasoningBoxRef.current;
    if (!el) return;
    const nextMetrics: ScrollMetrics = {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
    if (
      streaming &&
      shouldInterruptAutoScrollOnUserScroll(
        innerPrevMetricsRef.current,
        nextMetrics,
        innerProgrammaticScrollRef.current,
      )
    ) {
      innerScrollInterruptedRef.current = true;
    }
    innerPrevMetricsRef.current = nextMetrics;
  }

  const roundedSec =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? Math.max(1, Math.round(durationSec))
      : 1;

  return (
    <div className="mb-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {streaming ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#3B82F6]" />
          ) : (
            <Brain className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="truncate font-medium">
            {streaming ? `思考中... ${roundedSec} 秒` : `已思考 ${roundedSec} 秒`}
          </span>
        </span>
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        )}
      </button>
      {expanded && (
        <div
          ref={reasoningBoxRef}
          onWheel={handleReasoningWheel}
          onScroll={handleReasoningScroll}
          className="px-3 py-2.5 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)] whitespace-pre-wrap break-words leading-relaxed max-h-56 overflow-y-auto table-scrollbar"
        >
          {reasoning}
        </div>
      )}
    </div>
  );
}

const THINKING_LEVEL_STORAGE_KEY = 'jianji_ai_thinking_level_v1';

function loadThinkingLevel(): AiThinkingLevel {
  if (typeof window === 'undefined' || !window.localStorage) return 'low';
  try {
    const raw = window.localStorage.getItem(THINKING_LEVEL_STORAGE_KEY);
    if (raw === 'none' || raw === 'off') return 'low';
    if (raw === 'low' || raw === 'medium' || raw === 'high') {
      return raw;
    }
    return 'low';
  } catch {
    return 'low';
  }
}

export function AiModeView({
  classId,
  className,
  students,
  quizzes,
  storageMode,
  resolvedTheme = 'light',
  onApplyActions,
  onAuthExpired,
  onExit,
}: AiModeViewProps) {
  const chatStorageKey = getAiChatStorageKey(classId);
  const [messages, setMessages] = useState<AiChatMessage[]>(() =>
    loadAiChatHistory(chatStorageKey),
  );
  const [prompt, setPrompt] = useState('');
  const [images, setImages] = useState<AiImageAttachment[]>([]);
  const [thinkingLevel, setThinkingLevel] = useState<AiThinkingLevel>(() => loadThinkingLevel());
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [liveReasoning, setLiveReasoning] = useState('');
  const [liveThinkingDone, setLiveThinkingDone] = useState(false);
  const [liveThinkingSec, setLiveThinkingSec] = useState(1);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [reviewMessageId, setReviewMessageId] = useState<string | null>(null);
  const [applyingMessageId, setApplyingMessageId] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<{ messageId: string; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const autoScrollInterruptedRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const prevScrollMetricsRef = useRef<ScrollMetrics>({
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
  });
  const didInitialScrollRef = useRef(false);
  const prevMessageCountRef = useRef(messages.length);
  const dragDepthRef = useRef(0);
  const thinkingStartMsRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(THINKING_LEVEL_STORAGE_KEY, thinkingLevel);
    } catch {
      // Ignore storage failures
    }
  }, [thinkingLevel]);

  useEffect(() => {
    if (!submitting || liveThinkingDone || !liveReasoning) return;
    const timer = window.setInterval(() => {
      if (thinkingStartMsRef.current !== null) {
        const elapsedSec = Math.max(1, Math.round((Date.now() - thinkingStartMsRef.current) / 1000));
        setLiveThinkingSec(elapsedSec);
      }
    }, 300);
    return () => window.clearInterval(timer);
  }, [submitting, liveThinkingDone, liveReasoning]);

  const activeReviewMessage = reviewMessageId
    ? messages.find((m) => m.id === reviewMessageId) ?? null
    : null;

  useEffect(() => {
    saveAiChatHistory(messages, chatStorageKey);
  }, [messages, chatStorageKey]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    const messageAppended = messages.length > prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;

    const isInitial = !didInitialScrollRef.current;
    if (isInitial && container) {
      didInitialScrollRef.current = true;
    }

    if (!container || autoScrollInterruptedRef.current) return;
    if (!isInitial && !submitting && !messageAppended) return;

    programmaticScrollRef.current = true;
    container.scrollTop = container.scrollHeight;
    prevScrollMetricsRef.current = {
      scrollTop: container.scrollTop,
      scrollHeight: container.scrollHeight,
      clientHeight: container.clientHeight,
    };
    const raf = window.requestAnimationFrame(() => {
      programmaticScrollRef.current = false;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [messages, submitting, liveReasoning, liveThinkingDone]);

  function handleConversationWheel(e: WheelEvent<HTMLDivElement>) {
    if (submitting && shouldInterruptAutoScrollOnWheel(e.deltaY)) {
      autoScrollInterruptedRef.current = true;
    }
  }

  function handleConversationScroll() {
    const container = scrollContainerRef.current;
    if (!container) return;
    const nextMetrics: ScrollMetrics = {
      scrollTop: container.scrollTop,
      scrollHeight: container.scrollHeight,
      clientHeight: container.clientHeight,
    };
    if (
      submitting &&
      shouldInterruptAutoScrollOnUserScroll(
        prevScrollMetricsRef.current,
        nextMetrics,
        programmaticScrollRef.current,
      )
    ) {
      autoScrollInterruptedRef.current = true;
    }
    prevScrollMetricsRef.current = nextMetrics;
  }

  const hasActiveTopicMessages = canStartNewTopic(messages);

  function handleStartNewTopic() {
    if (submitting || !hasActiveTopicMessages) return;
    autoScrollInterruptedRef.current = false;
    setComposerError(null);
    setApplyError(null);
    setMessages((prev) => appendNewTopicDivider(prev));
  }

  function handleDeleteTurn(messageIds: string[]) {
    setMessages((prev) => deleteTurnFromMessages(prev, messageIds));
    if (reviewMessageId && messageIds.includes(reviewMessageId)) {
      setReviewMessageId(null);
      setApplyError(null);
    } else if (applyError && messageIds.includes(applyError.messageId)) {
      setApplyError(null);
    }
  }

  const addImageFiles = useCallback(
    async (fileList: File[]) => {
      if (fileList.length === 0) return;
      setComposerError(null);

      const remainingSlots = AI_MAX_IMAGES - images.length;
      if (remainingSlots <= 0) {
        setComposerError(`单条消息最多上传 ${AI_MAX_IMAGES} 张图片`);
        return;
      }

      const selected = fileList.slice(0, remainingSlots);
      if (fileList.length > remainingSlots) {
        setComposerError(`单条消息最多上传 ${AI_MAX_IMAGES} 张图片，已保留前 ${remainingSlots} 张`);
      }

      setCompressing(true);
      try {
        const compressed: AiImageAttachment[] = [];
        for (const file of selected) {
          const item = await compressImageFile(file);
          compressed.push(item);
        }
        setImages((prev) => [...prev, ...compressed].slice(0, AI_MAX_IMAGES));
      } catch (err) {
        setComposerError(err instanceof Error ? err.message : '图片处理失败，请重试');
      } finally {
        setCompressing(false);
      }
    },
    [images.length],
  );

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void addImageFiles(imageFiles);
    }
  }

  function handleDragEnter(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (e.dataTransfer?.types?.includes('Files')) {
      setDragActive(true);
    }
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragActive(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragActive(false);

    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) =>
      f.type.startsWith('image/'),
    );
    if (files.length === 0) {
      setComposerError('请拖入图片文件（JPG、PNG、WebP）');
      return;
    }
    void addImageFiles(files);
  }

  function handleRemoveImage(id: string) {
    setImages((prev) => prev.filter((img) => img.id !== id));
  }

  async function handleSend() {
    const trimmed = prompt.trim();
    if (submitting || compressing) return;
    if (!trimmed) {
      setComposerError(
        images.length > 0 ? '请同时输入修改指令后再发送图片' : '请输入修改指令',
      );
      return;
    }

    setComposerError(null);
    autoScrollInterruptedRef.current = false;
    const attached = images;
    const requestedLevel = thinkingLevel;
    const allowReasoning = requestedLevel !== 'low';
    const contextHistory = extractAiContextHistory(messages);

    const userMsg: AiChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      text: trimmed,
      images: attached.map((img) => ({
        id: img.id,
        name: img.name,
        dataUrl: img.dataUrl,
      })),
      thinkingLevel: requestedLevel,
      createdAtMs: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setImages([]);

    if (storageMode !== 'cloudflare') {
      const errorMsg: AiChatMessage = {
        id: `assistant_err_${Date.now()}`,
        role: 'assistant',
        text: '',
        error:
          '当前为本地预览模式，未连接 Cloudflare Pages 后端。部署并配置 D1 与 OPENROUTER_API_KEY / GEMINI_API_KEY 后即可使用 AI 模式。',
        createdAtMs: Date.now(),
      };
      setMessages((prev) => [...prev, errorMsg]);
      return;
    }

    setSubmitting(true);
    setLiveReasoning('');
    setLiveThinkingDone(false);
    setLiveThinkingSec(1);
    thinkingStartMsRef.current = null;

    let streamReasoningBuf = '';
    let serverDurationSec: number | undefined;

    try {
      const res = await retryUntilSameErrorLimit(
        async () => {
          streamReasoningBuf = '';
          serverDurationSec = undefined;
          thinkingStartMsRef.current = null;
          setLiveReasoning('');
          setLiveThinkingDone(false);
          setLiveThinkingSec(1);

          return proposeAiEditsStreamApi(
            {
              classId,
              prompt: trimmed,
              images: attached.map((img) => ({
                mimeType: img.mimeType,
                base64Data: img.base64Data,
              })),
              thinkingLevel: requestedLevel,
              history: contextHistory,
            },
            {
              onReasoningDelta: (delta) => {
                if (!allowReasoning) return;
                if (thinkingStartMsRef.current === null) {
                  thinkingStartMsRef.current = Date.now();
                }
                streamReasoningBuf += delta;
                setLiveReasoning(streamReasoningBuf);
              },
              onReasoningReset: () => {
                streamReasoningBuf = '';
                serverDurationSec = undefined;
                thinkingStartMsRef.current = null;
                setLiveReasoning('');
                setLiveThinkingDone(false);
                setLiveThinkingSec(1);
              },
              onThinkingDone: (durationMs) => {
                if (!allowReasoning) return;
                const sec = Math.max(1, Math.round(durationMs / 1000));
                serverDurationSec = sec;
                setLiveThinkingSec(sec);
                setLiveThinkingDone(true);
              },
            },
          );
        },
        {
          sameErrorLimit: 3,
          maxTotalAttempts: 9,
          retryDelayMs: 650,
          shouldRetry: (err) => {
            if (err instanceof ApiError) {
              if (err.status === 401 || err.status === 400 || err.noRetry) return false;
            }
            if (err instanceof Error && err.name === 'AbortError') return false;
            return true;
          },
          onRetry: () => {
            // Silently clear partial stream buffer before retrying
            setLiveReasoning('');
            setLiveThinkingDone(false);
            setLiveThinkingSec(1);
            thinkingStartMsRef.current = null;
          },
        },
      );

      const finalReasoning = allowReasoning ? (res.reasoning ?? streamReasoningBuf).trim() : '';
      const computedSec =
        finalReasoning
          ? res.thinkingDurationSec ??
            serverDurationSec ??
            (thinkingStartMsRef.current !== null
              ? Math.max(1, Math.round((Date.now() - thinkingStartMsRef.current) / 1000))
              : 1)
          : undefined;

      const assistantMsg: AiChatMessage = {
        id: `assistant_${Date.now()}`,
        role: 'assistant',
        text: res.summary,
        actions: res.actions,
        proposalStatus: res.actions.length > 0 ? 'pending' : undefined,
        thinkingLevel: requestedLevel,
        ...(finalReasoning ? { reasoning: finalReasoning, thinkingDurationSec: computedSec } : {}),
        createdAtMs: Date.now(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      const errorMsg: AiChatMessage = {
        id: `assistant_err_${Date.now()}`,
        role: 'assistant',
        text: '',
        error: err instanceof Error ? err.message : '请求失败，请稍后重试',
        createdAtMs: Date.now(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setSubmitting(false);
      setLiveReasoning('');
      setLiveThinkingDone(false);
      thinkingStartMsRef.current = null;
    }
  }

  function handleTextareaKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!prompt.trim()) {
        return;
      }
      void handleSend();
    }
  }

  function handleWithdrawProposal(messageId: string) {
    setApplyError(null);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, proposalStatus: 'withdrawn' } : m,
      ),
    );
    if (reviewMessageId === messageId) {
      setReviewMessageId(null);
    }
  }

  function handleUpdateProposalActions(messageId: string, nextActions: AiAction[]) {
    setApplyError(null);
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, actions: nextActions } : m)),
    );
  }

  async function handleApproveProposal(messageId: string) {
    const target = messages.find((m) => m.id === messageId);
    if (!target || !target.actions || target.actions.length === 0) return;

    setApplyingMessageId(messageId);
    setApplyError(null);
    try {
      const result = await onApplyActions(target.actions);
      if (!result) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, proposalStatus: 'applied', appliedResult: result }
            : m,
        ),
      );
      if (reviewMessageId === messageId) {
        setReviewMessageId(null);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthExpired();
        return;
      }
      setApplyError({
        messageId,
        text: err instanceof Error ? err.message : '写入失败，请重试',
      });
    } finally {
      setApplyingMessageId(null);
    }
  }

  // Diff approval sub-view when user clicks the action summary bar
  if (activeReviewMessage && activeReviewMessage.actions) {
    return (
      <AiDiffApprovalView
        students={students}
        quizzes={quizzes}
        actions={activeReviewMessage.actions}
        status={activeReviewMessage.proposalStatus ?? 'pending'}
        applying={applyingMessageId === activeReviewMessage.id}
        resolvedTheme={resolvedTheme}
        errorMessage={
          applyError?.messageId === activeReviewMessage.id ? applyError.text : null
        }
        onChangeActions={(nextActions) =>
          handleUpdateProposalActions(activeReviewMessage.id, nextActions)
        }
        onBack={() => {
          setApplyError(null);
          setReviewMessageId(null);
        }}
        onWithdraw={() => handleWithdrawProposal(activeReviewMessage.id)}
        onApprove={() => void handleApproveProposal(activeReviewMessage.id)}
      />
    );
  }

  return (
    <div
      className="relative flex flex-col min-w-0 max-w-3xl mx-auto w-full h-[calc(100vh-116px)] sm:h-[calc(100vh-120px)]"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag overlay */}
      {dragActive && (
        <div
          className="absolute inset-0 z-30 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-2 pointer-events-none"
          style={{
            borderColor: 'var(--accent)',
            backgroundColor: 'var(--accent-soft)',
          }}
        >
          <Upload className="w-7 h-7" style={{ color: 'var(--accent-text)' }} />
          <span className="text-sm font-medium" style={{ color: 'var(--accent-text)' }}>
            松开即可添加图片
          </span>
        </div>
      )}

      {/* Compact header bar inside AI Mode */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回总表
          </button>
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <h1 className="text-sm font-semibold text-[var(--text-primary)] whitespace-nowrap">
              AI 模式
            </h1>
            {className && (
              <span className="text-xs text-[var(--text-muted)] truncate">
                · {className}
              </span>
            )}
          </div>
        </div>

        {messages.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={submitting || !hasActiveTopicMessages}
              onClick={handleStartNewTopic}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              开启新话题
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setMessages([]);
                setApplyError(null);
                setComposerError(null);
                setReviewMessageId(null);
              }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              清空对话
            </button>
          </div>
        )}
      </div>

      {/* Scrollable conversation stream */}
      <div
        ref={scrollContainerRef}
        onWheel={handleConversationWheel}
        onScroll={handleConversationScroll}
        data-testid="ai-conversation-scroll"
        className="flex-1 overflow-y-auto table-scrollbar py-5 space-y-6 px-0.5"
      >
        {groupMessagesIntoTurns(messages).map((turn) =>
          turn.isTopicDivider ? (
            <div
              key={turn.id}
              data-testid="ai-topic-divider"
              className="flex items-center gap-3 py-1"
            >
              <div className="flex-1 h-px bg-[var(--border-subtle)]" />
              <span className="text-[11px] font-medium text-[var(--text-faint)] whitespace-nowrap">
                已开启新话题
              </span>
              <div className="flex-1 h-px bg-[var(--border-subtle)]" />
            </div>
          ) : (
            <div key={turn.id} className="space-y-3">
            {turn.user && (
              <div className="flex justify-end">
                <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm px-4 py-2.5 bg-[var(--bg-subtle)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] space-y-2">
                  {turn.user.images && turn.user.images.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {turn.user.images.map((img) =>
                        img.dataUrl ? (
                          <img
                            key={img.id}
                            src={img.dataUrl}
                            alt={img.name}
                            className="w-24 h-24 object-cover rounded-lg border border-[var(--border-default)]"
                          />
                        ) : (
                          <span
                            key={img.id}
                            className="inline-flex items-center px-2 py-1 text-[11px] rounded-md bg-[var(--bg-card)] border border-[var(--border-default)] text-[var(--text-muted)]"
                          >
                            {img.name}
                          </span>
                        ),
                      )}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap break-words leading-relaxed">{turn.user.text}</p>
                </div>
              </div>
            )}

            {turn.assistant && (
              <div className="flex justify-start">
                <div className="w-full max-w-[95%] sm:max-w-[88%] rounded-2xl rounded-tl-sm px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-default)]">
                  {turn.assistant.error ? (
                    <div
                      role="alert"
                      className="text-xs leading-relaxed"
                      style={{ color: 'var(--danger-text)' }}
                    >
                      {turn.assistant.error}
                    </div>
                  ) : (
                    <>
                      {turn.assistant.reasoning && (
                        <ThinkingProcessBlock
                          reasoning={turn.assistant.reasoning}
                          durationSec={turn.assistant.thinkingDurationSec}
                          autoCollapsed={true}
                        />
                      )}
                      <SafeMarkdown content={turn.assistant.text} />
                      {turn.assistant.actions && turn.assistant.actions.length > 0 && (
                        <AiActionCard
                          actionCount={turn.assistant.actions.length}
                          status={turn.assistant.proposalStatus ?? 'pending'}
                          applying={applyingMessageId === turn.assistant.id}
                          onViewDetails={() => {
                            setApplyError(null);
                            setReviewMessageId(turn.assistant!.id);
                          }}
                          onWithdraw={() => handleWithdrawProposal(turn.assistant!.id)}
                          onApprove={() => void handleApproveProposal(turn.assistant!.id)}
                        />
                      )}
                      {applyError?.messageId === turn.assistant.id &&
                        turn.assistant.proposalStatus === 'pending' && (
                          <div
                            role="alert"
                            className="mt-2 text-xs"
                            style={{ color: 'var(--danger-text)' }}
                          >
                            {applyError.text}
                          </div>
                        )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Per-turn delete button & timestamp: shown only after AI output completes or errors */}
            {turn.assistant && (
              <div className="flex items-center justify-start gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => handleDeleteTurn(turn.messageIds)}
                  aria-label="删除本轮对话"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--text-faint)] hover:text-[var(--danger-text)] hover:bg-[var(--danger-bg)] transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <span
                  data-testid="ai-message-time"
                  className="text-[11px] text-[var(--text-faint)] font-mono-num tabular-nums select-none"
                >
                  {formatAiMessageTime(turn.assistant.createdAtMs)}
                </span>
              </div>
            )}
          </div>
          ),
        )}

        {submitting && (
          <div className="flex justify-start">
            {thinkingLevel !== 'low' && liveReasoning ? (
              <div className="w-full max-w-[95%] sm:max-w-[88%] rounded-2xl rounded-tl-sm px-4 py-3 bg-[var(--bg-card)] border border-[var(--border-default)]">
                <ThinkingProcessBlock
                  reasoning={liveReasoning}
                  durationSec={liveThinkingSec}
                  streaming={!liveThinkingDone}
                  autoCollapsed={liveThinkingDone}
                />
                {liveThinkingDone && (
                  <div className="inline-flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    正在编辑数据...
                  </div>
                )}
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl rounded-tl-sm bg-[var(--bg-card)] border border-[var(--border-default)] text-xs text-[var(--text-muted)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                思考中...
              </div>
            )}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="pt-2 shrink-0 space-y-2">
        {composerError && (
          <div
            role="alert"
            className="rounded-lg px-3 py-2 text-xs border"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger-border)',
              color: 'var(--danger-text)',
            }}
          >
            {composerError}
          </div>
        )}

        <div className="bg-[var(--bg-card)] border border-[var(--border-default)] focus-within:border-[var(--accent)] rounded-2xl p-3 transition-colors shadow-sm">
          {/* Compressed image thumbnails */}
          {(images.length > 0 || compressing) && (
            <div className="flex flex-wrap items-center gap-2.5 pb-2.5 mb-2 border-b border-[var(--border-subtle)]">
              {images.map((img) => (
                <div
                  key={img.id}
                  className="relative group rounded-lg overflow-hidden border border-[var(--border-default)] bg-[var(--bg-subtle)]"
                >
                  <img
                    src={img.dataUrl}
                    alt={img.name}
                    className="w-16 h-16 object-cover block"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(img.id)}
                    aria-label={`移除图片 ${img.name}`}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center transition-colors"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <div className="px-1 py-0.5 text-[10px] text-[var(--text-muted)] text-center truncate max-w-16 font-mono-num">
                    {formatBytes(img.compressedSize)}
                  </div>
                </div>
              ))}
              {compressing && (
                <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] px-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  正在压缩图片...
                </div>
              )}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={2}
            value={prompt}
            onChange={(e) => {
              const nextVal = e.target.value;
              setPrompt(nextVal);
              if (composerError && nextVal.trim()) {
                setComposerError(null);
              }
            }}
            onKeyDown={handleTextareaKeyDown}
            onPaste={handlePaste}
            disabled={submitting}
            aria-label="AI 修改指令输入框"
            className="w-full resize-none bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:outline-none leading-relaxed max-h-40"
          />

          <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  void addImageFiles(files);
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  void addImageFiles(files);
                }}
              />

              <button
                type="button"
                disabled={submitting || compressing || images.length >= AI_MAX_IMAGES}
                onClick={() => fileInputRef.current?.click()}
                aria-label="上传图片"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--accent-text)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-fill)] border border-[var(--accent-ring)] disabled:opacity-45 transition-colors"
              >
                <ImagePlus className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={submitting || compressing || images.length >= AI_MAX_IMAGES}
                onClick={() => cameraInputRef.current?.click()}
                aria-label="拍照上传"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--accent-text)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-fill)] border border-[var(--accent-ring)] disabled:opacity-45 transition-colors"
              >
                <Camera className="w-4 h-4" />
              </button>

              <ThinkingSlider
                value={thinkingLevel}
                onChange={setThinkingLevel}
                disabled={submitting}
              />
            </div>

            <button
              type="button"
              disabled={submitting || compressing || !prompt.trim()}
              onClick={() => void handleSend()}
              aria-label="发送指令"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 transition-colors shrink-0"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowUp className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
