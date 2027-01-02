/** `GET /repos/{o}/{r}/pulls/{n}/files` entries, for unit tests and the E2E mock. */
export const DIFF_SHA = 'd'.repeat(40);

const fileNode = (filename: string, patch?: string, overrides: Record<string, unknown> = {}) => {
  const count = (sign: string) =>
    patch?.split('\n').filter((line) => line.startsWith(sign)).length ?? 0;
  return {
    filename,
    status: 'modified',
    additions: count('+'),
    deletions: count('-'),
    patch,
    contents_url: `https://api.github.com/repos/acme/web/contents/${filename}?ref=${DIFF_SHA}`,
    ...overrides,
  };
};

/** Two changed files with a diff (lines 41 and 42 of the first are new), and a binary one. */
export const changedFiles = () => [
  fileNode(
    'src/checkout/session.ts',
    `@@ -38,9 +38,10 @@ export function useCheckout(cart: Cart) {
   const api = useApi();
   const [session, setSession] = useState<Session>();
 
-  const totals = reduceCart(cart.lines);
-  const session = api.sessions.create({ totals });
+  useEffect(() => {
+    void api.sessions.create({ cart: cart.id }).then(setSession);
+  }, [api, cart.id]);
 
   return {
     session,`,
  ),
  fileNode(
    'src/checkout/reducers.ts',
    `@@ -1,12 +1,8 @@
-import { sum } from './math';
 import type { CartLine } from './types';
 
-/** Totals of the legacy cart. */
-export function reduceCart(lines: CartLine[]) {
-  return { amount: sum(lines.map((line) => line.price)) };
-}
-
 export function countLines(lines: CartLine[]) {
+  // Kept for the badge in the header.
   return lines.length;
 }
\\ No newline at end of file`,
  ),
  fileNode('docs/checkout.png', undefined, {
    status: 'renamed',
    previous_filename: 'docs/flow.png',
  }),
];

/** The `data` of `ProwlViewedFiles`, with `paths` marked as viewed. */
export const viewedResponse = (paths: string[], endCursor: string | null = null) => ({
  node: {
    files: {
      pageInfo: { hasNextPage: endCursor !== null, endCursor },
      nodes: paths.map((path) => ({ path, viewerViewedState: 'VIEWED' })),
    },
  },
});

/** The `data` of `ProwlCommits`: three commits, the first one reviewed. */
export const commitsResponse = (reviewed: string | null = 'a'.repeat(40)) => ({
  node: {
    commits: {
      nodes: [
        { commit: { oid: 'a'.repeat(40), messageHeadline: 'Read totals from the API' } },
        { commit: { oid: 'b'.repeat(40), messageHeadline: 'Remove the cart reducers' } },
        { commit: { oid: DIFF_SHA, messageHeadline: 'Create the session once' } },
      ],
    },
    viewerLatestReview: reviewed && { commit: { oid: reviewed } },
  },
});
