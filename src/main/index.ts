const SUPPRESSED_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EPIPE'])
let errorShown = false
process.on('uncaughtException', (err) => {
  const code = (err as NodeJS.ErrnoException).code ?? ''
  if (SUPPRESSED_CODES.has(code) || err.message?.includes('read ECONNRESET') || err.message?.includes('socket hang up')) {
    console.warn('[SkyLife] SimConnect/network socket error (suppressed):', err.message)
    return
  }
  console.error('[SkyLife] Uncaught exception:', err)
  if (!errorShown && app.isReady()) {
    errorShown = true
    dialog.showMessageBox({
      type: 'error', title: 'SkyLife',
      message: 'An unexpected error occurred.',
      detail: `${err.message}\n\nFinish and log your current flight, then restart SkyLife.`
    }).catch(() => { })
  }
})
process.on('unhandledRejection', (reason) => {
  console.warn('[SkyLife] Unhandled rejection:', reason)
})
import { app, BrowserWindow, dialog, ipcMain, shell, screen } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { initializeDatabase } from './database/db'
import { registerIpcHandlers } from './ipc/handlers'

if (!app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (win?.isMinimized()) win.restore()
  win?.focus()
})

function createWindow(): BrowserWindow {
  const area = screen.getPrimaryDisplay().workAreaSize
  const mainWindow = new BrowserWindow({
    width: Math.min(1440, area.width),
    height: Math.min(900, area.height),
    minWidth: Math.min(1200, area.width),
    minHeight: Math.min(720, area.height),
    show: false,
    autoHideMenuBar: true,
    frame: false,
    backgroundColor: '#0B0B0C',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
    if (is.dev) mainWindow.webContents.openDevTools({ mode: 'detach' })
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (new URL(url).protocol === 'https:') shell.openExternal(url)
    } catch { }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (url !== mainWindow.webContents.getURL()) e.preventDefault()
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return mainWindow
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.skylife.premier')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  let markReady = () => {}
  const ready = new Promise<void>(resolve => { markReady = resolve })
  ipcMain.handle('app:ready', () => ready)
  const win = createWindow()
  await new Promise<void>(resolve => {
    win.once('ready-to-show', () => setTimeout(resolve, 50))
    setTimeout(resolve, 3000)
  })

  try {
    await initializeDatabase(async message => {
      await win.webContents.executeJavaScript(
        `{ const p = document.querySelector('#boot p'); if (p) { p.textContent = ${JSON.stringify(message)}; p.parentElement.classList.add('busy') } }`
      ).catch(() => {})
      await new Promise(resolve => setTimeout(resolve, 80))
    })
    console.log('[SkyLife] Database initialized')
    registerIpcHandlers()
    markReady()
  } catch (err) {
    console.error('[SkyLife] Startup failed:', err)
    dialog.showErrorBox(
      'SkyLife could not start',
      `The SkyLife database could not be opened.\n\n${err instanceof Error ? err.message : String(err)}`
    )
    app.quit()
    return
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

