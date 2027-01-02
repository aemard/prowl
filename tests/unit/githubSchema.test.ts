// @vitest-environment node
/**
 * Contract test: every GraphQL operation Prowl sends is valid against GitHub's published schema
 * (`tests/fixtures/github-schema.graphql`, refreshed by `pnpm schema:update`). The E2E mock
 * answers whatever it is asked, so only this catches a misspelt field, a wrong argument type or a
 * field GitHub removed. Deprecated fields fail too: GitHub announces removals by deprecating.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildSchema,
  type GraphQLSchema,
  getNamedType,
  isEnumType,
  NoDeprecatedCustomRule,
  parse,
  specifiedRules,
  TypeInfo,
  validate,
  visit,
  visitWithTypeInfo,
} from 'graphql';
import { describe, expect, it } from 'vitest';
import { SEARCH_QUERY, TEAM_SEARCH_QUERY, withoutStacks } from '../../src/lib/github/queries';

const modules = import.meta.glob<Record<string, unknown>>(
  ['../../src/lib/github/**/*.ts', '!**/*.test.ts', '!**/*.test-support.ts'],
  { eager: true },
);
const sources = import.meta.glob<string>(
  ['../../src/lib/github/**/*.ts', '!**/*.test.ts', '!**/*.test-support.ts'],
  { query: '?raw', import: 'default', eager: true },
);

// GitHub's schema breaks a rule graphql 17 added (deprecated fields of an interface); it is not ours to fix.
const load = (path: string) => buildSchema(readFileSync(path, 'utf8'), { assumeValid: true });
const schema = load(resolve(import.meta.dirname, '../fixtures/github-schema.graphql'));
/**
 * The weekly workflow (`.github/workflows/github-schema.yml`) downloads the live schema over the
 * fixture and points this at the pinned copy it replaced.
 */
const pinnedPath = process.env.PROWL_PINNED_SCHEMA;

/**
 * What `document` relies on, field by field: `Parent.field: Type`, the types of the arguments it
 * passes and, for an enum, its values. Descriptions are left out, so they may change freely.
 */
function selectedFields(target: GraphQLSchema, document: string): string[] {
  const info = new TypeInfo(target);
  const fields = new Set<string>();
  visit(
    parse(document),
    visitWithTypeInfo(info, {
      Field(node) {
        const parent = info.getParentType()?.name ?? '?';
        const field = info.getFieldDef();
        const args = (node.arguments ?? []).map(
          ({ name }) =>
            `${name.value}: ${field?.args.find((arg) => arg.name === name.value)?.type}`,
        );
        const named = field && getNamedType(field.type);
        const values = isEnumType(named)
          ? ` = ${named.getValues().map((value) => value.name)}`
          : '';
        fields.add(`${parent}.${node.name.value}(${args}): ${field?.type ?? 'missing'}${values}`);
      },
    }),
  );
  return [...fields].sort();
}

/** Every exported operation document by export name (two exports can share an operation). */
const operations = new Map<string, string>();
const names = new Set<string>();
for (const exported of Object.values(modules)) {
  for (const [key, value] of Object.entries(exported)) {
    if (typeof value !== 'string') continue;
    const name = /^\s*(?:query|mutation)\s+(\w+)/.exec(value)?.[1];
    if (!name) continue;
    operations.set(key, value);
    names.add(name);
  }
}
// The searches sent once GitHub drops its stack fields (`fetchSearch.ts`) are built, not exported.
for (const [key, query] of Object.entries({ SEARCH_QUERY, TEAM_SEARCH_QUERY }))
  operations.set(`withoutStacks(${key})`, withoutStacks(query));

describe('GraphQL operations against the GitHub schema', () => {
  it('exports every operation written in src/lib/github', () => {
    const written = Object.values(sources).flatMap((source) =>
      [...source.matchAll(/\b(?:query|mutation)\s+(Prowl\w+)/g)].map(([, name]) => name),
    );
    expect(written.length).toBeGreaterThan(10);
    // The review mutations are built from a name, so the source scan cannot see them.
    expect([...names]).toEqual(
      expect.arrayContaining([...written, 'ProwlApprove', 'ProwlRequestChanges']),
    );
  });

  it('strips the stack fields from both searches', () => {
    for (const key of ['SEARCH_QUERY', 'TEAM_SEARCH_QUERY'])
      expect(operations.get(`withoutStacks(${key})`)).not.toMatch(/stackEntry/);
  });

  it.each([...operations])('%s is valid and uses no deprecated field', (_, document) => {
    const errors = validate(schema, parse(document), [...specifiedRules, NoDeprecatedCustomRule]);
    expect(errors.map((error) => error.message)).toEqual([]);
  });

  // Only in the weekly run: a field Prowl selects that changed type, arguments or enum values.
  it.runIf(pinnedPath).each([...operations])(
    '%s selects the fields it was written for',
    (_, document) => {
      const pinned = load(pinnedPath ?? '');
      expect(selectedFields(schema, document)).toEqual(selectedFields(pinned, document));
    },
  );

  it('describes a selected field by type, passed arguments and enum values', () => {
    expect(
      selectedFields(schema, 'query X { viewer { login pullRequests(first: 1) { totalCount } } }'),
    ).toEqual([
      'PullRequestConnection.totalCount(): Int!',
      'Query.viewer(): User!',
      'User.login(): String!',
      'User.pullRequests(first: Int): PullRequestConnection!',
    ]);
    expect(
      selectedFields(schema, 'query X { viewer { pullRequests(first: 1) { nodes { state } } } }'),
    ).toContain('PullRequest.state(): PullRequestState! = CLOSED,MERGED,OPEN');
  });

  it('fails an operation that selects a field GitHub does not have', () => {
    const errors = validate(schema, parse('query X { viewer { login notAField } }'));
    expect(errors.map((error) => error.message)).toEqual([
      'Cannot query field "notAField" on type "User".',
    ]);
  });
});
