import { defineConfig, loadEnv, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';
import { assertBuildAllowed } from './src/buildGuard';

const UI_COOKIE = 'finaimine_ui_session';
const WORKSPACE_COOKIE = 'finaimine_session';
const PLATFORM_API_RE = /^\/api\/(me|market|search|stocks|index|news|funds|tracking|predictions)(\/|$|\?)/;

function pickCookieHeader(raw: string | string[] | undefined, cookieName: string): string | null {
  const joined = Array.isArray(raw) ? raw.join('; ') : raw;
  if (!joined) return null;
  for (const part of joined.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name === cookieName) {
      return `${name}=${part.slice(eq + 1).trim()}`;
    }
  }
  return null;
}

function scopedProxy(
  base: ProxyOptions,
  resolveScope: (url: string) => 'ui' | 'workspace' | 'none',
): ProxyOptions {
  return {
    ...base,
    configure: (proxy) => {
      const apply = (
        proxyReq: { setHeader: (k: string, v: string) => void; removeHeader: (k: string) => void },
        req: { url?: string; headers: { cookie?: string | string[] } },
      ) => {
        const scope = resolveScope(req.url ?? '');
        if (scope === 'none') {
          proxyReq.removeHeader('cookie');
          proxyReq.removeHeader('x-finaimine-session-scope');
          return;
        }
        const cookieName = scope === 'ui' ? UI_COOKIE : WORKSPACE_COOKIE;
        const selected = pickCookieHeader(req.headers.cookie, cookieName);
        if (selected) proxyReq.setHeader('cookie', selected);
        else proxyReq.removeHeader('cookie');
        proxyReq.setHeader('x-finaimine-session-scope', scope);
      };
      proxy.on('proxyReq', apply);
      proxy.on('proxyReqWs', apply);
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const loaded = loadEnv(mode, process.cwd(), '');
  assertBuildAllowed(command, loaded);
  const dataTarget = (loaded.DATA_URL || 'http://localhost:8090').replace(/\/+$/, '');
  const aiTarget = (loaded.AI_URL || 'http://localhost:8000').replace(/\/+$/, '');
  const dataProxy: ProxyOptions = { target: dataTarget, changeOrigin: false };
  const aiProxy: ProxyOptions = { target: aiTarget, changeOrigin: false, ws: true };
  const uiDataProxy = scopedProxy(dataProxy, () => 'ui');
  const workspaceDataProxy = scopedProxy(dataProxy, () => 'workspace');
  const uiAiProxy = scopedProxy(aiProxy, () => 'ui');
  const apiDataProxy = scopedProxy(dataProxy, (url) => (PLATFORM_API_RE.test(url) ? 'ui' : 'workspace'));

  return {
    plugins: [react()],
    // The file reader's worker imports its libraries as modules.
    worker: { format: 'es' as const },
    build: {
      // The app ships as one script by the owner's decision: code-splitting would need a dynamic `import()`, which the
      // imports rule forbids. The limit sits just above today's ~1,282 kB, so the warning comes back if the bundle grows.
      // The spreadsheet and PDF readers are not in it: they are in the file reader's worker, loaded when a file is picked.
      chunkSizeWarningLimit: 1300,
    },
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/health/data': scopedProxy({ ...dataProxy, rewrite: () => '/api/health' }, () => 'none'),
        '/health/ai': scopedProxy({ ...aiProxy, rewrite: () => '/api/health' }, () => 'none'),
        '/api/chat': uiAiProxy,
        '/ws': uiAiProxy,
        '/ui': uiDataProxy,
        '/api': apiDataProxy,
        '/login': workspaceDataProxy,
        '/switch-account': workspaceDataProxy,
        '/logout': workspaceDataProxy,
        '/account': workspaceDataProxy,
        '/wiki': workspaceDataProxy,
        '/workspace-assistant': workspaceDataProxy,
        '/tracking-requests': workspaceDataProxy,
        '/static': workspaceDataProxy,
        '/partials': workspaceDataProxy,
        '/jobs': workspaceDataProxy,
        '/runs': workspaceDataProxy,
        '/schedules': workspaceDataProxy,
        '/pipelines': workspaceDataProxy,
        '/notebooks': workspaceDataProxy,
        '/storage': workspaceDataProxy,
        '/tables': workspaceDataProxy,
        '/sql': workspaceDataProxy,
        '/config': workspaceDataProxy,
        '/settings': workspaceDataProxy,
        '/users': workspaceDataProxy,
        '/workspace': scopedProxy(
          { ...dataProxy, rewrite: (path) => path.replace(/^\/workspace\/?/, '/') },
          () => 'workspace',
        ),
      },
    },
  };
});
