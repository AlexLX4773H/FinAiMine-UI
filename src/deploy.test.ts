import { describe, expect, it } from 'vitest';
import dockerignore from '../.dockerignore?raw';
import dockerfile from '../Dockerfile?raw';
import composeYml from '../deploy/docker-compose.yml?raw';
import entrypointSh from '../deploy/docker-entrypoint.sh?raw';
import nginxTemplate from '../deploy/nginx.conf.template?raw';
import { assertBuildAllowed, DEV_AUTH_IN_PRODUCTION_MESSAGE } from './buildGuard';
import { parseEnv } from './env';

function parseDockerArgs(content: string): Record<string, string> {
  const args: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('ARG ')) continue;
    const spec = line.slice(4).trim();
    const eq = spec.indexOf('=');
    if (eq === -1) {
      args[spec] = '';
    } else {
      args[spec.slice(0, eq)] = spec.slice(eq + 1);
    }
  }
  return args;
}

function extractNginxBlock(content: string, headerPattern: RegExp): string {
  const match = headerPattern.exec(content);
  expect(match, `expected nginx block matching ${headerPattern.source}`).not.toBeNull();
  const openBrace = content.indexOf('{', match!.index);
  let depth = 0;
  for (let i = openBrace; i < content.length; i += 1) {
    if (content[i] === '{') depth += 1;
    else if (content[i] === '}') {
      depth -= 1;
      if (depth === 0) return content.slice(openBrace, i + 1);
    }
  }
  throw new Error(`Unclosed nginx block for ${headerPattern.source}`);
}

describe('container build guard', () => {
  it('defaults the Dockerfile to a same-origin api-mode, session-auth production build', () => {
    const args = parseDockerArgs(dockerfile);
    expect(args.VITE_DATA_MODE).toBe('api');
    expect(args.VITE_AUTH_MODE).toBe('session');
    expect(args.VITE_DATA_URL).toBe('/');
    expect(args.VITE_AI_URL).toBe('/');
    expect(args.VITE_WORKSPACE_URL).toBe('/');
    expect('VITE_PREFS' in args).toBe(true);

    expect(() => assertBuildAllowed('build', args)).not.toThrow();
    const parsed = parseEnv({ PROD: true, ...args });
    expect(parsed.dataMode).toBe('api');
    expect(parsed.authMode).toBe('session');
    expect(parsed.prefs).toBe('server');
    expect(parsed.dataUrl).toBe('');
    expect(parsed.aiUrl).toBe('');
    expect(parsed.workspaceUrl).toBe('');
    expect(parsed.dataHealthUrl).toBe('/health/data');
    expect(parsed.aiHealthUrl).toBe('/health/ai');
  });

  it('refuses VITE_AUTH_MODE=dev against the Dockerfile defaults via the existing build guard', () => {
    const args = parseDockerArgs(dockerfile);
    expect(() => assertBuildAllowed('build', { ...args, VITE_AUTH_MODE: 'dev' })).toThrow(
      DEV_AUTH_IN_PRODUCTION_MESSAGE,
    );
    expect(() => parseEnv({ PROD: true, ...args, VITE_AUTH_MODE: 'dev' })).toThrow(
      DEV_AUTH_IN_PRODUCTION_MESSAGE,
    );
  });
});

