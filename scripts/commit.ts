// Which commit of Porchlight a site is built from, for the Accounts page (docs/accounts.md).

import { execFileSync } from 'node:child_process';

/**
 * The commit a folder is a checkout of, and when it was made. Undefined when the folder isn't the top
 * of a checkout: a downloaded zip, or a copy kept inside another repository, whose commit isn't ours.
 */
export function commitOf(folder: string): { id: string; at: string } | undefined {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    if (git('rev-parse', '--show-cdup')) return undefined;
    const [id, at] = git('log', '-1', '--format=%H %cI').split(' ');
    return { id, at: new Date(at).toISOString() };
  } catch {
    return undefined;
  }
}
