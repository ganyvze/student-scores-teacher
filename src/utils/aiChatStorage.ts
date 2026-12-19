import type { AiChatMessage } from '../types/gradebook';

export const AI_CHAT_STORAGE_KEY = 'jianji_ai_chat_history_v1';

export interface AiConversationTurn {
  id: string;
  user: AiChatMessage | null;
  assistant: AiChatMessage | null;
  messageIds: string[];
}

function isValidChatMessage(raw: unknown): raw is AiChatMessage {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id) return false;
  if (obj.role !== 'user' && obj.role !== 'assistant') return false;
  if (typeof obj.text !== 'string') return false;
  if (typeof obj.createdAtMs !== 'number' || !Number.isFinite(obj.createdAtMs)) return false;
  return true;
}

export function loadAiChatHistory(storageKey = AI_CHAT_STORAGE_KEY): AiChatMessage[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidChatMessage);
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

export function groupMessagesIntoTurns(messages: AiChatMessage[]): AiConversationTurn[] {
  const turns: AiConversationTurn[] = [];
  let i = 0;

  while (i < messages.length) {
    const current = messages[i];
    if (current.role === 'user') {
      const next = messages[i + 1];
      if (next && next.role === 'assistant') {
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
  return messages.filter((msg) => !removeSet.has(msg.id));
}