describe('Dockerfile and .dockerignore', () => {
  it('uses node:22-alpine to build and nginxinc/nginx-unprivileged:1.27-alpine with runtime proxy template', () => {
    expect(dockerfile).toMatch(/^FROM\s+node:22-alpine\b/m);
    expect(dockerfile).toMatch(/RUN\s+npm ci\b/);
    expect(dockerfile).toMatch(/RUN\s+npm run build\b/);
    expect(dockerfile).toMatch(/^FROM\s+nginxinc\/nginx-unprivileged:1\.27-alpine\b/m);
    expect(dockerfile).toMatch(/ENV\s+DATA_URL=http:\/\/host\.docker\.internal:8090/);
    expect(dockerfile).toMatch(/AI_URL=http:\/\/host\.docker\.internal:8000/);
    expect(dockerfile).toMatch(/COPY\s+deploy\/nginx\.conf\.template\s+\/etc\/nginx\/finaimine\.conf\.template/);
    expect(dockerfile).toMatch(/COPY\s+deploy\/docker-entrypoint\.sh\s+\/docker-entrypoint\.d\/15-finaimine-proxy\.sh/);
    expect(dockerfile).toMatch(/COPY\s+--from=\S+\s+\/app\/dist\s+\/usr\/share\/nginx\/html/);
    expect(dockerfile).toMatch(/^EXPOSE\s+8080\b/m);
    expect(dockerfile).toMatch(/^HEALTHCHECK\b.*wget -qO- http:\/\/localhost:8080\/healthz/m);
    expect(dockerfile).toMatch(/^USER\s+101\b/m);

    for (const key of ['VITE_DATA_URL', 'VITE_AI_URL', 'VITE_WORKSPACE_URL', 'VITE_DATA_MODE', 'VITE_AUTH_MODE', 'VITE_PREFS']) {
      const envIndex = dockerfile.search(new RegExp(`\\b${key}=\\$\\{?${key}\\}?`));
      const buildIndex = dockerfile.indexOf('RUN npm run build');
      expect(envIndex, `${key} exported as ENV before build`).toBeGreaterThan(-1);
      expect(envIndex).toBeLessThan(buildIndex);
    }
  });

  it('entrypoint validates runtime DATA_URL and AI_URL and defaults to host.docker.internal', () => {
    expect(entrypointSh).toContain('DATA_URL:-http://host.docker.internal:8090');
    expect(entrypointSh).toContain('AI_URL:-http://host.docker.internal:8000');
    expect(entrypointSh).toContain('envsubst');
    expect(entrypointSh).toContain('/etc/resolv.conf');
    expect(entrypointSh).toContain('/etc/hosts');
  });

  it('ignores build output, git, and secret env files while keeping env templates', () => {
    const lines = dockerignore.split(/\r?\n/).map((line) => line.trim());
    for (const ignored of [
      'node_modules',
      'dist',
      'dist-e2e',
      '.git',
      '.env*',
      '**/.env*',
      'test-results',
      'playwright-report',
      '.superpowers',
    ]) {
      expect(lines).toContain(ignored);
    }
    expect(lines).toContain('!.env.example');
    expect(lines).toContain('!.env.sample');
    expect(lines).toContain('!deploy/.env.example');
  });
});

