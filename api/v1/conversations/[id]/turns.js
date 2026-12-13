import { forwardChat } from '../../../_lib/chat-proxy.js';

export function POST(request) {
  return forwardChat(request);
}
