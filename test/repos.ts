import { expect } from 'chai';

import { Repository } from '../src/lib/types/repo.js';
import { commandBackend, getToken } from './util/util.js';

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
});

function testRepo(repo: Repository) {
	expect(repo.Name).to.be.a('string');
	expect(repo.Online).to.be.a('boolean');
	expect(repo.Enabled).to.be.a('boolean');
	expect(repo.BaseDir).to.be.a('string');
	expect(repo.Path.Medias).to.be.an('array');
}
