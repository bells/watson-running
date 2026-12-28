import {
  conversationTitle,
  type ChatTurn,
  type ConversationSummary,
} from './runAgentConversations';

interface SavedConversation extends ConversationSummary {
  turns: ChatTurn[];
}

const STORE = 'conversations';
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const LIMIT = 30;

async function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('watson-running-guest-chat', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withHistory<T>(
  update: (_store: IDBObjectStore, _active: SavedConversation[]) => T
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      const store = transaction.objectStore(STORE);
      let result: T;
      let failure: unknown;
      // 写请求成功后事务仍可能回滚，等事务完成再通知界面保存成功。
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error);
      const request: IDBRequest<SavedConversation[]> = store.getAll();
      request.onsuccess = () => {
        try {
          // Queue writes here so the transaction remains active in Safari.
          const cutoff = Date.now() - RETENTION_MS;
          const sorted = request.result.sort(
            (a, b) => b.updatedAt - a.updatedAt
          );
          const active = sorted
            .filter((entry) => entry.updatedAt >= cutoff)
            .slice(0, LIMIT);
          const ids = new Set(active.map(({ id }) => id));
          for (const entry of sorted)
            if (!ids.has(entry.id)) store.delete(entry.id);
          result = update(store, active);
        } catch (error: unknown) {
          failure = error;
          transaction.abort();
        }
      };
    });
  } finally {
    database.close();
  }
}

export const guestConversations = {
  list: () =>
    withHistory((_store, active) =>
      active.map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))
    ),
  read: (id: string) =>
    withHistory(
      (_store, active) => active.find((entry) => entry.id === id)?.turns ?? null
    ),
  save: (turns: ChatTurn[]) =>
    withHistory((store, active) => {
      const id = crypto.randomUUID();
      const title = conversationTitle(turns[0].question);
      store.add({
        id,
        title,
        updatedAt: Date.now(),
        turns,
      } satisfies SavedConversation);
      for (const entry of active.slice(LIMIT - 1)) store.delete(entry.id);
      return id;
    }),
  append: (id: string, turns: ChatTurn[], previousTurnId: string | undefined) =>
    withHistory((store, active) => {
      const existing = active.find((entry) => entry.id === id);
      if (!existing || existing.turns.at(-1)?.id !== previousTurnId)
        return false;
      store.put({
        ...existing,
        updatedAt: Date.now(),
        turns: [...existing.turns, ...turns],
      });
      return true;
    }),
  remove: (id: string) =>
    withHistory((store) => {
      store.delete(id);
    }),
  clear: () =>
    withHistory((store) => {
      store.clear();
    }),
};
