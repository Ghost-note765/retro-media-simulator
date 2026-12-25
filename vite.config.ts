import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function makeBuildVersion(): string {
  const pkgPath = path.resolve(__dirname, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
  const baseVer = pkg.version || '1.0.0';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${baseVer}-${stamp}`;
}

function pwaAutoSyncPlugin(buildVersion: string): Plugin {
  let outDir = path.resolve(__dirname, 'dist');
  const emittedAssets = new Set<string>([
    './',
    './index.html',
    './manifest.webmanifest',
    './icon.svg',
    './presets/v1_presets.json',
  ]);

  return {
    name: 'retro-pwa-auto-sync',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (fileName.startsWith('assets/')) {
          emittedAssets.add(`./${fileName}`);
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(
          {
            version: buildVersion,
            builtAt: new Date().toISOString(),
          },
          null,
          2
        ),
      });
      // Static-host cache headers (Cloudflare Pages / Netlify) so sw.js & version.json are never stale
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: [
          '/sw.js',
          '  Cache-Control: no-cache, no-store, must-revalidate',
          '',
          '/version.json',
          '  Cache-Control: no-cache, no-store, must-revalidate',
          '',
          '/index.html',
          '  Cache-Control: no-cache, no-store, must-revalidate',
          '',
          '/presets/*',
          '  Cache-Control: no-cache, must-revalidate',
          '',
          '/assets/*',
          '  Cache-Control: public, max-age=31536000, immutable',
          '',
        ].join('\n'),
      });
    },
    closeBundle() {
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const raw = fs.readFileSync(swPath, 'utf8');
      const stamped = raw
        .replace(/__RETRO_BUILD_VERSION__/g, buildVersion)
        .replace(/__RETRO_PRECACHE_ASSETS__/g, JSON.stringify(Array.from(emittedAssets)));
      fs.writeFileSync(swPath, stamped, 'utf8');
    },
  };
}

export default defineConfig(({ command }) => {
  const buildVersion = command === 'build' ? makeBuildVersion() : 'dev';
  return {
    base: './',
    define: {
      __APP_BUILD_VERSION__: JSON.stringify(buildVersion),
    },
    plugins: [react(), pwaAutoSyncPlugin(buildVersion)],
    server: {
      host: true,
      port: 5173,
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
              return 'react-vendor';
            }
            if (
              id.includes('src/engine/v106Shaders') ||
              id.includes('src/engine/v108Shaders') ||
              id.includes('src/shaders/')
            ) {
              return 'shaders-pack';
            }
            return undefined;
          },
        },
      },
    },
  };
});
