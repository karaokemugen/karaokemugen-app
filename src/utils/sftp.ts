import sftp from 'ssh2-sftp-client';
import { promises as fs } from 'fs';
import { basename } from 'path';
import prettyBytes from 'pretty-bytes';

import { Repository } from '../lib/types/repo.js';
import logger from '../lib/utils/logger.js';
import Task from '../lib/utils/taskManager.js';
import { getRepo } from '../services/repo.js';
import { getKnownHostsFileName } from './ssh.js';

const service = 'SFTP';

interface SFTPOptions {
    repoName: string;
    baseDir: string;
}

export default class SFTP {
    client: sftp;
    opts: SFTPOptions;

    constructor(opts: SFTPOptions) {
        this.opts = opts;
    }

    async connect() {
        const repo = getRepo(this.opts.repoName);
        if (!repo) throw 'Unknown repository';
        if (this.validateSFTPSettings(repo)) {
            this.client = new sftp();
            logger.info(`Connecting to SFTP for ${repo.Name}`, { service });
            // Trust the server key on first connection, then refuse any other key
            const knownHostsFile = getKnownHostsFileName(repo.Name);
            const host = repo.SFTP.Port && +repo.SFTP.Port !== 22 ? `[${repo.SFTP.Host}]:${repo.SFTP.Port}` : repo.SFTP.Host;
            const knownHosts = await fs.readFile(knownHostsFile, 'utf-8').catch(() => '');
            const knownKeys = knownHosts
                .split('\n')
                .map(line => line.trim().split(/\s+/))
                .filter(fields => fields[0].split(',').includes(host))
                .map(fields => fields[2]);
            let hostKey: Buffer;
            try {
                await this.client.connect({
                    host: repo.SFTP.Host,
                    username: repo.SFTP.Username,
                    password: repo.SFTP.Password,
                    port: repo.SFTP.Port || 22,
                    hostVerifier: (key: Buffer) => {
                        hostKey = key;
                        return knownKeys.length === 0 || knownKeys.includes(key.toString('base64'));
                    },
                    // FIXME: Not sure if this is needed
                    //tryKeyboard: true,
                    debug: msg => {
                        if (msg.startsWith('CLIENT')) {
                            logger.debug(msg, { service });
                        }
                    }
                });
            } catch (err) {
                if (knownKeys.length > 0 && hostKey && !knownKeys.includes(hostKey.toString('base64'))) {
                    logger.error(
                        `SFTP server key for ${host} does not match the one saved in ${knownHostsFile}`,
                        { service }
                    );
                }
                logger.error(`Failed to connect to SFTP for repository ${repo.Name}: ${err}`, {
                    service,
                    obj: err,
                });
                throw err;
            }
            if (knownKeys.length === 0) {
                logger.info(`Saving SFTP server key for ${host} in ${knownHostsFile}`, { service });
                const keyType = hostKey.toString('ascii', 4, 4 + hostKey.readUInt32BE(0));
                await fs.appendFile(
                    knownHostsFile,
                    `${knownHosts && !knownHosts.endsWith('\n') ? '\n' : ''}${host} ${keyType} ${hostKey.toString('base64')}\n`,
                    'utf-8'
                );
            }
        }
    }

    async rename(origFile: string, newFile: string) {
        logger.info(`Renaming file "${origFile}" to "${newFile}"`, { service });
        return this.client.rename(
            `${this.opts.baseDir || '.'}/${origFile}`, 
            `${this.opts.baseDir || '.'}/${newFile}`
        );
    }

    async delete(file: string) {
        logger.info(`Deleting file ${file}`, { service });
        return this.client.delete(`${this.opts.baseDir || '.'}/${basename(file)}`);
    }

    async upload(file: string) {
        logger.info(`Sending file ${file}`, { service });
        const stat = await fs.stat(file).catch(_err => {
            throw `File "${file}" unknown on local folder`;
        });
        const task = new Task({
            text: 'UPLOADING_MEDIA',
            value: 0,
            total: stat.size,
        });
        try {
            await this.client.fastPut(file, `${this.opts.baseDir || '.'}/${basename(file)}`, {
                step: step => {
                    task.update({
                        subtext: `${this.opts.repoName}: ${basename(file)} - ${prettyBytes(step)} / ${prettyBytes(stat.size)}`,
                        total: stat.size,
                        value: step,
                    });
                }
            });
            logger.info(`File "${file}" uploaded!`, { service });
        } catch (err) {
            logger.error(`Failed to send file ${basename(file)}: ${err}`, { service, obj: err });
            throw err;
        } finally {
            task.end();
        }
    }

    async disconnect() {
        return this.client.end();
    }

    private validateSFTPSettings(repo: Repository) {
        if ('SFTP' in repo) {
            const sftp = repo.SFTP;
            if (!sftp.Host || !sftp.Password || !sftp.Username) throw 'Invalid settings in SFTP configuration';
            else return true;
        } else {
            throw 'FTP not configured';
        }
    }
}
