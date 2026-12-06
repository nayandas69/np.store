import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReleaseFeed } from '../src/lib/releases.ts';
import type { Project } from '../src/lib/types.ts';

const project = (name: string, extra: Partial<Project> = {}): Project => ({
  id: `github:maker:${name}`,
  source: 'github',
  owner: 'maker',
  slug: name,
  name,
  description: '',
  url: `https://github.com/maker/${name}`,
  ...extra,
});

const atom = (entries: { tag: string; date: string }[]) =>
  `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">${entries
    .map(
      (e) =>
        `<entry><id>tag:github.com,2008:Repository/1/${e.tag}</id><updated>${e.date}</updated><link rel="alternate" href="https://github.com/maker/app/releases/tag/${e.tag}"/><title>${e.tag}</title></entry>`,
    )
    .join('')}</feed>`;

test('release feed lists every tag newest first, dedupes cross-source versions, and skips forks', async () => {
  const projects: Project[] = [
    project('app'),
    project('forked', { fork: true }),
    project('rootcap', { source: 'npm', id: 'npm:maker:rootcap', version: '1.2.0' }),
  ];
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('app/tags.atom'))
      return new Response(
        atom([
          { tag: 'v1.2.0', date: '2026-01-10T00:00:00Z' },
          { tag: 'v1.0.0', date: '2026-01-01T00:00:00Z' },
        ]),
      );
    if (url.includes('rootcap/tags.atom'))
      return new Response(atom([{ tag: 'v1.2.0', date: '2026-01-06T00:00:00Z' }]));
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const feed = await buildReleaseFeed(
    [...projects, project('rootcap', { updated: '2026-01-05T00:00:00Z' })],
    fetcher,
  );
  assert.deepEqual(
    feed.map((entry) => `${entry.name}@${entry.version}`),
    ['app@v1.2.0', 'rootcap@v1.2.0', 'app@v1.0.0'],
  );
  assert.equal(feed[0].latest, true);
  assert.equal(feed[1].latest, false);
  assert.ok(calls.every((url) => !url.includes('forked')));
});

test('release feed reads releases and tags from the REST API when a token is available', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/releases'))
      return new Response(
        JSON.stringify([
          {
            tag_name: 'v2.0.0',
            html_url: 'https://github.com/maker/app/releases/tag/v2.0.0',
            published_at: '2026-02-01T00:00:00Z',
            created_at: '2026-02-01T00:00:00Z',
            prerelease: false,
            draft: false,
          },
          { tag_name: 'v1.5.0', draft: true },
        ]),
      );
    if (url.includes('/tags')) return new Response(JSON.stringify([{ name: 'v1.0.0' }]));
    return new Response('', { status: 404 });
  }) as typeof fetch;

  const feed = await buildReleaseFeed([project('app')], fetcher, 'token');
  assert.deepEqual(
    feed.map((entry) => entry.version),
    ['v2.0.0', 'v1.0.0'],
  );
  assert.equal(feed[0].latest, true);
  assert.equal(feed[0].url, 'https://github.com/maker/app/releases/tag/v2.0.0');
});
