import { defineConfig } from '@playwright/test';

export default defineConfig({
	workers: 1,
	use: {
		baseURL: 'http://localhost:1337',
		locale: 'en-US',
		trace: 'retain-on-failure',
	},
	webServer: {
		command: 'yarn build && yarn electron --no-sandbox --ozone-platform=headless . --test --cli --noAutoTest',
		cwd: '..',
		wait: { stdout: /Karaoke Mugen is (READY|LADY)/ },
		timeout: 300000,
		gracefulShutdown: { signal: 'SIGINT', timeout: 10000 },
	},
});
