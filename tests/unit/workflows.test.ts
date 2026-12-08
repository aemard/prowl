// @vitest-environment node
/**
 * Prowl is a public repository, where GitHub's standard hosted runners are free and unlimited.
 * Larger runners are billed and self-hosted ones need machines, so every job stays on a standard
 * Ubuntu runner (docs/decisions.md).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const dir = resolve(import.meta.dirname, '../../.github/workflows');
/** Standard GitHub-hosted Ubuntu labels; lists, groups and expressions do not match. */
const FREE_RUNNER = /^ubuntu-(latest|\d{2}\.\d{2})(-arm)?$/;

it('runs every workflow job on a free GitHub-hosted runner', () => {
  const files = readdirSync(dir).filter((file) => /\.ya?ml$/.test(file));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const yaml = readFileSync(resolve(dir, file), 'utf8');
    for (const [, label] of yaml.matchAll(/^\s*runs-on:\s*(.+?)\s*$/gm)) {
      expect({ file, label }).toEqual({ file, label: expect.stringMatching(FREE_RUNNER) });
    }
  }
});

/**
 * Dependabot may merge an Action update by itself only in workflows that hold no release
 * permission and no secret (docs/decisions.md, "Dependabot auto-merge").
 */
it('auto-merges Action updates only in workflows without release permissions or secrets', () => {
  const policy = readFileSync(resolve(dir, 'dependabot-auto-merge.yml'), 'utf8');
  const allowed = /github_actions\)\s*\n\s*allowed='([^']+)'/.exec(policy)?.[1]?.split(' ') ?? [];
  expect(allowed.length).toBeGreaterThan(0);
  for (const path of allowed) {
    const yaml = readFileSync(resolve(dir, '../..', path), 'utf8');
    expect({
      path,
      risky: /id-token: write|contents: write|secrets\.|environment:/.test(yaml),
    }).toEqual({ path, risky: false });
  }
});

/**
 * The weekly run fails (GitHub notifies the maintainer) only when what Prowl selects changed: it
 * checks the operations against the pinned copy it replaced. A merely stale pin, which GitHub's
 * description edits cause most weeks, writes a summary and stays green. The workflow stays
 * read-only: no issue, no pull request, no secret.
 */
it('fails the weekly schema check only on a change Prowl relies on, read-only', () => {
  const yaml = readFileSync(resolve(dir, 'github-schema.yml'), 'utf8');
  expect(yaml).toMatch(/PROWL_PINNED_SCHEMA: .*pinned\.graphql\n\s+run: pnpm exec vitest run/);
  expect(yaml).toMatch(/git diff --quiet -- tests\/fixtures\/github-schema\.graphql/);
  expect(yaml).not.toMatch(/exit 1/);
  expect([...yaml.matchAll(/^\s+[a-z-]+: (write|read)$/gm)].map(([line]) => line.trim())).toEqual([
    'contents: read',
  ]);
  expect(yaml).not.toMatch(/secrets\./);
});

/**
 * Any branch's workflow run can write the Actions cache, so a workflow that deploys, publishes
 * or holds a secret restores none: a poisoned cache would reach what ships.
 */
it('restores no cache in workflows that deploy, release or hold secrets', () => {
  const files = readdirSync(dir).filter((file) => /\.ya?ml$/.test(file));
  for (const file of files) {
    const yaml = readFileSync(resolve(dir, file), 'utf8');
    if (!/pages: write|id-token: write|contents: write|secrets\./.test(yaml)) continue;
    expect({ file, cache: /^(?:\s*cache:|.*actions\/cache@)/m.test(yaml) }).toEqual({
      file,
      cache: false,
    });
  }
});

/** Each top-level job of a workflow, by id, with its indented body. */
function jobs(yaml: string): Map<string, string> {
  const body = yaml.split(/^jobs:\n/m)[1] ?? '';
  return new Map(
    [...body.matchAll(/^ {2}([\w-]+):\n((?:(?: {4}.*)?\n)*)/gm)].map(([, id, block]) => [
      id ?? '',
      block ?? '',
    ]),
  );
}

/**
 * A release workflow's store job calls a reusable workflow, and a calling job cannot declare an
 * environment: its `if:` sees repository variables only, so a gate kept in the store's
 * environment reads empty and the store is always skipped. The setup guide therefore lists each
 * gate as a repository variable. The called job reads its secrets in its own environment, which
 * GitHub resolves only when the caller passes each one by name.
 */
it('gates store jobs on repository variables and passes environment secrets by name', () => {
  const guide = readFileSync(resolve(dir, '../../docs/chrome-web-store.md'), 'utf8');
  const gates = new Set<string>();
  for (const file of ['release-please.yml', 'release-tag.yml']) {
    for (const [id, job] of jobs(readFileSync(resolve(dir, file), 'utf8'))) {
      const called = /^ {4}uses: \.\/\.github\/workflows\/(.+)$/m.exec(job)?.[1];
      if (!called) continue;
      const condition = /^ {4}if: (.+)$/m.exec(job)?.[1] ?? '';
      for (const [, name] of condition.matchAll(/vars\.(\w+)/g)) gates.add(name ?? '');
      const target = readFileSync(resolve(dir, called), 'utf8');
      const secrets = [...target.matchAll(/secrets\.(\w+)/g)].map(([, name]) => name ?? '');
      if (secrets.length > 0)
        expect({ called, environment: /^ {4}environment:/m.test(target) }).toEqual({
          called,
          environment: true,
        });
      for (const name of secrets) {
        expect({ file, id, passes: job.includes(`${name}: \${{ secrets.${name} }}`) }).toEqual({
          file,
          id,
          passes: true,
        });
      }
    }
  }
  expect([...gates].sort()).toEqual(['CWS_ITEM_ID', 'EDGE_PRODUCT_ID']);
  const sections = guide.split(/^#{2,3} /m);
  for (const name of gates) {
    const section = sections.find((text) => text.includes(`| \`${name}\` |`)) ?? '';
    expect({ name, repository: /repository variables/.test(section) }).toEqual({
      name,
      repository: true,
    });
  }
});

it('rejects runners that are billed or self-hosted', () => {
  for (const label of ['ubuntu-latest', 'ubuntu-24.04', 'ubuntu-24.04-arm']) {
    expect(label).toMatch(FREE_RUNNER);
  }
  for (const label of [
    'self-hosted',
    '[self-hosted, linux]',
    'ubuntu-latest-4-cores',
    'ubuntu-24.04-16core',
    'group: large',
  ]) {
    expect(label).not.toMatch(FREE_RUNNER);
  }
});
