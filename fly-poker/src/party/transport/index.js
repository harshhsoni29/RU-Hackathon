/** Pick a transport. */
import { createChannelTransport } from './channel.js';
import { createLocalTransport } from './local.js';
import { createOnlineTransport, loadSession, serverAvailable } from './online.js';

export { createChannelTransport, createLocalTransport, createOnlineTransport };
export { channelSupported } from './channel.js';
export { loadSession, serverAvailable };

export function createTransport(kind, options) {
  if (kind === 'local') return createLocalTransport(options);
  if (kind === 'channel') return createChannelTransport(options);
  if (kind === 'online') return createOnlineTransport(options);
  throw new Error(`unknown transport ${kind}`);
}
