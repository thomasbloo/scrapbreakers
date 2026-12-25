import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

function buildId(): string {
  const date = new Date().toISOString().slice(0, 10);
  try {
    const sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim() ? '+' : '';
    return `M1-${sha}${dirty} ${date}`;
  } catch {
    return `M1-local ${date}`;
  }
}

// `--mode phone` produces one self-contained HTML file that opens straight from
// an Android download, with no server involved.
export default defineConfig(({ mode }) => ({
  base: './',
  define: { __BUILD_ID__: JSON.stringify(buildId()) },
  plugins: mode === 'phone' ? [viteSingleFile()] : [],
  build: {
    outDir: mode === 'phone' ? 'dist-phone' : 'dist',
    target: 'es2022',
    // Rapier ships its WebAssembly inlined, so one large chunk is expected.
    chunkSizeWarningLimit: 6000,
  },
}));
