import { faClock as farClock, faQuestionCircle as farQuestionCircle } from '@fortawesome/free-regular-svg-icons';
import {
	faArrowUpRightDots,
	faBan,
	faBraille,
	faClosedCaptioning,
	faCog,
	faComment,
	faGauge,
	faGaugeHigh,
	faHand,
	faHandSparkles,
	faHome,
	faListUl,
	faLongArrowAltLeft,
	faPersonCircleQuestion,
	faPowerOff,
	faQuestionCircle,
	faSignOutAlt,
	faSlidersH,
	faStop,
	faUndoAlt,
	faUser,
	faUserGraduate,
	faUsers,
	faVolumeDown,
	faVolumeMute,
	faVolumeOff,
	faVolumeUp,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import i18next from 'i18next';
import merge from 'lodash/merge';
import { createElement, useContext, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useLocation, useNavigate } from 'react-router';

import dayjs, { Dayjs } from 'dayjs';
import { DBPL } from '../../../../src/types/database/playlist';
import { PublicPlayerState } from '../../../../src/types/state';
import { isOnlyTimepositionPlayerStateUpdate } from '../../utils/state';
import KLogo from '../../assets/Klogo.png';
import { logout } from '../../store/actions/auth';
import { showModal } from '../../store/actions/modal';
import GlobalContext from '../../store/context';
import { getPlaylistIcon } from '../../utils/playlist';
import { commandBackend, getSocket } from '../../utils/socket';
import { callModal, displayMessage, expand, isNonStandardPlaylist } from '../../utils/tools';
import { WS_CMD } from '../../utils/ws.mjs';
import KmAppHeaderDecorator from './decorators/KmAppHeaderDecorator';
import RadioButton from './generic/RadioButton';
import SelectWithIcon from './generic/SelectWithIcon';
import AdminMessageModal from './modals/AdminMessageModal';
import ProfilModal from './modals/ProfilModal';
import QuizModal from './modals/QuizModal';
import Tutorial from './modals/Tutorial';
import UsersModal from './modals/UsersModal';
import PlayerControls from './PlayerControls';

interface IProps {
	currentPlaylist: DBPL;
	playlistList: DBPL[];
	powerOff: (() => void) | undefined;
	putPlayerCommando: (event: any) => void;
	updateQuizRanking: () => void;
}

function AdminHeader(props: IProps) {
	const context = useContext(GlobalContext);
	const [dropDownSettings, setDropDownSettings] = useState(false);
	const [dropDownMenu, setDropDownMenu] = useState(false);
	const [statusPlayer, setStatusPlayer] = useState<PublicPlayerState>();
	const location = useLocation();
	const navigate = useNavigate();

	const closeDropdownMenu = (e: MouseEvent) => {
		if (!(e.target as Element).closest('.klogo') && !(e.target as Element).closest('.dropdown-menu')) {
			setDropDownMenu(false);
		}
		if (!(e.target as Element).closest('.dropdown-settings') && !(e.target as Element).closest('.dropdown-menu')) {
			setDropDownSettings(false);
		}
	};

	const playerUpdate = (data: PublicPlayerState) => {
		if (isOnlyTimepositionPlayerStateUpdate(data)) return;
		let val = data.volume;
		const base = 100;
		const pow = 0.76;
		val = val / base;
		if (!isNaN(val)) data.volume = base * Math.pow(val, 1 / pow);
		setStatusPlayer(oldState => merge({}, oldState, data));
	};

	const toggleProfileModal = () => {
		setDropDownMenu(!dropDownMenu);
		// Prohibit online user editing when online is unavailable
		// onlineAvailable is undefined for local users
		if (context.globalState.auth.data.onlineAvailable !== false) {
			showModal(context.globalDispatch, <ProfilModal scope="admin" />);
		} else {
			displayMessage('warning', i18next.t('ERROR_CODES.USER_ONLINE_NOINTERNET'), 5000);
		}
	};

	const toggleUsersModal = () => {
		setDropDownMenu(!dropDownMenu);
		showModal(context.globalDispatch, <UsersModal scope="admin" />);
	};

	const toggleQuizModal = () => {
		setDropDownMenu(!dropDownMenu);
		showModal(context.globalDispatch, <QuizModal />);
	};

	const toggleStopQuizModal = () => {
		setDropDownMenu(!dropDownMenu);
		callModal(
			context.globalDispatch,
			'confirm',
			i18next.t('MODAL.STOP_QUIZ.TITLE'),
			i18next.t('MODAL.STOP_QUIZ.DESCRIPTION'),
			(hasConfirmed: boolean) => {
				if (hasConfirmed) {
					commandBackend(WS_CMD.STOP_GAME);
				}
			}
		);
	};

	const saveOperatorAdd = (songVisibility: boolean) => {
		const data = expand('Playlist.MysterySongs.AddedSongVisibilityAdmin', songVisibility);
		commandBackend(WS_CMD.UPDATE_SETTINGS, { setting: data }).catch(() => {});
	};

	const changePublicInterfaceMode = (value: number) => {
		const data = expand('Frontend.Mode', value);
		commandBackend(WS_CMD.UPDATE_SETTINGS, { setting: data }).catch(() => {});
	};

	const getRestrictInterfaceAtTime = () =>
		context?.globalState.settings.data.config?.Karaoke?.RestrictInterfaceAtTime
			? dayjs(context?.globalState.settings.data.config?.Karaoke?.RestrictInterfaceAtTime).format('HH:mm')
			: null;
	const changeRestrictInterfaceAtTime = (timeString?: string | null) => {
		let dateWithTime: Dayjs | null = null;
		if (timeString) {
			try {
				const [hours, minutes] = timeString.split(':').map(s => Number(s));
				dateWithTime = dayjs()
					.set('hours', hours)
					.set('minutes', minutes)
					.set('seconds', 0)
					.set('milliseconds', 0);
				if (dateWithTime.isBefore(dayjs())) dateWithTime = dateWithTime.add(1, 'day');
			} catch (e) {
				// Invalid time format, reset
				dateWithTime = null;
			}
		} else dateWithTime = null;
		const data = expand('Karaoke.RestrictInterfaceAtTime', dateWithTime?.toDate() ?? null);
		commandBackend(WS_CMD.UPDATE_SETTINGS, { setting: data }).catch(() => {});
	};

	const changeLiveComments = (liveComments: boolean) => {
		const data = expand('Player.LiveComments', liveComments);
		commandBackend(WS_CMD.UPDATE_SETTINGS, { setting: data }).catch(() => {});
	};

	const getPlayerStatus = async () => {
		try {
			const result = await commandBackend(WS_CMD.GET_PLAYER_STATUS);
			playerUpdate(result);
		} catch (_) {
			// already display
		}
	};

	useEffect(() => {
		if (context.globalState.auth.isAuthenticated) getPlayerStatus();
		getSocket().on('playerStatus', playerUpdate);
		document.getElementById('root').addEventListener('click', closeDropdownMenu);
		return () => {
			getSocket().off('playerStatus', playerUpdate);
			document.getElementById('root')?.removeEventListener('click', closeDropdownMenu);
		};
	}, []);

	const setVolume = event => {
		setStatusPlayer(oldState => {
			const state = { ...oldState };
			state.volume = event.target.value;
			return state;
		});
		props.putPlayerCommando(event);
	};

	const changePitch = changeValue => {
		setStatusPlayer(oldState => {
			const state = { ...oldState };
			const newValue = (changeValue && oldState.pitch + changeValue) || 0; // Reset if parameter is null
			state.pitch = newValue <= 6 && newValue >= -6 ? newValue : oldState.pitch; // Limit possible pitch values
			state.speed = 100; // reset speed
			return state;
		});
	};

	const changeSpeed = changeValue => {
		setStatusPlayer(oldState => {
			const state = { ...oldState };
			const newValue = changeValue === null ? 100 : state.speed + changeValue; // Reset if parameter is null
			state.speed = newValue <= 200 && newValue >= 25 ? newValue : state.speed; // Limit possible speed values
			state.pitch = 0; // reset pitch
			return state;
		});
	};

	const adminMessage = () => {
		showModal(context.globalDispatch, <AdminMessageModal />);
	};

	const getListToSelect = () => {
		return props.playlistList
			.filter(pl => !isNonStandardPlaylist(pl.plaid))
			.map(playlist => {
				return {
					value: playlist?.plaid,
					label: playlist?.name,
					icons: getPlaylistIcon(playlist, context),
				};
			});
	};

	const editCurrentPlaylist = async (plaid: string) => {
		await commandBackend(WS_CMD.EDIT_PLAYLIST, {
			flag_current: true,
			plaid,
		});
	};

	const editPublicPlaylist = async (plaid: string) => {
		await commandBackend(WS_CMD.EDIT_PLAYLIST, {
			flag_public: true,
			plaid,
		});
	};

	const quizInProgress = context.globalState.settings.data.state.quiz.running;

	return (
		<KmAppHeaderDecorator mode="admin">
			{location.pathname.includes('/options') ? (
				<button
					title={i18next.t('BACK_PLAYLISTS')}
					className="btn btn-dark backPlaylistsButton"
					onClick={() => navigate('/admin')}
				>
					<FontAwesomeIcon icon={faLongArrowAltLeft} />
				</button>
			) : null}
			<div className="dropdown">
				<button className="btn btn-dark klogo" type="button" onClick={() => setDropDownMenu(!dropDownMenu)}>
					<img src={KLogo} alt="Karaoke Mugen logo" />
				</button>
				{dropDownMenu ? (
					<ul className="dropdown-menu">
						<li>
							<a href="/welcome">
								<FontAwesomeIcon icon={faHome} />
								&nbsp;{i18next.t('HOME_BUTTON')}
							</a>
						</li>
						<li>
							<a
								href={`/admin${location.pathname.includes('/options') ? '' : '/options'}`}
								onClick={e => {
									e.preventDefault();
									navigate(`/admin${location.pathname.includes('/options') ? '' : '/options'}`);
									setDropDownMenu(!dropDownMenu);
								}}
							>
								{location.pathname.includes('/options') ? (
									<>
										<FontAwesomeIcon icon={faListUl} />
										&nbsp;{i18next.t('CL_PLAYLISTS')}
									</>
								) : (
									<>
										<FontAwesomeIcon icon={faCog} />
										&nbsp;{i18next.t('OPTIONS')}
									</>
								)}
							</a>
						</li>
						<li>
							<div onClick={toggleProfileModal}>
								<FontAwesomeIcon icon={faUser} />
								&nbsp;{i18next.t('ACCOUNT')}
							</div>
						</li>
						<li>
							<div onClick={toggleUsersModal}>
								<FontAwesomeIcon icon={faUsers} />
								&nbsp;{i18next.t('USERLIST')}
							</div>
						</li>
						{!quizInProgress ? (
							<li>
								<div onClick={toggleQuizModal}>
									<FontAwesomeIcon icon={faPersonCircleQuestion} />
									&nbsp;{i18next.t('QUIZ.START')}
								</div>
							</li>
						) : (
							<li>
								<div onClick={toggleStopQuizModal}>
									<FontAwesomeIcon icon={faPersonCircleQuestion} />
									&nbsp;{i18next.t('QUIZ.STOP')}
								</div>
							</li>
						)}
						<li>
							<div
								onClick={() => {
									const container = document.getElementById('tuto');
									const root = createRoot(container);
									root.render(createElement(Tutorial, { unmount: () => root.unmount() }));
									setDropDownMenu(!dropDownMenu);
								}}
							>
								<FontAwesomeIcon icon={faQuestionCircle} />
								&nbsp;{i18next.t('MODAL.TUTORIAL.TITLE')}
							</div>
						</li>
						<hr></hr>
						<li>
							<div onClick={() => logout(context.globalDispatch)}>
								<FontAwesomeIcon icon={faSignOutAlt} />
								&nbsp;{i18next.t('LOGOUT')}
							</div>
						</li>
						{props.powerOff ? (
							<li>
								<div onClick={props.powerOff}>
									<FontAwesomeIcon icon={faPowerOff} />
									&nbsp;{i18next.t('SHUTDOWN')}
								</div>
							</li>
						) : null}
						<li className="buttonsMobileMenu">
							<div
								onClick={() => {
									adminMessage();
									setDropDownMenu(!dropDownMenu);
								}}
							>
								<FontAwesomeIcon icon={faComment} />
								&nbsp;{i18next.t('PLAYERS_CONTROLS.MESSAGE')}
							</div>
						</li>
						<li className="buttonsMobileMenu">
							<div
								onClick={event => {
									props.putPlayerCommando(event);
									setDropDownMenu(!dropDownMenu);
								}}
								data-namecommand={statusPlayer?.showSubs ? 'hideSubs' : 'showSubs'}
								id="showSubs"
							>
								<FontAwesomeIcon icon={faClosedCaptioning} />
								&nbsp;
								{i18next.t(
									statusPlayer?.showSubs ? 'PLAYERS_CONTROLS.SUBS.HIDE' : 'PLAYERS_CONTROLS.SUBS.SHOW'
								)}
							</div>
						</li>
						<li className="buttonsMobileMenu">
							<div
								onClick={event => {
									props.putPlayerCommando(event);
									setDropDownMenu(!dropDownMenu);
								}}
								id="goTo"
								data-namecommand="goTo"
							>
								<FontAwesomeIcon icon={faUndoAlt} />
								&nbsp;{i18next.t('PLAYERS_CONTROLS.REWIND')}
							</div>
						</li>
						<li className="buttonsMobileMenuSmaller">
							<div
								onClick={event => {
									props.putPlayerCommando(event);
									setDropDownMenu(!dropDownMenu);
								}}
								id="mute"
								data-namecommand={statusPlayer?.volume === 0 || statusPlayer?.mute ? 'unmute' : 'mute'}
							>
								{statusPlayer?.volume === 0 || statusPlayer?.mute ? (
									<FontAwesomeIcon icon={faVolumeMute} />
								) : statusPlayer?.volume > 66 ? (
									<FontAwesomeIcon icon={faVolumeUp} />
								) : statusPlayer?.volume > 33 ? (
									<FontAwesomeIcon icon={faVolumeDown} />
								) : (
									<FontAwesomeIcon icon={faVolumeOff} />
								)}
								&nbsp;{i18next.t('PLAYERS_CONTROLS.MUTE_UNMUTE')}
							</div>
						</li>
						<li className="buttonsMobileMenuSmaller">
							{statusPlayer?.stopping ||
							statusPlayer?.mediaType !== 'song' ||
							context?.globalState.settings.data.config?.Karaoke.ClassicMode ? (
								<div
									onClick={event => {
										props.putPlayerCommando(event);
										setDropDownMenu(!dropDownMenu);
									}}
									id="stopNow"
									data-namecommand="stopNow"
								>
									<FontAwesomeIcon icon={faStop} />
									&nbsp;{i18next.t('PLAYERS_CONTROLS.STOP_NOW')}
								</div>
							) : (
								<div
									onClick={event => {
										props.putPlayerCommando(event);
										setDropDownMenu(!dropDownMenu);
									}}
									id="stopAfter"
									data-namecommand="stopAfter"
								>
									<FontAwesomeIcon icon={faStop} />
									&nbsp;{i18next.t('PLAYERS_CONTROLS.STOP_AFTER')}
								</div>
							)}
						</li>
					</ul>
				) : null}
			</div>

			{quizInProgress ? (
				<button
					className="btn btn-dark"
					type="button"
					title={i18next.t('ADMIN_HEADER.QUIZ_RANKING')}
					onClick={props.updateQuizRanking}
				>
					<FontAwesomeIcon icon={faUserGraduate} />
				</button>
			) : null}

			<div className="btn-select-group">
				<label className="list-label">{i18next.t('ADMIN_HEADER.CURRENT_PLAYLIST')}</label>
				<SelectWithIcon
					list={getListToSelect()}
					value={
						props.playlistList.length > 0 &&
						props.playlistList.find(playlistElem => playlistElem.flag_current).plaid
					}
					onChange={(value: any) => editCurrentPlaylist(value)}
				/>
				<label className="list-label">{i18next.t('ADMIN_HEADER.PUBLIC_PLAYLIST')}</label>
				<SelectWithIcon
					list={getListToSelect()}
					value={
						props.playlistList.length > 0 &&
						props.playlistList.find(playlistElem => playlistElem.flag_public).plaid
					}
					onChange={(value: any) => editPublicPlaylist(value)}
				/>
			</div>

			<div className="header-group controls">
				<PlayerControls
					currentPlaylist={props.currentPlaylist}
					statusPlayer={statusPlayer}
					scope="admin"
					putPlayerCommando={props.putPlayerCommando}
				/>
			</div>
			<div
				className={`btn btn-dark splitValueButton speedControl`}
				id="speedControl"
				title={i18next.t('PLAYERS_CONTROLS.SPEED.TITLE')}
			>
				{statusPlayer?.speed === 100 && <FontAwesomeIcon icon={faGauge} className="icon" />}
				{statusPlayer?.speed > 100 && <FontAwesomeIcon icon={faGaugeHigh} className="icon" />}
				{statusPlayer?.speed < 100 && <FontAwesomeIcon icon={faGaugeHigh} className="icon mirrored-horiz" />}
				<div className={'buttons-group'}>
					<button
						title={i18next.t('PLAYERS_CONTROLS.SPEED.DOWN')}
						id="speedDown"
						className={'button-filled'}
						onMouseDown={_ => changeSpeed(-25)}
						data-namecommand="setSpeed"
						value={statusPlayer?.speed}
						onClick={props.putPlayerCommando}
					>
						-
					</button>
					<button
						title={i18next.t('PLAYERS_CONTROLS.SPEED.RESET')}
						id="speedReset"
						onMouseDown={_ => changeSpeed(null)}
						data-namecommand="setSpeed"
						value={statusPlayer?.speed}
						onClick={props.putPlayerCommando}
					>
						{((statusPlayer?.speed ?? 100) / 100).toFixed(2)}x
					</button>
					<button
						title={i18next.t('PLAYERS_CONTROLS.SPEED.UP')}
						id="speedUp"
						className={'button-filled'}
						onMouseDown={_ => changeSpeed(+25)}
						data-namecommand="setSpeed"
						value={statusPlayer?.speed}
						onClick={props.putPlayerCommando}
					>
						+
					</button>
				</div>
			</div>

			<div
				className={`btn btn-dark splitValueButton pitchControl`}
				id="pitchControl"
				title={i18next.t('PLAYERS_CONTROLS.PITCH.TITLE')}
			>
				{statusPlayer?.pitch === 0 && <FontAwesomeIcon icon={faBraille} className="icon" />}
				{statusPlayer?.pitch > 0 && <FontAwesomeIcon icon={faArrowUpRightDots} className="icon" />}
				{statusPlayer?.pitch < 0 && (
					<FontAwesomeIcon icon={faArrowUpRightDots} className="icon mirrored-vert" />
				)}

				<div className={'buttons-group'}>
					<button
						title={i18next.t('PLAYERS_CONTROLS.PITCH.DOWN')}
						id="pitchDown"
						className={'button-filled'}
						onMouseDown={_ => changePitch(-1)}
						data-namecommand="setPitch"
						value={statusPlayer?.pitch}
						onClick={props.putPlayerCommando}
					>
						-
					</button>
					<button
						title={i18next.t('PLAYERS_CONTROLS.PITCH.RESET')}
						id="pitchReset"
						onMouseDown={_ => changePitch(null)}
						data-namecommand="setPitch"
						value={statusPlayer?.pitch}
						onClick={props.putPlayerCommando}
					>
						{statusPlayer?.pitch ?? 0}
					</button>
					<button
						title={i18next.t('PLAYERS_CONTROLS.PITCH.UP')}
						id="pitchUp"
						className={'button-filled'}
						onMouseDown={_ => changePitch(+1)}
						data-namecommand="setPitch"
						value={statusPlayer?.pitch}
						onClick={props.putPlayerCommando}
					>
						+
					</button>
				</div>
			</div>
			<button
				title={i18next.t('PLAYERS_CONTROLS.MESSAGE')}
				id="adminMessage"
				className="btn btn-dark messageButton"
				onClick={adminMessage}
			>
				<FontAwesomeIcon icon={faComment} />
			</button>

			<div className="btn-tile-group displayModifierButtons" id="displayModifierButtons">
				<button
					title={i18next.t(
						statusPlayer?.showSubs ? 'PLAYERS_CONTROLS.SUBS.HIDE' : 'PLAYERS_CONTROLS.SUBS.SHOW'
					)}
					id="showSubs"
					data-namecommand={statusPlayer?.showSubs ? 'hideSubs' : 'showSubs'}
					className={`btn btn-tile btn-dark subtitleButton ${
						statusPlayer?.showSubs ? 'hideSubs' : 'showSubs'
					}`}
					onClick={props.putPlayerCommando}
				>
					<span className="fa-stack">
						<FontAwesomeIcon icon={faClosedCaptioning} className="fa-stack-1x" />
						<FontAwesomeIcon
							icon={faBan}
							className="fa-stack-2x"
							style={{ color: '#943d42', opacity: 0.7 }}
						/>
					</span>
					<span className="fa-stack">
						<FontAwesomeIcon icon={faClosedCaptioning} />
					</span>
				</button>
				<button
					title={i18next.t(
						statusPlayer?.blurVideo
							? 'PLAYERS_CONTROLS.BLURVIDEO.UNBLUR'
							: 'PLAYERS_CONTROLS.BLURVIDEO.BLUR'
					)}
					id="blurVideo"
					data-namecommand={statusPlayer?.blurVideo ? 'unblurVideo' : 'blurVideo'}
					className={`btn btn-tile btn-dark ${statusPlayer?.blurVideo ? 'unblurVideo' : 'blurVideo'}`}
					onClick={props.putPlayerCommando}
				>
					<FontAwesomeIcon icon={statusPlayer?.blurVideo ? faHand : faHandSparkles} />
				</button>
			</div>

			<div className="dropdown-settings">
				<button
					className="btn btn-dark"
					type="button"
					title={i18next.t('ADMIN_HEADER.QUICK_ACCESS')}
					onClick={() => setDropDownSettings(!dropDownSettings)}
				>
					<FontAwesomeIcon icon={faSlidersH} />
				</button>
				{dropDownSettings ? (
					<ul className="dropdown-menu">
						<li title={i18next.t('PLAYERS_CONTROLS.VOLUME_LEVEL')}>
							<label>{i18next.t('PLAYERS_CONTROLS.VOLUME_LEVEL')}</label>
							<div className="volumeButton">
								<button
									title={i18next.t('PLAYERS_CONTROLS.MUTE_UNMUTE')}
									id="mute"
									data-namecommand={
										statusPlayer?.volume === 0 || statusPlayer?.mute ? 'unmute' : 'mute'
									}
									onClick={props.putPlayerCommando}
								>
									{statusPlayer?.volume === 0 || statusPlayer?.mute ? (
										<FontAwesomeIcon icon={faVolumeMute} />
									) : statusPlayer?.volume > 66 ? (
										<FontAwesomeIcon icon={faVolumeUp} />
									) : statusPlayer?.volume > 33 ? (
										<FontAwesomeIcon icon={faVolumeDown} />
									) : (
										<FontAwesomeIcon icon={faVolumeOff} />
									)}
								</button>
								{statusPlayer ? (
									<input
										title={i18next.t('PLAYERS_CONTROLS.VOLUME_LEVEL')}
										data-namecommand="setVolume"
										id="volume"
										value={statusPlayer.volume}
										type="range"
										onInput={setVolume}
									/>
								) : null}
							</div>
						</li>

						<li title={i18next.t('SETTINGS.KARAOKE.ADDED_SONG_VISIBILITY_ADMIN_TOOLTIP')}>
							<label>
								{i18next.t('SETTINGS.KARAOKE.ADDED_SONG_VISIBILITY_ADMIN_SHORT')}
								&nbsp;
								<FontAwesomeIcon icon={farQuestionCircle} />
							</label>
							<RadioButton
								buttons={[
									{
										label: i18next.t('SETTINGS.KARAOKE.ADDED_SONG_VISIBILITY_NORMAL_OPTION'),
										active: context?.globalState.settings.data.config?.Playlist?.MysterySongs
											.AddedSongVisibilityAdmin,
										activeColor: '#3c5c00',
										onClick: () => saveOperatorAdd(true),
										description: i18next.t('SETTINGS.KARAOKE.ADDED_SONG_VISIBILITY_ADMIN_OFF'),
									},
									{
										label: i18next.t('SETTINGS.KARAOKE.ADDED_SONG_VISIBILITY_MYSTERY_OPTION'),
										active: !context?.globalState.settings.data.config?.Playlist?.MysterySongs
											.AddedSongVisibilityAdmin,
										activeColor: '#880500',
										onClick: () => saveOperatorAdd(false),
										description: i18next.t('SETTINGS.KARAOKE.ADDED_SONG_VISIBILITY_ADMIN_ON'),
									},
								]}
							/>
						</li>
						<li title={i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_TOOLTIP')}>
							<label>
								{i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_SHORT')}
								&nbsp;
								<FontAwesomeIcon icon={farQuestionCircle} />
							</label>
							<RadioButton
								buttons={[
									{
										label: i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_CLOSED_SHORT'),
										active: context?.globalState.settings.data.config?.Frontend?.Mode === 0,
										activeColor: '#880500',
										onClick: () => changePublicInterfaceMode(0),
										description: i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_CLOSED'),
									},
									{
										label: i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_LIMITED_SHORT'),
										active: context?.globalState.settings.data.config?.Frontend?.Mode === 1,
										activeColor: '#a36700',
										onClick: () => changePublicInterfaceMode(1),
										description: i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_LIMITED'),
									},
									{
										label: i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_OPEN_SHORT'),
										active: context?.globalState.settings.data.config?.Frontend?.Mode === 2,
										activeColor: '#3c5c00',
										onClick: () => changePublicInterfaceMode(2),
										description: i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_OPEN'),
									},
								]}
							/>
						</li>
						<li
							className={
								context?.globalState.settings.data.config?.Frontend?.Mode !== 2 ? 'disabled' : ''
							}
							title={i18next.t('SETTINGS.INTERFACE.SWITCH_TO_RESTRICTED_AT_TIME_TOOLTIP')}
						>
							<span
								style={{
									display: 'flex',
									justifyContent: 'center',
									alignContent: 'center',
									gap: '10px',
								}}
							>
								<label>
									{i18next.t('SETTINGS.INTERFACE.SWITCH_TO_RESTRICTED_AT_TIME')}
									&nbsp;
									<FontAwesomeIcon icon={farQuestionCircle} />
								</label>
								<span className="input-time">
									<input
										disabled={context?.globalState.settings.data.config?.Frontend?.Mode !== 2}
										type="time"
										defaultValue={getRestrictInterfaceAtTime()}
										onBlur={event => changeRestrictInterfaceAtTime(event.target.value)}
										onChange={event => changeRestrictInterfaceAtTime(event.target.value)}
									></input>
									<FontAwesomeIcon icon={farClock} />
								</span>
							</span>
						</li>
						{context?.globalState.settings.data.config?.Karaoke?.StreamerMode?.Twitch?.Enabled ? (
							<li title={i18next.t('SETTINGS.PLAYER.LIVE_COMMENTS_TOOLTIP')}>
								<label>
									{i18next.t('SETTINGS.PLAYER.LIVE_COMMENTS')}
									&nbsp;
									<FontAwesomeIcon icon={farQuestionCircle} />
								</label>
								<RadioButton
									buttons={[
										{
											label: i18next.t('YES'),
											active: context?.globalState.settings.data.config?.Player?.LiveComments,
											activeColor: '#3c5c00',
											onClick: () => changeLiveComments(true),
										},
										{
											label: i18next.t('NO'),
											active: !context?.globalState.settings.data.config?.Player?.LiveComments,
											activeColor: '#880500',
											onClick: () => changeLiveComments(false),
										},
									]}
								/>
							</li>
						) : null}
					</ul>
				) : null}
			</div>
		</KmAppHeaderDecorator>
	);
}

export default AdminHeader;
