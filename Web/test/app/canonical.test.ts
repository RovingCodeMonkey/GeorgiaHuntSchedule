import { afterEach, describe, expect, it } from 'vitest';
import { dropCanonicalOnUse } from '../../src/app/canonical';

const canonical = () => document.querySelector('link[rel="canonical"]');

describe('dropCanonicalOnUse', () => {
  afterEach(() => {
    canonical()?.remove();
  });

  it.each(['pointerdown', 'keydown'])('keeps the address for search engines until the first %s', (event) => {
    const link = document.createElement('link');
    link.rel = 'canonical';
    link.href = 'https://hunts.example.org/hunt/georgia';
    document.head.append(link);
    dropCanonicalOnUse();
    expect(canonical()).not.toBeNull();
    window.dispatchEvent(new Event(event));
    expect(canonical()).toBeNull();
  });
});
