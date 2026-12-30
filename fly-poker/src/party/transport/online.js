/** Rooms run by the party server. State arrives on an event stream; intents go up as POSTs. */
import { MSG, message } from '../schema.js';
import { createInbox } from './base.js';

const SESSION_KEY = 'fly-party-online';

export async function serverAvailable(base = '') {
  try {
    const res = await fetch(`${base}/party-api/ping`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return false;
    const body = await res.json();
    return body.party === 1;
  } catch {
    return false;
  }
}

function saveSession(value) {
  try {
    if (!value) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
  } catch { /* private mode */ }
}

export function loadSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); }
  catch { return null; }
}

export function createOnlineTransport({ config, base = '' } = {}) {
  const inbox = createInbox();
  let stream = null;
  let token = null;
  let playerId = null;
  let code = null;
  let queue = Promise.resolve();
  let closed = false;
  let reconnects = 0;
  let poll = 0;

  const post = (body) => fetch(`${base}/party-api/send`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true,
    body: JSON.stringify({ token, ...body }),
  });

  const stopStream = () => { stream?.close(); stream = null; };

  function hear(msg) {
    if (msg.type === MSG.CLOSED) closed = true;
    inbox.deliver(msg);
  }

  function openStream(query, { resume } = {}) {
    return new Promise((resolve, reject) => {
      let joined = false;
      stream = new EventSource(`${base}/party-api/play?${query}`);
      stream.addEventListener('hello', (e) => {
        const hello = JSON.parse(e.data);
        token = hello.token;
        playerId = hello.playerId;
        code = hello.code;
        joined = true;
        reconnects = 0;
        saveSession({ token, playerId, code });
        resolve({ playerId, code, isHost: Boolean(query.get?.('kind') === 'host' || resume) });
      });
      stream.addEventListener('refused', (e) => {
        stopStream();
        reject(new Error(JSON.parse(e.data).error));
      });
      stream.onmessage = (e) => hear(JSON.parse(e.data));
      stream.onerror = () => {
        stopStream();
        if (!joined) {
          if (resume) reject(new Error('Could not reach the game server'));
          else reject(new Error('Could not reach the game server'));
          return;
        }
        if (closed) return;
        retry();
      };
    });
  }

  async function retry() {
    if (closed || !token) return;
    reconnects += 1;
    if (reconnects > 8) {
      hear(message(MSG.CLOSED, { reason: 'Lost touch with the game server' }));
      return;
    }
    await new Promise((r) => setTimeout(r, Math.min(4000, 250 * 2 ** (reconnects - 1))));
    if (closed || !token) return;
    try {
      const q = new URLSearchParams({ token });
      await openStream(q, { resume: true });
    } catch {
      // Fall back to polling so a blocked event stream still plays.
      startPoll();
    }
  }

  function startPoll() {
    if (poll || closed || !token) return;
    poll = setInterval(async () => {
      if (closed || !token) return;
      try {
        const res = await fetch(`${base}/party-api/state?token=${encodeURIComponent(token)}`);
        if (!res.ok) throw new Error('gone');
        const body = await res.json();
        if (body.msg) hear(body.msg);
      } catch {
        hear(message(MSG.CLOSED, { reason: 'Lost touch with the game server' }));
        stopPoll();
      }
    }, 1000);
  }

  const stopPoll = () => { clearInterval(poll); poll = 0; };

  return {
    kind: 'online',
    async join({ nickname, code: roomCode, host, mode, token: resumeToken } = {}) {
      closed = false;
      if (resumeToken) {
        const q = new URLSearchParams({ token: resumeToken });
        const joined = await openStream(q, { resume: true });
        return { ...joined, isHost: false };
      }
      const q = new URLSearchParams({ kind: host ? 'host' : roomCode ? 'join' : 'open', name: nickname || '', mode: mode || '' });
      if (roomCode) q.set('code', roomCode);
      if (config) q.set('fast', '1');
      const joined = await openStream(q);
      return { playerId: joined.playerId, code: joined.code, isHost: Boolean(host) };
    },
    send(intent) {
      if (!token) return;
      queue = queue.then(() => token && post({ intent })).catch(() => {});
    },
    onMessage: inbox.on,
    leave() {
      closed = true;
      inbox.close();
      stopPoll();
      if (token) post({ leave: true }).catch(() => {});
      saveSession(null);
      stopStream();
      token = null;
    },
    /** Close the stream without leaving the seat, so a refresh can sit back down. */
    detach() {
      stopPoll();
      stopStream();
    },
    async reconnect() {
      if (closed || !token || stream) return;
      const q = new URLSearchParams({ token });
      try { await openStream(q, { resume: true }); }
      catch { startPoll(); }
    },
  };
}
