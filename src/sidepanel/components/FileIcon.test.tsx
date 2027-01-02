import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICONS, iconFor } from './FileIcon';

describe('FileIcon', () => {
  it('goes by the whole name, then the longest ending it knows', () => {
    expect(iconFor('package.json')).toBe('nodejs');
    expect(iconFor('docker/Dockerfile')).toBe('docker');
    expect(iconFor('src/cart.test.ts')).toBe('test-ts');
    expect(iconFor('src/cart.store.ts')).toBe('typescript');
    expect(iconFor('.github/workflows/ci.YML')).toBe('yaml');
    expect(iconFor('bin/run')).toBe('document');
  });

  it('has a picture for each, and no picture for none', () => {
    const file = readFileSync(resolve(import.meta.dirname, '../../assets/file-icons.svg'), 'utf8');
    const drawn = [...file.matchAll(/<symbol id="([^"]+)"/g)].map(([, id]) => id);
    expect(drawn.sort()).toEqual(Object.keys(ICONS).sort());
  });
});
