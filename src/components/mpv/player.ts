import { execa } from 'execa';
import i18n from 'i18next';
import retry from 'p-retry';
import { resolve } from 'path';
import randomstring from 'randomstring';
import { from } from 'rxjs';
import { concatMap, first, throttleTime } from 'rxjs/operators';
import semver from 'semver';
import { graphics } from 'systeminformation';

import { getConfig, resolvedPath } from '../../lib/utils/config.js';
import { date, time } from '../../lib/utils/date.js';
import logger from '../../lib/utils/logger.js';
import { emit } from '../../lib/utils/pubsub.js';
import { playerEnding } from '../../services/karaEngine.js';
import { next, pausePlayer, playPlayer, prev } from '../../services/player.js';
import { notificationNextSong } from '../../services/playlist.js';
import { endPoll } from '../../services/poll.js';
import { getCurrentSongTimers } from '../../services/quiz.js';
import { MpvOptions } from '../../types/player.js';
import { editConfig } from '../../utils/config.js';
import { isMpvGreaterThan39 } from '../../utils/hokutoNoCode.js';
import sentry from '../../utils/sentry.js';
import { getState } from '../../utils/state.js';
import { isShutdownInProgress } from '../engine.js';
import { emitPlayerState, Players, playerState } from './mpv.js';
import MpvIPC from './mpvIPC.js';
import { MpvState } from './mpvState.js';

export class Player {
	private readonly log: logger.Logger;
	private mpvState: MpvState;
	private isStopping = false;
	private isStarting: Promise<boolean | void>;
	private isRecreating: Promise<void>;

	mpv: MpvIPC;

	configuration: any;

	logFile: string;

	options: MpvOptions;

	control: Players;

	constructor(options: MpvOptions, players: Players) {
		this.options = options;
		this.control = players;
		this.log = logger.child({ service: `mpv.Player.${this.options.monitor ? 'monitor' : 'main'}` });
	}

	async init() {
		this.mpvState?.[Symbol.dispose]();
		// Generate the configuration
		this.configuration = await this.genConf(this.options);
		// Instantiate mpv
		this.mpv = new MpvIPC(this.configuration[0], this.configuration[1], this.configuration[2]);
		this.mpvState = new MpvState(this.mpv);
	}

	async play(mediaFile: string, options: Record<string, any>) {
		const cmd = { command: ['loadfile', mediaFile, 'replace', '0', options] };
		this.log.debug(`mpv command: ${JSON.stringify(cmd)}}`);
		await this.mpv.send(cmd);
		this.mpvState.playbackTime$
			.pipe(
				first(t => t > 0),
				concatMap(_ => from(this.setSid(options.sid)))
			)
			.subscribe({ error: e => this.log.error(JSON.stringify(e)) });
	}

	async setSid(sid: string) {
		return await this.mpv.send({ command: ['set', 'sid', sid] });
	}

