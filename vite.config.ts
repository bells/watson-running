import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { searchIndex } from './plugins/search';
import process from 'node:process';
import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import yaml from '@modyfi/vite-plugin-yaml';
import svgr from 'vite-plugin-svgr';
import { runReviewEvidence } from './plugins/runReviewEvidence';

const colorClassMapping: { [key: string]: string } = {
  '#1a1a1a': 'svg-color-bg',
  '#222': 'svg-color-bg',
  '#444': 'svg-color-inactive-cell',
  '#4dd2ff': 'svg-color-active-cell',
  '#fff': 'svg-color-text',
  '#e1ed5e': 'svg-color-text',
};

const resolveBasePath = (pathPrefix: string | undefined) => {
  const normalized = pathPrefix?.trim();
  if (!normalized || normalized === '/') {
    return '/';
  }
  return `/${normalized.replace(/^\/+|\/+$/g, '')}/`;
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'RUN_AGENT_');
  const site: unknown = parse(
    readFileSync(new URL('./config.yml', import.meta.url), 'utf8')
  );
  const classic =
    !!site &&
    typeof site === 'object' &&
    'theme_preset' in site &&
    site.theme_preset === 'classic';
  return {
    plugins: [
      runReviewEvidence(),
      searchIndex(classic),
      react(),
      tailwindcss(),
      yaml(),
      svgr({
        include: ['**/*.svg'],
        svgrOptions: {
          exportType: 'named',
          namedExport: 'ReactComponent',
          plugins: ['@svgr/plugin-svgo', '@svgr/plugin-jsx'],
          svgoConfig: {
            floatPrecision: 2,
            plugins: [
              {
                name: 'preset-default',
                params: {
                  overrides: {
                    removeTitle: false,
                    removeViewBox: false,
                  },
                },
              },
              {
                name: 'addClassesByFillColor',
                fn: () => {
                  return {
                    element: {
                      enter: (node: {
                        attributes: {
                          fill?: string;
                          stroke?: string;
                          class?: string;
                        };
                      }) => {
                        const fillColor = node.attributes.fill;
                        if (fillColor) {
                          const lowerCaseFill = fillColor.toLowerCase();
                          if (colorClassMapping[lowerCaseFill]) {
                            node.attributes.class =
                              colorClassMapping[lowerCaseFill];
                          }
                        }
                        const strokeColor = node.attributes.stroke;
                        if (strokeColor) {
                          const lowerCaseStroke = strokeColor.toLowerCase();
                          if (colorClassMapping[lowerCaseStroke]) {
                            const existingClass = node.attributes.class || '';
                            const newClass = colorClassMapping[lowerCaseStroke];
                            if (!existingClass.includes(newClass)) {
                              node.attributes.class =
                                `${existingClass} ${newClass}`.trim();
                            }
                          }
                        }
                      },
                    },
                  };
                },
              },
            ],
          },
        },
      }),
    ],
    server: {
      proxy: {
        '/api': {
          target: env.RUN_AGENT_PROXY_TARGET || 'http://localhost:8080',
          changeOrigin: true,
        },
      },
    },
    // Vite preview otherwise inherits server.proxy; chat is development-only.
    preview: { proxy: {} },
    optimizeDeps: {
      exclude: ['maplibre-gl'],
    },
    base: resolveBasePath(process.env.PATH_PREFIX),
    define: {
      'import.meta.env.VERCEL': JSON.stringify(process.env.VERCEL),
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
        '@config': path.resolve(import.meta.dirname, 'config.yml'),
        '@core': path.resolve(import.meta.dirname, './src/core'),
        '@themes': path.resolve(import.meta.dirname, './src/themes'),
        '@assets': path.resolve(import.meta.dirname, './assets'),
      },
    },
    build: {
      manifest: true,
      modulePreload: false,
      outDir: './dist',
    },
  };
});
