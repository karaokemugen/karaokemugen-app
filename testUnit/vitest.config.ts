import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: {
		alias: {
			electron: resolve(import.meta.dirname, 'mocks/electron.ts'),
		},
	},
	test: {
		dir: 'testUnit',
		server: {
			deps: {
				inline: [/@sentry\/electron/],
			},
		},
	},
});
