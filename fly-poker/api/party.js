/**
 * Vercel Function for /party-api/*. Room state lives in Redis so instances share it.
 * Local play uses the same handler through party-server.mjs.
 */
import { getPartyServer } from '../party-server.mjs';

export const config = { maxDuration: 300 };

export default function handler(req, res) {
  const host = req.headers.host || 'localhost';
  const url = new URL(req.url || '/', `https://${host}`);
  const routed = url.searchParams.get('path');
  if (routed) url.pathname = `/party-api/${routed}`;
  else if (url.pathname.startsWith('/api/party')) {
    const rest = url.pathname.slice('/api/party'.length).replace(/^\//, '') || 'ping';
    url.pathname = `/party-api/${rest}`;
  }
  if (!getPartyServer().handle(req, res, url)) {
    res.statusCode = 404;
    res.end('not found');
  }
}
