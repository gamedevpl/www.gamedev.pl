import { describe, expect, it } from 'vitest';
import { parseStepUpPage, stepUpReturnUrl } from './stepUpPageRequest.js';

const origin = 'https://www.gamedev.pl';
const callback = encodeURIComponent(`${origin}/oauth/app-callback`);

describe('app step-up page', () => {
  it('accepts only the app callback as the return address', () => {
    expect(parseStepUpPage(`?action=game.delete&resource=sky&redirect=${callback}`, origin)).toMatchObject({
      action: 'game.delete',
      resource: 'sky',
    });
    for (const redirect of [
      'https://evil.example/oauth/app-callback',
      `${origin}/oauth/app-callback/x`,
      `${origin}/`,
    ]) {
      expect(
        parseStepUpPage(`?action=game.delete&resource=sky&redirect=${encodeURIComponent(redirect)}`, origin),
      ).toBeNull();
    }
  });

  it('refuses unknown actions and missing resources', () => {
    expect(parseStepUpPage(`?action=admin.all&resource=sky&redirect=${callback}`, origin)).toBeNull();
    expect(parseStepUpPage(`?action=game.delete&redirect=${callback}`, origin)).toBeNull();
  });

  it('carries an opaque account hint and refuses a malformed one', () => {
    const base = `?action=game.delete&resource=sky&redirect=${callback}`;
    expect(parseStepUpPage(`${base}&account=AbC_-0123456789xyzQRS`, origin)?.account).toBe('AbC_-0123456789xyzQRS');
    expect(parseStepUpPage(base, origin)?.account).toBeUndefined();
    for (const account of ['short', 'ada@example.com', 'g:ada', 'x'.repeat(40)]) {
      expect(parseStepUpPage(`${base}&account=${encodeURIComponent(account)}`, origin)).toBeNull();
    }
  });

  it('returns the grant in the fragment', () => {
    const request = parseStepUpPage(`?action=game.delete&resource=sky&redirect=${callback}`, origin)!;
    expect(stepUpReturnUrl(request, 'abc')).toBe(
      `${origin}/oauth/app-callback#step_up=abc&action=game.delete&resource=sky`,
    );
  });
});
