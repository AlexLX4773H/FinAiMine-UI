import { describe, expect, it } from 'vitest';
import dockerignore from '../.dockerignore?raw';
import dockerfile from '../Dockerfile?raw';
import composeYml from '../deploy/docker-compose.yml?raw';
import entrypointSh from '../deploy/docker-entrypoint.sh?raw';
import nginxTemplate from '../deploy/nginx.conf.template?raw';
import viteConfig from '../vite.config.ts?raw';
import { assertBuildAllowed, DEV_AUTH_IN_PRODUCTION_MESSAGE } from './buildGuard';
import httpSource from './data/http.ts?raw';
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

/** Unescapes a double-quoted nginx token using ngx_conf_read_token rules. */
function unescapeNginxQuoted(token: string): string {
  let out = '';
  for (let i = 0; i < token.length; i += 1) {
    if (token[i] === '\\' && i + 1 < token.length) {
      const next = token[i + 1];
      if (next === '\\' || next === '"' || next === "'") {
        out += next;
        i += 1;
        continue;
      }
      if (next === 'n') {
        out += '\n';
        i += 1;
        continue;
      }
      if (next === 'r') {
        out += '\r';
        i += 1;
        continue;
      }
      if (next === 't') {
        out += '\t';
        i += 1;
        continue;
      }
    }
    out += token[i];
  }
  return out;
}

