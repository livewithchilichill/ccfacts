import { useEffect, useId, useState } from 'react';
import { getInstance } from '../../../src/instance.js';

interface ConfigDrawerProps {
  open: boolean;
  workerUrl: string;
  token: string;
  onChange: (next: { workerUrl: string; token: string }) => void;
  onClose: () => void;
}

/**
 * Slide-over for Dashboard mode connection details. The Worker address is
 * remembered in local storage; the JWT is not — it lives only as long as the page.
 */
export function ConfigDrawer({ open, workerUrl, token, onChange, onClose }: ConfigDrawerProps) {
  const titleId = useId();
  const [localUrl, setLocalUrl] = useState(workerUrl);
  const [localToken, setLocalToken] = useState(token);
  const dashboardOrigin = getInstance().dashboardOrigin;

  // Re-seed from props whenever the drawer is reopened or the dashboard pushes new values
  useEffect(() => {
    if (open) {
      setLocalUrl(workerUrl);
      setLocalToken(token);
    }
  }, [open, workerUrl, token]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const apply = () => {
    onChange({ workerUrl: localUrl, token: localToken });
    onClose();
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId} className="panel-title">
          Dashboard 连接配置
        </h2>
        <p className="hint">
          {dashboardOrigin ? (
            <>
              由 <code>{dashboardOrigin}</code> 嵌入本编辑器时会通过 postMessage 自动下发连接信息；手动打开时在此填写。
            </>
          ) : (
            '由 Dashboard 嵌入本编辑器时会通过 postMessage 自动下发连接信息；手动打开时在此填写。'
          )}
        </p>
        <label className="field">
          <span className="cell-label">Worker 地址</span>
          <input
            className="mono"
            type="url"
            placeholder="https://maintainer-worker.example.workers.dev"
            value={localUrl}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setLocalUrl(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="cell-label">Bearer JWT</span>
          <input
            type="password"
            placeholder="由 Dashboard 签发"
            value={localToken}
            autoComplete="off"
            onChange={(event) => setLocalToken(event.target.value)}
          />
        </label>
        <p className="hint">JWT 仅保存在当前页面内存中，刷新即清除；Worker 的 CORS 白名单须包含本编辑器的域名。</p>
        <div className="actions">
          <button type="button" className="primary" onClick={apply}>
            保存
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </aside>
    </div>
  );
}
