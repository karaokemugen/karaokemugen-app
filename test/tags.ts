import { expect } from 'chai';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isDeepStrictEqual } from 'util';

import { DBKara } from '../src/lib/types/database/kara.js';
import { DBTag } from '../src/lib/types/database/tag.js';
import { KaraFileV4 } from '../src/lib/types/kara.js';
import { TagFile } from '../src/lib/types/tag.js';
import { allKIDs, allLangs, commandBackend, getToken, testTag } from './util/util.js';

describe('Tags', () => {
	let token: string;
	before(async () => {
		token = await getToken();
	});
	const repoPath = `${process.cwd()}/app/repos`;
	const tag1: any = {
		name: 'My super tag',
		short: 'SUPER',
		noLiveDownload: true,
		aliases: ['sup'],
		i18n: {
			fre: 'Mon super tag',
		},
		repository: 'My Custom Songs',
		types: [8],
	};
	const tag2: any = {
		name: 'My mega tag',
		short: 'MEGA',
		noLiveDownload: true,
		aliases: ['meg'],
		i18n: {
			fre: 'Mon mega tag',
			eng: "My mega tag can't be this cute",
		},
		repository: 'My Custom Songs',
		types: [2],
	};
	it('Get tag list', async () => {
		const data = await commandBackend(token, 'getTags');
		expect(data.content.length).to.be.at.least(1);
		expect(data.infos.count).to.be.at.least(1);
		const tags: DBTag[] = data.content;
		for (const tag of tags) {
			testTag(tag, 'tag');
		}
	});
	it('Get tag list for type 5', async () => {
		const data = await commandBackend(token, 'getTags', {
			type: [5],
		});
		const tags: DBTag[] = data.content;
		for (const tag of tags) {
			expect(tag.types).to.include(5);
		}
	});
	it('Get tag list with filter Toei', async () => {
		const data = await commandBackend(token, 'getTags', {
			filter: 'Toei',
		});
		expect(data.content.length).to.have.greaterThan(0);
	});
	it('Add first tag', async () => {
		const data = await commandBackend(token, 'addTag', tag1);
		expect(data.code).to.be.equal(200);
		testTag(data.message.data, 'tag');
		tag1.tid = data.message.data.tid;
		tag1.tagfile = data.message.data.tagfile;
		// Verify the file exists
		const tagPath = resolve(repoPath, tag1.repository, 'json/tags/', tag1.tagfile);
		const tagFile = readFileSync(tagPath, 'utf-8');
		const tagData = JSON.parse(tagFile);
		testTagFile(tagData, tag1);
	});
	it('Add second tag', async () => {
		const data = await commandBackend(token, 'addTag', tag2);
		expect(data.code).to.be.equal(200);
		testTag(data.message.data, 'tag');
		tag2.tid = data.message.data.tid;
		tag2.tagfile = data.message.data.tagfile;
		// Verify the file exists
		const tagFile = readFileSync(resolve(repoPath, tag2.repository, 'json/tags/', tag2.tagfile), 'utf-8');
		const tagData = JSON.parse(tagFile);
		testTagFile(tagData, tag2);
	});
	it('Get tag list with our two tags', async () => {
		const data = await commandBackend(token, 'getTags');
		const tags: DBTag[] = data.content;
		expect(tags.some(t => t.tid === tag1.tid)).to.be.true;
		expect(tags.some(t => t.tid === tag2.tid)).to.be.true;
	});
	it('Get single tag', async () => {
		const data = await commandBackend(token, 'getTag', { tid: tag1.tid });
		testTag(data, 'tag');
	});
	it('Edit tag', async () => {
		tag1.name = tag2.name;
		await commandBackend(token, 'editTag', tag1);
	});
	it('Get single tag after edit', async () => {
		const data = await commandBackend(token, 'getTag', { tid: tag1.tid });
		expect(data.name).to.be.equal(tag2.name);
	});
	it('List duplicate tags', async () => {
		const data = await commandBackend(token, 'getTags', {
			duplicates: true,
		});
		expect(data.content.length).to.be.greaterThan(1);
		for (const tag of data.content) {
			testTag(tag, 'tag');
			const dupeTag = data.content.find(t => t.tid !== tag.tid && t.name === tag.name);
			expect(dupeTag.name).to.be.a('string');
		}
	});

	let tagToDelete: DBTag;

	it('Merge tags', async () => {
		const data = await commandBackend(token, 'mergeTags', { tid1: tag1.tid, tid2: tag2.tid });
		expect(data.code).to.be.equal(200);
		expect(data.message.data.types).to.include(tag1.types[0]);
		expect(data.message.data.types).to.include(tag2.types[0]);
		tagToDelete = data.message.data;
	});
	it('Delete tag', async () => {
		const data = await commandBackend(token, 'deleteTag', { tids: [tagToDelete.tid] });
		expect(data.code).to.be.equal(200);
	});

	it('Delete a tag used by a song', async () => {
		const tag = await commandBackend(token, 'addTag', {
			name: 'My deleted singer',
			i18n: { eng: 'My deleted singer' },
			repository: 'My Custom Songs',
			types: [2],
		});
		const tid = tag.message.data.tid;
		const kid = await createSong(token, 'Song with a deleted singer', { singers: [tid] });
		let kara = await commandBackend(token, 'getKara', { kid });
		expect(readKaraFile(kara).data.tags.singers).to.include(tid);
		// Even if the song isn't in an enabled collection
		const unusedTags = await commandBackend(token, 'getUnusedTags', { name: 'My Custom Songs' });
		expect(unusedTags.map((t: DBTag) => t.tid)).to.not.include(tid);
		const data = await commandBackend(token, 'deleteTag', { tids: [tid] });
		expect(data.code).to.be.equal(200);
		kara = await commandBackend(token, 'getKara', { kid });
		expect(kara.singers).to.have.lengthOf(0);
		expect(readKaraFile(kara).data.tags.singers || []).to.not.include(tid);
		await commandBackend(token, 'deleteKaras', { kids: [kid] });
	});

	it('Merge two tags used by songs', async () => {
		const tids: string[] = [];
		for (const name of ['My merged singer', 'My other merged singer']) {
			const tag = await commandBackend(token, 'addTag', {
				name,
				i18n: { eng: name },
				repository: 'My Custom Songs',
				types: [2],
			});
			tids.push(tag.message.data.tid);
		}
		const kids = [
			await createSong(token, 'Song with a merged singer', { singers: [tids[0]] }),
			await createSong(token, 'Song with another merged singer', { singers: [tids[1]] }),
		];
		const data = await commandBackend(token, 'mergeTags', { tid1: tids[0], tid2: tids[1] });
		expect(data.code).to.be.equal(200);
		for (const kid of kids) {
			const kara = await commandBackend(token, 'getKara', { kid });
			expect(kara.singers.map((t: DBTag) => t.tid)).to.deep.equal([tids[0]]);
			expect(readKaraFile(kara).data.tags.singers).to.deep.equal([tids[0]]);
		}
		const merged = await commandBackend(token, 'getTag', { tid: tids[1] }, true);
		expect(merged.code).to.be.equal(404);
		expect(merged.message.code).to.be.equal('UNKNOWN_TAG');

		await commandBackend(token, 'deleteKaras', { kids });
		await commandBackend(token, 'deleteTag', { tids: [tids[0]] });
	});

	it('Count songs of tags after changing collections', async () => {
		const { availableCollections } = await commandBackend(token, 'getCollections');
		const settings = await commandBackend(token, 'getSettings');
		const tids: string[] = availableCollections.map((c: DBTag) => c.tid);
		const setCollections = (Collections: Record<string, boolean>) =>
			commandBackend(token, 'updateSettings', { setting: { Karaoke: { Collections } } });
		try {
			for (const enabled of tids.slice(0, 2)) {
				await setCollections(Object.fromEntries(tids.map(tid => [tid, tid === enabled])));
				const expected: Record<string, number> = {};
				for (const tid of tids) {
					const karas = await commandBackend(token, 'getKaras', { q: `t:${tid}~16`, size: 1 });
					expected[tid] = karas.infos.count;
				}
				// Tags are refreshed in the background after a settings change
				let counts: Record<string, number> = {};
				for (let i = 0; i < 40 && !isDeepStrictEqual(counts, expected); i++) {
					await new Promise(resolve => setTimeout(resolve, 500));
					const tags = await commandBackend(token, 'getTags', { type: [16] });
					counts = Object.fromEntries(
						tids.map(tid => {
							const tag = tags.content.find((t: DBTag) => t.tid === tid);
							return [tid, tag?.karacount?.find((c: any) => c.type === 16)?.count ?? 0];
						})
					);
				}
				expect(counts).to.deep.equal(expected);
			}
		} finally {
			await setCollections({
				...Object.fromEntries(tids.map(tid => [tid, false])),
				...settings.config.Karaoke.Collections,
			});
		}
	});
});

