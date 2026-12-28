import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHAT_MAX_LENGTH,
  ChatError,
  requestChat,
} from '../services/runAgentChat';
import {
  ownerConversations,
  recentHistory,
  type ChatTurn,
} from '../services/runAgentConversations';
import { guestConversations } from '../services/runAgentGuestHistory';
import type { RunningAdviceContext } from '../services/runAgentEvidence';

type DraftTurn = Pick<ChatTurn, 'id' | 'question' | 'askedAt'>;
interface Session {
  id?: string;
  turns: ChatTurn[];
  savedTurns: number;
}

interface ChatFailure {
  message: string;
  question?: string;
  askedAt?: number;
  requestId?: string;
}

export function useRunAgentChat(
  accessToken?: string,
  publicApi = false,
  historyEnabled = false
) {
  const [previousToken, setPreviousToken] = useState(accessToken);
  const [session, setSession] = useState<Session>({ turns: [], savedTurns: 0 });
  const [unsent, setUnsent] = useState<DraftTurn | null>(null);
  const [draft, setDraft] = useState('');
  const [partialAnswer, setPartialAnswer] = useState('');
  const [operation, setOperation] = useState<
    'send' | 'history' | 'save' | null
  >(null);
  const [temporaryMode, setTemporaryMode] = useState(false);
  const [saveFailure, setSaveFailure] = useState<'storage' | 'conflict' | null>(
    null
  );
  const [error, setError] = useState<ChatFailure | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const activeRef = useRef<AbortController | null>(null);
  const retryRef = useRef<{
    id: string;
    key: string;
    turnId: string;
    askedAt: number;
  } | null>(null);

  if (previousToken !== accessToken) {
    setPreviousToken(accessToken);
    setSession({ turns: [], savedTurns: 0 });
    setTemporaryMode(false);
    setSaveFailure(null);
    setUnsent(null);
    setPartialAnswer('');
    setDraft('');
    setOperation(null);
    setError(null);
    setHistoryError(null);
  }

  useEffect(
    () => () => {
      const controller = activeRef.current;
      activeRef.current = null;
      retryRef.current = null;
      controller?.abort();
    },
    [accessToken]
  );

  // 这里选择历史存储方式。关闭历史时，带令牌的单轮请求仍可由服务端识别为站主。
  const ownerToken = historyEnabled && accessToken ? accessToken : undefined;
  const guest = historyEnabled && publicApi && accessToken === undefined;

  function abortOperation() {
    const controller = activeRef.current;
    activeRef.current = null;
    controller?.abort();
    setPartialAnswer('');
    setOperation(null);
  }

  function cancel() {
    // Closing the panel must not interrupt persistence of an already shown answer.
    if (operation !== 'save') abortOperation();
  }

  function setTemporary(value: boolean) {
    if (!guest || session.turns.length || activeRef.current) return;
    setTemporaryMode(value);
  }

  function clear() {
    abortOperation();
    retryRef.current = null;
    setSession({ turns: [], savedTurns: 0 });
    setTemporaryMode(false);
    setSaveFailure(null);
    setUnsent(null);
    setPartialAnswer('');
    setDraft('');
    setError(null);
    setHistoryError(null);
    setHistoryRevision((value) => value + 1);
  }

  function start(kind: 'send' | 'history' | 'save') {
    const controller = new AbortController();
    activeRef.current = controller;
    setOperation(kind);
    if (kind !== 'send' || !saveFailure) setHistoryError(null);
    return controller;
  }

  function finish(controller: AbortController) {
    if (activeRef.current !== controller) return;
    activeRef.current = null;
    setPartialAnswer('');
    setOperation(null);
  }

  async function openHistory(id: string) {
    cancel();
    const controller = start('history');
    try {
      const turns = ownerToken
        ? await ownerConversations.read(ownerToken, id, controller.signal)
        : await guestConversations.read(id);
      if (activeRef.current !== controller) return;
      if (!turns) throw new ChatError('conversationMissing');
      retryRef.current = null;
      setSession({ id, turns, savedTurns: turns.length });
      setTemporaryMode(false);
      setSaveFailure(null);
      setUnsent(null);
      setDraft('');
      setError(null);
    } catch (failure: unknown) {
      if (activeRef.current !== controller) return;
      setHistoryError(
        failure instanceof ChatError ? failure.message : '无法读取历史对话。'
      );
    } finally {
      finish(controller);
    }
  }

  async function persistGuest(next: Session, controller: AbortController) {
    try {
      let id = next.id;
      if (id) {
        const appended = await guestConversations.append(
          id,
          next.turns.slice(next.savedTurns),
          next.turns[next.savedTurns - 1]?.id
        );
        if (activeRef.current !== controller) return;
        if (!appended) {
          setSession({ ...next, id: undefined, savedTurns: 0 });
          setSaveFailure('conflict');
          setHistoryError('原记录已清除或更新，本次回答暂留在当前对话。');
          return;
        }
      } else {
        id = await guestConversations.save(next.turns);
        if (activeRef.current !== controller) return;
      }
      setSession({ ...next, id, savedTurns: next.turns.length });
      setSaveFailure(null);
      setHistoryRevision((value) => value + 1);
    } catch {
      if (activeRef.current !== controller) return;
      setSaveFailure('storage');
      setHistoryError('无法保存在此浏览器，当前对话仍可继续。');
    }
  }

  async function saveGuest() {
    if (
      !guest ||
      temporaryMode ||
      !session.turns.length ||
      session.savedTurns === session.turns.length ||
      activeRef.current
    )
      return;
    const controller = start('save');
    try {
      await persistGuest(session, controller);
    } finally {
      finish(controller);
    }
  }

  async function removeHistory(id?: string) {
    if (activeRef.current || (ownerToken && !id)) return;
    const controller = start('history');
    try {
      if (ownerToken && id)
        await ownerConversations.remove(ownerToken, id, controller.signal);
      else if (id) await guestConversations.remove(id);
      else await guestConversations.clear();
      if (activeRef.current !== controller) return;
      if (session.id && (!id || session.id === id)) clear();
      else setHistoryRevision((value) => value + 1);
    } catch (failure: unknown) {
      if (activeRef.current === controller)
        setHistoryError(
          failure instanceof ChatError
            ? failure.message
            : '删除对话失败，请重试。'
        );
    } finally {
      finish(controller);
    }
  }

  async function send(context?: RunningAdviceContext, question = draft) {
    const message = question.trim();
    if (activeRef.current || !message) return;
    if (
      (publicApi || accessToken !== undefined
        ? [...message].length
        : message.length) > CHAT_MAX_LENGTH
    ) {
      setError({ message: new ChatError('input').message });
      return;
    }

    const create = session.id === undefined;
    const key = JSON.stringify({ message, context, sessionId: session.id });
    // 首次请求可能已经落库，只是终态没有送达。同一轮重试要保留轮次 ID 和首次提问时间。
    const retry = retryRef.current?.key === key ? retryRef.current : null;
    const id = session.id ?? retry?.id ?? crypto.randomUUID();
    const turnId = retry?.turnId ?? crypto.randomUUID();
    const askedAt = retry?.askedAt ?? Date.now();
    retryRef.current = { id, key, turnId, askedAt };
    const controller = start('send');
    setUnsent({ id: turnId, askedAt, question: message });
    setPartialAnswer('');
    setError(null);
    const onDelta = (text: string) => {
      if (activeRef.current === controller)
        setPartialAnswer((current) => current + text);
    };
    try {
      let turn: ChatTurn;
      if (ownerToken) {
        turn = await ownerConversations.send(
          ownerToken,
          id,
          { message, context, clientTurnId: turnId, askedAt, create },
          controller.signal,
          onDelta
        );
      } else {
        const response = await requestChat(
          {
            message,
            context,
            history: guest ? recentHistory(session.turns) : undefined,
          },
          controller.signal,
          undefined,
          accessToken,
          publicApi,
          onDelta
        );
        turn = {
          id: turnId,
          askedAt,
          question: message,
          answer: response.content,
          requestId: response.requestId,
          evidence: response.evidence,
        };
      }
      if (activeRef.current !== controller) return;

      // 收到完整轮次才替换草稿。断流时的局部文本不能成为下一轮的历史依据。
      const next: Session = {
        id: ownerToken ? id : session.id,
        turns: [...session.turns, turn],
        savedTurns: session.savedTurns,
      };
      retryRef.current = null;
      setSession(next);
      setUnsent(null);
      setPartialAnswer('');
      setDraft('');
      if (guest && !temporaryMode && !saveFailure) {
        setOperation('save');
        await persistGuest(next, controller);
      } else if (ownerToken) {
        setHistoryRevision((value) => value + 1);
      }
    } catch (failure: unknown) {
      if (activeRef.current !== controller) return;
      if (failure instanceof ChatError && failure.kind === 'cancelled') return;
      setError({
        askedAt,
        question: message,
        message:
          failure instanceof ChatError ? failure.message : '发送失败，请重试。',
        requestId: failure instanceof ChatError ? failure.requestId : undefined,
      });
    } finally {
      finish(controller);
    }
  }

  const messages = useMemo(() => {
    const messages = session.turns.flatMap((turn) => [
      {
        id: turn.id + '-user',
        role: 'user' as const,
        content: turn.question,
        askedAt: turn.askedAt,
        evidence: undefined,
        requestId: undefined,
      },
      {
        id: turn.id + '-answer',
        role: 'assistant' as const,
        content: turn.answer,
        turnId: turn.id,
        evidence: turn.evidence,
        requestId: turn.requestId,
      },
    ]);
    if (unsent)
      messages.push({
        id: unsent.id + '-user',
        role: 'user',
        content: unsent.question,
        askedAt: unsent.askedAt,
        evidence: undefined,
        requestId: undefined,
      });

    return messages;
  }, [session.turns, unsent]);

  return {
    messages,
    turns: session.turns,
    draft,
    setDraft,
    error,
    send,
    cancel,
    clear,
    pending: operation === 'send',
    partialAnswer,
    historyBusy: operation === 'history' || operation === 'save',
    saving: operation === 'save',
    temporary: temporaryMode,
    setTemporary,
    saveAsNew: saveFailure === 'conflict',
    guestSaved:
      Boolean(session.id) &&
      session.turns.length > 0 &&
      session.savedTurns === session.turns.length,
    sessionId: session.id,
    historyRevision,
    historyError,
    openHistory,
    removeHistory,
    saveGuest,
    guest,
    owner: Boolean(ownerToken),
    hasCompletedTurn: session.turns.length > 0,
  };
}
