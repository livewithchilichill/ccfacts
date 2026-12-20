import { useCallback, useEffect, useMemo, useState } from 'react';
import { stringify as stringifyYaml } from 'yaml';
import { getInfoboxSpec, INFOBOX_SPECS, type InfoboxKindSpec } from '../../src/infobox-spec.js';
import { getInstance } from '../../src/instance.js';
import type { TargetPathOptions } from '../../src/paths.js';
import type { FactKind } from '../../src/schema.js';
import { ConfigDrawer } from './components/ConfigDrawer.js';
import { Infobox } from './components/Infobox.js';
import { LoadExisting } from './components/LoadExisting.js';
import { OutputPanel, type DashboardSettings, type IndexState, type OutputMode } from './components/OutputPanel.js';
import { fetchJson, SEARCH_ENDPOINT, unpackPublicFact, type PublicFactResponse } from './lib/api.js';
import { concertPathHint } from './lib/concert-location.js';
import { submitUpsert } from './lib/dashboard-client.js';
import { createDefaultDraft, orderLikeSpec, pruneUndefined, setPath, type Draft } from './lib/draft.js';
import {
  buildReadyMessage,
  isTrustedHandshakeOrigin,
  parseEditorInitMessage,
  type DashboardPeer,
  type EditorResultMessage,
} from './lib/handshake.js';
import { parseSearchItems, type SearchItem } from './lib/search.js';
import { analyzeDraft, type DraftAnalysis } from './lib/validation.js';

export interface AppProps {
  /** Open a specific fact instead of a blank `work`. */
  initialDraft?: Draft;
}

const WORKER_URL_STORAGE_KEY = 'ccfacts.editor.workerUrl';

/** `?mode=dashboard` opens the editor in Dashboard mode (e.g. when embedded by the dashboard). */
function readInitialMode(): OutputMode {
  if (typeof window === 'undefined') return 'community';
  try {
    return new URLSearchParams(window.location.search).get('mode') === 'dashboard' ? 'dashboard' : 'community';
  } catch {
    return 'community';
  }
}

function readStoredWorkerUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(WORKER_URL_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function kindOf(draft: Draft): FactKind {
  return typeof draft.kind === 'string' && draft.kind in INFOBOX_SPECS ? (draft.kind as FactKind) : 'work';
}

function ValidationStrip({ analysis }: { analysis: DraftAnalysis }) {
  const errorCount = analysis.issues.length;
  return (
    <div className="validation-strip">
      <span className={`pill ${errorCount === 0 ? 'ok' : 'error'}`}>
        {errorCount === 0 ? '✓ 通过校验' : `${errorCount} 处需要修正`}
      </span>
      {analysis.missingSources ? (
        <span className="pill warn" title="缺少 sources 不会阻止提交，但维护者需要依据来核实内容。">
          建议补充 sources
        </span>
      ) : null}
    </div>
  );
}

export default function App({ initialDraft }: AppProps) {
  const [draft, setDraft] = useState<Draft>(() => initialDraft ?? createDefaultDraft('work'));
  const [customRegion, setCustomRegion] = useState('');
  const [groupOverride, setGroupOverride] = useState('');
  const [showInternal, setShowInternal] = useState(false);
  const [searchItems, setSearchItems] = useState<SearchItem[]>([]);
  const [indexState, setIndexState] = useState<IndexState>('loading');
  const [knownPaths, setKnownPaths] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<OutputMode>(readInitialMode);
  const [dashboard, setDashboard] = useState<DashboardSettings>(() => ({
    workerUrl: readStoredWorkerUrl(),
    token: '',
    mode: 'pr',
    reason: '',
  }));
  const [configOpen, setConfigOpen] = useState(false);
  const [peer, setPeer] = useState<DashboardPeer | null>(null);
  const [notice, setNotice] = useState<string | undefined>();
  const [dirty, setDirty] = useState(false);

  const kind = kindOf(draft);
  const spec: InfoboxKindSpec = getInfoboxSpec(kind);

  // Same gate as the repository: schema → citation integrity → repository path.
  // A concert's path depends on its location, so path errors are shown on that row.
  const pathHint = useMemo<TargetPathOptions>(
    () =>
      spec.pathHint === 'region-city'
        ? concertPathHint(draft, customRegion)
        : { group: groupOverride.trim() || undefined },
    [spec.pathHint, draft, customRegion, groupOverride],
  );
  const analysis = useMemo(
    () => analyzeDraft(draft, pathHint, { pathErrorKey: spec.pathHint === 'region-city' ? 'location' : undefined }),
    [draft, pathHint, spec.pathHint],
  );
  // While the draft is still invalid the preview shows it with blank fields left out
  const yamlText = useMemo(
    () => stringifyYaml(orderLikeSpec((analysis.fact ?? analysis.normalizedInput) as Draft, kind), { lineWidth: 100 }),
    [analysis, kind],
  );

  const existingItem =
    typeof draft.id === 'string' && draft.id !== ''
      ? searchItems.find((item) => item.kind === kind && item.id === draft.id)
      : undefined;
  const existing = {
    found: Boolean(existingItem),
    repoPath: existingItem ? knownPaths[`${existingItem.kind}/${existingItem.id}`] || undefined : undefined,
  };

  const update = useCallback((key: string, value: unknown) => {
    setDraft((previous) => setPath(previous, key, value));
    setDirty(true);
  }, []);

  const openFact = useCallback((fact: Record<string, unknown>, repoPath: string | undefined, pathHint: TargetPathOptions = {}) => {
    const next = pruneUndefined(fact) as Draft;
    setDraft(next);
    setCustomRegion(typeof pathHint.region === 'string' ? pathHint.region : '');
    setGroupOverride(typeof pathHint.group === 'string' ? pathHint.group : '');
    setDirty(false);
    const key = typeof next.kind === 'string' && typeof next.id === 'string' ? `${next.kind}/${next.id}` : undefined;
    if (key) setKnownPaths((previous) => ({ ...previous, [key]: repoPath ?? '' }));
  }, []);

  const loadFact = useCallback(
    async (item: SearchItem) => {
      try {
        const { fact, repoPath } = unpackPublicFact(await fetchJson<PublicFactResponse>(item.endpoint));
        openFact(fact, repoPath);
        setNotice(`已载入 ${item.kind}/${item.id}${repoPath ? `（data/${repoPath}）` : ''}`);
      } catch (err) {
        setNotice(`载入 ${item.kind}/${item.id} 失败：${(err as Error).message}`);
      }
    },
    [openFact],
  );

  const changeKind = (next: FactKind) => {
    if (next === kind) return;
    const proceed =
      !dirty ||
      typeof window === 'undefined' ||
      window.confirm(`切换为「${getInfoboxSpec(next).label}」会清空当前草稿，是否继续？`);
    if (!proceed) return;
    setDraft(createDefaultDraft(next));
    setCustomRegion('');
    setGroupOverride('');
    setDirty(false);
  };

  // Published search index: powers "load existing" and cross-reference autocomplete.
  // An empty or unreachable dataset only disables those conveniences.
  useEffect(() => {
    let cancelled = false;
    fetchJson(SEARCH_ENDPOINT)
      .then((payload) => {
        if (cancelled) return;
        const items = parseSearchItems(payload);
        if (items === null) {
          setSearchItems([]);
          setIndexState('unusable');
        } else {
          setSearchItems(items);
          setIndexState(items.length === 0 ? 'empty' : 'ready');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSearchItems([]);
        setIndexState('offline');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Resolve the real file location of a published id whose detail was never opened here
  const existingId = existingItem?.id;
  const existingKind = existingItem?.kind;
  useEffect(() => {
    const key = existingId && existingKind ? `${existingKind}/${existingId}` : undefined;
    if (!key || knownPaths[key] !== undefined) return;
    const item = searchItems.find((candidate) => candidate.kind === existingKind && candidate.id === existingId);
    if (!item) return;
    let cancelled = false;
    fetchJson<PublicFactResponse>(item.endpoint)
      .then((response) => {
        if (!cancelled) {
          setKnownPaths((previous) => ({ ...previous, [key]: unpackPublicFact(response).repoPath ?? '' }));
        }
      })
      .catch(() => {
        if (!cancelled) setKnownPaths((previous) => ({ ...previous, [key]: '' }));
      });
    return () => {
      cancelled = true;
    };
  }, [existingId, existingKind, knownPaths, searchItems]);

  // Dashboard handshake: announce readiness, then accept connection details only from the dashboard origin
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const dashboardOrigin = getInstance().dashboardOrigin;
    // The hello carries no data, so any target origin is safe; every reply uses the exact origin heard from.
    if (window.parent !== window) window.parent.postMessage(buildReadyMessage(), '*');
    const onMessage = (event: MessageEvent<unknown>) => {
      if (!event.source || !isTrustedHandshakeOrigin(event.origin, dashboardOrigin)) return;
      const init = parseEditorInitMessage(event.data);
      if (!init) return;
      setPeer({ source: event.source as Window, origin: event.origin });
      setMode('dashboard');
      setDashboard((previous) => ({
        ...previous,
        workerUrl: init.workerUrl,
        token: init.token,
        mode: init.mode,
        reason: init.reason ?? previous.reason,
      }));
      if (init.fact !== null && typeof init.fact === 'object') {
        const { fact, repoPath } = unpackPublicFact(init.fact as PublicFactResponse);
        openFact(fact, repoPath, (init.path_hint ?? {}) as TargetPathOptions);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [openFact]);

  // Remember the Worker address only; the JWT never leaves memory
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (dashboard.workerUrl) window.localStorage.setItem(WORKER_URL_STORAGE_KEY, dashboard.workerUrl);
      else window.localStorage.removeItem(WORKER_URL_STORAGE_KEY);
    } catch {
      // Storage can be blocked for embedded documents; the address then lasts for this page only
    }
  }, [dashboard.workerUrl]);

  const submit = useCallback(async (): Promise<EditorResultMessage> => {
    const result = await submitUpsert({
      connection: { workerUrl: dashboard.workerUrl, token: dashboard.token, mode: dashboard.mode },
      fact: analysis.fact ?? analysis.normalizedInput,
      pathHint,
      reason: dashboard.reason,
    });
    if (peer) peer.source.postMessage(result, peer.origin);
    return result;
  }, [dashboard, analysis.fact, draft, pathHint, peer]);

  const closeConfig = useCallback(() => setConfigOpen(false), []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            CC
          </span>
          <div className="brand-text">
            <strong>CCFacts</strong>
            <span>{getInstance().name} · Infobox 编辑器</span>
          </div>
        </div>
        <LoadExisting items={searchItems} state={indexState} currentKey={existingItem ? `${kind}/${existingItem.id}` : undefined} onLoad={loadFact} />
        <div className="topbar-actions">
          <button
            type="button"
            className={`toggle${showInternal ? ' on' : ''}`}
            aria-pressed={showInternal}
            title="显示修订记录、讨论链接、治理与密封块等不对外的字段"
            onClick={() => setShowInternal((previous) => !previous)}
          >
            内部字段
          </button>
        </div>
      </header>

      {notice ? (
        <div className="notice" role="status" onClick={() => setNotice(undefined)}>
          {notice}
          <span className="notice-dismiss" aria-hidden="true">
            （点击关闭）
          </span>
        </div>
      ) : null}

      <main className="layout">
        <section className="stage" aria-label="Infobox">
          <ValidationStrip analysis={analysis} />
          {analysis.missingSources && analysis.fact ? (
            <div className="banner warn">
              还没有来源：为事实补充官方链接或可查证出处，维护者核对时会更省力（不影响提交，缺少 <code>sources</code> 仅作为提醒）。
            </div>
          ) : null}
          <Infobox
            spec={spec}
            draft={draft}
            issues={analysis.issues}
            searchItems={searchItems}
            showInternal={showInternal}
            customRegion={customRegion}
            groupOverride={groupOverride}
            onChange={update}
            onCustomRegion={setCustomRegion}
            onGroupOverride={setGroupOverride}
            onKindChange={changeKind}
          />
          <p className="stage-help">
            点击任意一行即可编辑；<strong>Enter</strong> 保存，<strong>Esc</strong> 取消。带 <span className="req">*</span> 的为必填项。
          </p>
        </section>

        <aside className="side">
          <OutputPanel
            mode={mode}
            onModeChange={setMode}
            analysis={analysis}
            yamlText={yamlText}
            spec={spec}
            indexState={indexState}
            existing={existing}
            dashboard={dashboard}
            onDashboardChange={setDashboard}
            onOpenConfig={() => setConfigOpen(true)}
            onSubmit={submit}
          />
        </aside>
      </main>

      <ConfigDrawer
        open={configOpen}
        workerUrl={dashboard.workerUrl}
        token={dashboard.token}
        onChange={(next) => setDashboard((previous) => ({ ...previous, ...next }))}
        onClose={closeConfig}
      />

      <footer className="foot">
        结构化 YAML，可投影为 Infobox · Schema 与校验规则来自 <code>src/schema.ts</code> 单一真相源 · 治理见
        <code>GOVERNANCE.md</code>
      </footer>
    </div>
  );
}
