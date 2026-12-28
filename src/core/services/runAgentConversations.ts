import { isQuestionTime } from '../chatTime';
import {
  CHAT_STREAM_ACCEPT,
  CHAT_TIMEOUT_MS,
  ChatError,
  chatStatusError,
  isChatStream,
  isPrivateChatToken,
  readChatRequestId,
  readChatRequestIdHeader,
  readChatStream,
  type ChatDeltaListener,
  type ChatRequest,
} from './runAgentChat';
import { readRunningEvidence, type RunningEvidence } from './runAgentEvidence';

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: number;
}

export interface ChatTurn {
  id: string;
  askedAt?: number;
  question: string;
  answer: string;
  requestId?: string;
  evidence?: RunningEvidence;
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

const path = '/api/v1/conversations';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const encoder = new TextEncoder();

function excerpt(content: string) {
  let bytes = 0;
  let result = '';
  // 服务端按 UTF-8 字节限长。逐码点截取可避免切断代理对，也不会把字符数当字节数。
  for (const point of content) {
    bytes += encoder.encode(point).length;
    if (bytes > 750) break;
    result += point;
  }
  return result;
}

export function recentHistory(turns: ChatTurn[]): HistoryMessage[] {
  // 访客上下文按完整问答对提供，缺失任一侧就跳过整轮，以保持角色交替。
  return turns.slice(-4).flatMap(({ question, answer }) => {
    const content = [excerpt(question), excerpt(answer)];
    if (content.some((part) => !part.trim())) return [];
    return [
      { role: 'user', content: content[0] },
      { role: 'assistant', content: content[1] },
    ] satisfies HistoryMessage[];
  });
}

export function conversationTitle(question: string) {
  return [...question.trim().replace(/\s+/g, ' ')].slice(0, 48).join('');
}

function readSummary(value: unknown): ConversationSummary {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !uuid.test(value.id) ||
    !('title' in value) ||
    typeof value.title !== 'string' ||
    !('updatedAt' in value) ||
    typeof value.updatedAt !== 'number' ||
    !Number.isFinite(value.updatedAt)
  )
    throw new ChatError('invalid');
  return { id: value.id, title: value.title, updatedAt: value.updatedAt };
}

function readTurn(value: unknown): ChatTurn {
  const requestId = readChatRequestId(value);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !uuid.test(value.id) ||
    !('question' in value) ||
    typeof value.question !== 'string' ||
    !('answer' in value) ||
    typeof value.answer !== 'string'
  )
    throw new ChatError('invalid', requestId);
  return {
    id: value.id,
    askedAt:
      'askedAt' in value && isQuestionTime(value.askedAt)
        ? value.askedAt
        : undefined,
    question: value.question,
    answer: value.answer,
    requestId,
    evidence:
      'evidence' in value ? readRunningEvidence(value.evidence) : undefined,
  };
}

function readList<T>(value: unknown, read: (_item: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new ChatError('invalid');
  return value.map(read);
}

async function ownerRequest(
  token: string,
  path: string,
  signal: AbortSignal,
  init: { method?: 'POST' | 'DELETE'; body?: string } = {},
  onDelta?: ChatDeltaListener
): Promise<unknown> {
  if (!isPrivateChatToken(token)) throw new ChatError('unauthorized');
  const timeout = AbortSignal.timeout(CHAT_TIMEOUT_MS);
  const headers = new Headers();
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (onDelta) headers.set('Accept', CHAT_STREAM_ACCEPT);
  const requestSignal = AbortSignal.any([timeout, signal]);
  let requestId: string | undefined;
  try {
    const response = await fetch(path, {
      ...init,
      headers,
      signal: requestSignal,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
    });
    requestId = readChatRequestIdHeader(response);
    if (!response.ok) {
      if (!requestId) {
        const error: unknown = await response.json().catch(() => null);
        requestId = readChatRequestId(error);
      }
      throw chatStatusError(response.status, requestId, true);
    }
    if (response.status === 204) return;
    if (onDelta && isChatStream(response))
      return await readChatStream(response, requestSignal, onDelta, true);
    try {
      return await response.json();
    } catch {
      throw new ChatError('invalid', requestId);
    }
  } catch (error: unknown) {
    if (signal.aborted) throw new ChatError('cancelled');
    if (timeout.aborted) throw new ChatError('timeout', requestId);
    if (error instanceof ChatError) throw error;
    throw new ChatError('network', requestId);
  }
}

export const ownerConversations = {
  async list(token: string, signal: AbortSignal) {
    return readList(await ownerRequest(token, path, signal), readSummary);
  },
  async read(token: string, id: string, signal: AbortSignal) {
    return readList(
      await ownerRequest(token, `${path}/${id}`, signal),
      readTurn
    );
  },
  async remove(token: string, id: string, signal: AbortSignal) {
    await ownerRequest(token, `${path}/${id}`, signal, { method: 'DELETE' });
  },
  async send(
    token: string,
    id: string,
    request: Pick<ChatRequest, 'message' | 'context'> & {
      clientTurnId: string;
      askedAt?: number;
      create: boolean;
    },
    signal: AbortSignal,
    onDelta?: ChatDeltaListener
  ) {
    const turn = readTurn(
      await ownerRequest(
        token,
        `${path}/${id}/turns`,
        signal,
        { method: 'POST', body: JSON.stringify(request) },
        onDelta
      )
    );
    if (turn.id !== request.clientTurnId || turn.question !== request.message)
      throw new ChatError('invalid', turn.requestId);
    return turn;
  },
};
