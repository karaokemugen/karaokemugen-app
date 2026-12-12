import { randomUUID } from 'crypto';
import { execa } from 'execa';
import { createWriteStream, promises as fs } from 'fs';
import { move, remove } from 'fs-extra';
import parallel from 'p-map';
import { dirname, resolve } from 'path';
import { Open as openZip } from 'unzipper-esm';

import { DiffChanges, Repository } from '../lib/types/repo.js';
import { resolvedPath } from '../lib/utils/config.js';
import { downloadFile } from '../lib/utils/downloader.js';
import { getFilesRecursively } from '../lib/utils/files.js';
import logger from '../lib/utils/logger.js';
import { computeFileChanges } from '../lib/utils/patch.js';
import Task from '../lib/utils/taskManager.js';
import { pathIsContainedInAnother } from './files.js';
import { getState } from './state.js';

const service = 'Patch';

async function extractZip(path: string, outDir: string, task: Task): Promise<string> {
	let firstDir: string;
	const directory = await openZip.file(path);
	const total = directory.files.length;
	for (const [i, entry] of directory.files.entries()) {
		const isDir = entry.type === 'Directory';
		if (isDir && !firstDir) {
			firstDir = entry.path.slice(0, -1);
		}
		task.update({
			subtext: entry.path,
			value: i + 1,
			total,
		});
		const destPath = resolve(outDir, entry.path);
		if (destPath !== outDir && !pathIsContainedInAnother(destPath, outDir)) {
			throw new Error(`Zip archive entry "${entry.path}" points outside of the extraction directory`);
		}
		if (isDir) {
			await fs.mkdir(destPath, { recursive: true });
		} else {
			await fs.mkdir(dirname(destPath), { recursive: true });
			await new Promise<void>((resolve, reject) => {
				entry
					.stream()
					.pipe(createWriteStream(destPath))
					.on('finish', resolve)
					.on('error', reject);
			});
		}
	}
	return firstDir;
}

export async function downloadAndExtractZip(zipURL: string, outDir: string, repo: string) {
	const task = new Task({
		text: 'DOWNLOADING_ZIP',
		data: repo,
	});
	let extractDir: string;
	try {
		logger.debug(`Downloading ${repo} archive`, { service });
		const target = resolve(resolvedPath('Temp'), `base-${repo}.zip`);
		await downloadFile({ filename: target, url: zipURL }, task, `${repo} zip:`);
		logger.debug(`Extracting ${repo} archive to ${outDir}`, { service });
		extractDir = resolve(resolvedPath('Temp'), `base-${repo}-${randomUUID()}`);
		await fs.mkdir(extractDir, { recursive: true });
		task.update({
			text: 'EXTRACTING_ZIP',
			data: repo,
		});
		const dir = await extractZip(target, extractDir, task);
		if (!dir) throw new Error('Archive does not contain a top-level directory');
		await remove(outDir);
		await move(resolve(extractDir, dir), outDir);
	} catch (err) {
		logger.error(`Unable to download and extract ${repo} zip (${zipURL})`, { service, obj: err });
		throw err;
	} finally {
		if (extractDir) await remove(extractDir).catch(() => {});
		task.end();
	}
}

export async function writeFullPatchedFiles(fullFiles: DiffChanges[], repo: Repository) {
	const path = resolve(getState().dataPath, repo.BaseDir);
	const filePromises = [];
	const filesModified = {
		unlinked: 0,
		written: 0,
	};
	const changes = [];
	for (const change of fullFiles) {
		const file = resolve(path, change.path);
		if (!pathIsContainedInAnother(file, path)) {
			throw new Error(`Change "${change.path}" points outside of the repository directory`);
		}
		if (change.type === 'delete') {
			filePromises.push(
				fs.unlink(file).catch(err => {
					logger.warn(`Non fatal: Removing file ${file} failed`, { service, obj: err });
				})
			);
			filesModified.unlinked += 1;
		} else {
			changes.push({
				file,
				contents: change.contents,
			});
			filesModified.written += 1;
		}
	}
	await Promise.all(filePromises);
	const mapper = async (data: { file: string; contents: string }) => {
		return fs.writeFile(data.file, data.contents, 'utf-8');
	};
	await parallel(changes, mapper, {
		stopOnError: true,
		concurrency: 32,
	});
	logger.info(`Wrote ${filesModified.written} and deleted ${filesModified.unlinked} files`, { service });
}

export async function applyPatch(patch: string, dir: string) {
	try {
		// patch.exe on Windows writes non-ASCII file names wrongly, throw and use the full files fallback instead
		if (process.platform === 'win32' && /^diff --git .*["\u0080-\uffff]/m.test(patch)) {
			throw new Error('Patch has non-ASCII file names');
		}
		const patchProcess = execa(
			getState().binPath.patch,
			[
				'-p1',
				'-N',
				'-f',
				`--directory=${resolve(getState().dataPath, dir)}`,
				`--reject-file=${resolve(resolvedPath('Temp'), 'patch.rej')}`,
			],
			{ stdio: 'pipe' }
		);
		patchProcess.stdin.write(`${patch}\n`);
		patchProcess.stdin.end();
		await patchProcess;
		return computeFileChanges(patch);
	} catch (err) {
		logger.warn('Cannot apply patch from server, fallback to other means', { service, obj: err });
		try {
			const rejectedPatch = await fs.readFile(resolve(resolvedPath('Temp'), 'patch.rej'), 'utf-8');
			logger.debug(`Rejected patch : ${rejectedPatch}`, { service });
		} catch (err2) {
			logger.debug(`Could not get rejected patch : ${err2}`, { service, obj: err2 });
		}
		throw err;
	}
}

/** Removes all .orig files after a failed patch attempt */
export async function cleanFailedPatch(repo: Repository) {
	logger.info("Removing .orig files from repository's base dir", { service });
	const deletePromises = [];
	const files = await getFilesRecursively(resolve(getState().dataPath, repo.BaseDir), '.orig');
	// We want to clean the .orig files. The damaged ones will get replaced anyway.
	for (const file of files) {
		deletePromises.push(fs.unlink(file));
	}
	await Promise.all(deletePromises);
	logger.info(`Removed ${files.length} .orig files`, { service });
}
