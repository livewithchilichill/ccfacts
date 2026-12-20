/** Default branch every community change targets. */
export const BASE_BRANCH = 'main';

/**
 * Browser and server request-line limits make very long prefilled links
 * unreliable. Above this size the UI still offers the link, but recommends
 * uploading the downloaded file instead.
 */
export const PREFILLED_URL_SOFT_LIMIT = 8000;

/**
 * Encodes exactly like `URLSearchParams`, except spaces become `%20` rather than
 * `+`. YAML is indentation-sensitive, so the encoding must survive any decoder.
 */
function encodeQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

/**
 * One-click community flow: GitHub's "create new file" page, prefilled with the
 * repository path and YAML. The author reviews, commits to a new branch and
 * opens the pull request from there. `repositoryUrl` is the instance's
 * repository on GitHub (`https://github.com/<owner>/<name>`).
 */
export function buildPrefilledCreateUrl(repositoryUrl: string, repoPath: string, yaml: string): string {
  const query = encodeQuery({
    filename: repoPath,
    value: yaml,
    description: `feat(data): add ${repoPath}`,
  });
  return `${repositoryUrl}/new/${BASE_BRANCH}?${query}`;
}

/** Upload page: drag-and-drop the downloaded file; GitHub commits it to a new branch. */
export function buildUploadUrl(repositoryUrl: string): string {
  return `${repositoryUrl}/upload/${BASE_BRANCH}`;
}

/**
 * Edit page for a file that already exists. GitHub cannot prefill an edit via
 * URL, so the author pastes the YAML copied from the editor.
 */
export function buildFileEditUrl(repositoryUrl: string, repoPath: string): string {
  const filePath = repoPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${repositoryUrl}/edit/${BASE_BRANCH}/${filePath}`;
}

/** Computes the decoded size of a prefilled URL to decide whether to warn about its length. */
export function prefilledUrlLength(repositoryUrl: string, repoPath: string, yaml: string): number {
  return buildPrefilledCreateUrl(repositoryUrl, repoPath, yaml).length;
}
