/**
 * Transport contract. The UI only ever talks to this:
 *
 *   join({ nickname, code?, host?, mode? }) -> Promise<{ playerId, code, isHost }>   no code and no host: a public lobby
 *   send(intent)                     -> void        client -> authority (schema.js validateIntent)
 *   onMessage(fn)                    -> unsubscribe authority -> client (schema.js validateMessage)
 *   leave()                          -> void
 *
 * Optional: pause(), resume() for transports that run the match on this device.
 */
import { validateMessage } from '../schema.js';

export function createInbox() {
  const handlers = new Set();
  let open = true;
  return {
    deliver(msg) {
      if (!validateMessage(msg).ok) return;
      const copy = structuredClone(msg);
      queueMicrotask(() => {
        if (open) for (const fn of [...handlers]) fn(copy);
      });
    },
    on(fn) {
      handlers.add(fn);
      return () => handlers.delete(fn);
    },
    close() {
      open = false;
      handlers.clear();
    },
  };
}

export function newId() {
  const words = new Uint32Array(2);
  crypto.getRandomValues(words);
  return `p${words[0].toString(36)}${words[1].toString(36)}`;
}
