import { useState } from 'react';
import type { InfoboxKindSpec } from '../../../src/infobox-spec.js';
import { getInstance, repositoryUrl } from '../../../src/instance.js';
import {
  PREFILLED_URL_SOFT_LIMIT,
  buildFileEditUrl,
  buildPrefilledCreateUrl,
  buildUploadUrl,
} from '../lib/community-pr.js';
import { describeIssue } from '../lib/dashboard-client.js';
import type { DeliveryMode, EditorResultMessage } from '../lib/handshake.js';
import type { DraftAnalysis } from '../lib/validation.js';

export type OutputMode = 'community' | 'dashboard';
export type IndexState = 'loading' | 'ready' | 'empty' | 'offline' | 'unusable';

/** Dashboard mode settings. The token is held in memory only and never persisted. */
export interface DashboardSettings {
  workerUrl: string;
  token: string;
  mode: DeliveryMode;
  reason: string;
}

export interface OutputPanelProps {
  mode: OutputMode;
  onModeChange: (mode: OutputMode) => void;
  analysis: DraftAnalysis;
  yamlText: string;
  spec: InfoboxKindSpec;
  indexState: IndexState;
  /** The draft's id already exists in the published dataset, and where that file lives. */
  existing: { found: boolean; repoPath?: string };
  dashboard: DashboardSettings;
  onDashboardChange: (settings: DashboardSettings) => void;
  onOpenConfig: () => void;
  onSubmit: () => Promise<EditorResultMessage>;
}

export function describeIndexState(state: IndexState): string {
  switch (state) {
    case 'loading':
      return '正在加载搜索索引…';
    case 'ready':
      return '';
    case 'empty':
      return '数据集为空：无法载入已有条目或自动补全，可直接新建。';
    case 'offline':
      return '数据集离线或不可达：无法载入已有条目或自动补全，仍可离线编辑并下载 YAML。';
    case 'unusable':
      return '搜索索引格式无法识别：已忽略自动补全，仍可手动编辑。';
  }
}

