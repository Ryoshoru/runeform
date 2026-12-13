const { app, BrowserWindow, dialog } = require('electron');
const { start } = require('./dist/server.cjs');
app.setName('Runeform');
app
  .whenReady()
  .then(async () => {
    // Keep the storage origin stable across launches for local projects.
    const { server, url } = await start(38674).catch((err) => {
      if (err.code === 'EADDRINUSE') return start();
      throw err;
    });
    const window = new BrowserWindow({
      width: 1480,
      height: 940,
      minWidth: 1020,
      minHeight: 670,
      backgroundColor: '#11161c',
      autoHideMenuBar: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (e) => e.preventDefault());
    window.webContents.session.setPermissionRequestHandler((_w, _p, done) => done(false));
    window.on('closed', () => {
      server.close();
      app.quit();
    });
    await window.loadURL(url);
  })
  .catch((e) => {
    dialog.showErrorBox('Runeform', e.message);
    app.quit();
  });
