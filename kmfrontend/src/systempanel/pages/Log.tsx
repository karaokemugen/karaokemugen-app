import { ArrowRightOutlined } from '@ant-design/icons';
import { faPaperPlane } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Button, Checkbox, Collapse, Input, Layout, Modal, Select, Timeline, Typography } from 'antd';
import i18next from 'i18next';
import prettyBytes from 'pretty-bytes';
import { Component } from 'react';

import GlobalContext from '../../store/context';
import i18n from '../../utils/i18n';
import { commandBackend, getSocket, isRemote } from '../../utils/socket';
import Title from '../components/Title';
import dayjs from 'dayjs';
import { WS_CMD } from '../../utils/ws.mjs';

interface LogState {
	log: { level: string; message: string; timestamp: string; service: string; obj?: any }[];
	error: string;
	level: string;
}

class Log extends Component<unknown, LogState> {
	static contextType = GlobalContext;
	context: React.ContextType<typeof GlobalContext>;

	state = {
		log: [],
		error: '',
		level: 'info',
	};

	interval: NodeJS.Timeout;

	componentDidMount() {
		this.refresh().then(() => {
			if (this.context.globalState.settings?.data.state) {
				if (!isRemote()) {
					getSocket().on('log', log => {
						const logs = [...this.state.log];
						logs.push(log);
						this.setState({ log: logs });
					});
				} else {
					// Event-based logs aren't available on remote, use polling-method instead
					this.interval = setInterval(this.refresh.bind(this), 4500);
				}
			}
		});
	}

	componentWillUnmount() {
		if (this.interval) {
			clearInterval(this.interval);
		}
	}

	refresh = async () => {
		const res = await commandBackend(WS_CMD.GET_LOGS, { level: this.state.level });
		if (res) this.setState({ log: res });
	};

	setLevel = level => {
		this.setState({ level, log: [] }, this.refresh);
	};

	openLogFile = () => {
		commandBackend(WS_CMD.OPEN_LOG_FILE);
	};

	sendLogs = async () => {
		const files = await commandBackend(WS_CMD.GET_LOG_FILES);
		let selected: string[] = [];
		let comment = '';
		Modal.confirm({
			title: i18next.t('LOGS.SEND_LOGS'),
			content: (
				<>
					<p>{i18next.t('LOGS.SEND_LOGS_CONFIRM')}</p>
					<Checkbox.Group
						style={{ display: 'flex', flexDirection: 'column', maxHeight: '50vh', overflowY: 'auto' }}
						options={files.map(f => ({ label: `${f.name} (${prettyBytes(f.size)})`, value: f.name }))}
						onChange={values => (selected = values)}
					/>
					<Input.TextArea
						maxLength={2000}
						style={{ resize: 'none' }}
						placeholder={i18next.t('LOGS.SEND_LOGS_COMMENT_PLACEHOLDER')}
						onChange={e => (comment = e.target.value)}
					/>
				</>
			),
			okText: i18next.t('LOGS.SEND'),
			cancelText: i18next.t('CANCEL'),
			onOk: async close => {
				try {
					const { eventId, queued } = await commandBackend(
						WS_CMD.SEND_LOGS,
						{ files: selected, comment },
						false,
						330000
					);
					Modal.success({
						title: i18next.t('LOGS.SEND_LOGS_SUCCESS'),
						content: (
							<>
								{queued ? <p>{i18next.t('LOGS.SEND_LOGS_QUEUED')}</p> : null}
								<p>{i18next.t('LOGS.SEND_LOGS_EVENT_ID')}</p>
								<Typography.Text code copyable>
									{`id:${eventId}`}
								</Typography.Text>
							</>
						),
					});
				} catch (_) { }
				close();
			},
		});
	};

	render() {
		return (
			<>
				<Title title={i18next.t('HEADERS.LOGS.TITLE')} description={i18next.t('HEADERS.LOGS.DESCRIPTION')} />
				<Layout.Content>
					<Select
						defaultValue="info"
						onChange={this.setLevel}
						style={{ marginBottom: '1em' }}
						options={[
							{ value: 'error', label: i18next.t('LOGS.LEVELS.ERROR') },
							{ value: 'warn', label: i18next.t('LOGS.LEVELS.WARNING') },
							{ value: 'info', label: i18next.t('LOGS.LEVELS.INFO') },
							{ value: 'debug', label: i18next.t('LOGS.LEVELS.DEBUG') },
						]}
					/>
					<Button type="primary" style={{ marginRight: '1em' }} onClick={this.openLogFile}>
						{i18next.t('LOGS.SELECT_LOG')}
					</Button>
					<Button
						style={{ float: 'right' }}
						icon={<FontAwesomeIcon icon={faPaperPlane} />}
						onClick={this.sendLogs}
					>
						{i18next.t('LOGS.SEND_LOGS')}
					</Button>
					<Timeline reverse={true}>
						{this.state.log.map((line, i) => {
							let color = '#a6e22d'; // green
							if (line.level === 'warn') color = '#e6db74'; // yellow
							if (line.level === 'error') color = '#f9265d'; // red
							if (line.level === 'debug') color = '#999999'; // grey
							return (
								<Timeline.Item key={i} style={{ color: color }}>
									<strong>{dayjs(line.timestamp).format('L LTS')}</strong> -{' '}
									<strong>{line.service}</strong>
									<ArrowRightOutlined style={{ margin: '0 0.5em' }} />
									<code style={{ whiteSpace: 'pre-wrap' }}>
										{typeof line.message === 'string'
											? line.message
											: typeof line.message === 'object'
												? JSON.stringify(line.message)
												: String(line.message)}
									</code>
									{line.obj !== undefined ? (
										<Collapse>
											<Collapse.Panel header={i18n.t('LOGS.SHOW_DETAILS')} key="1">
												<pre>{JSON.stringify(line.obj, null, 2)}</pre>
											</Collapse.Panel>
										</Collapse>
									) : (
										''
									)}
								</Timeline.Item>
							);
						})}
					</Timeline>
				</Layout.Content>
			</>
		);
	}
}

export default Log;
