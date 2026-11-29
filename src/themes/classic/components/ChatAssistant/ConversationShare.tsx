import { useRef, useState } from 'react';
import type { ChatTurn } from '@core/services/runAgentConversations';
import styles from './style.module.css';

function CopyChatText({
  text,
  label,
  ariaLabel,
  onFailure,
}: {
  text: string;
  label: string;
  ariaLabel?: string;
  onFailure?: () => void;
}) {
  const [status, setStatus] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('已复制');
    } catch {
      onFailure?.();
      setStatus('复制失败，请手动复制');
    }
  }

  return (
    <>
      <button type="button" aria-label={ariaLabel} onClick={() => void copy()}>
        {label}
      </button>
      <span role="status">{status}</span>
    </>
  );
}

export function ChatRequestId({ requestId }: { requestId: string }) {
  return (
    <div className={styles.requestDetails}>
      <code>requestId: {requestId}</code>
      <CopyChatText
        key={requestId}
        text={requestId}
        label="复制 ID"
        ariaLabel={`复制 requestId ${requestId}`}
      />
    </div>
  );
}

function quote(text: string) {
  return text
    .split(/\r\n?|\n/)
    .map((line) => `> ${line}`)
    .join('\n');
}

function requestLine(id?: string) {
  return id ? `requestId: \`${id}\`` : 'requestId: 未记录';
}

export default function ConversationShare({
  sessionId,
  turns,
  failure,
}: {
  sessionId?: string;
  turns: ChatTurn[];
  failure: { message: string; question?: string; requestId?: string } | null;
}) {
  const previewRef = useRef<HTMLTextAreaElement>(null);
  const sections = [
    '# Watson Running · RunAgent 会话',
    ...(sessionId ? [`会话 ID: \`${sessionId}\``] : []),
    ...turns.map(({ question, answer, requestId }, index) =>
      [
        `## 第 ${index + 1} 轮`,
        requestLine(requestId),
        `**用户**\n\n${quote(question)}`,
        `**助手**\n\n${quote(answer)}`,
      ].join('\n\n')
    ),
  ];
  if (failure?.question)
    sections.push(
      [
        '## 最近一次失败',
        requestLine(failure.requestId),
        `**用户**\n\n${quote(failure.question)}`,
        `**错误**\n\n${quote(failure.message)}`,
      ].join('\n\n')
    );
  const text = sections.join('\n\n');

  return (
    <div className={styles.shareContent}>
      <label htmlFor="runagent-share-preview">会话分享内容</label>
      <textarea
        id="runagent-share-preview"
        ref={previewRef}
        readOnly
        value={text}
      />
      <div className={styles.shareActions}>
        <CopyChatText
          text={text}
          label="复制会话"
          onFailure={() => {
            previewRef.current?.focus();
            previewRef.current?.select();
          }}
        />
      </div>
    </div>
  );
}
