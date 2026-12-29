import { describe, expect, it } from 'vitest';
import { safeRedirect } from '../../src/auth/redirect';

describe('safeRedirect', () => {
  it('keeps paths on this site, with their query and hash', () => {
    expect(safeRedirect('/admin')).toBe('/admin');
    expect(safeRedirect('/hunt/georgia?animal=Deer&when=any#x')).toBe('/hunt/georgia?animal=Deer&when=any#x');
  });

  it.each([
    'https://evil.example/',
    '//evil.example/path',
    '/\\evil.example',
    '/.//evil.example.org/x',
    '/a/..//evil.example.org',
    '/%2e//evil.example.org',
    '/\t/evil.example.org',
    'javascript:alert(1)',
    'admin',
    '',
    undefined,
    42,
  ])('refuses %s', (target) => {
    expect(safeRedirect(target)).toBe('/hunt/georgia');
  });
});
