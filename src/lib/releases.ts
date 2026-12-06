import { XMLParser } from 'fast-xml-parser';
import { projectPath, type Project } from './types.ts';

export interface ReleaseEntry {
  id: string;
  source: Project['source'];
  owner: string;
  slug: string;
  name: string;
  version: string;
  url: string;
  updated?: string;
  icon?: string;
  prerelease?: boolean;
  latest?: boolean;
}

type Fetcher = typeof fetch;

const api = 'https://api.github.com';
const userAgent = 'NPStore/1.0 (public project catalog; https://github.com/nayandas69/np.store)';
const headers = (token?: string) => ({
  Accept: 'application/vnd.github+json',
  'User-Agent': userAgent,
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});

export const versionLabel = (value: string) => (value.startsWith('v') ? value : `v${value}`);

const dateOf = (value?: string | null) =>
  value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;

interface GitHubRelease {
  tag_name: string;
  html_url: string;
  published_at: string | null;
  created_at: string;
  prerelease: boolean;
  draft: boolean;
}

interface GitHubTag {
  name: string;
}

/** Without a token the REST API allows only 60 requests an hour, so when a
 *  request is refused the public Atom feed is used: it needs no quota and
 *  carries the repository's latest tags. */
async function atomTags(project: Project, fetcher: Fetcher): Promise<ReleaseEntry[]> {
  const response = await fetcher(
    `https://github.com/${encodeURIComponent(project.owner)}/${encodeURIComponent(project.slug)}/tags.atom`,
    { headers: { 'User-Agent': userAgent } },
  );
  if (!response.ok) return [];
  const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' }).parse(
    await response.text(),
  );
  const raw = parsed?.feed?.entry;
  const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return entries.flatMap((entry) => {
    const id = String(entry.id || '');
    const tag = id.slice(id.lastIndexOf('/') + 1);
    if (!tag) return [];
    const link = Array.isArray(entry.link) ? entry.link[0] : entry.link;
    return [
      {
        ...baseEntry(project),
        id: `${project.id}:${tag}`,
        version: tag,
        url: String(link?.['@_href'] || project.url),
        updated: dateOf(entry.updated),
      },
    ];
  });
}

async function repoReleases(
  project: Project,
  fetcher: Fetcher,
  token?: string,
): Promise<ReleaseEntry[]> {
  const path = `${api}/repos/${encodeURIComponent(project.owner)}/${encodeURIComponent(project.slug)}`;
  const releasesResponse = await fetcher(`${path}/releases?per_page=100`, {
    headers: headers(token),
  });
  // Rate limited or unavailable: the public Atom feed needs no quota.
  if (!releasesResponse.ok) return atomTags(project, fetcher);
  const releases = (await releasesResponse.json()) as GitHubRelease[];
  const seen = new Set<string>();
  const entries: ReleaseEntry[] = [];
  for (const release of releases.filter((r) => !r.draft && r.tag_name)) {
    seen.add(release.tag_name);
    entries.push({
      ...baseEntry(project),
      id: `${project.id}:${release.tag_name}`,
      version: release.tag_name,
      url: release.html_url || project.url,
      updated: dateOf(release.published_at || release.created_at),
      prerelease: release.prerelease || undefined,
    });
  }
  // A token allows listing every tag, including ones without a release.
  const tags: GitHubTag[] = [];
  if (token) {
    const tagsResponse = await fetcher(`${path}/tags?per_page=100`, { headers: headers(token) });
    if (tagsResponse.ok) tags.push(...((await tagsResponse.json()) as GitHubTag[]));
  }
  for (const tag of tags) {
    if (seen.has(tag.name)) continue;
    entries.push({
      ...baseEntry(project),
      id: `${project.id}:${tag.name}`,
      version: tag.name,
      url: `https://github.com/${encodeURIComponent(project.owner)}/${encodeURIComponent(project.slug)}/tree/${encodeURIComponent(tag.name)}`,
      updated: dateOf(project.updated),
    });
  }
  if (entries.length) return entries;
  return atomTags(project, fetcher);
}

function baseEntry(project: Project): Omit<ReleaseEntry, 'id' | 'version' | 'url'> {
  return {
    source: project.source,
    owner: project.owner,
    slug: project.slug,
    name: project.name,
    icon: project.icon,
  };
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (index < items.length) await fn(items[index++]);
    }),
  );
}

const byDate = (a: ReleaseEntry, b: ReleaseEntry) =>
  (b.updated || '').localeCompare(a.updated || '') ||
  b.version.localeCompare(a.version, undefined, { numeric: true });

export async function buildReleaseFeed(
  projects: Project[],
  fetcher: Fetcher = fetch,
  token?: string,
): Promise<ReleaseEntry[]> {
  const entries: ReleaseEntry[] = [];
  const repos = projects.filter((p) => p.source === 'github' && !p.fork);
  for (const project of projects) {
    if (project.source === 'github' || !project.version) continue;
    entries.push({
      ...baseEntry(project),
      id: project.id,
      version: project.version,
      url: projectPath(project),
      updated: dateOf(project.updated),
    });
  }
  await mapLimit(repos, 5, async (project) => {
    try {
      entries.push(...(await repoReleases(project, fetcher, token)));
    } catch {
      // A single unavailable repository must not empty the whole feed.
    }
  });
  const sorted = entries.sort(byDate);
  // The same release is often published to a package registry and a repository;
  // keep one row per owner, project, and version.
  const unique: ReleaseEntry[] = [];
  const versions = new Set<string>();
  for (const entry of sorted) {
    // Account names differ between registries (PyPI "nayandas" and GitHub
    // "nayandas69"), so the project slug and version identify the release.
    const key = `${entry.slug.toLowerCase()}:${entry.version.replace(/^v/i, '').toLowerCase()}`;
    if (versions.has(key)) continue;
    versions.add(key);
    unique.push(entry);
  }
  const seen = new Map<string, number>();
  for (const entry of unique) {
    const key = `${entry.owner.toLowerCase()}:${entry.slug.toLowerCase()}`;
    seen.set(key, (seen.get(key) || 0) + 1);
  }
  const marked = new Set<string>();
  return unique.map((entry) => {
    const key = `${entry.owner.toLowerCase()}:${entry.slug.toLowerCase()}`;
    const latest = (seen.get(key) || 0) > 1 && !marked.has(key);
    if (latest) marked.add(key);
    return { ...entry, latest };
  });
}

let cached: { entries: ReleaseEntry[]; expires: number } | undefined;
let pending: Promise<ReleaseEntry[]> | undefined;

export async function allReleases(
  projects: Project[],
  token?: string,
  fetcher: Fetcher = fetch,
): Promise<ReleaseEntry[]> {
  // Without a token the hourly REST quota is shared with the catalog, so the
  // feed is kept for longer; a token allows more frequent refreshes.
  const ttl = token ? 1_800_000 : 7_200_000;
  if (cached && cached.expires > Date.now()) return cached.entries;
  if (pending) return pending;
  pending = buildReleaseFeed(projects, fetcher, token)
    .then((entries) => {
      cached = { entries, expires: Date.now() + ttl };
      return entries;
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}