async function createSong(token: string, title: string, tags: Record<string, string[]>): Promise<string> {
	const kara = await commandBackend(token, 'getKara', { kid: allKIDs[0] });
	const buffer = Buffer.from('test');
	const upload = await commandBackend(token, 'importFile', { extension: 'mp4', buffer });
	const newKara: KaraFileV4 = {
		header: {
			version: 4,
			description: 'Karaoke Mugen Karaoke Data File',
		},
		medias: [
			{
				version: 'Default',
				filename: upload.filename,
				loudnorm: '',
				duration: 30,
				filesize: buffer.length,
				default: true,
				lyrics: [],
			},
		],
		data: {
			kid: randomUUID(),
			repository: 'My Custom Songs',
			titles: { eng: title },
			titles_default_language: 'eng',
			year: 2024,
			tags: {
				langs: [kara.langs[0].tid],
				songtypes: [kara.songtypes[0].tid],
				...tags,
			},
			created_at: new Date().toISOString(),
			modified_at: new Date().toISOString(),
			ignoreHooks: false,
		},
		meta: {},
	};
	await commandBackend(token, 'createKara', { kara: newKara });
	return newKara.data.kid;
}

function readKaraFile(kara: DBKara): KaraFileV4 {
	const karaPath = resolve(process.cwd(), 'app/repos', kara.repository, 'json/karaokes/', kara.karafile);
	return JSON.parse(readFileSync(karaPath, 'utf-8'));
}

