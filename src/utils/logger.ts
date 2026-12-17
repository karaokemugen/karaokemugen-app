import { shell } from 'electron';
import { readdir, readFile, stat } from 'fs/promises';
import { resolve } from 'path';

import { resolvedPath } from '../lib/utils/config.js';
import { date } from '../lib/utils/date.js';
import { ErrorKM } from '../lib/utils/error.js';
import logger from '../lib/utils/logger.js';
import Sentry from './sentry.js';

const service = 'Logger';

export async function selectLogFile() {
	try {
		const fpath = resolve(resolvedPath('Logs'), `karaokemugen-${date()}.log`);
		shell.showItemInFolder(fpath);
	} catch (err) {
		logger.error(`Unable to open file explorer on log directory: ${err}`, { service });
		Sentry.error(err);
		throw new ErrorKM('LOG_VIEW_ERROR');
	}
}

export async function getLogFiles() {
	try {
		const logDir = resolvedPath('Logs');
		const names = (await readdir(logDir, { withFileTypes: true }))
			.filter(file => file.isFile() && (file.name.endsWith(".log.gz") || file.name.endsWith(".log")))
			.map(file => file.name)
			.sort()
			.reverse();
		return await Promise.all(names.map(async name => ({ name, size: (await stat(resolve(logDir, name))).size })));
	} catch (err) {
		logger.error(`Unable to list log files: ${err}`, { service });
		Sentry.error(err);
		throw new ErrorKM('LOG_LIST_ERROR');
	}
}

export async function sendLogFiles(names: string[], comment?: string) {
	if (!Sentry.SentryInitialized) throw new ErrorKM('LOG_SEND_DISABLED', 403, false);
	
	// Validate against available log files
	const logFiles = await getLogFiles();
	if (names.length === 0 || names.some(name => !logFiles.some(f => f.name === name))) {
		throw new ErrorKM('LOG_SEND_INVALID_FILES', 400, false);
	}
	
	try {
		const files = await Promise.all(
			names.map(async filename => ({
				filename,
				data: await readFile(resolve(resolvedPath('Logs'), filename)),
			}))
		);
		return await Sentry.sendLogs(files, comment);
	} catch (err) {
		logger.error(`Unable to send log files: ${err}`, { service });
		Sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('LOG_SEND_ERROR');
	}
}
