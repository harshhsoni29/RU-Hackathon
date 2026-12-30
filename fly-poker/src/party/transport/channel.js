/**
 * Rooms shared by tabs of one browser. The tab that hosts runs the authority;
 * every other tab only sends intents and renders what comes back.
 *
 * Frames on the channel `fly-party-CODE`:
 *   guest -> host  { k: 'join', from, name } | { k: 'intent', from, intent } | { k: 'bye', from } | { k: 'ping', from }
 *   host -> guest  { k: 'msg', to, msg } | { k: 'pong' }
 */
import { makeRoomCode, normalizeRoomCode } from '../codes.js';
import { createRoomHost } from '../host.js';
import { pickLobby } from '../matchmaking.js';
import { mergeConfig } from '../rules.js';
import { MSG, message } from '../schema.js';
import { createInbox, newId } from './base.js';

export const channelSupported = () => typeof BroadcastChannel === 'function';

// Public lobbies hosted in other tabs answer here.
const DIRECTORY = 'fly-party-lobbies';

function findLobby(mode, size, waitMs) {
  return new Promise((resolve) => {
    const dir = new BroadcastChannel(DIRECTORY);
    const found = [];
    dir.onmessage = ({ data }) => { if (data?.k === 'here') found.push(data); };
    dir.postMessage({ k: 'seek' });
    setTimeout(() => { dir.close(); resolve(pickLobby(found, mode, size)?.code || null); }, waitMs);
  });
}

export function createChannelTransport({ config, seed, joinMs = 2500, beatMs = 2000, timeoutMs = 90000, seekMs = 250 } = {}) {
  const inbox = createInbox();
  const playerId = newId();
  let channel = null;
  let host = null;
  let beat = 0;
  let done = false;
  let directory = null;

  const post = (frame) => channel?.postMessage(frame);

  function shutdown() {
    done = true;
    clearInterval(beat);
    channel?.close();
    channel = null;
    directory?.close();
    directory = null;
  }

  function hostRoom(code, nickname, mode, open = false) {
    const seen = new Map();
    host = createRoomHost({
      code, config: open ? { lobbyMs: 5000, ...config } : config, mode, seed, open,
      onDrop: (id) => seen.delete(id),
      send: (id, msg) => (id === playerId ? inbox.deliver(msg) : post({ k: 'msg', to: id, msg })),
    });
    host.join(playerId, nickname);
    if (open) {
      directory = new BroadcastChannel(DIRECTORY);
      directory.onmessage = ({ data }) => {
        if (data?.k === 'seek' && host) directory.postMessage({ k: 'here', code, ...host.status() });
      };
    }
    channel.onmessage = ({ data }) => {
      if (!data || typeof data.from !== 'string' || data.from === playerId || data.from.startsWith('bot-')) return;
      if (data.k === 'join') {
        try {
          host.join(data.from, data.name);
          seen.set(data.from, Date.now());
        } catch (error) {
          post({ k: 'msg', to: data.from, msg: message(MSG.CLOSED, { reason: error.message }) });
        }
      } else if (seen.has(data.from)) {
        seen.set(data.from, Date.now());
        if (data.k === 'intent') host.receive(data.from, data.intent);
        if (data.k === 'bye') {
          seen.delete(data.from);
          host.leave(data.from);
        }
      }
    };
    beat = setInterval(() => {
      post({ k: 'pong' });
      for (const [id, at] of seen) {
        if (Date.now() - at > timeoutMs) {
          seen.delete(id);
          host.leave(id);
        }
      }
    }, beatMs);
    return { playerId, code, isHost: true };
  }

  function joinRoom(code, nickname) {
    return new Promise((resolve, reject) => {
      let joined = false;
      let heard = Date.now();
      const hello = () => post({ k: 'join', from: playerId, name: nickname });
      const retry = setInterval(hello, Math.min(400, joinMs / 2));
      const giveUp = setTimeout(() => {
        clearInterval(retry);
        shutdown();
        reject(new Error(`No room ${code} on this device`));
      }, joinMs);
      channel.onmessage = ({ data }) => {
        if (!data || (data.k !== 'pong' && data.k !== 'msg')) return;
        heard = Date.now();
        if (data.k !== 'msg' || data.to !== playerId) return;
        if (!joined) {
          clearInterval(retry);
          clearTimeout(giveUp);
          if (data.msg?.type === MSG.CLOSED) {
            shutdown();
            reject(new Error(data.msg.reason));
            return;
          }
          joined = true;
          resolve({ playerId, code, isHost: false });
          beat = setInterval(() => {
            post({ k: 'ping', from: playerId });
            if (Date.now() - heard > timeoutMs) {
              inbox.deliver(message(MSG.CLOSED, { reason: 'Lost touch with the host' }));
              shutdown();
            }
          }, beatMs);
        }
        inbox.deliver(data.msg);
        if (data.msg?.type === MSG.CLOSED) shutdown();
      };
      hello();
    });
  }

  return {
    kind: 'channel',
    async join({ nickname, code, host: hosting = false, mode } = {}) {
      if (!channelSupported()) throw new Error('This browser cannot share rooms between tabs');
      if (!hosting && !code) {
        const found = await findLobby(mode || 'traditional', mergeConfig(config).quickPlaySize, seekMs);
        const at = found || makeRoomCode();
        channel = new BroadcastChannel(`fly-party-${at}`);
        return found ? joinRoom(at, nickname) : hostRoom(at, nickname, mode, true);
      }
      const room = hosting ? normalizeRoomCode(code) || makeRoomCode() : normalizeRoomCode(code);
      if (!room) throw new Error('Enter a 4-letter room code');
      channel = new BroadcastChannel(`fly-party-${room}`);
      return hosting ? hostRoom(room, nickname, mode) : joinRoom(room, nickname);
    },
    send(intent) {
      if (done) return;
      if (host) host.receive(playerId, intent);
      else post({ k: 'intent', from: playerId, intent });
    },
    onMessage: inbox.on,
    /** Only a lobby this tab runs for one person can wait. */
    canPause: () => Boolean(host && directory && host.status().humans === 1),
    pause() { host?.pause(); },
    resume() { host?.resume(); },
    leave() {
      inbox.close();
      if (host) host.close();
      else post({ k: 'bye', from: playerId });
      host = null;
      shutdown();
    },
  };
}
