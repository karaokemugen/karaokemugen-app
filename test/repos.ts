import { expect } from 'chai';
import { randomUUID } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

import { KaraFileV4 } from '../src/lib/types/kara.js';
import { Repository } from '../src/lib/types/repo.js';
import { allKIDs, commandBackend, getToken, socket } from './util/util.js';

const assLyrics = `[Script Info]
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,24,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,{\\k50}La {\\k50}la {\\k50}la
`;

describe('Repositories', () => {
	const repoName = 'My Custom Songs';
	let token: string;
	before(async () => {
		token = await getToken();
	});

	it('Get repository list', async () => {
		const data = await commandBackend(token, 'getRepos');
		expect(data.some((r: Repository) => r.Name === repoName)).to.be.true;
		for (const repo of data) {
			testRepo(repo);
		}
	});

	it('Get repository list without being logged in', async () => {
		const data = await commandBackend(undefined, 'getRepos');
		expect(data.some((r: Repository) => r.Name === repoName)).to.be.true;
		for (const repo of data) {
			expect(repo).to.have.all.keys('Name', 'Online', 'Enabled');
		}
	});

	it('Get single repository', async () => {
		const data = await commandBackend(token, 'getRepo', { name: repoName });
		expect(data.Name).to.be.equal(repoName);
		testRepo(data);
	});

	it('Get unknown repository Error 404', async () => {
		const data = await commandBackend(token, 'getRepo', { name: 'Unknown repository' }, true);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_REPOSITORY');
	});

	it('Get free space of a repository', async () => {
		const data = await commandBackend(token, 'getRepoFreeSpace', { repoName });
		expect(data).to.satisfy((e: any) => typeof e === 'number' || e === null);
	});

	it('Get unused tags of a repository', async () => {
		const data = await commandBackend(token, 'getUnusedTags', { name: repoName });
		expect(data).to.be.an('array');
		for (const tag of data) {
			expect(tag.repository).to.be.equal(repoName);
		}
	});

	it('Get unused medias of a repository', async () => {
		const data = await commandBackend(token, 'getUnusedMedias', { name: repoName });
		expect(data).to.be.an('array');
	});

	const newRepo: Repository = {
		Name: 'Test repository',
		Online: false,
		Enabled: true,
		MaintainerMode: false,
		BaseDir: 'repos/Test repository/json',
		Path: {
			Medias: ['repos/Test repository/medias'],
		},
	};

	it('Add a repository', async () => {
		const data = await commandBackend(token, 'addRepo', newRepo);
		expect(data.code).to.be.equal(200);
		const repo = await commandBackend(token, 'getRepo', { name: newRepo.Name });
		expect(repo).to.be.deep.equal(newRepo);
	});

	it('Add a repository with the same name Error 400', async () => {
		const data = await commandBackend(token, 'addRepo', newRepo, true);
		expect(data.code).to.be.equal(400);
	});

	it('Edit a repository', async () => {
		newRepo.MaintainerMode = true;
		const data = await commandBackend(token, 'editRepo', { name: newRepo.Name, newRepo });
		expect(data.code).to.be.equal(200);
		const repo = await commandBackend(token, 'getRepo', { name: newRepo.Name });
		expect(repo.MaintainerMode).to.be.true;
	});

	it('Compare lyrics between two repositories', async () => {
		const data = await commandBackend(token, 'compareLyricsBetweenRepos', {
			repo1: repoName,
			repo2: newRepo.Name,
		});
		expect(data).to.have.lengthOf(0);
	});

	it('Compare lyrics with an unknown repository Error 404', async () => {
		const data = await commandBackend(
			token,
			'compareLyricsBetweenRepos',
			{ repo1: repoName, repo2: 'Unknown repository' },
			true
		);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_REPOSITORY');
	});

	it('Copy a song to another repository', async () => {
		const kara = await commandBackend(token, 'getKara', { kid: allKIDs[0] });
		const buffer = Buffer.from('test');
		const media = await commandBackend(token, 'importFile', { extension: 'mp4', buffer });
		const lyrics = await commandBackend(token, 'importFile', { extension: 'ass', buffer: Buffer.from(assLyrics) });
		const song: KaraFileV4 = {
			header: {
				version: 4,
				description: 'Karaoke Mugen Karaoke Data File',
			},
			medias: [
				{
					version: 'Default',
					filename: media.filename,
					loudnorm: '',
					duration: 30,
					filesize: buffer.length,
					default: true,
					lyrics: [{ filename: lyrics.filename, default: true, version: 'Default' }],
				},
			],
			data: {
				kid: randomUUID(),
				repository: repoName,
				titles: { eng: 'Test song to copy' },
				titles_default_language: 'eng',
				year: 2024,
				tags: {
					langs: [kara.langs[0].tid],
					songtypes: [kara.songtypes[0].tid],
				},
				created_at: new Date().toISOString(),
				modified_at: new Date().toISOString(),
				ignoreHooks: false,
			},
			meta: {},
		};
		await commandBackend(token, 'createKara', { kara: song });
		const created = await commandBackend(token, 'getKara', { kid: song.data.kid });
		const data = await commandBackend(token, 'copyKaraToRepo', { kid: song.data.kid, repo: newRepo.Name });
		expect(data.code).to.be.equal(200);
		const repoPath = resolve(process.cwd(), 'app', newRepo.BaseDir);
		const karaFile = JSON.parse(readFileSync(resolve(repoPath, 'karaokes', created.karafile), 'utf-8'));
		expect(karaFile.data.kid).to.be.equal(song.data.kid);
		expect(karaFile.data.repository).to.be.equal(newRepo.Name);
		expect(existsSync(resolve(process.cwd(), 'app', newRepo.Path.Medias[0], created.mediafile))).to.be.true;
		expect(existsSync(resolve(repoPath, 'lyrics', created.lyrics_infos[0].filename))).to.be.true;
		await commandBackend(token, 'deleteKaras', { kids: [song.data.kid] });
	});

	it('Remove a repository', async () => {
		// Wait for database regeneration to finish so the next tests can run
		const generated = new Promise(resolve => {
			socket.once('databaseGenerated', resolve);
		});
		const data = await commandBackend(token, 'deleteRepo', { name: newRepo.Name });
		expect(data.code).to.be.equal(200);
		const repos = await commandBackend(token, 'getRepos');
		expect(repos.some((r: Repository) => r.Name === newRepo.Name)).to.be.false;
		await generated;
	}).timeout(300000);
});

function testRepo(repo: Repository) {
	expect(repo.Name).to.be.a('string');
	expect(repo.Online).to.be.a('boolean');
	expect(repo.Enabled).to.be.a('boolean');
	expect(repo.BaseDir).to.be.a('string');
	expect(repo.Path.Medias).to.be.an('array');
}