	private async genConf(options: MpvOptions) {
		const conf = getConfig();
		const state = getState();
		const today = date();
		const now = time().replaceAll(':', '.');
		this.logFile = `mpv${options.monitor ? '-monitor' : ''}.${today}.${now}.log`;
		const mpvArgs = [
			'--keep-open=always',
			`--log-file=${resolve(resolvedPath('Logs'), this.logFile)}`,
			`--hwdec=${conf.Player.HardwareDecoding}`,
			`--volume=${+conf.Player.Volume}`,
			`--audio-delay=${(conf.Player.AudioDelay && +conf.Player.AudioDelay / 1000) || 0}`,
			'--autoload-files=no',
			'--tls-verify=no', // TLS verification is enabled by default (since 0.42) and breaks media streaming on distros where no CA store is found
			// '--input-default-bindings=no', // This disables mpv's own bindings completely
			`--config-dir=${resolve(resolvedPath('Temp'), 'mpv')}`,
			`--sub-fonts-dir=${resolvedPath('Fonts')}`,
			`--osd-fonts-dir=${resolve(state.resourcePath, 'assets/fonts/Inter')}`,
			'--osd-font=Inter',
			`--sub-visibility=${playerState.showSubs ? 'yes' : 'no'}`,
			isMpvGreaterThan39() ? '--sub-ass-use-video-data=none' : '--sub-ass-vsfilter-aspect-compat=no',
			'--loop-file=no',
			`--title=${options.monitor ? '[MONITOR] ' : ''}\${force-media-title} - ${i18n.t('KARAOKE_MUGEN_PLAYER_WINDOW_TITLE')}`,
			'--force-media-title=Loading...',
			`--audio-device=${conf.Player.AudioDevice}`,
			`--screenshot-directory=${resolve(state.dataPath)}`,
			'--screenshot-format=png',
			'--osd-level=0',
			'--osd-bar=no',
			'--osc=no'
		];


		if (!mpvArgs.some(param => param?.startsWith("--osd-font")) && process.platform === 'linux') {
			// libass picks fontconfig's first "sans-serif" font without checking the language, so a font with the wrong charset could be taken (happens on Fedora 45)
			// fc-match finds the correct default one on Linux. Windows and macOS are not affected by this issue
			const font = (await execa('fc-match', ['-f', '%{family[0]}', 'sans-serif'], { reject: false })).stdout?.trim();
			if (font) mpvArgs.push(`--osd-font=${font}`);
		}

		if (options.monitor) {
			mpvArgs.push('--mute=yes', '--reset-on-next-file=pause,loop-file,audio-files,aid,sid,mute', '--ao=null');
		} else {
			mpvArgs.push('--reset-on-next-file=pause,loop-file,audio-files,aid,sid');
			if (conf.Player.FullScreenOnStartup || conf.Player.FullScreen) {
				mpvArgs.push('--fullscreen=yes');
			}
			if (conf.Player.AudioMute)
			    mpvArgs.push('--mute=yes');
			if (conf.Player.Screen) {
				mpvArgs.push(`--screen=${conf.Player.Screen}`, `--fs-screen=${conf.Player.Screen}`);
			}
		}

		if (!playerState.border) mpvArgs.push('--no-border');
		if (playerState.onTop) mpvArgs.push('--ontop');

		// We want a 16/9
		const screens = await graphics();
		// Assume 1080p screen if systeminformation can't find the screen
		const screen = (conf.Player.Screen && !options.monitor
			? screens.displays[conf.Player.Screen] || screens.displays[0]
			: screens.displays[0]) || { currentResX: 1920, resolutionX: 1920 };
		let targetResX = (screen.resolutionX || screen.currentResX) * (conf.Player.PIP.Size / 100);
		if (isNaN(targetResX) || targetResX === 0) {
			this.log.warn('Cannot get a target res, defaulting to 480 (25% of 1080p display)', {
				obj: { screen, PIPSize: [conf.Player.PIP.Size, typeof conf.Player.PIP.Size] },
			});
			targetResX = 480;
		}
		const targetResolution = `${Math.round(targetResX)}x${Math.round(targetResX * 0.5625)}`;
		// By default, center.
		let positionX = 50;
		let positionY = 50;
		if (conf.Player.PIP.PositionX === 'Left') positionX = 1;
		if (conf.Player.PIP.PositionX === 'Center') positionX = 50;
		if (conf.Player.PIP.PositionX === 'Right') positionX = -1;
		if (conf.Player.PIP.PositionY === 'Top') positionY = 1;
		if (conf.Player.PIP.PositionY === 'Center') positionY = 50;
		if (conf.Player.PIP.PositionY === 'Bottom') positionY = -1;
		if (options.monitor) {
			if (positionX >= 0) positionX += 10;
			else positionX -= 10;
			if (positionY >= 0) positionY += 10;
			else positionY -= 10;
		}
		mpvArgs.push(
			`--geometry=${targetResolution}${positionX > 0 ? `+${positionX}` : positionX}%${positionY > 0 ? `+${positionY}` : positionY}%`
		);

		if (conf.Player.FastRendering) {
			// Available starting from 0.37
			const mpvVersion = state.player?.version;
			if (semver.valid(mpvVersion) && semver.gte(mpvVersion, '0.37.0')) {
				mpvArgs.push('--profile=fast');
			} else {
				this.log.warn(`Fast rendering needs mpv 0.37 or newer, this is ${mpvVersion}`);
			}
		}

		if (conf.Player.mpvVideoOutput) {
			mpvArgs.push(`--vo=${conf.Player.mpvVideoOutput}`);
		} else if (process.platform === 'linux') {
			// Use faster gpu renderer instead of mpv's default gpu-next since we don't need advanced HDR handling
			mpvArgs.push('--vo=gpu,');
		}

		// Testing if string exists or is not empty
		if (conf.Player.ExtraCommandLine?.length > 0) {
			conf.Player.ExtraCommandLine.split(' ').forEach(e => mpvArgs.push(e));
		}

		// Name socket file accordingly depending on OS.
		const random = randomstring.generate({
			length: 3,
			charset: 'numeric',
		});
		const socketName = `mpvsocket-${options.monitor ? 'monitor' : 'main'}-${process.pid}-${random}`;
		const socket = state.os === 'win32' ? `\\\\.\\pipe\\${socketName}` : `/tmp/km-${socketName}`;

		const mpvOptions = {
			binary: state.binPath.mpv,
			socket,
		};

		this.log.debug(`options:`, { obj: { options: mpvOptions, args: mpvArgs } });
		return [state.binPath.mpv, socket, mpvArgs];
	}

