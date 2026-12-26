// Spam guards for the forms anyone can send: the request form, sign-in and Ask.
//
// FORM_LIMIT is a Workers rate limiter keyed by the visitor's address. Turnstile is
// Cloudflare's check that a visitor is a person; it needs a small script from
// challenges.cloudflare.com, so only pages that show the check allow that one script.
// Both are optional: a site without them works as before.

import { escapeHtml as e } from './markdown.ts';

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface GuardEnv {
  FORM_LIMIT?: RateLimiter;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
}

export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';
const VERIFY_URL = `${TURNSTILE_ORIGIN}/turnstile/v0/siteverify`;
const SITE_KEY = /^[0-9A-Za-z_-]{10,100}$/;

export function visitorKey(request: Request): string {
  return request.headers.get('cf-connecting-ip') || 'unknown';
}

/** True when the limiter lets this key through. A limiter that fails lets it through: the guards slow abuse, and must never break a page. */
export async function underLimit(limiter: RateLimiter | undefined, key: string): Promise<boolean> {
  if (!limiter) return true;
  try {
    return (await limiter.limit({ key })).success;
  } catch {
    return true;
  }
}

/** True when the visitor may send another form now. A limiter that fails lets the form through. */
export function underFormLimit(env: GuardEnv, request: Request, form: string): Promise<boolean> {
  return underLimit(env.FORM_LIMIT, `${form}:${visitorKey(request)}`);
}

/** The Turnstile site key, when the check is turned on. */
export function turnstileKey(env: GuardEnv): string | null {
  return env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY && SITE_KEY.test(env.TURNSTILE_SITE_KEY) ? env.TURNSTILE_SITE_KEY : null;
}

/** The check, placed inside a form just before its button. A quiet one shows only to a visitor it has to ask something. */
export function turnstileField(siteKey: string, quiet = false): string {
  return `<div class="cf-turnstile" data-sitekey="${e(siteKey)}" data-theme="light" data-size="flexible"${quiet ? ' data-appearance="interaction-only"' : ''}></div>
<script src="${TURNSTILE_ORIGIN}/turnstile/v0/api.js" async defer></script>
<noscript><p class="callout" style="margin:0">This form uses a quick check that you're a person, and the check needs JavaScript. Please turn JavaScript on for this site, or contact the manager another way.</p></noscript>`;
}

export const TURNSTILE_PROBLEM = "The check that you're a person didn't finish. Wait for it to show a check mark, then send again.";
export const FORM_LIMIT_PROBLEM = "You've sent several forms in the last minute. Please wait a minute, then send again.";

/**
 * Asks Cloudflare whether the form's Turnstile token is good. Fails closed: if Cloudflare
 * can't be reached, the form isn't accepted and the visitor can try again.
 */
export async function passesTurnstile(env: GuardEnv, request: Request, form: FormData, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!turnstileKey(env)) return true;
  const token = String(form.get('cf-turnstile-response') || '');
  if (!token || token.length > 2048) return false;
  try {
    const body = new FormData();
    body.append('secret', env.TURNSTILE_SECRET!);
    body.append('response', token);
    const ip = request.headers.get('cf-connecting-ip');
    if (ip) body.append('remoteip', ip);
    const res = await fetcher(VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return false;
    const outcome = (await res.json()) as { success?: boolean; hostname?: string };
    return outcome.success === true && (!outcome.hostname || outcome.hostname === new URL(request.url).hostname);
  } catch {
    return false;
  }
}
