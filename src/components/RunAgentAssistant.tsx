import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { publicRunAgentEnabled } from '@core/runAgentConfig';

const privateChat = import.meta.env.VITE_RUN_AGENT_PRIVATE_CHAT === 'true';
const privateTraining =
  privateChat && import.meta.env.VITE_RUN_AGENT_PRIVATE_TRAINING === 'true';
const ChatAssistant =
  import.meta.env.DEV || privateChat || publicRunAgentEnabled
    ? lazy(() => import('@themes/classic/components/ChatAssistant'))
    : null;

export interface AssistantHandle {
  open: (question?: string) => void;
}

export const AssistantLauncherContext = createContext<
  AssistantHandle['open'] | null
>(null);

export function RunAgentAssistant({ children }: PropsWithChildren) {
  const assistantRef = useRef<AssistantHandle | null>(null);
  const [ready, setReady] = useState(false);
  const register = useCallback((handle: AssistantHandle | null) => {
    assistantRef.current = handle;
    if (handle) setReady(true);
  }, []);
  const launch = useCallback((question?: string) => {
    assistantRef.current?.open(question);
  }, []);
  return (
    <AssistantLauncherContext value={ready ? launch : null}>
      {children}
      {ChatAssistant && (
        <Suspense fallback={null}>
          <ChatAssistant
            ref={register}
            privateChat={privateChat}
            privateTraining={privateTraining}
            publicApi={publicRunAgentEnabled}
          />
        </Suspense>
      )}
    </AssistantLauncherContext>
  );
}