	private debounceTimePosition(position: number) {
		// Returns the position in seconds in the current song
		if (playerState.mediaType === 'song' && playerState.currentSong?.duration) {
			playerState.timeposition = position;
			const conf = getConfig();
			if (getState().quiz.running && getState().quiz.currentSong				
			) {
				playerState.quiz = getCurrentSongTimers();			
			}
			// Send notification to frontend if timeposition is 15 seconds before end of song
			if (
				position >= playerState.currentSong.duration - 15 &&
				playerState.mediaType === 'song' &&
				!playerState.nextSongNotifSent &&
				!getState().quiz.running
			) {
				playerState.nextSongNotifSent = true;
				notificationNextSong();
			}
			if (getState().quiz.running) {
				const game = getState().quiz;
				if (game.running && game.currentSong.state === 'answer') {
					this.control.displaySongInfo(playerState.currentSong.infos);
				} else {
					this.control.displayInfo();
				}
			} else if (
				// Display informations if timeposition is 8 seconds before end of song
				position >= playerState.currentSong.duration - 8 &&
				playerState.mediaType === 'song' &&
				!getState().quiz.running
			) {
				this.control.displaySongInfo(playerState.currentSong.infos);
			} else if (position <= 8 && playerState.mediaType === 'song' && !getState().quiz.running) {
				// Display informations if timeposition is 8 seconds after start of song
				this.control.displaySongInfo(
					playerState.currentSong.infos,
					-1,
					false,
					playerState.currentSong?.warnings
				);
			} else if (
				position >= Math.floor(playerState.currentSong.duration / 2) - 4 &&
				// Display KM's banner if position reaches halfpoint in the song
				position <= Math.floor(playerState.currentSong.duration / 2) + 4 &&
				playerState.mediaType === 'song' &&
				!getState().songPoll &&
				// Skip when the banner would be empty
				(conf.Player.Display.ConnectionInfo.Enabled || conf.Player.Display.Banner)
			) {
				this.control.displayInfo();
			} else if (conf.Player.Display.SongInfo && conf.Player.Display.SongInfoPermanent) {
				// Display song info again if permanently enabled
				this.control.displaySongInfo(playerState.currentSong.infos);
			} else {
				this.control.messages.removeMessage('DI');
			}
			// Stop poll if position reaches 10 seconds before end of song
			if (
				Math.floor(position) >= Math.floor(playerState.currentSong.duration - 10) &&
				playerState.mediaType === 'song' &&
				conf.Karaoke.Poll.Enabled &&
				!playerState.songNearEnd
			) {
				playerState.songNearEnd = true;
				endPoll();
			}
			emit('playerPositionUpdated', position);
			emitPlayerState();
		}
	}

