import { expect, it } from 'vitest';
import en from './locales/en.json';
import pl from './locales/pl.json';

it.each([
  ['en', en],
  ['pl', pl],
])('%s keeps public sharing and editor membership copy separate', (_, resource) => {
  for (const key of ['share.title', 'share.hintOff', 'share.liveTitle', 'members.intro', 'members.send']) {
    expect(resource).toHaveProperty(`studioPanel.${key}`, expect.any(String));
  }
});

it.each([
  ['en', en],
  ['pl', pl],
])('%s never labels inviting an editor and giving the game away the same', (_, resource) => {
  const { members, transfer } = resource.studioPanel;
  expect(members.title).not.toBe(transfer.title);
  expect(members.send).not.toBe(transfer.send);
});
