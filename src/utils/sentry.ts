import * as SentryElectron from '@sentry/electron/main';
import Transport from 'winston-transport';

import { getConfig } from '../lib/utils/config.js';
import { ErrorKM } from '../lib/utils/error.js';
import SentryLogger from '../lib/utils/sentry.js';
import { getState } from './state.js';

class ElectronSentryLogger extends SentryLogger {
	// @ts-ignore: Excuse me god. We don't use any of the properties
	Sentry: typeof SentryElectron | typeof SentryNode;

	init(strictMode?: boolean) {
		this.Sentry = SentryElectron;

		if (strictMode || process.env.CI_SERVER || process.env.SENTRY_TEST === 'true') {
			console.log('Strict Mode / CI detected / SENTRY_TEST enabled - Disabling Sentry');
			console.log("Have a nice day, sentries won't fire at you~");
			return;
		}
		if (!process.env.SENTRY_DSN) {
			// No DSN provided, return.
			console.log('No DSN provided for Sentry, disabling.')
			return;
		}
		const options: any = {
			dsn: process.env.SENTRY_DSN,
			environment: process.env.SENTRY_ENVIRONMENT || 'release',
			release: getState().version.number,
			ignoreErrors: [
				'Maximum call stack size exceeded',
				'No karaoke found in playlist object',
				'no space left on device',
				'No space left on device',
				'net::ERR_INTERNET_DISCONNECTED',
				'connect ETIMEDOUT',
				'read ECONNRESET',
				'timeout of 20000ms exceeded',
				'REPOSITORY_UNREACHABLE',
			],
			beforeSend: (event, hint) => {
				// Testing for precise falseness. If errortracking is undefined or if getconfig doesn't return anything, errors are not sent.
				if (
					getConfig()?.Online?.ErrorTracking !== true ||
					!this.SentryInitialized ||
					getState().shutdownInProgress
				)
					return null;

				// Do not sentry unhandled errors flagged as not for sentry
				if (hint?.originalException?.sentry === false) return null;
				return event;
			},
		};
		options.enableJavaScript = false;
		this.Sentry.init(options);
		this.SentryInitialized = true;
		console.log('Sentry initialized');
	}

	sendLogs(
		files: { filename: string; data: Buffer }[],
		comment?: string
	): Promise<{ eventId: string; queued: boolean }> {
		// Sending logs is based on explicit user request and does not need the consent setting
		const names = files.map(f => f.filename).join(', ');
		const eventId: string = this.Sentry.captureFeedback(
			{ message: comment ? `${comment}\n\nLog files: ${names}` : `Log files sent by user: ${names}` },
			{
				attachments: files.map(({ filename, data }) => ({
					filename,
					data,
					contentType: filename.endsWith('.gz') ? 'application/gzip' : 'text/plain',
				})),
			}
		);
		
		// Wait for upload confirmation
		const client = this.Sentry.getClient();
		return new Promise((resolve, reject) => {
			let transported = false;
			const timeout = setTimeout(() => done(new ErrorKM('LOG_SEND_ERROR', 500, false)), 300000);
			const offEnvelope = client.on('afterEnvelope', envelope => {
				if (envelope[0].event_id === eventId) transported = true;
			});
			const offEvent = client.on('afterSendEvent', (event, response) => {
				if (event.event_id !== eventId) return;
				const status = response?.statusCode;
				if (status >= 200 && status < 300) done(null, false);
				else if (status === 413) done(new ErrorKM('LOG_SEND_TOO_LARGE', 413, false));
				else if (status === undefined && transported) done(null, true);
				else done(new ErrorKM('LOG_SEND_ERROR', 500, false));
			});
			function done(err: ErrorKM, queued?: boolean) {
				clearTimeout(timeout);
				offEnvelope();
				offEvent();
				if (err) reject(err);
				else resolve({ eventId, queued });
			}
		});
	}
}

const Sentry = new ElectronSentryLogger(SentryElectron);
export default Sentry;

export class SentryTransport extends Transport {
	log(info: any, callback: any) {
		// Testing for precise falseness. If errortracking is undefined or if getconfig doesn't return anything, errors are sent.
		if (getConfig()?.Online?.ErrorTracking !== true && !Sentry.SentryInitialized) {
			callback();
			return;
		}
		Sentry.addErrorInfo(info.level, `[${info.service}] ${info.message}`, info?.obj);
		callback();
	}
}
