const stub: any = new Proxy(function () {}, {
	get: (_target, key) => (key === 'then' ? undefined : stub),
	apply: () => stub,
	construct: () => stub,
});

export const app = stub;
export const autoUpdater = stub;
export const BrowserWindow = stub;
export const clipboard = stub;
export const dialog = stub;
export const globalShortcut = stub;
export const ipcMain = stub;
export const Menu = stub;
export const MenuItem = stub;
export const net = stub;
export const protocol = stub;
export const screen = stub;
export const shell = stub;
export const systemPreferences = stub;

export default stub;
