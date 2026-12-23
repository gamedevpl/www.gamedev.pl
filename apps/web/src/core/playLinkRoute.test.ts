import { describe, expect, it } from 'vitest';
import { canonicalPath, parsePathRoute } from './router.js';

describe('app play link route', () => {
  it('opens as the embed player, and keeps its address', () => {
    expect(parsePathRoute('/api/draft-play/open/bawidev')).toEqual({ view: 'embed', slug: 'bawidev' });
    expect(canonicalPath('/api/draft-play/open/bawidev')).toBeNull();
    expect(parsePathRoute('/api/draft-play/open/-bad')).toEqual({ view: 'notFound' });
  });
});
