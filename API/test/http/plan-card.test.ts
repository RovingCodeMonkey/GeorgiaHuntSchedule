/** The plan card's own script, run against a stand-in page: who may fill it in, and where its one link may go. */
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { renderPlanCardHtml } from '../../src/http/mcp/plan-card.js';

interface FakeElement {
  href?: string;
  hidden: boolean;
  textContent: string;
}

function openCard(): {
  readonly element: (id: string) => FakeElement;
  readonly send: (data: Record<string, unknown>, from?: 'host' | 'other') => void;
} {
  const elements = new Map<string, FakeElement>();
  const element = (id: string): FakeElement => {
    const known = elements.get(id);
    if (known) return known;
    const made = {
      hidden: true,
      textContent: '',
      addEventListener: () => undefined,
      removeAttribute(this: FakeElement) {
        delete this.href;
      },
    };
    elements.set(id, made);
    return made;
  };
  const host = { postMessage: () => undefined };
  let onMessage: ((event: { source: unknown; data: unknown }) => void) | null = null;
  const script = renderPlanCardHtml().split('<script>')[1]?.split('</script>')[0] ?? '';
  runInNewContext(script, {
    URL,
    window: {
      parent: host,
      addEventListener: (_type: string, listener: typeof onMessage) => {
        onMessage = listener;
      },
    },
    document: { getElementById: element, documentElement: { setAttribute: () => undefined } },
  });
  return {
    element,
    send: (data, from = 'host') => {
      onMessage?.({
        source: from === 'host' ? host : {},
        data: {
          jsonrpc: '2.0',
          method: 'ui/notifications/tool-result',
          params: { structuredContent: { season: 2026, items: [], ...data } },
        },
      });
    },
  };
}

describe('the plan card', () => {
  it('is filled in only by the assistant that frames it', () => {
    const card = openCard();
    card.send({}, 'other');
    expect(card.element('title').textContent).toBe('');
    card.send({});
    expect(card.element('title').textContent).toBe('Hunt plan (2026)');
  });

  it('links to a page, never to a script or an insecure address', () => {
    const card = openCard();
    card.send({ review_url: 'https://hunts.example.org/hunt/georgia#plan=1' });
    expect(card.element('open-site')).toMatchObject({
      hidden: false,
      href: 'https://hunts.example.org/hunt/georgia#plan=1',
    });

    for (const review_url of [
      'javascript:alert(1)',
      'data:text/html,x',
      'http://hunts.example.org/',
      'plan',
      7,
      null,
    ]) {
      card.send({ review_url });
      expect(card.element('open-site').hidden, String(review_url)).toBe(true);
      expect(card.element('open-site').href, String(review_url)).toBeUndefined();
    }

    card.send({ review_url: 'http://localhost:5173/hunt/georgia' });
    expect(card.element('open-site').hidden).toBe(false);
  });
});
