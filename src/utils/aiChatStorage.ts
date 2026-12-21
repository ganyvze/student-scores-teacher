import type {
  AiAction,
  AiChatMessage,
  AiConversationHistoryItem,
  AiProposalStatus,
} from '../types/gradebook';
import { getCellColorLabel } from './cellColors';

export const AI_CHAT_STORAGE_KEY = 'jianji_ai_chat_history_v1';

export function getAiChatStorageKey(classId?: string | null): string {
  const trimmed = typeof classId === 'string' ? classId.trim() : '';
  return trimmed ? `${AI_CHAT_STORAGE_KEY}_${trimmed}` : AI_CHAT_STORAGE_KEY;
}

const MAX_CONTEXT_HISTORY_MESSAGES = 20;
const MAX_CONTEXT_ENTRY_CHARS = 2000;

export interface AiConversationTurn {
  id: string;
  isTopicDivider?: boolean;
  user: AiChatMessage | null;
  assistant: AiChatMessage | null;
  messageIds: string[];
}

export function isTopicDividerMessage(msg: AiChatMessage): boolean {
  return msg.kind === 'topic_divider';
}

function isValidChatMessage(raw: unknown): raw is AiChatMessage {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id) return false;
  if (obj.role !== 'user' && obj.role !== 'assistant') return false;
  if (
    obj.kind !== undefined &&
    obj.kind !== 'message' &&
    obj.kind !== 'topic_divider'
  ) {
    return false;
  }
  if (typeof obj.text !== 'string') return false;
  if (typeof obj.createdAtMs !== 'number' || !Number.isFinite(obj.createdAtMs)) return false;
  return true;
}

export function normalizeTopicDividers(messages: AiChatMessage[]): AiChatMessage[] {
  const result: AiChatMessage[] = [];
  for (const msg of messages) {
    if (isTopicDividerMessage(msg)) {
      if (result.length === 0) continue;
      if (isTopicDividerMessage(result[result.length - 1])) {
        result[result.length - 1] = msg;
        continue;
      }
    }
    result.push(msg);
  }
  return result;
}

export function loadAiChatHistory(storageKey = AI_CHAT_STORAGE_KEY): AiChatMessage[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeTopicDividers(parsed.filter(isValidChatMessage));
  } catch {
    return [];
  }
}

export function saveAiChatHistory(
  messages: AiChatMessage[],
  storageKey = AI_CHAT_STORAGE_KEY,
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (messages.length === 0) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    window.localStorage.setItem(storageKey, JSON.stringify(messages));
  } catch {
    // Fallback if compressed image data URLs exceed localStorage quota
    try {
      const stripped = messages.map((msg) =>
        msg.images && msg.images.length > 0
          ? {
              ...msg,
              images: msg.images.map(({ id, name }) => ({ id, name, dataUrl: '' })),
            }
          : msg,
      );
      window.localStorage.setItem(storageKey, JSON.stringify(stripped));
    } catch {
      // Ignore unrecoverable storage failures
    }
  }
}

export function canStartNewTopic(messages: AiChatMessage[]): boolean {
  let lastDividerIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (isTopicDividerMessage(messages[i])) {
      lastDividerIdx = i;
      break;
    }
  }
  for (let i = lastDividerIdx + 1; i < messages.length; i++) {
    if (!isTopicDividerMessage(messages[i])) {
      return true;
    }
  }
  return false;
}

