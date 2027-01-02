/** The icon of a file by its name, for the full page. The pictures are one file, `file-icons.svg`. */
import icons from '../../assets/file-icons.svg';

/**
 * Icon name -> the file names and endings it is for. To add one, copy its SVG from Material Icon
 * Theme into the file as a `symbol`.
 */
export const ICONS = {
  astro: 'astro',
  audio: 'mp3',
  c: 'c',
  cmake: 'cmakelists.txt',
  console: 'sh bash zsh',
  cpp: 'cpp cc',
  csharp: 'cs',
  css: 'css',
  dart: 'dart',
  database: 'sql',
  docker: 'dockerfile docker-compose.yml',
  document: 'txt',
  editorconfig: '.editorconfig',
  elixir: 'ex exs',
  font: 'woff woff2 ttf',
  gemfile: 'gemfile',
  git: '.gitignore .gitattributes',
  go: 'go',
  'go-mod': 'go.mod go.sum',
  graphql: 'graphql gql',
  h: 'h',
  hpp: 'hpp',
  html: 'html htm',
  image: 'png jpg jpeg gif webp avif ico',
  java: 'java',
  javascript: 'js cjs mjs',
  json: 'json jsonc json5',
  jupyter: 'ipynb',
  kotlin: 'kt kts',
  less: 'less',
  license: 'license license.md',
  lock: 'lock',
  lua: 'lua',
  makefile: 'makefile',
  markdown: 'md',
  mdx: 'mdx',
  nodejs: 'package.json package-lock.json .nvmrc',
  npm: '.npmrc',
  'objective-c': 'm',
  'objective-cpp': 'mm',
  pdf: 'pdf',
  php: 'php',
  powershell: 'ps1',
  prisma: 'prisma',
  proto: 'proto',
  python: 'py pyi',
  r: 'r',
  react: 'jsx',
  react_ts: 'tsx',
  readme: 'readme.md',
  ruby: 'rb erb',
  rust: 'rs',
  sass: 'scss sass',
  scala: 'scala',
  settings: 'ini',
  svelte: 'svelte',
  svg: 'svg',
  swift: 'swift',
  table: 'csv tsv',
  terraform: 'tf tfvars',
  'test-js': 'test.js spec.js',
  'test-jsx': 'test.tsx spec.tsx test.jsx spec.jsx',
  'test-ts': 'test.ts spec.ts',
  toml: 'toml',
  tsconfig: 'tsconfig.json',
  tune: 'env',
  typescript: 'ts mts cts',
  'typescript-def': 'd.ts',
  video: 'mp4',
  vue: 'vue',
  xml: 'xml',
  yaml: 'yml yaml',
  yarn: 'yarn.lock',
  zip: 'zip gz',
};

const BY_NAME = new Map(
  Object.entries(ICONS).flatMap(([icon, names]) => names.split(' ').map((name) => [name, icon])),
);

/** By the whole name, else by its longest known ending (`test.ts` before `ts`). */
export function iconFor(path: string): string {
  const parts = path
    .slice(path.lastIndexOf('/') + 1)
    .toLowerCase()
    .split('.');
  for (let from = 0; from < parts.length; from++) {
    const icon = BY_NAME.get(parts.slice(from).join('.'));
    if (icon) return icon;
  }
  return 'document';
}

/** Decorative: the name beside it says what the file is. */
export function FileIcon({ path }: { path: string }) {
  return (
    <svg class="file-icon" width="16" height="16" aria-hidden="true">
      <use href={`${icons}#${iconFor(path)}`} />
    </svg>
  );
}
