export const labels = {
  vscode: 'VS Code',
  edge: 'Edge Add-ons',
  npm: 'npm',
  rust: 'Rust crates',
  python: 'PyPI',
  github: 'GitHub',
} as const;
export type Provider = keyof typeof labels;
export const platformIcons: Record<Provider, string> = {
  vscode: 'code',
  edge: 'globe',
  npm: 'npm',
  rust: 'rust',
  python: 'python',
  github: 'github',
};
export type Account = { provider: Provider; username: string };
export interface Project {
  id: string;
  source: Provider;
  owner: string;
  slug: string;
  name: string;
  description: string;
  url: string;
  icon?: string;
  version?: string;
  updated?: string;
  language?: string;
  stars?: number;
  forks?: number;
  downloads?: number;
  license?: string;
  archived?: boolean;
  fork?: boolean;
  topics?: string[];
  homepage?: string;
}
export interface SourceResult extends Account {
  state: 'ok' | 'empty' | 'error' | 'stale' | 'degraded';
  message?: string;
  checked: string;
  items: Project[];
}
export function projectPath(p: Project) {
  return `/${p.source === 'github' ? 'repositories' : 'projects'}/${p.source === 'github' ? '' : p.source + '/'}${encodeURIComponent(p.owner)}/${encodeURIComponent(p.slug)}`;
}
export function safeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  try {
    const u = new URL(value.startsWith('//') ? `https:${value}` : value);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}
export const number = (value?: number) =>
  value == null
    ? '—'
    : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
export function relativeDate(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Not dated';
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  const weeks = Math.round(days / 7);
  if (days < 30) return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} ${months === 1 ? 'month' : 'months'} ago`;
  const years = Math.round(months / 12);
  return `${years} ${years === 1 ? 'year' : 'years'} ago`;
}
export const date = (value?: string) =>
  value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(
        new Date(value),
      )
    : 'Not provided';

export function decodeParam(value: string | undefined): string | undefined {
  try {
    return value === undefined ? undefined : decodeURIComponent(value);
  } catch {
    return undefined;
  }
}