export function appendNewTopicDivider(
  messages: AiChatMessage[],
  nowMs = Date.now(),
): AiChatMessage[] {
  if (!canStartNewTopic(messages)) return messages;
  const divider: AiChatMessage = {
    id: `topic_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    kind: 'topic_divider',
    text: '已开启新话题',
    createdAtMs: nowMs,
  };
  return [...messages, divider];
}

export function groupMessagesIntoTurns(messages: AiChatMessage[]): AiConversationTurn[] {
  const turns: AiConversationTurn[] = [];
  let i = 0;

  while (i < messages.length) {
    const current = messages[i];
    if (isTopicDividerMessage(current)) {
      turns.push({
        id: current.id,
        isTopicDivider: true,
        user: null,
        assistant: null,
        messageIds: [current.id],
      });
      i += 1;
      continue;
    }

    if (current.role === 'user') {
      const next = messages[i + 1];
      if (next && next.role === 'assistant' && !isTopicDividerMessage(next)) {
        turns.push({
          id: current.id,
          user: current,
          assistant: next,
          messageIds: [current.id, next.id],
        });
        i += 2;
      } else {
        turns.push({
          id: current.id,
          user: current,
          assistant: null,
          messageIds: [current.id],
        });
        i += 1;
      }
    } else {
      turns.push({
        id: current.id,
        user: null,
        assistant: current,
        messageIds: [current.id],
      });
      i += 1;
    }
  }

  return turns;
}

export function deleteTurnFromMessages(
  messages: AiChatMessage[],
  turnMessageIds: string[],
): AiChatMessage[] {
  if (turnMessageIds.length === 0) return messages;
  const removeSet = new Set(turnMessageIds);
  return normalizeTopicDividers(messages.filter((msg) => !removeSet.has(msg.id)));
}

function formatProposalStatusLabel(status?: AiProposalStatus): string {
  if (status === 'applied') return '已确认应用';
  if (status === 'withdrawn') return '已撤回';
  return '待老师确认';
}

function formatActionBrief(action: AiAction): string {
  switch (action.type) {
    case 'add_student':
      return `新增学生 ${action.name}`;
    case 'rename_student':
      return `学生改名 ${action.oldName}->${action.newName}`;
    case 'delete_student':
      return `删除学生 ${action.studentName}`;
    case 'create_quiz':
      return `新建测验 ${action.title}`;
    case 'update_quiz':
      return `更新测验 ${action.title}`;
    case 'delete_quiz':
      return `删除测验 ${action.quizTitle}`;
    case 'upsert_score':
      return `调整成绩 ${action.studentName}/${action.quizTitle}: ${action.newScore ?? '缺考'}`;
    case 'delete_score':
      return `清除成绩 ${action.studentName}/${action.quizTitle}`;
    case 'set_cell_color':
      return `标记颜色 ${action.studentName}/${action.quizTitle}: ${action.newColor ? getCellColorLabel(action.newColor) : '清除颜色'}`;
  }
}

export function extractAiContextHistory(
  messages: AiChatMessage[],
  maxMessages = MAX_CONTEXT_HISTORY_MESSAGES,
): AiConversationHistoryItem[] {
  let startIndex = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (isTopicDividerMessage(messages[i])) {
      startIndex = i + 1;
      break;
    }
  }

  const activeMessages = messages.slice(startIndex);
  const turns = groupMessagesIntoTurns(activeMessages);
  const history: AiConversationHistoryItem[] = [];

  for (const turn of turns) {
    if (turn.isTopicDivider) continue;
    if (turn.assistant?.error) continue;

    let userContent = '';
    if (turn.user) {
      const imagePrefix =
        turn.user.images && turn.user.images.length > 0
          ? `[附带 ${turn.user.images.length} 张图片]\n`
          : '';
      userContent = `${imagePrefix}${turn.user.text.trim()}`.trim().slice(0, MAX_CONTEXT_ENTRY_CHARS);
    }

    let assistantContent = '';
    if (turn.assistant && !turn.assistant.error) {
      const baseText = turn.assistant.text.trim();
      const actions = turn.assistant.actions ?? [];
      if (actions.length > 0) {
        const statusLabel = formatProposalStatusLabel(turn.assistant.proposalStatus);
        const briefs = actions.slice(0, 6).map(formatActionBrief).join('；');
        const moreNote = actions.length > 6 ? ` 等共 ${actions.length} 项` : '';
        assistantContent = `${baseText}\n[提案状态：${statusLabel}（${briefs}${moreNote}）]`
          .trim()
          .slice(0, MAX_CONTEXT_ENTRY_CHARS);
      } else {
        assistantContent = baseText.slice(0, MAX_CONTEXT_ENTRY_CHARS);
      }
    }

    if (userContent && assistantContent) {
      history.push({ role: 'user', content: userContent });
      history.push({ role: 'assistant', content: assistantContent });
    } else if (userContent) {
      history.push({ role: 'user', content: userContent });
    } else if (assistantContent) {
      history.push({ role: 'assistant', content: assistantContent });
    }
  }

  const bounded = history.slice(-Math.max(1, maxMessages));
  while (bounded.length > 0 && bounded[0].role !== 'user') {
    bounded.shift();
  }
  return bounded;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function formatAiMessageTime(createdAtMs: number, nowMs = Date.now()): string {
  if (!Number.isFinite(createdAtMs)) return '';
  const date = new Date(createdAtMs);
  const now = new Date(nowMs);
  const timePart = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

  const sameYear = date.getFullYear() === now.getFullYear();
  const sameDay =
    sameYear &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return timePart;
  }
  if (sameYear) {
    return `${date.getMonth() + 1}/${date.getDate()} ${timePart}`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${timePart}`;
}
