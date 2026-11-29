// Bundles the extension entry point and its runtime dependencies into dist/extension.js.
import * as esbuild from 'esbuild';

const production = process.argv.includes('--production');

/**
 * Builds the single CommonJS bundle the editor loads. `vscode` stays external because the host provides it.
 */
async function main() {
  await esbuild.build({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    outfile: 'dist/extension.js',
    external: ['vscode'],
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    sourcemap: !production,
    minify: production,
    logLevel: 'info'
  });
}

await main();