function compileRawPathMatcher(content: string): (requestUri: string) => boolean {
  const rawPathMap = extractNginxBlock(content, /map\s+\$request_uri\s+\$raw_path\s*\{/);
  const rawMatch = /"~([^"]+)"\s+\$1;/.exec(rawPathMap);
  expect(rawMatch).not.toBeNull();
  const rawPathRe = new RegExp(unescapeNginxQuoted(rawMatch![1]));

  const badPathMap = extractNginxBlock(content, /map\s+\$raw_path\s+\$bad_raw_path\s*\{/);
  const rules: RegExp[] = [];
  for (const match of badPathMap.matchAll(/"~(?!\*)([^"]+)"\s+1;|"~\*([^"]+)"\s+1;/g)) {
    const pattern = match[1] ?? match[2];
    const flags = match[2] !== undefined ? 'i' : '';
    rules.push(new RegExp(unescapeNginxQuoted(pattern), flags));
  }
  expect(rules.length).toBeGreaterThanOrEqual(3);

  return (requestUri: string) => {
    const rawPath = rawPathRe.exec(requestUri)?.[1] ?? '';
    return rules.some((re) => re.test(rawPath));
  };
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
  it('listens on 8080 (IPv4 and IPv6), rejects missing Host, uses relative redirects, and falls back to /index.html for /profile', () => {
    expect(nginxTemplate).toMatch(/\blisten\s+8080;/);
    expect(nginxTemplate).toMatch(/\blisten\s+\[::\]:8080;/);
    expect(nginxTemplate).toMatch(/\babsolute_redirect\s+off;/);
    expect(nginxTemplate).toMatch(/if\s+\(\$http_host\s*=\s*""\)\s*\{\s*return\s+400;\s*\}/);
    expect(nginxTemplate).toMatch(/if\s+\(\$bad_raw_path\)\s*\{\s*return\s+400;\s*\}/);
    expect(nginxTemplate).toMatch(/\bresolver\s+\$\{NGINX_RESOLVER\}\s+valid=10s\s+ipv6=off;/);
    expect(nginxTemplate).toMatch(/\bset\s+\$data_upstream\s+"\$\{DATA_UPSTREAM\}";/);
    expect(nginxTemplate).toMatch(/\bset\s+\$ai_upstream\s+"\$\{AI_UPSTREAM\}";/);
    expect(nginxTemplate).toMatch(/\btry_files\s+\$uri\s+\/index\.html;/);
    // /profile is not shadowed by any Data proxy regex and falls through to SPA index.html.
    expect(nginxTemplate).not.toMatch(/location\s+~\s+\^\/\([^)]*\bprofile\b/);
  });

  it('rejects ambiguous raw paths (path only) while allowing encoded slashes in ?next= queries', () => {
    const isRejected = compileRawPathMatcher(nginxTemplate);
    for (const bad of [
      '/health/..%2fetc',
      '/health/..%2Fetc',
      '/api/me%2f..%2fusers',
      '/api/chat%5cadmin',
      '/api/chat\\admin',
      '/api/me/./profile',
      '/api/me/../users',
      '/api/me/%2e%2e/users',
      '/api/me/%2E/profile',
      '/api/me/.',
      '/api/me/..',
      '/api//me',
      '//evil.example/',
      '/api/me%00',
      '/api/me%0d%0a',
    ]) {
      expect(isRejected(bad), `expected ${bad} to be rejected`).toBe(true);
    }

    for (const good of [
      '/',
      '/profile',
      '/ui/login?next=https%3A%2F%2Fdashboard.example.com%2Fstocks',
      '/ui/signup?next=https%3A%2F%2Fdashboard.example.com%2F..%2Ffoo',
      '/api/stocks/M%26M',
      '/api/me/profile',
      '/api/me/access-requests/12/withdraw',
      '/assets/index-123.js',
      '/logo.svg',
      '/workspace/',
    ]) {
      expect(isRejected(good), `expected ${good} to be allowed`).toBe(false);
    }
  });

  it('proxies fixed health probe URIs and rejects any other /health/* suffix', () => {
    expect(extractNginxBlock(nginxTemplate, /location\s+=\s+\/healthz\s*\{/)).toContain('return 200');
    const dataHealth = extractNginxBlock(nginxTemplate, /location\s+=\s+\/health\/data\s*\{/);
    expect(dataHealth).toContain('${DATA_UPSTREAM}/api/health');
    expect(dataHealth).toContain('proxy_set_header X-Forwarded-Host "";');
    expect(dataHealth).toContain('Cache-Control "no-store"');
    const aiHealth = extractNginxBlock(nginxTemplate, /location\s+=\s+\/health\/ai\s*\{/);
    expect(aiHealth).toContain('${AI_UPSTREAM}/api/health');
    expect(aiHealth).toContain('proxy_set_header X-Forwarded-Host "";');
    expect(aiHealth).toContain('Cache-Control "no-store"');
    expect(extractNginxBlock(nginxTemplate, /location\s+\/health\/\s*\{/)).toContain('return 404;');
  });

  it('proxies AI chat with exact segment boundary, disables /ws, and strips forwarded-host and upgrade headers', () => {
    for (const pattern of [/location\s+\/api\/chat\/\s*\{/, /location\s+=\s+\/api\/chat\s*\{/]) {
      const block = extractNginxBlock(nginxTemplate, pattern);
      expect(block).toContain('proxy_pass $ai_upstream;');
      expect(block).toContain('proxy_http_version 1.1;');
      expect(block).toContain('proxy_set_header Host $http_host;');
      expect(block).toContain('proxy_set_header X-Forwarded-Host "";');
      expect(block).toContain('proxy_set_header Cookie $ui_session_cookie_header;');
      expect(block).toContain('proxy_set_header X-FinAiMine-Session-Scope "ui";');
      expect(block).toContain('proxy_set_header Upgrade "";');
      expect(block).toContain('proxy_set_header Connection "";');
      expect(block).toContain('proxy_buffering off;');
      expect(block).not.toMatch(/proxy_set_header\s+Origin\b/);
    }
    expect(extractNginxBlock(nginxTemplate, /location\s+=\s+\/ws\s*\{/)).toContain('return 404;');
    expect(extractNginxBlock(nginxTemplate, /location\s+\/ws\/\s*\{/)).toContain('return 404;');
    expect(nginxTemplate).not.toContain('$http_upgrade');
    expect(nginxTemplate).not.toContain('proxy_set_header X-Forwarded-Host $http_host;');
  });

  it('sends every Data API the dashboard calls through the dashboard session, in production and in dev', () => {
    const called = new Set([...httpSource.matchAll(/\/api\/([a-z]+)/g)].map((m) => m[1]));
    expect(called.size).toBeGreaterThan(5);
    const nginx = /location ~ \^\/api\/\(([a-z|]+)\)\(\/\|\$\)/.exec(nginxTemplate)?.[1].split('|') ?? [];
    const dev = /PLATFORM_API_RE = \/\^\\\/api\\\/\(([a-z|]+)\)/.exec(viteConfig)?.[1].split('|') ?? [];
    for (const name of called) {
      expect(nginx, `nginx.conf.template: /api/${name}`).toContain(name);
      expect(dev, `vite.config.ts: /api/${name}`).toContain(name);
    }
  });

  it('isolates UI and workspace session cookies and blocks WebSocket upgrades to Data', () => {
    expect(nginxTemplate).toMatch(/map\s+\$http_cookie\s+\$ui_session_cookie_header/);
    expect(nginxTemplate).toContain('finaimine_ui_session=');
    expect(nginxTemplate).toMatch(/map\s+\$http_cookie\s+\$workspace_session_cookie_header/);
    expect(nginxTemplate).toContain('finaimine_session=');

    const dataHealth = extractNginxBlock(nginxTemplate, /location\s+=\s+\/health\/data\s*\{/);
    expect(dataHealth).toContain('proxy_set_header Cookie "";');
    const aiHealth = extractNginxBlock(nginxTemplate, /location\s+=\s+\/health\/ai\s*\{/);
    expect(aiHealth).toContain('proxy_set_header Cookie "";');

    const uiAuthBlock = extractNginxBlock(nginxTemplate, /location\s+\/ui\/\s*\{/);
    const platformApiBlock = extractNginxBlock(
      nginxTemplate,
      /location\s+~\s+\^\/api\/\(me\|market\|search\|stocks\|index\|news\|funds\|tracking\|predictions\)/,
    );
    const workspaceApiBlock = extractNginxBlock(nginxTemplate, /location\s+\/api\/\s*\{/);
    const workspaceHomeBlock = extractNginxBlock(nginxTemplate, /location\s+=\s+\/workspace\/\s*\{/);
    const authBlock = extractNginxBlock(nginxTemplate, /location\s+~\s+\^\/\(login\|switch-account\|logout\|account/);

    for (const block of [uiAuthBlock, platformApiBlock]) {
      expect(block).toContain('proxy_pass $data_upstream;');
      expect(block).toContain('proxy_set_header Host $http_host;');
      expect(block).toContain('proxy_set_header X-Forwarded-Host "";');
      expect(block).toContain('proxy_set_header Cookie $ui_session_cookie_header;');
      expect(block).toContain('proxy_set_header X-FinAiMine-Session-Scope "ui";');
      expect(block).toContain('proxy_set_header Upgrade "";');
      expect(block).toContain('proxy_set_header Connection "";');
      expect(block).toContain('proxy_redirect ${DATA_URL}/ /;');
      expect(block).toContain('proxy_cookie_domain off;');
    }

    for (const block of [workspaceApiBlock, workspaceHomeBlock, authBlock]) {
      expect(block).toContain('proxy_pass $data_upstream;');
      expect(block).toContain('proxy_set_header Host $http_host;');
      expect(block).toContain('proxy_set_header X-Forwarded-Host "";');
      expect(block).toContain('proxy_set_header Cookie $workspace_session_cookie_header;');
      expect(block).toContain('proxy_set_header X-FinAiMine-Session-Scope "workspace";');
      expect(block).toContain('proxy_set_header Upgrade "";');
      expect(block).toContain('proxy_set_header Connection "";');
      expect(block).toContain('proxy_redirect ${DATA_URL}/ /;');
      expect(block).toContain('proxy_cookie_domain off;');
    }

    expect(extractNginxBlock(nginxTemplate, /location\s+=\s+\/workspace\s*\{/)).toContain('return 302 /workspace/;');
    expect(workspaceHomeBlock).toContain('rewrite ^/workspace/$ / break;');
    expect(nginxTemplate).toContain('account|wiki|workspace-assistant|tracking-requests|static');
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