function testTagFile(tag: TagFile, tagData: DBTag) {
	// Not testing the entierety of the file again tagData because I'm a bit lazy.
	// Sue me if it bites us in the ass later.
	expect(tag.header.description).to.be.equal('Karaoke Mugen Tag File');
	expect(tag.header.version).to.be.a('number').and.at.least(1);
	if (tag.tag.aliases) expect(tag.tag.aliases).to.satisfy((e: any) => e === undefined || Array.isArray(e));
	expect(tag.tag.name).to.be.a('string').and.equal(tagData.name);
	if (tag.tag.noLiveDownload) expect(tag.tag.noLiveDownload).to.be.a('boolean').and.equal(tagData.noLiveDownload);
	if (tag.tag.short) expect(tag.tag.short).to.be.a('string').and.equal(tagData.short);
	expect(tag.tag.i18n).to.be.an('object');
	for (const val of Object.values(tag.tag.i18n)) {
		expect(val).to.be.a('string');
	}
	const langs = Object.keys(tag.tag.i18n);
	// Langs should be included in all Langs
	for (const lang of langs) {
		expect(allLangs).to.include(lang);
	}
	expect(tag.tag.types).to.be.an('array');
	for (const type of tag.tag.types) {
		expect(type).to.be.a('number');
	}
}
