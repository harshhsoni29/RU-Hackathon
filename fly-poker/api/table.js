/** Vercel Function for /table-api/*. The public table is clock-driven; Redis holds crowd counts. */
import { getTableServer } from '../table-server.mjs';

export const config = { maxDuration: 15 };

export default function handler(req, res) {
  const host = req.headers.host || 'localhost';
  const url = new URL(req.url || '/', `https://${host}`);
  const routed = url.searchParams.get('path');
  if (routed) url.pathname = `/table-api/${routed}`;
  else if (url.pathname.startsWith('/api/table')) {
    const rest = url.pathname.slice('/api/table'.length).replace(/^\//, '') || 'now';
    url.pathname = `/table-api/${rest}`;
  }
  if (!getTableServer().handle(req, res, url)) {
    res.statusCode = 404;
    res.end('not found');
  }
}
