// The list of people Cloudflare Access lets sign in: one reusable Access policy, which the app can
// keep in step with its accounts (docs/accounts.md). It takes a key that opens that one policy and
// nothing else in the Cloudflare account. Being on this list only gets someone as far as the site.
// What they open there is src/roles.ts.
// API: https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/policies/

export interface SignInListEnv {
  ACCESS_ACCOUNT_ID?: string;
  ACCESS_POLICY_ID?: string;
  ACCESS_POLICY_TOKEN?: string;
}

/**
 * Who is on it, or why that isn't known. `out` holds the addresses it names and keeps out. `wider` means it
 * also lets in people by other rules, and `stricter` that it asks for more than being on it.
 */
export type ListState = { emails: string[]; out: string[]; wider: boolean; stricter: boolean } | { problem: string };
export type ListChange = 'done' | 'already' | { problem: string };

type Rule = Record<string, unknown>;
interface Policy {
  name: string;
  decision: string;
  include: Rule[];
  exclude?: Rule[];
  require?: Rule[];
  [setting: string]: unknown;
}

/** What Cloudflare works out itself. Everything else goes back as it came, since saving a policy clears what's left out. */
const WORKED_OUT = ['id', 'uid', 'account_id', 'app_count', 'reusable', 'created_at', 'updated_at'];

const emailIn = (rule: Rule): string | null => {
  const email = (rule.email as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase() : null;
};
const named = (rules: Rule[] | undefined) => (rules || []).map(emailIn).filter((x) => x !== null);

const REFUSED: Record<number, string> = {
  401: "Cloudflare didn't accept the key. It may have been deleted or have run out.",
  403: "Cloudflare didn't accept the key. It may have run out, or it may be for a different list.",
  404: "Cloudflare has no list with that id. Check the site's ACCESS_POLICY_ID setting.",
  429: 'Cloudflare is busy. Try again in a few minutes.',
};
const NO_ANSWER = "Cloudflare didn't answer. Try again in a few minutes.";

export class SignInList {
  private url: string;
  private token: string;
  private log: (data: Record<string, unknown>) => void;

  constructor(account: string, policy: string, token: string, log: (data: Record<string, unknown>) => void) {
    this.url = `https://api.cloudflare.com/client/v4/accounts/${account}/access/policies/${policy}`;
    this.token = token;
    this.log = log;
  }

  private async call(policy?: Policy): Promise<Policy | { problem: string }> {
    const step = policy ? 'save' : 'read';
    try {
      const res = await fetch(this.url, {
        method: policy ? 'PUT' : 'GET',
        headers: { authorization: `Bearer ${this.token}`, ...(policy ? { 'content-type': 'application/json' } : {}) },
        ...(policy ? { body: JSON.stringify(policy) } : {}),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => null)) as { success?: boolean; result?: Policy } | null;
      if (res.ok && body?.success && Array.isArray(body.result?.include)) return body.result;
      // The number alone: an answer could repeat addresses from the list.
      this.log({ event: 'signin-list', step, status: res.status });
      return { problem: REFUSED[res.status] || `Cloudflare answered with an error (${res.status}). Try again in a few minutes.` };
    } catch (err) {
      this.log({ event: 'signin-list', step, reason: err instanceof Error ? err.name : 'unknown' });
      return { problem: NO_ANSWER };
    }
  }

  /** The list as it stands. Only an Allow policy is a sign-in list, so any other kind is left alone. */
  private async policy(): Promise<Policy | { problem: string }> {
    const p = await this.call();
    if ('problem' in p) return p as { problem: string };
    return p.decision === 'allow' ? p : { problem: "The policy in the site's ACCESS_POLICY_ID setting isn't an Allow policy, so the site won't change it." };
  }

  async read(): Promise<ListState> {
    const p = await this.policy();
    if ('problem' in p) return p as { problem: string };
    const emails = named(p.include);
    const out = named(p.exclude);
    return { emails: [...new Set(emails)], out, wider: emails.length < p.include.length, stricter: out.length < (p.exclude || []).length || Boolean(p.require?.length) };
  }

  private async save(p: Policy, include: Rule[]): Promise<Policy | { problem: string }> {
    const body = Object.fromEntries(Object.entries(p).filter(([k, v]) => !WORKED_OUT.includes(k) && v !== null)) as Policy;
    return this.call({ ...body, include });
  }

  async add(email: string): Promise<ListChange> {
    const p = await this.policy();
    if ('problem' in p) return p as { problem: string };
    if (named(p.exclude).includes(email)) return { problem: 'Cloudflare\'s list has this address under "Exclude", which keeps it out. Take it off there first.' };
    if (named(p.include).includes(email)) return 'already';
    const saved = await this.save(p, [...p.include, { email: { email } }]);
    if ('problem' in saved) return saved as { problem: string };
    return named(saved.include).includes(email) ? 'done' : { problem: "Cloudflare answered, but the address isn't on the list." };
  }

  async remove(email: string): Promise<ListChange> {
    const p = await this.policy();
    if ('problem' in p) return p as { problem: string };
    const include = p.include.filter((r) => emailIn(r) !== email);
    if (include.length === p.include.length) return 'already';
    if (!include.length) return { problem: "This is the only address on Cloudflare's list, and a list can't be empty." };
    const saved = await this.save(p, include);
    if ('problem' in saved) return saved as { problem: string };
    return named(saved.include).includes(email) ? { problem: 'Cloudflare answered, but the address is still on the list.' } : 'done';
  }
}

/** The list, when the site has a key for it. */
export function signInList(env: SignInListEnv, log: (data: Record<string, unknown>) => void): SignInList | null {
  const [account, policy, token] = [env.ACCESS_ACCOUNT_ID, env.ACCESS_POLICY_ID, env.ACCESS_POLICY_TOKEN].map((v) => (v || '').trim());
  if (!/^[0-9a-f]{32}$/i.test(account) || !/^[0-9a-f-]{32,36}$/i.test(policy) || !token) return null;
  return new SignInList(account, policy, token, log);
}