describe('deploy/nginx.conf.template', () => {
  it('listens on 8080 (IPv4 and IPv6), uses dynamic resolver, and falls back to /index.html for SPA routes', () => {
    expect(nginxTemplate).toMatch(/\blisten\s+8080;/);
    expect(nginxTemplate).toMatch(/\blisten\s+\[::\]:8080;/);
    expect(nginxTemplate).toMatch(/\bresolver\s+\$\{NGINX_RESOLVER\}\s+valid=10s\s+ipv6=off;/);
    expect(nginxTemplate).toMatch(/\bset\s+\$data_upstream\s+"\$\{DATA_UPSTREAM\}";/);
    expect(nginxTemplate).toMatch(/\bset\s+\$ai_upstream\s+"\$\{AI_UPSTREAM\}";/);
    expect(nginxTemplate).toMatch(/\btry_files\s+\$uri\s+\/index\.html;/);
  });

  it('proxies independent health probes and container liveness endpoint', () => {
    expect(extractNginxBlock(nginxTemplate, /location\s+=\s+\/healthz\s*\{/)).toContain('return 200');
    const dataHealth = extractNginxBlock(nginxTemplate, /location\s+=\s+\/health\/data\s*\{/);
    expect(dataHealth).toContain('${DATA_UPSTREAM}/api/health');
    expect(dataHealth).toContain('Cache-Control "no-store"');
    const aiHealth = extractNginxBlock(nginxTemplate, /location\s+=\s+\/health\/ai\s*\{/);
    expect(aiHealth).toContain('${AI_UPSTREAM}/api/health');
    expect(aiHealth).toContain('Cache-Control "no-store"');
  });

  it('proxies AI chat and WebSockets preserving Host and Origin for origin checks with UI cookie only', () => {
    for (const pattern of [
      /location\s+\/api\/chat\/\s*\{/,
      /location\s+=\s+\/api\/chat\s*\{/,
      /location\s+\/ws\/\s*\{/,
      /location\s+=\s+\/ws\s*\{/,
    ]) {
      const block = extractNginxBlock(nginxTemplate, pattern);
      expect(block).toContain('proxy_pass $ai_upstream;');
      expect(block).toContain('proxy_http_version 1.1;');
      expect(block).toContain('proxy_set_header Host $http_host;');
      expect(block).toContain('proxy_set_header Cookie $ui_session_cookie_header;');
      expect(block).toContain('proxy_set_header X-FinAiMine-Session-Scope "ui";');
      expect(block).toContain('proxy_set_header Upgrade $http_upgrade;');
      expect(block).toContain('proxy_set_header Connection $connection_upgrade;');
      expect(block).toContain('proxy_buffering off;');
      expect(block).not.toMatch(/proxy_set_header\s+Origin\b/);
    }
  });

  it('isolates UI and workspace session cookies across platform APIs, /ui/, and Data workspace routes', () => {
    expect(nginxTemplate).toMatch(/map\s+\$http_cookie\s+\$ui_session_cookie_header/);
    expect(nginxTemplate).toContain('finaimine_ui_session=');
    expect(nginxTemplate).toMatch(/map\s+\$http_cookie\s+\$workspace_session_cookie_header/);
    expect(nginxTemplate).toContain('finaimine_session=');

    const dataHealth = extractNginxBlock(nginxTemplate, /location\s+=\s+\/health\/data\s*\{/);
    expect(dataHealth).toContain('proxy_set_header Cookie "";');
    const aiHealth = extractNginxBlock(nginxTemplate, /location\s+=\s+\/health\/ai\s*\{/);
    expect(aiHealth).toContain('proxy_set_header Cookie "";');

    const uiAuthBlock = extractNginxBlock(nginxTemplate, /location\s+\/ui\/\s*\{/);
    expect(uiAuthBlock).toContain('proxy_pass $data_upstream;');
    expect(uiAuthBlock).toContain('proxy_set_header Cookie $ui_session_cookie_header;');
    expect(uiAuthBlock).toContain('proxy_set_header X-FinAiMine-Session-Scope "ui";');
    expect(uiAuthBlock).toContain('proxy_redirect ${DATA_URL}/ /;');
    expect(uiAuthBlock).toContain('proxy_cookie_domain off;');

    const platformApiBlock = extractNginxBlock(
      nginxTemplate,
      /location\s+~\s+\^\/api\/\(me\|market\|search\|stocks\|index\|news\|funds\|tracking\)/,
    );
    expect(platformApiBlock).toContain('proxy_pass $data_upstream;');
    expect(platformApiBlock).toContain('proxy_set_header Cookie $ui_session_cookie_header;');
    expect(platformApiBlock).toContain('proxy_set_header X-FinAiMine-Session-Scope "ui";');
    expect(platformApiBlock).toContain('proxy_redirect ${DATA_URL}/ /;');
    expect(platformApiBlock).toContain('proxy_cookie_domain off;');

    const workspaceApiBlock = extractNginxBlock(nginxTemplate, /location\s+\/api\/\s*\{/);
    expect(workspaceApiBlock).toContain('proxy_pass $data_upstream;');
    expect(workspaceApiBlock).toContain('proxy_set_header Host $http_host;');
    expect(workspaceApiBlock).toContain('proxy_set_header Cookie $workspace_session_cookie_header;');
    expect(workspaceApiBlock).toContain('proxy_set_header X-FinAiMine-Session-Scope "workspace";');
    expect(workspaceApiBlock).toContain('proxy_redirect ${DATA_URL}/ /;');
    expect(workspaceApiBlock).toContain('proxy_cookie_domain off;');

    const workspaceHomeBlock = extractNginxBlock(nginxTemplate, /location\s+=\s+\/workspace\/\s*\{/);
    expect(workspaceHomeBlock).toContain('proxy_set_header Cookie $workspace_session_cookie_header;');
    expect(workspaceHomeBlock).toContain('proxy_set_header X-FinAiMine-Session-Scope "workspace";');

    const authBlock = extractNginxBlock(nginxTemplate, /location\s+~\s+\^\/\(login\|switch-account\|logout\|account/);
    expect(nginxTemplate).toContain('account|wiki|workspace-assistant|tracking-requests|static');
    expect(authBlock).toContain('proxy_pass $data_upstream;');
    expect(authBlock).toContain('proxy_set_header Host $http_host;');
    expect(authBlock).toContain('proxy_set_header Cookie $workspace_session_cookie_header;');
    expect(authBlock).toContain('proxy_set_header X-FinAiMine-Session-Scope "workspace";');
    expect(authBlock).toContain('proxy_redirect ${DATA_URL}/ /;');
    expect(authBlock).toContain('proxy_cookie_domain off;');
  });

  it('sets immutable long-term caching for /assets/, no-cache for index.html, security headers, and gzip', () => {
    const assetsBlock = extractNginxBlock(nginxTemplate, /location\s+\/assets\/\s*\{/);
    expect(assetsBlock).toMatch(/add_header\s+Cache-Control\s+"public,\s*max-age=31536000,\s*immutable";/);
    expect(assetsBlock).not.toMatch(/add_header\s+Cache-Control\b[^;]*\balways\b/);

    const indexBlock = extractNginxBlock(nginxTemplate, /location\s+=\s+\/index\.html\s*\{/);
    expect(indexBlock).toMatch(/add_header\s+Cache-Control\s+"no-cache"/);

    for (const scope of [nginxTemplate, assetsBlock, indexBlock]) {
      expect(scope).toMatch(/add_header\s+X-Content-Type-Options\s+"nosniff"\s+always;/);
      expect(scope).toMatch(/add_header\s+Referrer-Policy\s+"same-origin"\s+always;/);
      expect(scope).toMatch(/add_header\s+X-Frame-Options\s+"DENY"\s+always;/);
    }

    expect(nginxTemplate).toMatch(/\bgzip\s+on;/);
    const gzipTypes = /\bgzip_types\s+([^;]+);/.exec(nginxTemplate)?.[1] ?? '';
    expect(gzipTypes).toContain('text/css');
    expect(gzipTypes).toContain('image/svg+xml');
    expect(gzipTypes).toMatch(/javascript/);
  });
});

describe('deploy/docker-compose.yml', () => {
  it('runs independently with no external network, host-gateway, and runtime DATA_URL/AI_URL', () => {
    expect(composeYml).toMatch(/^name:\s*finaimine-ui\b/m);
    expect(composeYml).toMatch(/^\s+finaimine-ui:\s*$/m);
    expect(composeYml).toMatch(/context:\s*\.\./);
    expect(composeYml).toContain('${UI_PORT:-5173}:8080');
    expect(composeYml).toMatch(/restart:\s*unless-stopped/);
    expect(composeYml).toContain('DATA_URL: ${DATA_URL:-http://host.docker.internal:8090}');
    expect(composeYml).toContain('AI_URL: ${AI_URL:-http://host.docker.internal:8000}');
    expect(composeYml).toContain('host.docker.internal:host-gateway');
    expect(composeYml).not.toMatch(/external:\s*true/);
    expect(composeYml).not.toContain('finaimine-net');
    for (const key of ['VITE_DATA_URL', 'VITE_AI_URL', 'VITE_WORKSPACE_URL']) {
      expect(composeYml).toContain(`${key}: /`);
    }
    for (const key of ['VITE_DATA_URL', 'VITE_AI_URL', 'VITE_WORKSPACE_URL', 'VITE_DATA_MODE', 'VITE_AUTH_MODE', 'VITE_PREFS']) {
      expect(composeYml).toContain(`${key}:`);
    }
  });
});
