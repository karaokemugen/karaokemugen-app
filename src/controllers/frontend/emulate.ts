import { Router } from 'express';

import { APIMessage } from '../../lib/services/frontend.js';
import { SocketIOApp } from '../../lib/utils/ws.js';

export default function emulateController(router: Router, ws: SocketIOApp) {
	router.route('/command').post(async (req, res: any) => {
		const { cmd, body } = req.body || {};
		if (typeof cmd !== 'string') {
			res.status(400).json({ err: true, data: { code: 400, message: APIMessage('INVALID_DATA') } });
			return;
		}
		const socketRes = await ws.emulate(cmd, body || {}, req.headers);
		if (!socketRes.err) {
			res.status(200).json(socketRes);
		} else {
			res.status(socketRes?.data?.code || 500).json(socketRes);
		}
	});
}
