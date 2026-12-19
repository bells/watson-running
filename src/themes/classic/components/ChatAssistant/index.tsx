import {
  lazy,
  Suspense,
  useEffect,
  useImperativeHandle,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { AssistantHandle } from '@/components/RunAgentAssistant';
import { useRunAgentChat } from '@core/hooks/useRunAgentChat';
import {
  CHAT_MAX_LENGTH,
  isPrivateChatToken,
} from '@core/services/runAgentChat';
import styles from './style.module.css';
import { StatusPanel } from '@core/components/StatusPanel';
import { useRunAgentAccess } from '@core/runAgentAccess';
import { runningAdviceContext } from '@core/services/runAgentEvidence';
import {
  type RunningLocation,
  RunningEvidenceDetails,
  RunningLocationFields,
} from '../RunningAdvice';
import { useSuggestedCity } from '../RunningAdvice/useSuggestedCity';
import { useDeviceCity } from '../RunningAdvice/useDeviceCity';
import AnswerActions from './AnswerActions';
import { questionTime } from '@core/chatTime';
import { useChatClock } from './useChatClock';
import ConversationHistory from './ConversationHistory';
import ConversationShare, { ChatRequestId } from './ConversationShare';
import { useConversationScroll } from './useConversationScroll';

type AssistantTool = 'history' | 'owner' | 'weather' | 'share' | 'help';

const examples = ['一周跑几次比较合适？', '跑前热身应该怎么做？'];
const knowledgeExample = '丹尼尔斯的 T 配速训练有什么用？';
const ChatAnswer = lazy(() => import('./ChatAnswer'));
const TrainingStatsPanel = lazy(() => import('../TrainingStatsPanel'));

export default function ChatAssistant({
  ref,
  privateChat = false,
  privateTraining = false,
  publicApi = false,
}: {
  ref?: Ref<AssistantHandle>;
  privateChat?: boolean;
  privateTraining?: boolean;
  publicApi?: boolean;
}) {
  const { accessToken, tokenRevision, setAccessToken } = useRunAgentAccess();
  const [mode, setMode] = useState<'chat' | 'training'>('chat');
  const [editedLocation, setEditedLocation] = useState<{
    city?: string;
    manualCity?: boolean;
    runningAt: string;
  }>({ runningAt: '' });
  const trainingEnabled = publicApi || (privateChat && privateTraining);
  const showTraining = trainingEnabled && mode === 'training';
  const versionedToken = publicApi
    ? accessToken || undefined
    : privateChat
      ? accessToken
      : undefined;
  const historyEnabled =
    (publicApi || privateChat) &&
    import.meta.env.VITE_RUN_AGENT_CHAT_HISTORY === 'true';
  const chat = useRunAgentChat(versionedToken, publicApi, historyEnabled);
  const accessTokenRef = useRef<HTMLInputElement>(null);
  const trainingModeRef = useRef<HTMLButtonElement>(null);
  const canSend = publicApi
    ? !accessToken || isPrivateChatToken(accessToken)
    : !privateChat || isPrivateChatToken(accessToken);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);
  const [open, setOpen] = useState(false);
  const now = useChatClock(open && !showTraining);
  const [sharedId, setSharedId] = useState<string>();
  const [maximized, setMaximized] = useState(false);
  const [tool, setTool] = useState<AssistantTool | null>(null);
  const {
    listRef,
    transcriptRef,
    hasMessagesBelow,
    onScroll,
    followLatest,
    preserveReadingPosition,
  } = useConversationScroll(
    open && !showTraining,
    chat.messages,
    chat.pending,
    maximized
  );
  const hasHistory = !showTraining && (chat.guest || (chat.owner && canSend));
  const canShare =
    !showTraining && (chat.hasCompletedTurn || Boolean(chat.error?.question));
  const hasOwnerAccess = publicApi || privateChat;
  const suggestedCity = useSuggestedCity(publicApi && open);
  const deviceCity = useDeviceCity((city) =>
    setEditedLocation((current) => ({ ...current, city, manualCity: false }))
  );
  const location: RunningLocation = {
    city: editedLocation.city ?? suggestedCity ?? '',
    runningAt: editedLocation.runningAt,
  };
  const exampleCity = location.city.trim() || '上海';
  const weatherExample = `我在${exampleCity}，现在出门跑步，需要根据天气调整什么？`;

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open && tool === 'owner') accessTokenRef.current?.focus();
  }, [open, tool]);

  function openAssistant() {
    if (dialogRef.current?.open) return;
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.showModal();
    setOpen(true);
    if (!canSend && hasOwnerAccess) setTool('owner');
    if (publicApi && !editedLocation.manualCity) deviceCity.locateIfGranted();
  }

  useImperativeHandle(ref, () => ({
    open(question) {
      setMode('chat');
      if (question && !chat.draft.trim()) chat.setDraft(question);
      openAssistant();
    },
  }));

  useLayoutEffect(() => {
    if (!open || !canSend) return;
    (showTraining ? trainingModeRef.current : inputRef.current)?.focus();
  }, [open, canSend, showTraining]);

  function toggleTool(next: AssistantTool) {
    setTool((current) => (current === next ? null : next));
  }

  function dismissTool(current: AssistantTool) {
    setTool(null);
    dialogRef.current
      ?.querySelector<HTMLButtonElement>(
        `[aria-controls="runagent-tool-${current}"]`
      )
      ?.focus();
  }

  function close() {
    deviceCity.cancel();
    chat.cancel();
    composingRef.current = false;
    dialogRef.current?.close();
    setOpen(false);
    setTool(null);
    setMaximized(false);
    (returnFocusRef.current?.isConnected
      ? returnFocusRef.current
      : launcherRef.current
    )?.focus();
    returnFocusRef.current = null;
  }

  function changeLocation(next: RunningLocation) {
    if (next.city !== location.city) {
      deviceCity.cancel();
      setEditedLocation({ ...next, manualCity: true });
    } else {
      setEditedLocation((current) => ({
        ...current,
        runningAt: next.runningAt,
      }));
    }
  }

  function send() {
    if (!canSend || chat.historyBusy || chat.pending || !chat.draft.trim())
      return;
    setTool(null);
    followLatest();
    void chat.send(
      publicApi
        ? runningAdviceContext(location.city, location.runningAt)
        : undefined
    );
  }

  function tryExample(question: string) {
    if (!publicApi) {
      chat.setDraft(question);
      inputRef.current?.focus();
      return;
    }
    const context =
      question === weatherExample
        ? runningAdviceContext(exampleCity, '')
        : undefined;
    if (context && !location.city.trim()) {
      deviceCity.cancel();
      setEditedLocation({ city: exampleCity, manualCity: true, runningAt: '' });
    }
    chat.setDraft(question);
    if (canSend && !chat.historyBusy) {
      setTool(null);
      followLatest();
      void chat.send(context, question);
    }
  }

  const tokenField =
    privateChat || publicApi ? (
      <div className={styles.tokenField}>
        <label htmlFor="runagent-token" className={styles.inputLabel}>
          访问令牌
        </label>
        <input
          ref={accessTokenRef}
          id="runagent-token"
          type="password"
          autoComplete="off"
          placeholder="输入 RunAgent 访问令牌"
          value={accessToken}
          readOnly={chat.pending}
          onChange={(event) => {
            if (event.target.value.trim() !== accessToken) chat.clear();
            setAccessToken(event.target.value);
          }}
        />
        {historyEnabled && accessToken && (
          <button
            type="button"
            onClick={() => {
              chat.clear();
              setAccessToken('');
            }}
          >
            退出站主模式
          </button>
        )}
      </div>
    ) : null;

  const weatherSummary = location.city.trim()
    ? `${location.city.trim()} · ${location.runningAt ? location.runningAt.replace('T', ' ') : '现在'}`
    : '天气设置';

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        className={styles.launcher}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="runagent-chat"
        onClick={() => openAssistant()}
      >
        <span aria-hidden="true">✦</span> AI 跑步助手
      </button>
      <dialog
        ref={dialogRef}
        id="runagent-chat"
        lang="zh-CN"
        className={`${styles.dialog}${maximized ? ` ${styles.maximized}` : ''}`}
        aria-labelledby="runagent-title"
        aria-describedby="runagent-notice"
        onPointerDownCapture={(event) => {
          if (!tool || !(event.target instanceof Element)) return;
          const panelId = `runagent-tool-${tool}`;
          if (
            !event.target.closest(`#${panelId}, [aria-controls="${panelId}"]`)
          )
            setTool(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea, summary, a[href], [tabindex="0"]'
            )
          ).filter((element) => element.getClientRects().length > 0);
          const first = controls[0];
          const last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
        onCancel={(event) => {
          event.preventDefault();
          if (tool) dismissTool(tool);
          else close();
        }}
      >
        <div className={styles.panel}>
          <header className={styles.header}>
            <h2 id="runagent-title">AI 跑步助手</h2>
            <div className={styles.actions}>
              {!showTraining && (
                <button
                  type="button"
                  disabled={chat.historyBusy}
                  onClick={() => {
                    chat.clear();
                    setTool(null);
                    followLatest();
                    inputRef.current?.focus();
                  }}
                >
                  {historyEnabled ? '新对话' : '清空对话'}
                </button>
              )}
              <button
                type="button"
                className={styles.maximize}
                onClick={() => {
                  preserveReadingPosition();
                  setMaximized(!maximized);
                }}
              >
                {maximized ? '还原侧栏' : '最大化'}
              </button>
              <button
                type="button"
                className={styles.close}
                aria-label="关闭聊天"
                onClick={close}
              >
                ×
              </button>
            </div>
          </header>
          <p id="runagent-notice" className="sr-only">
            {publicApi
              ? '查看公开训练统计，或结合跑步书籍与当地天气提问。'
              : privateChat
                ? historyEnabled
                  ? '站主对话自动保存。访问令牌仅保留在本页。'
                  : '私有试用 · 对话、训练结果和访问令牌仅保留在本页。'
                : '开发环境 · 每次仅发送当前问题，对话仅保留在本页。个人数据是否可用由服务端决定。'}
          </p>
          {(trainingEnabled || hasHistory || hasOwnerAccess || canShare) && (
            <div className={styles.toolbar}>
              {trainingEnabled && (
                <nav className={styles.modes} aria-label="助手模式">
                  <button
                    type="button"
                    aria-pressed={!showTraining}
                    onClick={() => setMode('chat')}
                  >
                    {publicApi ? '跑步问答' : '通用问答'}
                  </button>
                  <button
                    ref={trainingModeRef}
                    type="button"
                    aria-pressed={showTraining}
                    onClick={() => {
                      chat.cancel();
                      setMode('training');
                      setTool(null);
                    }}
                  >
                    {publicApi ? '训练统计' : '我的训练'}
                  </button>
                </nav>
              )}
              <div className={styles.tools}>
                {hasHistory && (
                  <button
                    type="button"
                    aria-expanded={tool === 'history'}
                    aria-controls="runagent-tool-history"
                    onClick={() => toggleTool('history')}
                  >
                    历史对话
                  </button>
                )}
                {canShare && (
                  <button
                    type="button"
                    aria-expanded={tool === 'share' && !sharedId}
                    aria-controls="runagent-tool-share"
                    onClick={() => {
                      setSharedId(undefined);
                      if (tool === 'share' && sharedId) setTool('share');
                      else toggleTool('share');
                    }}
                  >
                    分享会话
                  </button>
                )}
                {hasOwnerAccess && (
                  <button
                    type="button"
                    aria-expanded={tool === 'owner'}
                    aria-controls="runagent-tool-owner"
                    onClick={() => toggleTool('owner')}
                  >
                    站主访问
                  </button>
                )}
              </div>
              {hasHistory && (
                <div
                  id="runagent-tool-history"
                  className={styles.toolbarPanel}
                  hidden={tool !== 'history'}
                >
                  {tool === 'history' && (
                    <ConversationHistory
                      key={tokenRevision}
                      token={versionedToken}
                      revision={chat.historyRevision}
                      selectedId={chat.sessionId}
                      loading={chat.historyBusy}
                      sending={chat.pending}
                      onOpen={(id) => {
                        dismissTool('history');
                        followLatest();
                        void chat.openHistory(id);
                      }}
                      onRemove={(id) => void chat.removeHistory(id)}
                    />
                  )}
                </div>
              )}
              {hasOwnerAccess && (
                <div
                  id="runagent-tool-owner"
                  className={styles.toolbarPanel}
                  hidden={tool !== 'owner'}
                >
                  {tokenField}
                </div>
              )}
              {canShare && (
                <div
                  id="runagent-tool-share"
                  className={styles.toolbarPanel}
                  hidden={tool !== 'share'}
                >
                  {tool === 'share' && (
                    <ConversationShare
                      key={sharedId ?? 'all'}
                      single={!!sharedId}
                      sessionId={sharedId ? undefined : chat.sessionId}
                      turns={
                        sharedId
                          ? chat.turns.filter((turn) => turn.id === sharedId)
                          : chat.turns
                      }
                      failure={sharedId ? null : chat.error}
                    />
                  )}
                </div>
              )}
            </div>
          )}
          {showTraining ? (
            open && (
              <div className={styles.trainingArea}>
                <div className={styles.trainingContent}>
                  <Suspense
                    fallback={
                      <StatusPanel kind="loading" title="正在加载训练统计…" />
                    }
                  >
                    {/* Invalidate prior results and pending requests when the credential changes. */}
                    <TrainingStatsPanel
                      key={tokenRevision}
                      accessToken={versionedToken}
                      authorizedToSend={canSend}
                      publicApi={publicApi}
                      location={location}
                      onLocationChange={changeLocation}
                      deviceCity={publicApi ? deviceCity : undefined}
                    />
                  </Suspense>
                </div>
              </div>
            )
          ) : (
            <>
              <div className={styles.readingArea}>
                <div
                  ref={listRef}
                  className={styles.messages}
                  role="region"
                  aria-label="对话消息"
                  tabIndex={0}
                  onScroll={onScroll}
                >
                  <div className={styles.transcript} ref={transcriptRef}>
                    {chat.messages.length === 0 && (
                      <div className={styles.empty}>
                        <h3>聊聊跑步吧</h3>
                        {(publicApi
                          ? [knowledgeExample, weatherExample]
                          : examples
                        ).map((question) => (
                          <button
                            key={question}
                            type="button"
                            disabled={chat.pending || chat.historyBusy}
                            onClick={() => tryExample(question)}
                          >
                            <span className={styles.exampleLabel}>
                              {question}
                            </span>
                            <span aria-hidden="true">↗</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {chat.messages.map((message) => (
                      <article
                        key={message.id}
                        data-message-id={message.id}
                        className={
                          message.role === 'user'
                            ? styles.user
                            : styles.assistant
                        }
                        aria-label={message.role === 'user' ? '你' : '助手'}
                      >
                        <div className={styles.content} data-message-body>
                          {message.role === 'assistant' ? (
                            <Suspense fallback={<p>{message.content}</p>}>
                              <ChatAnswer content={message.content} />
                            </Suspense>
                          ) : (
                            <p className={styles.question}>{message.content}</p>
                          )}
                        </div>
                        {message.role === 'assistant' && (
                          <RunningEvidenceDetails evidence={message.evidence} />
                        )}
                        {message.role === 'user' ? (
                          <QuestionTime askedAt={message.askedAt} now={now} />
                        ) : (
                          <AnswerActions
                            answer={message.content}
                            requestId={message.requestId}
                            onShare={() => {
                              setSharedId(message.turnId);
                              setTool('share');
                            }}
                          />
                        )}
                      </article>
                    ))}
                    {chat.partialAnswer && (
                      <article className={styles.assistant} aria-label="助手">
                        <div className={styles.content} data-message-body>
                          <p className={styles.question}>
                            {chat.partialAnswer}
                          </p>
                        </div>
                      </article>
                    )}
                    {chat.pending ? (
                      <StatusPanel
                        kind="loading"
                        title={
                          chat.partialAnswer ? '正在生成回答…' : '正在思考…'
                        }
                        description="最长等待 60 秒。可以取消等待后编辑问题。"
                        actionLabel="取消等待"
                        onAction={chat.cancel}
                      />
                    ) : (
                      <p role="status" className={styles.status}>
                        {chat.messages.at(-1)?.role === 'assistant'
                          ? '回答已就绪'
                          : ''}
                      </p>
                    )}
                  </div>
                </div>
                {hasMessagesBelow && (
                  <button
                    type="button"
                    className={styles.latest}
                    onClick={() => {
                      followLatest();
                      listRef.current?.focus({ preventScroll: true });
                    }}
                  >
                    查看最新消息 <span aria-hidden="true">↓</span>
                  </button>
                )}
              </div>
              <form
                className={styles.composer}
                onSubmit={(event) => {
                  event.preventDefault();
                  send();
                }}
              >
                <div className={styles.composerContent}>
                  {chat.error && (
                    <div className={styles.composerFeedback}>
                      <StatusPanel
                        kind="error"
                        title="回答暂不可用"
                        description={chat.error.message}
                        className={styles.sendError}
                      />
                      {chat.error.requestId && (
                        <ChatRequestId requestId={chat.error.requestId} />
                      )}
                    </div>
                  )}
                  {chat.historyError && (
                    <p role="alert" className={styles.composerNote}>
                      {chat.historyError}
                    </p>
                  )}
                  <div className={styles.composerTools}>
                    {publicApi && (
                      <button
                        type="button"
                        className={styles.weatherToggle}
                        aria-label={
                          weatherSummary === '天气设置'
                            ? weatherSummary
                            : `天气设置 · ${weatherSummary}`
                        }
                        aria-expanded={tool === 'weather'}
                        aria-controls="runagent-tool-weather"
                        onClick={() => toggleTool('weather')}
                      >
                        {weatherSummary}
                      </button>
                    )}
                    {chat.guest && (
                      <label className={styles.saveMode}>
                        <input
                          type="checkbox"
                          aria-label="临时对话（不保存）"
                          checked={chat.temporary}
                          disabled={
                            chat.pending ||
                            chat.historyBusy ||
                            chat.hasCompletedTurn
                          }
                          onChange={(event) =>
                            chat.setTemporary(event.target.checked)
                          }
                          aria-describedby="runagent-save-notice"
                        />
                        <span>
                          临时对话
                          <span className={styles.modeDetail}>（不保存）</span>
                        </span>
                      </label>
                    )}
                    <div className={styles.composerActions}>
                      {chat.guest && (
                        <>
                          <p className={styles.composerNote} role="status">
                            <GuestSaveStatus chat={chat} />
                          </p>
                          {!chat.temporary &&
                            chat.hasCompletedTurn &&
                            !chat.guestSaved &&
                            !chat.saving && (
                              <button
                                type="button"
                                className={styles.retrySave}
                                disabled={chat.pending || chat.historyBusy}
                                onClick={() => void chat.saveGuest()}
                              >
                                {chat.saveAsNew ? '另存为新对话' : '重试保存'}
                              </button>
                            )}
                        </>
                      )}
                      <button
                        type="button"
                        className={styles.helpToggle}
                        aria-expanded={tool === 'help'}
                        aria-controls="runagent-tool-help"
                        onClick={() => toggleTool('help')}
                      >
                        说明
                      </button>
                    </div>
                  </div>
                  <div
                    id="runagent-tool-help"
                    className={`${styles.composerPanel} ${styles.helpPanel}`}
                    hidden={tool !== 'help'}
                  >
                    <ol className={styles.helpList}>
                      {chat.guest && (
                        <li id="runagent-save-notice">
                          {chat.temporary
                            ? '刷新后不会保留。开始新对话后可重新选择保存方式。'
                            : '仅保存在此浏览器，共用此浏览器的人也能打开。刷新后从新对话开始。'}
                        </li>
                      )}
                      <li id="runagent-input-hint">
                        Enter 发送 · Shift+Enter 换行
                      </li>
                    </ol>
                  </div>
                  {publicApi && (
                    <div
                      id="runagent-tool-weather"
                      className={styles.composerPanel}
                      hidden={tool !== 'weather'}
                    >
                      {tool === 'weather' && (
                        <RunningLocationFields
                          location={location}
                          onChange={changeLocation}
                          disabled={chat.pending}
                          deviceCity={deviceCity}
                        />
                      )}
                    </div>
                  )}
                  <label htmlFor="runagent-question" className="sr-only">
                    你的问题
                  </label>
                  <div className={styles.inputRow}>
                    <textarea
                      ref={inputRef}
                      id="runagent-question"
                      rows={2}
                      maxLength={
                        privateChat || publicApi
                          ? CHAT_MAX_LENGTH * 2
                          : CHAT_MAX_LENGTH
                      }
                      value={chat.draft}
                      readOnly={chat.pending}
                      placeholder="输入跑步相关的问题…"
                      aria-describedby="runagent-input-hint"
                      onChange={(event) => chat.setDraft(event.target.value)}
                      onCompositionStart={() => {
                        composingRef.current = true;
                      }}
                      onCompositionEnd={() => {
                        composingRef.current = false;
                      }}
                      onKeyDown={(event) => {
                        if (
                          event.key === 'Enter' &&
                          !event.shiftKey &&
                          !composingRef.current &&
                          !event.nativeEvent.isComposing &&
                          event.keyCode !== 229
                        ) {
                          event.preventDefault();
                          send();
                        }
                      }}
                    />
                    <button
                      type="submit"
                      className={styles.send}
                      disabled={
                        chat.pending ||
                        chat.historyBusy ||
                        !canSend ||
                        !chat.draft.trim()
                      }
                    >
                      {chat.error ? '重试' : '发送'}{' '}
                      <span aria-hidden="true">↑</span>
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

function GuestSaveStatus({
  chat,
}: {
  chat: ReturnType<typeof useRunAgentChat>;
}) {
  if (chat.temporary) {
    return (
      <>
        <span className={styles.modeDetail}>临时对话，</span>仅保留在本页。
      </>
    );
  }
  if (chat.saving) {
    return (
      <>
        正在保存<span className={styles.saveDetail}>至此浏览器</span>…
      </>
    );
  }
  const status = chat.guestSaved
    ? '已自动保存'
    : chat.hasCompletedTurn
      ? '尚未保存'
      : '自动保存';
  return (
    <>
      {status}
      <span className={styles.saveDetail}>在此浏览器</span>
    </>
  );
}

function QuestionTime({ askedAt, now }: { askedAt?: number; now: number }) {
  const label = questionTime(askedAt, now);
  if (!label || !askedAt) return null;
  return (
    <time
      tabIndex={0}
      dateTime={new Date(askedAt).toISOString()}
      title={questionTime(askedAt) + ' 北京时间'}
    >
      {label}
    </time>
  );
}
