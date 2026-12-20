import { setTimeout as sleep } from 'timers/promises';
import { describe, expect, it } from 'vitest';

import { Mutex } from '../../../../src/lib/utils/mutex.js';

describe('Mutex', () => {
	it('runs one function at a time, in the order they were called', async () => {
		const mutex = new Mutex();
		const events: string[] = [];
		const job = (name: string, ms: number) =>
			mutex.run(async () => {
				events.push(`${name} start`);
				await sleep(ms);
				events.push(`${name} end`);
				return name;
			});
		expect(await Promise.all([job('slow', 20), job('fast', 0)])).toEqual(['slow', 'fast']);
		expect(events).toEqual(['slow start', 'slow end', 'fast start', 'fast end']);
	});

	it('lets the next one in after an error', async () => {
		const mutex = new Mutex();
		const failing = mutex.run(async () => {
			throw new Error('failed');
		});
		const next = mutex.run(async () => 'next');
		await expect(failing).rejects.toThrow('failed');
		expect(await next).toBe('next');
	});

	it('lets only one in when the lock is released twice', async () => {
		const mutex = new Mutex();
		const release = await mutex.acquire();
		const entered: string[] = [];
		const second = mutex.acquire().then(() => entered.push('second'));
		mutex.acquire().then(() => entered.push('third'));
		release();
		release();
		await second;
		await sleep(10);
		expect(entered).toEqual(['second']);
	});
});