function ResultView({ result }: { result: EditorResultMessage | null }) {
  if (!result) return null;
  if (result.ok) {
    return (
      <div className="result ok" role="status">
        <strong>已受理</strong>
        <div>
          Request ID：<code>{result.request_id}</code>
        </div>
        <div>
          投递方式：
          {result.delivery_mode === 'direct' ? '直接提交到 main 分支' : '创建分支并发起 Pull Request'}
        </div>
        <div className="hint">可凭 Request ID 在 Dashboard 的「近期 Dispatch」中跟踪 Actions 执行状态。</div>
      </div>
    );
  }
  return (
    <div className="result error" role="alert">
      <strong>提交失败</strong>
      <div>{result.error}</div>
      {result.issues && result.issues.length > 0 ? (
        <ul className="issue-list">
          {result.issues.map((issue, index) => (
            <li key={index}>{describeIssue(issue)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Right-hand panel: computed repository path, live YAML, and the output
 * actions of the active mode — community Pull Request flow or Dashboard submit.
 */
export function OutputPanel(props: OutputPanelProps) {
  const { mode, analysis, yamlText, spec, indexState, existing, dashboard } = props;
  const [showYaml, setShowYaml] = useState(true);
  const [result, setResult] = useState<EditorResultMessage | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'manual'>('idle');

  // Paths handed to GitHub are repository-relative; `analysis.repoPath` is relative to `data/`
  const repository = repositoryUrl(getInstance());
  const repoFile = analysis.repoPath ? `data/${analysis.repoPath}` : undefined;
  const existingFile = existing.repoPath ? `data/${existing.repoPath}` : undefined;
  const fileName = `${String(analysis.fact?.id ?? 'fact')}.yaml`;
  const prefilledUrl = repoFile ? buildPrefilledCreateUrl(repository, repoFile, yamlText) : '';
  const indexNotice = describeIndexState(indexState);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(yamlText);
      setCopyState('ok');
    } catch {
      // Clipboard access can be denied inside an iframe or on insecure origins
      setCopyState('manual');
    }
  };

  const download = () => {
    const blob = new Blob([yamlText], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const submit = async () => {
    setSubmitting(true);
    setResult(null);
    try {
      setResult(await props.onSubmit());
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit =
    analysis.valid && dashboard.workerUrl.trim() !== '' && dashboard.token.trim() !== '' && !submitting;

  return (
    <div className="output-panel">
      <section className="panel-section">
        <h2 className="panel-title">仓库路径</h2>
        {repoFile ? (
          <code className="repo-path" title={spec.pathConvention}>
            {repoFile}
          </code>
        ) : (
          <code className="repo-path pending" title={spec.pathConvention}>
            {spec.pathConvention}
          </code>
        )}
        {analysis.pathError ? <div className="row-error">{analysis.pathError}</div> : null}
        {existing.found ? (
          <div className="tag-note">
            已发布条目
            {existingFile ? (
              <>
                ：<code>{existingFile}</code>
              </>
            ) : (
              ''
            )}
          </div>
        ) : null}
      </section>

      <section className="panel-section">
        <h2 className="panel-title">
          YAML 预览
          <button type="button" className="link-button" onClick={() => setShowYaml((previous) => !previous)}>
            {showYaml ? '收起' : '展开'}
          </button>
        </h2>
        {showYaml ? <pre className="yaml">{yamlText}</pre> : null}
      </section>

      <section className="panel-section">
        <div className="segmented" role="tablist" aria-label="输出模式">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'community'}
            className={mode === 'community' ? 'active' : ''}
            onClick={() => props.onModeChange('community')}
          >
            社区 PR 模式
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'dashboard'}
            className={mode === 'dashboard' ? 'active' : ''}
            onClick={() => props.onModeChange('dashboard')}
          >
            Dashboard 模式
          </button>
        </div>

        {mode === 'community' ? (
          <div className="mode-body">
            <p className="mode-help">
              下载或复制 YAML 后向 <code>{getInstance().repository}</code> 发起 Pull Request；CI 会自动校验格式、路径与交叉引用。
            </p>
            {indexNotice ? <p className="hint">{indexNotice}</p> : null}
            <div className="actions">
              <button type="button" onClick={copy}>
                复制 YAML
              </button>
              <button type="button" onClick={download} disabled={!analysis.valid}>
                下载 {fileName}
              </button>
              {existing.found ? (
                <>
                  <a
                    className="button"
                    href={buildFileEditUrl(repository, existingFile ?? repoFile ?? '')}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    打开 GitHub 编辑页
                  </a>
                  <a className="button" href={buildUploadUrl(repository)} target="_blank" rel="noopener noreferrer">
                    上传覆盖
                  </a>
                </>
              ) : repoFile ? (
                <a className="button primary" href={prefilledUrl} target="_blank" rel="noopener noreferrer">
                  一键发起 Pull Request
                </a>
              ) : (
                // Not a link until the path resolves: an empty href would just reload the editor
                <span className="button primary" aria-disabled="true" title="请先修正左侧标红的字段">
                  一键发起 Pull Request
                </span>
              )}
            </div>
            {copyState === 'ok' ? <p className="hint ok-text">已复制到剪贴板。</p> : null}
            {copyState === 'manual' ? (
              <p className="hint">
                浏览器未授权剪贴板：请在上方 YAML 预览中全选复制。
                <textarea className="manual-copy" readOnly value={yamlText} aria-label="YAML（手动复制）" onFocus={(event) => event.target.select()} />
              </p>
            ) : null}
            {existing.found ? (
              <p className="hint">
                GitHub 不支持通过 URL 预填已有文件的内容：请把复制的 YAML 粘贴到编辑页，或下载后在「上传覆盖」页拖入文件，再提交到新分支并发起
                PR。维护者可在 Dashboard 模式直接提交。
              </p>
            ) : (
              <p className="hint">将打开 GitHub「新建文件」页并预填路径与内容 → 选择「创建新分支并发起 Pull Request」→ 提交。</p>
            )}
            {prefilledUrl.length > PREFILLED_URL_SOFT_LIMIT ? (
              <p className="hint warn-text">
                YAML 较长（链接约 {prefilledUrl.length} 字符），可能超出 GitHub 的 URL 长度限制；若打开后内容不完整，请改用「下载」后上传。
              </p>
            ) : null}
          </div>
        ) : (
          <div className="mode-body">
            <div className="connection">
              <span className={dashboard.workerUrl.trim() && dashboard.token.trim() ? 'dot ok' : 'dot'} aria-hidden="true" />
              <span className="connection-url">{dashboard.workerUrl.trim() || '尚未配置 Worker'}</span>
              <button type="button" className="link-button" onClick={props.onOpenConfig}>
                配置
              </button>
            </div>
            <label className="field">
              <span className="cell-label">投递方式</span>
              <select
                value={dashboard.mode}
                onChange={(event) => props.onDashboardChange({ ...dashboard, mode: event.target.value as DeliveryMode })}
              >
                <option value="pr">发起 Pull Request（pr）</option>
                <option value="direct">直接提交 main（direct，仅维护者）</option>
              </select>
            </label>
            <label className="field">
              <span className="cell-label">变更备注（可选）</span>
              <input
                value={dashboard.reason}
                maxLength={500}
                placeholder="例如：依据官方公告补充条目信息"
                onChange={(event) => props.onDashboardChange({ ...dashboard, reason: event.target.value })}
              />
            </label>
            <div className="actions">
              <button type="button" className="primary" onClick={submit} disabled={!canSubmit}>
                {submitting ? '提交中…' : '提交到 Worker'}
              </button>
              <button type="button" onClick={copy}>
                复制 YAML
              </button>
            </div>
            {!analysis.valid ? <p className="hint">请先修正左侧 Infobox 中标红的字段。</p> : null}
            {analysis.valid && !canSubmit && !submitting ? (
              <p className="hint">请先在「配置」中填写 Worker 地址与 Dashboard 签发的 Bearer JWT。</p>
            ) : null}
            <p className="hint">志愿者提交始终以 PR 模式投递；JWT 仅保存在当前页面内存中，不会写入本地存储。</p>
            <ResultView result={result} />
          </div>
        )}
      </section>
    </div>
  );
}
