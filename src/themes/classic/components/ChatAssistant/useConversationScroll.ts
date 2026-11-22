import { useEffect, useLayoutEffect, useRef, useState } from 'react';

type Message = { id: string; role: 'user' | 'assistant' };

interface ReadingPosition {
  block: HTMLElement;
  offset: number;
  fraction: number;
}

function distanceToBottom(list: HTMLElement) {
  return list.scrollHeight - list.scrollTop - list.clientHeight;
}

export function useConversationScroll(
  active: boolean,
  messages: Message[],
  pending: boolean,
  maximized: boolean
) {
  const listRef = useRef<HTMLDivElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(true);
  const previousMessageRef = useRef<string | undefined>(undefined);
  const positionRef = useRef<ReadingPosition | null>(null);
  const [hasMessagesBelow, setHasMessagesBelow] = useState(false);

  function onScroll() {
    if (!listRef.current) return;
    const below = distanceToBottom(listRef.current) > 24;
    followingRef.current = !below;
    setHasMessagesBelow(below);
  }

  function followLatest() {
    followingRef.current = true;
    if (listRef.current)
      listRef.current.scrollTop = listRef.current.scrollHeight;
    setHasMessagesBelow(false);
  }

  function preserveReadingPosition() {
    const list = listRef.current;
    if (!list || followingRef.current) return;
    const edge = list.getBoundingClientRect();
    const blocks = list.querySelectorAll<HTMLElement>(
      '[data-message-heading], [data-message-body] > *'
    );
    for (const block of blocks) {
      const { top, bottom, height } = block.getBoundingClientRect();
      if (bottom <= edge.top || top >= edge.bottom || !height) continue;
      positionRef.current = {
        block,
        offset: Math.max(0, top - edge.top),
        fraction: Math.max(0, (edge.top - top) / height),
      };
      break;
    }
  }

  useLayoutEffect(() => {
    const position = positionRef.current;
    const list = listRef.current;
    positionRef.current = null;
    if (!active || !position || !list?.contains(position.block)) return;
    const box = position.block.getBoundingClientRect();
    list.scrollTop +=
      box.top -
      list.getBoundingClientRect().top -
      position.offset +
      position.fraction * box.height;
  }, [active, maximized]);

  useLayoutEffect(() => {
    const last = messages.at(-1);
    const isNewAnswer =
      last?.role === 'assistant' &&
      previousMessageRef.current === messages.at(-2)?.id;
    previousMessageRef.current = last?.id;
    const list = listRef.current;
    if (!active || !list || !followingRef.current) return;

    if (isNewAnswer) {
      const answer = list.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(last.id)}"]`
      );
      if (answer && answer.offsetHeight > list.clientHeight - 24) {
        list.scrollTop +=
          answer.getBoundingClientRect().top -
          list.getBoundingClientRect().top -
          12;
        followingRef.current = false;
        return;
      }
    }
    list.scrollTop = list.scrollHeight;
  }, [active, messages, pending, maximized]);

  useEffect(() => {
    const list = listRef.current;
    const transcript = transcriptRef.current;
    if (!active || !list || !transcript) return;
    const observer = new ResizeObserver(() => {
      if (followingRef.current) list.scrollTop = list.scrollHeight;
      setHasMessagesBelow(distanceToBottom(list) > 24);
    });
    observer.observe(list);
    observer.observe(transcript);
    return () => observer.disconnect();
  }, [active]);

  return {
    listRef,
    transcriptRef,
    hasMessagesBelow,
    onScroll,
    followLatest,
    preserveReadingPosition,
  };
}
