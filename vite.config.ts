import { defineConfig, type Plugin } from 'vitest/config';

/*
 * Every build is stamped, in the code and in `version.json` beside it, so a
 * page can tell when it is running code the site no longer serves: a tab that
 * stayed open across a deploy, or one Chrome put back from its own cache when
 * it reopened where it left off. See `src/ui/version.ts`.
 */
const BUILD = new Date().toISOString();
const stamp = (): Plugin => ({
  name: 'build-stamp',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD }) });
  },
});

// `base: './'` keeps asset URLs relative, so the same build works both at the
// site's own domain (https://www.bridgebreak.org/) and from a GitHub Pages
// sub-path (https://<user>.github.io/<repo>/).
//
// `public/CNAME` names that domain and is copied into `dist` by every build,
// which is what keeps the custom domain through a deploy: publishing replaces
// the whole branch, and a CNAME file only in the branch would be wiped.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [stamp()],
  build: { target: 'es2022', outDir: 'dist', sourcemap: true, rollupOptions: { input: ['index.html', 'learn/index.html'] } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
