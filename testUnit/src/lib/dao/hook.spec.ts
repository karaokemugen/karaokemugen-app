import '../../../../src/components/engine.js';

import { describe, expect, it } from 'vitest';

import { applyKaraHooks, hooks } from '../../../../src/lib/dao/hook.js';
import { KaraFileV4 } from '../../../../src/lib/types/kara.js';

const repository = 'Test';

async function hookApplies(condition: string, duration: number) {
	hooks.length = 0;
	hooks.push({
		name: 'Test',
		repository,
		conditions: { duration: condition },
		conditionsType: 'and',
		actions: { changeFromDisplayType: 2 },
	});
	const kara = { medias: [{ duration }], data: { repository, tags: {} } } as unknown as KaraFileV4;
	const result = await applyKaraHooks(kara);
	return result.fromDisplayTypeChange === 2;
}

describe('applyKaraHooks', () => {
	it.each([
		['<90', 89, true],
		['<90', 90, false],
		['<=90', 90, true],
		['<=90', 91, false],
		['>90', 91, true],
		['>90', 90, false],
		['>=90', 90, true],
		['>=90', 89, false],
		['60-90', 60, true],
		['60-90', 90, true],
		['60-90', 91, false],
	])('duration condition %s on a song of %i seconds: %s', async (condition, duration, expected) => {
		expect(await hookApplies(condition, duration)).toBe(expected);
	});
});
