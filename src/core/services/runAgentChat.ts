import type { HistoryMessage } from './runAgentConversations';
import {
  readRunningEvidence,
  type RunningAdviceContext,
  type RunningEvidence,
} from './runAgentEvidence';

export interface ChatRequest {
  message: string;
  context?: Pick<RunningAdviceContext, 'city' | 'runningAt'>;
  history?: HistoryMessage[];
}

export interface ChatResponse {
  content: string;
  requestId?: string;
  evidence?: RunningEvidence;
}

export const CHAT_TIMEOUT_MS = 60_000;
export const CHAT_MAX_LENGTH = 4_000;
export const isPrivateChatToken = (value: string) =>
  /^[a-f0-9]{48}$/.test(value);
export const isRunAgentRequestId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);

export function readChatRequestId(body: unknown) {
  if (body && typeof body === 'object' && 'requestId' in body) {
    if (isRunAgentRequestId(body.requestId)) return body.requestId;
  }
}

export function readChatRequestIdHeader(response: Response) {
  const value = response.headers.get('X-Request-Id');
  return isRunAgentRequestId(value) ? value : undefined;
}

type ChatErrorKind =
  | 'input'
  | 'http'
  | 'network'
  | 'timeout'
  | 'invalid'
  | 'cancelled'
  | 'unauthorized'
  | 'rateLimited'
  | 'conversationMissing';

const errorMessages: Record<ChatErrorKind, string> = {
  input: '请输入 1–4000 字的问题。',
  http: '服务暂时不可用，请稍后重试。',
  network: '连接失败，请稍后重试。',
  timeout: '等待超时，请稍后重试。',
  invalid: '回答格式异常，请重试。',
  cancelled: '已取消等待。',
  unauthorized: '访问令牌不正确，请检查后重试。',
  rateLimited: '请求过于频繁，请等几秒再试。',
  conversationMissing: '这条对话已不可用，请打开其他历史或开始新对话。',
};

export class ChatError extends Error {
  readonly kind: ChatErrorKind;
  readonly requestId?: string;

  constructor(kind: ChatErrorKind, requestId?: string) {
    super(errorMessages[kind]);
    this.name = 'ChatError';
    this.kind = kind;
    this.requestId = requestId;
  }
}

export async function requestChat(
  request: ChatRequest,
  signal: AbortSignal,
  timeoutMs = CHAT_TIMEOUT_MS,
  accessToken?: string,
  publicApi = false
): Promise<ChatResponse> {
  const message = request.message.trim();
  const versioned = publicApi || accessToken !== undefined;
  if (
    !message ||
    (versioned ? [...message].length : message.length) > CHAT_MAX_LENGTH
  )
    throw new ChatError('input');
  if (accessToken !== undefined && !isPrivateChatToken(accessToken))
    throw new ChatError('unauthorized');

  const controller = new AbortController();
  let timedOut = false;
  let requestId: string | undefined;
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (accessToken !== undefined)
      headers.Authorization = `Bearer ${accessToken}`;
    const context = versioned ? request.context : undefined;
    const history =
      publicApi && accessToken === undefined ? request.history : undefined;
    const response = await fetch(versioned ? '/api/v1/chat' : '/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message,
        ...(context && { context }),
        ...(history?.length && { history }),
      } satisfies ChatRequest),
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
    });
    if (versioned) requestId = readChatRequestIdHeader(response);
    if (!response.ok) {
      if (versioned && !requestId) {
        const error: unknown = await response.json().catch(() => null);
        requestId = readChatRequestId(error);
      }
      if (versioned && response.status === 401)
        throw new ChatError('unauthorized', requestId);
      if (versioned && response.status === 429)
        throw new ChatError('rateLimited', requestId);
      throw new ChatError('http', requestId);
    }
    const data: unknown = await response.json().catch(() => null);
    const bodyRequestId = versioned ? readChatRequestId(data) : undefined;
    if (
      typeof data !== 'object' ||
      data === null ||
      !('content' in data) ||
      typeof data.content !== 'string' ||
      !data.content.trim()
    ) {
      throw new ChatError('invalid', bodyRequestId ?? requestId);
    }
    if (!versioned) return { content: data.content };
    if (!bodyRequestId) throw new ChatError('invalid', requestId);
    const evidence =
      'evidence' in data ? readRunningEvidence(data.evidence) : undefined;
    return {
      content: data.content,
      requestId: bodyRequestId,
      ...(evidence && { evidence }),
    };
  } catch (error: unknown) {
    if (signal.aborted) throw new ChatError('cancelled');
    if (timedOut) throw new ChatError('timeout', requestId);
    if (error instanceof ChatError) throw error;
    throw new ChatError('network', requestId);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
