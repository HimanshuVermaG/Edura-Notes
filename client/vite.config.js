import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Lists the built JS/CSS so the service worker (public/sw.js) can cache them for offline use.
const swAssetList = {
  name: 'sw-asset-list',
  generateBundle(_, bundle) {
    const assets = Object.keys(bundle).filter((file) => file.startsWith('assets/')).map((file) => `/${file}`);
    this.emitFile({ type: 'asset', fileName: 'sw-assets.json', source: JSON.stringify(assets) });
  },
};

export default defineConfig({
  plugins: [react(), swAssetList],
  server: { 
    port: 5173, 
    headers: { 'Cross-Origin-Opener-Policy': 'unsafe-none' },
    proxy: { '/api': { target: 'http://localhost:5001', changeOrigin: true } } 
  },
});
