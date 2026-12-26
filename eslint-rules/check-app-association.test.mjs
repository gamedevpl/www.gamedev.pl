import { describe, expect, it } from 'vitest';
import { associationProblems } from '../infra/check-app-association.mjs';

const expected = { appId: 'TEAM123456.pl.gamedev.studio', androidPackage: 'pl.gamedev.studio' };

const ours = {
  aasa: {
    applinks: { apps: [], details: [{ appID: expected.appId, paths: ['/oauth/app-callback'] }] },
    webcredentials: { apps: [expected.appId] },
  },
  assetlinks: [{ target: { namespace: 'android_app', package_name: 'pl.gamedev.studio' } }],
};

describe('app association check', () => {
  it('accepts the files our origin generates', () => {
    expect(associationProblems(ours, expected)).toEqual([]);
  });

  it("flags Firebase Hosting's generated files that list no Studio app", () => {
    const hosting = { aasa: { applinks: { apps: [], details: [] } }, assetlinks: [] };
    expect(associationProblems(hosting, expected)).toEqual([
      'apple-app-site-association: applinks does not list TEAM123456.pl.gamedev.studio',
      'apple-app-site-association: webcredentials does not list TEAM123456.pl.gamedev.studio',
      'assetlinks.json: no entry for pl.gamedev.studio',
    ]);
  });

  it('checks only the platforms that have an id configured', () => {
    const hosting = { aasa: {}, assetlinks: [] };
    expect(associationProblems(hosting, { appId: undefined, androidPackage: undefined })).toEqual([]);
  });
});
