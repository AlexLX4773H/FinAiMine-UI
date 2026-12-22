import { describe, expect, it } from 'vitest';
import dockerignore from '../.dockerignore?raw';
import dockerfile from '../Dockerfile?raw';
import composeYml from '../deploy/docker-compose.yml?raw';
import nginxConf from '../deploy/nginx.conf?raw';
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
  it('defaults the Dockerfile to an api-mode, session-auth production build', () => {
    const args = parseDockerArgs(dockerfile);
    expect(args.VITE_DATA_MODE).toBe('api');
    expect(args.VITE_AUTH_MODE).toBe('session');
    expect('VITE_API_URL' in args).toBe(true);
    expect('VITE_WORKSPACE_URL' in args).toBe(true);
    expect('VITE_PREFS' in args).toBe(true);

    expect(() => assertBuildAllowed('build', args)).not.toThrow();
    const parsed = parseEnv({ PROD: true, ...args });
    expect(parsed.dataMode).toBe('api');
    expect(parsed.authMode).toBe('session');
    expect(parsed.prefs).toBe('server');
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
  it('uses node:22-alpine to build and nginxinc/nginx-unprivileged:1.27-alpine to serve on 8080', () => {
    expect(dockerfile).toMatch(/^FROM\s+node:22-alpine\b/m);
    expect(dockerfile).toMatch(/RUN\s+npm ci\b/);
    expect(dockerfile).toMatch(/RUN\s+npm run build\b/);
    expect(dockerfile).toMatch(/^FROM\s+nginxinc\/nginx-unprivileged:1\.27-alpine\b/m);
    expect(dockerfile).toMatch(/COPY\s+deploy\/nginx\.conf\s+\/etc\/nginx\/conf\.d\/default\.conf/);
    expect(dockerfile).toMatch(/COPY\s+--from=\S+\s+\/app\/dist\s+\/usr\/share\/nginx\/html/);
    expect(dockerfile).toMatch(/^EXPOSE\s+8080\b/m);
    expect(dockerfile).toMatch(/^HEALTHCHECK\b.*wget -qO- http:\/\/localhost:8080\//m);

    for (const key of ['VITE_API_URL', 'VITE_WORKSPACE_URL', 'VITE_DATA_MODE', 'VITE_AUTH_MODE', 'VITE_PREFS']) {
      const envIndex = dockerfile.search(new RegExp(`\\b${key}=\\$\\{?${key}\\}?`));
      const buildIndex = dockerfile.indexOf('RUN npm run build');
      expect(envIndex, `${key} exported as ENV before build`).toBeGreaterThan(-1);
      expect(envIndex).toBeLessThan(buildIndex);
    }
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

describe('deploy/nginx.conf', () => {
  it('listens on 8080 (IPv4 and IPv6) and falls back to /index.html for SPA routes', () => {
    expect(nginxConf).toMatch(/\blisten\s+8080;/);
    expect(nginxConf).toMatch(/\blisten\s+\[::\]:8080;/);
    expect(nginxConf).toMatch(/\btry_files\s+\$uri\s+\/index\.html;/);
  });

  it('sets immutable long-term caching for /assets/ and no-cache for index.html', () => {
    const assetsBlock = extractNginxBlock(nginxConf, /location\s+\/assets\/\s*\{/);
    expect(assetsBlock).toMatch(/add_header\s+Cache-Control\s+"public,\s*max-age=31536000,\s*immutable";/);
    expect(assetsBlock).not.toMatch(/add_header\s+Cache-Control\b[^;]*\balways\b/);

    const indexBlock = extractNginxBlock(nginxConf, /location\s+=\s+\/index\.html\s*\{/);
    expect(indexBlock).toMatch(/add_header\s+Cache-Control\s+"no-cache"/);
  });

  it('sets security headers everywhere including cache locations and enables gzip for js, css, and svg', () => {
    for (const scope of [
      nginxConf,
      extractNginxBlock(nginxConf, /location\s+\/assets\/\s*\{/),
      extractNginxBlock(nginxConf, /location\s+=\s+\/index\.html\s*\{/),
    ]) {
      expect(scope).toMatch(/add_header\s+X-Content-Type-Options\s+"nosniff"\s+always;/);
      expect(scope).toMatch(/add_header\s+Referrer-Policy\s+"same-origin"\s+always;/);
      expect(scope).toMatch(/add_header\s+X-Frame-Options\s+"DENY"\s+always;/);
    }

    expect(nginxConf).toMatch(/\bgzip\s+on;/);
    const gzipTypes = /\bgzip_types\s+([^;]+);/.exec(nginxConf)?.[1] ?? '';
    expect(gzipTypes).toContain('text/css');
    expect(gzipTypes).toContain('image/svg+xml');
    expect(gzipTypes).toMatch(/javascript/);
  });
});

describe('deploy/docker-compose.yml', () => {
  it('configures service finaimine-ui on 5173:8080 joining external finaimine-net', () => {
    expect(composeYml).toMatch(/^name:\s*finaimine-ui\b/m);
    expect(composeYml).toMatch(/^\s+finaimine-ui:\s*$/m);
    expect(composeYml).toMatch(/context:\s*\.\./);
    expect(composeYml).toMatch(/5173:8080/);
    expect(composeYml).toMatch(/restart:\s*unless-stopped/);
    expect(composeYml).toMatch(/finaimine-net/);
    expect(composeYml).toMatch(/external:\s*true/);
    for (const key of ['VITE_API_URL', 'VITE_WORKSPACE_URL', 'VITE_DATA_MODE', 'VITE_AUTH_MODE', 'VITE_PREFS']) {
      expect(composeYml).toContain(`${key}:`);
    }
  });
});
