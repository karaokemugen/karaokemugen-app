import { db, transaction } from '../lib/dao/database.js';
import { DownloadedStatus } from '../lib/types/database/download.js';
import logger from '../lib/utils/logger.js';
import { Mutex } from '../lib/utils/mutex.js';
import { DBDownload } from '../types/database/download.js';
import { KaraDownload } from '../types/download.js';
import {
	sqldeleteDoneFailedDownloads,
	sqlemptyDownload,
	sqlinsertDownload,
	sqlselectDownloads,
	sqlsetDownloaded,
	sqlsetDownloadedAK,
	sqlupdateDownloadStatus,
	sqlupdateRunningDownloads,
} from './sql/download.js';

const service = 'DBDownload';

const updateDownloadedMutex = new Mutex();

export async function updateDownloaded(kids: string[], value: DownloadedStatus) {
	if (!kids || kids.length === 0) return; // An empty array means no song, not every song
	const values = [value, kids];
	await updateDownloadedMutex.run(() =>
		Promise.all([db().query(sqlsetDownloaded, values), db().query(sqlsetDownloadedAK, values)])
	);
}

export function insertDownloads(downloads: KaraDownload[]) {
	const dls = downloads.map(dl => [dl.name, dl.size, 'DL_PLANNED', dl.uuid, dl.repository, dl.mediafile, dl.kid]);
	logger.debug('Running transaction', { service });
	return transaction({ sql: sqlinsertDownload, params: dls });
}

export async function selectDownloads(pending?: boolean): Promise<DBDownload[]> {
	const dls = await db().query(sqlselectDownloads(pending));
	return dls.rows;
}

export async function initDownloads() {
	await db().query(sqlupdateRunningDownloads);
	await db().query(sqldeleteDoneFailedDownloads);
}

export function updateDownload(uuid: string, status: string) {
	return db().query(sqlupdateDownloadStatus, [status, uuid]);
}

export function truncateDownload() {
	return db().query(sqlemptyDownload);
}
