import { evidenceSections } from '@core/runningEvidenceDisplay';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ChatTurn } from '@core/services/runAgentConversations';
import { questionTime } from '@core/chatTime';
import styles from './style.module.css';

export function CopyChatText({
  text,
  label,
  ariaLabel,
  onFailure,
}: {
  text: string;
  label: ReactNode;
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
      <button
        type="button"
        title={ariaLabel}
        aria-label={ariaLabel}
        onClick={() => void copy()}
      >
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

function timePrefix(askedAt?: number) {
  const text = questionTime(askedAt);
  return text ? `[${text}] ` : '';
}

function quote(text: string) {
  return text
    .split(/\r\n?|\n/)
    .map((line) => `> ${line}`)
    .join('\n');
}

function shareEvidence(evidence: ChatTurn['evidence']) {
  return evidenceSections(evidence).map(
    ({ title, summary, items, metrics, source }) => {
      const lines = [
        summary,
        ...(items ?? []).map((item) => `- ${item}`),
        ...(metrics ?? []).map(([label, value]) => `- ${label} ${value}`),
        source && `天气数据来自 [${source.name}](${source.url})`,
      ].filter(Boolean);
      return `**${title}**\n\n${quote(lines.join('\n'))}`;
    }
  );
}

function requestLine(id?: string) {
  return id ? `requestId: \`${id}\`` : 'requestId: 未记录';
}

export default function ConversationShare({
  single,
  sessionId,
  turns,
  failure,
}: {
  single?: boolean;
  sessionId?: string;
  turns: ChatTurn[];
  failure: {
    message: string;
    question?: string;
    askedAt?: number;
    requestId?: string;
  } | null;
}) {
  const previewRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (single) previewRef.current?.focus();
  }, [single]);
  const sections = [
    single
      ? '# Watson Running · RunAgent 问答'
      : '# Watson Running · RunAgent 会话',
    ...(sessionId ? [`会话 ID: \`${sessionId}\``] : []),
    ...turns.map(({ question, answer, requestId, askedAt, evidence }, index) =>
      [
        ...(single ? [] : [`## 第 ${index + 1} 轮`]),
        requestLine(requestId),
        `**${timePrefix(askedAt)}你**\n\n${quote(question)}`,
        `**AI 跑步助手**\n\n${quote(answer)}`,
        ...shareEvidence(evidence),
      ].join('\n\n')
    ),
  ];
  if (failure?.question)
    sections.push(
      [
        '## 最近一次失败',
        requestLine(failure.requestId),
        `**${timePrefix(failure.askedAt)}你**\n\n${quote(failure.question)}`,
        `**错误**\n\n${quote(failure.message)}`,
      ].join('\n\n')
    );
  const text = sections.join('\n\n');

  return (
    <div className={styles.shareContent}>
      <label htmlFor="runagent-share-preview">
        {single ? '单轮分享内容' : '会话分享内容'}
      </label>
      <textarea
        id="runagent-share-preview"
        ref={previewRef}
        readOnly
        value={text}
      />
      <div className={styles.shareActions}>
        <CopyChatText
          text={text}
          label={single ? '复制本轮' : '复制会话'}
          onFailure={() => {
            previewRef.current?.focus();
            previewRef.current?.select();
          }}
        />
      </div>
    </div>
  );
}
