import './KMFrontend.scss';

import i18next from 'i18next';
import { useContext, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import GlobalContext from '../store/context';
import { isElectron } from '../utils/electron';
import { commandBackend, getSocket } from '../utils/socket';
import { callModal, is_touch_device } from '../utils/tools';
import About from './components/About';
import AdminPage from './components/AdminPage';
import ChibiPage from './components/ChibiPage';
import QuizScore from './components/karas/QuizScore';
import MigratePage from './pages/MigratePage';
import ShutdownModal from './components/modals/ShutdownModal';
import NotFoundPage from './components/NotfoundPage';
import PlaylistPage from './components/PlaylistPage';
import PublicPage from './components/public/PublicPage';
import SetupPage from './pages/setup/SetupPage';
import WelcomePage from './components/WelcomePage';
import { WS_CMD } from '../utils/ws.mjs';

function KMFrontend() {
	const context = useContext(GlobalContext);
	const location = useLocation();
	const [shutdownPopup, setShutdownPopup] = useState(false);

	const updateUser = async (flag_sendstats: boolean) => {
		const user = context?.globalState.settings.data.user;
		user.flag_sendstats = flag_sendstats;
		try {
			await commandBackend(WS_CMD.EDIT_MY_ACCOUNT, user);
		} catch (_) {
			// already display
		}
	};

	const powerOff = () => {
		callModal(context.globalDispatch, 'confirm', `${i18next.t('SHUTDOWN')} ?`, '', async () => {
			try {
				await commandBackend(WS_CMD.SHUTDOWN);
				setShutdownPopup(true);
			} catch (_) {
				// already display
			}
		});
	};

	useEffect(() => {
		getSocket().on('connect', () => setShutdownPopup(false));
		getSocket().on('disconnect', (reason: any) => {
			if (reason === 'transport error') {
				setShutdownPopup(true);
			}
		});
		if (!context?.globalState.settings.data.config.App.FirstRun
			&& context?.globalState.settings.data.user?.flag_sendstats === null
			&& !['/migrate', '/chibiPlaylist', '/chibi', '/about'].includes(location.pathname)) {
			callModal(
				context.globalDispatch,
				'confirm',
				i18next.t('MODAL.STATS_MODAL.TITLE'),
				<>
					{i18next.t('MODAL.STATS_MODAL.DESC')}
					<br />
					<br />
					{i18next.t('MODAL.STATS_MODAL.REFUSE_DESC')}
					<br />
					{i18next.t('MODAL.STATS_MODAL.CHANGE')}
					<br />
					<br />
					{i18next.t('MODAL.STATS_MODAL.QUESTION')}
				</>,
				updateUser,
				'',
				undefined,
				true
			);
		}
	}, []);

	return shutdownPopup ? (
		<ShutdownModal close={() => setShutdownPopup(false)} />
	) : context.globalState.settings.data.config ? (
		<div className={is_touch_device() ? 'touch' : ''}>
			<Routes>
				<Route path="/setup/*" element={<SetupPage />} />
				<Route path="/migrate" element={<MigratePage />} />
				<Route path="/welcome" element={<WelcomePage />} />
				<Route path="/admin/*" element={<AdminPage powerOff={isElectron() ? undefined : powerOff} />} />
				<Route path="/chibiPlaylist" element={<PlaylistPage />} />
				<Route path="/chibi" element={<ChibiPage />} />
				<Route path="/public/*" element={<PublicPage />} />
				<Route path="/about" element={<About />} />
				<Route path="/quiz/ranking" element={<QuizScore />} />
				<Route path="/quiz" element={<Navigate to={'/public/quiz'} />} />
				<Route
					path="/"
					element={<Navigate to={context.globalState.auth.data.role === 'admin' ? '/welcome' : '/public'} />}
				/>
				<Route path="*" element={<NotFoundPage />} />
			</Routes>
			<a id="downloadAnchorElem" />
		</div>
	) : null;
}

export default KMFrontend;
