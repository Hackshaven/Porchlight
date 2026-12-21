// Porchlight: the Worker that serves a neighborhood association's site.
// Phase 0 serves the public "porch": home page, house explorer, questions,
// paint colors and the community's own pages, all from the community pack.

import packJson from './generated/pack.json' with { type: 'json' };
import type { Pack } from './types.ts';
import { customPage, explorer, faq, notFound, paint, porch } from './render.ts';

const pack = packJson as unknown as Pack;

export interface Env {
  // Phase 1: DB (D1), PUBLIC_FILES and RECORDS (R2), AI, and the Access settings.
}

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data:",
    "script-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300', ...SECURITY_HEADERS },
  });
}

function svg(body: string): Response {
  return new Response(body, {
    headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=3600', ...SECURITY_HEADERS },
  });
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', ...SECURITY_HEADERS },
  });
}

/** The parts of the pack that are safe to hand to anyone, for apps and AI helpers. */
function publicPack(p: Pack) {
  return {
    community: { name: p.community.name, place: p.community.place, homeTypes: p.community.homeTypes },
    maintenance: p.maintenance,
    paint: p.paint,
    timeline: p.timeline,
  };
}

export function handle(request: Request): Response {
  const url = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY_HEADERS } });
  }
  const path = url.pathname.replace(/\/+$/, '') || '/';
  switch (path) {
    case '/':
      return html(porch(pack));
    case '/explorer':
      return html(explorer(pack, url));
    case '/faq':
      return html(faq(pack, url));
    case '/paint': {
      const page = paint(pack);
      return page ? html(page) : html(notFound(pack), 404);
    }
    case '/logo.svg':
    case '/hero.svg': {
      const art = pack.assets?.[path === '/logo.svg' ? 'logo' : 'hero'];
      return art ? svg(art) : html(notFound(pack), 404);
    }
    case '/api/pack':
      return json(publicPack(pack));
    case '/healthz':
      return new Response('ok', { headers: { 'cache-control': 'no-store' } });
  }
  const custom = /^\/p\/([a-z0-9-]{1,64})$/.exec(path);
  if (custom) {
    const page = customPage(pack, custom[1]);
    if (page) return html(page);
  }
  return html(notFound(pack), 404);
}

export default {
  async fetch(request: Request, _env: Env, _ctx: ExecutionContext): Promise<Response> {
    return handle(request);
  },
} satisfies ExportedHandler<Env>;
