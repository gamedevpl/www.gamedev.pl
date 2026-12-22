import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { consentHtml } from './oauth-consent.js';

function render(lang: 'pl' | 'en' = 'en'): JSDOM {
  const html = consentHtml({
    lang,
    redirectUri: 'https://www.gamedev.pl/oauth/app-callback',
    clientId: 'gamedev-studio-app',
    codeChallenge: 'c'.repeat(43),
    scope: 'creator',
    consentToken: 't',
  });
  return new JSDOM(html, { runScripts: 'dangerously', url: 'https://www.gamedev.pl/oauth/authorize' });
}

function submitWith(dom: JSDOM, value: 'approve' | 'deny'): { form: HTMLFormElement; event: Event } {
  const doc = dom.window.document;
  const form = doc.getElementById('consent-form') as HTMLFormElement;
  const button = form.querySelector(`button[value="${value}"]`) as HTMLButtonElement;
  const event = new dom.window.SubmitEvent('submit', { cancelable: true, submitter: button });
  form.dispatchEvent(event);
  return { form, event };
}

describe('consent page submit', () => {
  it('locks both buttons and keeps the pressed action after Approve', () => {
    const dom = render('pl');
    const { form, event } = submitWith(dom, 'approve');
    expect(event.defaultPrevented).toBe(false);
    const buttons = [...form.querySelectorAll('button')] as HTMLButtonElement[];
    expect(buttons.every((b) => b.disabled)).toBe(true);
    expect(buttons[0].textContent).toBe('Zatwierdzanie…');
    const data = new dom.window.FormData(form);
    expect(data.getAll('action')).toEqual(['approve']);
  });

  it('ignores a second submit while the first is on its way', () => {
    const dom = render();
    submitWith(dom, 'approve');
    const { event } = submitWith(dom, 'approve');
    expect(event.defaultPrevented).toBe(true);
  });

  it('restores the buttons when the page comes back from the back-forward cache', () => {
    const dom = render();
    const { form } = submitWith(dom, 'deny');
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pageshow', { persisted: true }));
    const buttons = [...form.querySelectorAll('button')] as HTMLButtonElement[];
    expect(buttons.some((b) => b.disabled)).toBe(false);
    expect(buttons[0].textContent).toBe('Approve');
    expect(form.querySelectorAll('[data-submitter-copy]')).toHaveLength(0);
  });

  it('still submits as a plain form without a submitter (no JS lock)', () => {
    const dom = render();
    const form = dom.window.document.getElementById('consent-form') as HTMLFormElement;
    form.dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    expect([...form.querySelectorAll('button')].some((b) => (b as HTMLButtonElement).disabled)).toBe(false);
  });
});
