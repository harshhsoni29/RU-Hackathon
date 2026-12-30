/** Quick play: a room on this device, filled with bots, started at once. */
import { createRoomHost } from '../host.js';
import { mergeConfig } from '../rules.js';
import { createInbox, newId } from './base.js';

export function createLocalTransport({ config, seed } = {}) {
  const cfg = mergeConfig(config);
  const inbox = createInbox();
  const playerId = newId();
  let host = null;

  return {
    kind: 'local',
    async join({ nickname, mode } = {}) {
      host = createRoomHost({ config: cfg, mode, seed, send: (id, msg) => inbox.deliver(msg) });
      host.join(playerId, nickname);
      for (let i = 1; i < Math.max(cfg.minPlayers, cfg.quickPlaySize); i++) host.addBot();
      host.start();
      return { playerId, code: null, isHost: true };
    },
    send(intent) { host?.receive(playerId, intent); },
    onMessage: inbox.on,
    pause() { host?.pause(); },
    resume() { host?.resume(); },
    leave() {
      inbox.close();
      host?.close();
      host = null;
    },
  };
}
