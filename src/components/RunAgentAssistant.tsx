import { lazy, Suspense } from 'react';
import { publicRunAgentEnabled } from '@core/runAgentConfig';

const privateChat = import.meta.env.VITE_RUN_AGENT_PRIVATE_CHAT === 'true';
const privateTraining =
  privateChat && import.meta.env.VITE_RUN_AGENT_PRIVATE_TRAINING === 'true';
const ChatAssistant =
  import.meta.env.DEV || privateChat || publicRunAgentEnabled
    ? lazy(() => import('@themes/classic/components/ChatAssistant'))
    : null;

export function RunAgentAssistant() {
  if (!ChatAssistant) return null;

  return (
    <Suspense fallback={null}>
      <ChatAssistant
        privateChat={privateChat}
        privateTraining={privateTraining}
        publicApi={publicRunAgentEnabled}
      />
    </Suspense>
  );
}
