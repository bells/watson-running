import { useRef, useState } from 'react';
import { CopyChatText } from './ConversationShare';
import styles from './style.module.css';

interface Props {
  answer: string;
  requestId?: string;
  onShare: () => void;
}

export default function AnswerActions({ answer, requestId, onShare }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [manual, setManual] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.answerActions}>
      <CopyChatText
        text={answer}
        ariaLabel="复制回答"
        label={
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="8" y="8" width="12" height="13" rx="2" />
            <path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1" />
          </svg>
        }
      />
      <button
        type="button"
        title="分享本轮"
        aria-label="分享本轮"
        onClick={onShare}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M13 4l8 7-8 7v-4c-5 0-8 2-10 6 0-7 3-12 10-12z" />
        </svg>
      </button>
      {requestId && (
        <div
          className={styles.more}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setExpanded(false);
          }}
          onKeyDown={(event) => {
            if (expanded && event.key === 'Escape') {
              event.preventDefault();
              setExpanded(false);
              moreRef.current?.focus();
            }
          }}
        >
          <button
            ref={moreRef}
            type="button"
            aria-label="更多"
            title="更多"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeWidth="3"
                d="M5 12h.1M12 12h.1M19 12h.1"
              />
            </svg>
          </button>
          {expanded && (
            <div className={styles.idPanel}>
              <CopyChatText
                text={requestId}
                label="复制请求 ID"
                onFailure={() => setManual(true)}
              />
              {manual && <code>{requestId}</code>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