	private bindEvents() {
		if (!this.options.monitor) {
			this.mpvState.on('property-change', status => {
				this.log.debug('mpv status', { obj: status });
				playerState[status.name] = status.data;
				if (status.name === 'fullscreen') {
					const fullScreen = !!status.data;
					editConfig({ Player: { FullScreen: fullScreen } });
					if (fullScreen) {
						this.log.info('Player going to full screen');
						this.control.messages.addMessage('fsTip', `{\\an7\\i1\\fs20}${i18n.t('FULLSCREEN_TIP')}`, 3000);
					} else {
						this.log.info('Player going to windowed mode');
						this.control.messages.removeMessage('fsTip');
					}
				}
				emitPlayerState();
				// If we're displaying an image, it means it's the pause inbetween songs
				if (
					!playerState.isOperating &&
					playerState.mediaType !== 'stop' &&
					playerState.mediaType !== 'pause' &&
					playerState.mediaType !== 'poll' &&
					status.name === 'eof-reached' &&
					status.data === true
				) {
					// Do not trigger 'pause' event from mpv
					playerState._playing = false;
					// Load up the next song
					playerEnding();
				}
			});
		}
		// Handle client messages (skip/go-back)
		this.mpv.on('client-message', async message => {
			if (typeof message.args === 'object') {
				try {
					if (message.args[0] === 'skip') {
						await next();
					} else if (message.args[0] === 'go-back') {
						await prev();
					} else if (message.args[0] === 'seek') {
						await this.control.seek(+message.args[1]);
					} else if (message.args[0] === 'pause' && playerState.playerStatus !== 'stop') {
						if (playerState.playerStatus === 'pause') {
							playPlayer();
						} else {
							pausePlayer();
						}
					} else if (message.args[0] === 'subs') {
						this.control.setSubs(!playerState.showSubs);
					} else if (message.args[0] === 'fullscreen') {
						// Route through our own function so even pressing F on the monitor will make the main player fullscren
						if (message.args[1] !== 'no' || playerState.fullscreen) {
							await this.control.toggleFullscreen();
						}
					} else if (message.args[0] === 'mute') {
						await this.control.setMute(!playerState.mute);
					}
				} catch (err) {
					this.log.warn('Cannot handle mpv script command');
					// Non fatal, do not report to Sentry.
				}
			}
		});
		// Handle manual exits/crashes
		this.mpv.once('close', () => {
			if (this.isStopping) {
				this.log.debug('mpv closed on request');
				return;
			}
			this.log.warn('mpv closed unexpectedly');
			if (this.options.monitor) {
				this.control.resyncMonitor().catch(err => this.log.error('Unable to resync monitor', { obj: err }));
				return;
			}
			// We set the state here to prevent the 'paused' event from triggering (because it will restart mpv at the same time)
			playerState.playing = false;
			playerState._playing = false;
			playerState.playerStatus = 'stop';
			this.control.exec({ command: ['set_property', 'pause', true] }, null, 'monitor').catch(() => {
				// Not fatal
			});
			this.recreate().catch(() => {});
			emitPlayerState();
		});
	}

	async start() {
		// Make sure player is started only once at a time
		if (!this.isStarting) {
			this.isStarting = this.doStart().finally(() => {
				this.isStarting = null;
			});
		}
		return this.isStarting;
	}

	private async doStart() {
		if (!this.configuration) {
			await this.init();
		}
		if (isShutdownInProgress()) return;
		this.bindEvents();
		await retry(
			async () => {
				try {
					await this.mpv.start();
					if (!this.options.monitor) {
						this.mpvState.playbackTime$
							.pipe(throttleTime(125))
							.subscribe(time => this.debounceTimePosition(time));
					}
					const promises = [];
					promises.push(this.mpv.observeProperty('pause'));
					if (!this.options.monitor) {
						promises.push(this.mpv.observeProperty('eof-reached'));
						promises.push(this.mpv.observeProperty('mute'));
						promises.push(this.mpv.observeProperty('volume'));
						promises.push(this.mpv.observeProperty('fullscreen'));
					}
					await Promise.all(promises);
					return true;
				} catch (err) {
					if (err.message === 'MPV is already running') {
						// It's already started!
						this.log.warn('A start command was executed, but the player is already running. Not normal.');
						return;
					}
					throw err;
				}
			},
			{
				retries: 3,
				onFailedAttempt: error => {
					this.log.warn(
						`Failed to start mpv, attempt ${error.attemptNumber}, trying ${error.retriesLeft} more times...`,
						{ obj: error }
					);
				},
			}
		).catch(err => {
			this.log.error('Cannot start MPV', { obj: err });
			sentry.error(err, 'fatal');
			throw err;
		});
		return true;
	}

	async recreate(options?: MpvOptions, restart = false) {
		// Make sure player is recreated only once at a time
		if (this.isRecreating) {
			await this.isRecreating;
			if (restart && !this.isRunning) await this.start();
			return;
		}
		this.isRecreating = this.doRecreate(options, restart).finally(() => {
			this.isRecreating = null;
		});
		return this.isRecreating;
	}

	private async doRecreate(options?: MpvOptions, restart = false) {
		try {
			if (this.isRunning) {
				try {
					await this.destroy();
				} catch (err) {
					// Non-fatal, should be already destroyed. Probably.
				}
			}
			// Set options if supplied
			if (options) this.options = options;
			// Re-init the player
			await this.init();
			if (restart) await this.start();
		} catch (err) {
			this.log.error('mpvAPI (recreate)', { obj: err });
			throw err;
		}
	}

	async destroy() {
		this.isStopping = true;
		try {
			await this.mpv.stop();
			return true;
		} catch (err) {
			this.log.error('mpvAPI (quit)', { obj: err });
			throw err;
		} finally {
			this.isStopping = false;
		}
	}

	get isRunning() {
		return !!this.mpv?.isRunning;
	}
}
