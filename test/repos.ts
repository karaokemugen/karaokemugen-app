import { expect } from 'chai';

import { Repository } from '../src/lib/types/repo.js';
import { commandBackend, getToken, socket } from './util/util.js';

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
