/**
 * Public addresses and public statements of the CCFacts project itself, shared
 * by the project homepage, the command line and the tests. They are defined
 * once here so no two of them can disagree.
 *
 * Nothing in this module describes a deployment: the data origin, the data
 * repository, the editor's path and the dashboard an instance trusts belong to
 * that instance's `ccfacts.config.json` (`src/instance.ts`). The one exception
 * is `OFFICIAL_INSTANCES`, the register of the deployments the maintainers run
 * themselves, which the project homepage names.
 *
 * This module must stay free of Node.js APIs: the editor imports it in the browser.
 */

import { InstanceConfig, editorUrl, repositoryUrl } from './instance.js';

/** GitHub repository of the CCFacts project: the schema, the tools, everything built from them. */
export const REPO_SLUG = 'livewithchilichill/ccfacts';
export const REPO_URL = `https://github.com/${REPO_SLUG}`;

/**
 * Public address of the project homepage on the PNIC portal. The built page
 * lives in this repository's orphan `gh-pages` branch, apart from `main`; the
 * publisher (`site/publish.ts`) syncs that branch into the portal repository
 * (`PORTAL_REPO`) under `PROJECT_HOMEPAGE_DIR`, where the portal's own build
 * serves it at PROJECT_HOMEPAGE_URL as a directory URL (no `index.html`).
 */
export const PROJECT_HOMEPAGE_ORIGIN = 'https://nic.livewith.cc';
export const PROJECT_PORTAL_URL = `${PROJECT_HOMEPAGE_ORIGIN}/`;
/** `owner/name` of the repository behind the portal. */
export const PORTAL_REPO = 'livewithchilichill/nic';
/** Branch of the portal repository the homepage is published to. */
export const PORTAL_BRANCH = 'main';
export const PROJECT_HOMEPAGE_BASE_PATH = '/ccfacts/';
export const PROJECT_HOMEPAGE_URL = `${PROJECT_HOMEPAGE_ORIGIN}/ccfacts`;

/** Directory inside the portal repository that holds the homepage: its base path. */
export const PROJECT_HOMEPAGE_DIR = PROJECT_HOMEPAGE_BASE_PATH.replace(/^\/+|\/+$/g, '');

/** Absolute address of a page inside the project homepage (under its base path). */
export function projectHomepageUrl(relativePath = ''): string {
  return `${PROJECT_HOMEPAGE_ORIGIN}${PROJECT_HOMEPAGE_BASE_PATH}${relativePath.replace(/^\/+/, '')}`;
}

/** A deployment of CCFacts that the maintainers of the project run themselves. */
export interface OfficialInstance extends InstanceConfig {
  /** Whom the deployment serves. */
  audience: string;
  /** How its maintainers authenticate, in one sentence. */
  access: string;
}

/**
 * The official instance, as the project homepage names it. The homepage says
 * what it serves and where it lives, and nothing more about it: everything
 * else about the deployment is that instance's own business.
 */
export const OFFICIAL_INSTANCES: readonly OfficialInstance[] = [
  {
    name: 'Lw/CC OpenData',
    repository: 'livewithchilichill/opendata',
    dataOrigin: 'https://data.livewith.cc',
    editorBasePath: '/editor/',
    audience: 'ChiliChill（CC）粉丝社区',
    access: '维护者的身份与权限由 Live with ChiliChill 网群的 Passport 与 Lw/CC Dashboard 提供。',
  },
];

/** GitHub repository of an official instance. */
export function officialRepositoryUrl(instance: OfficialInstance): string {
  return repositoryUrl(instance);
}

/** Infobox editor of an official instance. */
export function officialEditorUrl(instance: OfficialInstance): string {
  return editorUrl(instance);
}

/**
 * How CCFacts presents itself in public. The attribution and the
 * non-affiliation sentences are the ones the sibling repositories
 * `livewithchilichill/project-60` and `livewithchilichill/hengshan-park` use in
 * their READMEs and `THIRD_PARTY_NOTICES.md`, so every project of the network
 * reads the same. The brand-rights sentence is that same notice without its
 * license clause. Tests keep `README.md`, `AGENTS.md` and the homepage on this
 * text; change the wording here, never in a single document.
 */
export const COPYRIGHT_LINES: readonly string[] = [
  'Copyright © 2026 zukunftsholz',
  'Copyright © 2026 Contributors to PNIC / Live with ChiliChill Network',
];
export const ATTRIBUTION_ZH =
  '本项目由 zukunftsholz 代表厚嘴唇星网络信息中心（PNIC）与 Live with ChiliChill 网群维护，简称 PNIC & Lw/CC，门户 https://nic.livewith.cc。';
export const NON_AFFILIATION_ZH =
  '这是一个独立的非商业乐迷社区项目，与独立双人音乐组合 ChiliChill（YuH 与 CuSummer，官网 https://www.chilichill-music.com）及其合作方没有隶属、赞助或官方背书关系。';
export const BRAND_RIGHTS_ZH =
  '“ChiliChill”名称、音乐作品、视觉标识、巡演与演出记录以及“厚嘴唇星人”等社区概念的相关权利归 ChiliChill 与原权利人所有。本仓对这些内容的引用仅限于非商业前提下的合理使用（指示性提及与乐迷资料整理）；任何商业复用或无关部署均须移除相关名称、标识与引用。';

export const AGENTS_URL = `${REPO_URL}/blob/main/AGENTS.md`;
export const GOVERNANCE_URL = `${REPO_URL}/blob/main/GOVERNANCE.md`;
export const CONTRIBUTING_URL = `${REPO_URL}/blob/main/CONTRIBUTING.md`;

/**
 * New-issue form for a governance template of this repository. Disputes about a
 * fact's value are filed where the data lives, with the instance that holds it.
 */
export function issueTemplateUrl(template: 'property-proposal'): string {
  return `${REPO_URL}/issues/new?template=${template}`;
}

/** New-issue form for a fact dispute, in the repository of the instance that holds the fact. */
export function factDisputeUrl(instance: OfficialInstance): string {
  return `${repositoryUrl(instance)}/issues/new?template=fact-dispute`;
}
