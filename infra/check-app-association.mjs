#!/usr/bin/env node
// Checks that the public host serves our own app association files, not Firebase
// Hosting's generated ones (infra/firebase/firebase.json, appAssociation). Without
// them the Studio app's HTTPS sign-in callback stops opening the app.
//
// Usage: IOS_TEAM_ID=… IOS_BUNDLE_ID=… ANDROID_PACKAGE_NAME=… \
//   node infra/check-app-association.mjs [origin]

export function associationProblems({ aasa, assetlinks }, { appId, androidPackage }) {
  const problems = [];
  if (appId) {
    const details = Array.isArray(aasa?.applinks?.details) ? aasa.applinks.details : [];
    const linked = details.some((entry) => entry?.appID === appId || entry?.appIDs?.includes?.(appId));
    if (!linked) problems.push(`apple-app-site-association: applinks does not list ${appId}`);
    const credentials = Array.isArray(aasa?.webcredentials?.apps) ? aasa.webcredentials.apps : [];
    if (!credentials.includes(appId))
      problems.push(`apple-app-site-association: webcredentials does not list ${appId}`);
  }
  if (androidPackage) {
    const entries = Array.isArray(assetlinks) ? assetlinks : [];
    if (!entries.some((entry) => entry?.target?.package_name === androidPackage))
      problems.push(`assetlinks.json: no entry for ${androidPackage}`);
  }
  return problems;
}

async function fetchJson(url) {
  const response = await fetch(url, { redirect: 'error', headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

async function main() {
  const origin = (process.argv[2] ?? 'https://www.gamedev.pl').replace(/\/$/, '');
  const teamId = process.env.IOS_TEAM_ID?.trim();
  const bundleId = process.env.IOS_BUNDLE_ID?.trim();
  const expected = {
    appId: teamId && bundleId ? `${teamId}.${bundleId}` : undefined,
    androidPackage: process.env.ANDROID_PACKAGE_NAME?.trim() || undefined,
  };
  if (!expected.appId && !expected.androidPackage) {
    console.log('check-app-association: no app ids configured, nothing to check.');
    return;
  }
  const [aasa, assetlinks] = await Promise.all([
    fetchJson(`${origin}/.well-known/apple-app-site-association`),
    fetchJson(`${origin}/.well-known/assetlinks.json`),
  ]);
  const problems = associationProblems({ aasa, assetlinks }, expected);
  if (problems.length > 0) {
    console.error(`App association files on ${origin}:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(`check-app-association: ${origin} lists the Studio app in both files.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`check-app-association: ${error.message}`);
    process.exit(1);
  });
}
