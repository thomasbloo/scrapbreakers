import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

function buildId(): string {
  const date = new Date().toISOString().slice(0, 10);
  try {
    const sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim() ? '+' : '';
    return `M8-${sha}${dirty} ${date}`;
  } catch {
    return `M8-local ${date}`;
  }
}

// GitHub Pages serves a project from /<repository>/ and an <owner>.github.io repository from the root.
// Actions names the repository in GITHUB_REPOSITORY. Anywhere else, relative paths work from any folder.
function basePath(): string {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
  if (!owner || !repo) return './';
  return repo.toLowerCase() === `${owner.toLowerCase()}.github.io` ? '/' : `/${repo}/`;
}

// The website can be installed as an app. A downloaded file cannot, and would only log an error for the link.
function installable(): Plugin {
  let base = './';
  return {
    name: 'installable',
    configResolved: (config) => { base = config.base; },
    transformIndexHtml: () => [{ tag: 'link', attrs: { rel: 'manifest', href: `${base}manifest.webmanifest` }, injectTo: 'head' }],
  };
}

// `--mode phone` produces one self-contained HTML file that opens straight from
// an Android download, with no server involved.
export default defineConfig(({ mode }) => ({
  base: mode === 'phone' ? './' : basePath(),
  define: { __BUILD_ID__: JSON.stringify(buildId()) },
  plugins: mode === 'phone' ? [viteSingleFile()] : [installable()],
  publicDir: mode === 'phone' ? false : 'public',
  build: {
    outDir: mode === 'phone' ? 'dist-phone' : 'dist',
    target: 'es2022',
    // Rapier ships its WebAssembly inlined, so one large chunk is expected.
    chunkSizeWarningLimit: 6000,
  },
}));
