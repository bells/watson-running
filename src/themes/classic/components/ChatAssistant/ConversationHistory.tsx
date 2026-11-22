import { useEffect, useState } from 'react';
import { ChatError } from '@core/services/runAgentChat';
import {
  ownerConversations,
  type ConversationSummary,
} from '@core/services/runAgentConversations';
import { guestConversations } from '@core/services/runAgentGuestHistory';
import styles from './style.module.css';

export default function ConversationHistory({
  token,
  revision,
  selectedId,
  loading,
  sending,
  onOpen,
  onRemove,
}: {
  token?: string;
  revision: number;
  selectedId?: string;
  loading: boolean;
  sending: boolean;
  onOpen: (_id: string) => void;
  onRemove: (_id?: string) => void;
}) {
  const [sessions, setSessions] = useState<ConversationSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const read = token
      ? ownerConversations.list(token, controller.signal)
      : guestConversations.list();
    void read.then(
      (list) => {
        if (controller.signal.aborted) return;
        setSessions(list);
        setError(null);
      },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setSessions(null);
        setError(
          failure instanceof ChatError ? failure.message : '无法读取历史对话。'
        );
      }
    );
    return () => controller.abort();
  }, [refresh, revision, token]);

  function remove(id?: string) {
    if (
      window.confirm(id ? '删除这条历史对话？' : '清空本机保存的全部访客对话？')
    )
      onRemove(id);
  }

  return (
    <div className={styles.historyList}>
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            重试读取
          </button>
        </p>
      )}
      {!error && !sessions && <p role="status">正在读取历史…</p>}
      {sessions?.length === 0 && <p>暂无历史对话</p>}
      {!!sessions?.length && (
        <ul>
          {sessions.map(({ id, title }) => (
            <li key={id}>
              <button
                type="button"
                className={styles.historyTitle}
                aria-current={selectedId === id ? 'true' : undefined}
                disabled={loading}
                onClick={() => onOpen(id)}
              >
                {title}
              </button>
              <button
                type="button"
                aria-label={`删除对话：${title}`}
                disabled={loading || sending}
                onClick={() => remove(id)}
              >
                删除
              </button>
            </li>
          ))}
        </ul>
      )}
      {!token && !!sessions?.length && (
        <button
          type="button"
          disabled={loading || sending}
          onClick={() => remove()}
        >
          清空本机历史
        </button>
      )}
    </div>
  );
}
