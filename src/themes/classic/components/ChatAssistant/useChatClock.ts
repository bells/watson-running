import { useEffect, useState } from 'react';

export function useChatClock(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      // 北京时间零点对应 UTC 前一天 16:00。
      timer = window.setTimeout(
        update,
        86400000 - ((current + 8 * 3600000) % 86400000)
      );
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [active]);
  return now;
}
