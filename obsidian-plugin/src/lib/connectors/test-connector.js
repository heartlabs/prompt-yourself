/*
 * TestConnector — first concrete file-sync connector.
 *
 * Concept: other apps drop files into a shared sync folder (e.g. an iCloud
 * Drive folder). Connectors detect files they understand and consume them.
 * For now connectors are concrete implementations only — no abstraction.
 *
 * This connector reads a `test.txt` file from the top level of the sync
 * folder and returns its content for display. It is the reference
 * implementation we use to prove out the sync-folder mechanism.
 *
 * ── Desktop-only ─────────────────────────────────────────────────────────────
 *
 * Reading arbitrary paths outside the vault requires Node's `fs` module,
 * which only exists in the desktop (Electron) runtime. The Node builtins are
 * required lazily inside methods so the module never touches `require('fs')`
 * at load time — that would break plugin startup on mobile.
 *
 * ── iCloud quirks ───────────────────────────────────────────────────────────
 *
 * • Placeholders: iCloud Drive stores not-yet-downloaded files as
 *   `<name>.icloud` placeholders. Reading a placeholder yields a header blob,
 *   not the real content. We detect the `.icloud` sibling and report it.
 * • Materialization: `open()` on a dataless file can block while macOS
 *   downloads it. Reads are raced against a timeout so a slow/stuck download
 *   surfaces as a visible "timed out" message instead of a dead box.
 *
 * Return shape of read():
 *   { status, content, detail }
 *   status: 'ok' | 'not-configured' | 'desktop-only' | 'missing-folder'
 *         | 'not-a-folder' | 'placeholder' | 'timed-out' | 'not-found' | 'error'
 */

import { Platform } from 'obsidian';

const DEFAULT_TIMEOUT_MS = 15000;

export class TestConnector {
  constructor({ timeoutMs } = {}) {
    this.timeoutMs = timeoutMs || DEFAULT_TIMEOUT_MS;
  }

  static get id() { return 'test-connector'; }
  static get name() { return 'Test Connector'; }
  static get fileName() { return 'test.txt'; }

  /**
   * Read test.txt from the sync folder.
   * @param {string} syncFolderPath - raw path from settings (may contain ~)
   * @returns {Promise<{status: string, content: string|null, detail: string|null}>}
   */
  async read(syncFolderPath) {
    try {
      if (!Platform.isDesktopApp) {
        return this._fail('desktop-only', 'File sharing is only available on the desktop app.');
      }

      const raw = (syncFolderPath || '').trim();
      if (!raw) {
        return this._fail('not-configured', 'No sync folder configured yet.');
      }

      const { fs, path } = this._nodeModules();
      const folder = this._expandHome(raw);

      const stat = await this._withTimeout(fs.promises.stat(folder), 'inspect the sync folder');
      if (stat.timedOut) {
        return this._fail('timed-out',
          `Inspecting the sync folder took longer than ${this._seconds()}s and timed out. ` +
          'The folder may still be syncing from iCloud — wait a moment, then click Refresh.');
      }
      if (stat.error) {
        return this._fail('missing-folder',
          `Sync folder does not exist or is not accessible: ${folder} (${stat.error.code || stat.error.message})`);
      }
      if (!stat.value.isDirectory()) {
        return this._fail('not-a-folder', `Sync folder is not a directory: ${folder}`);
      }

      const target = path.join(folder, this.constructor.fileName);
      const read = await this._withTimeout(
        fs.promises.readFile(target, 'utf-8'),
        `read ${this.constructor.fileName}`
      );

      if (read.timedOut) {
        console.warn(`[Prompt Yourself] Timed out after ${this.timeoutMs}ms while reading ${target} — file may be downloading from iCloud.`);
        return this._fail('timed-out',
          `Reading ${this.constructor.fileName} took longer than ${this._seconds()}s and timed out. ` +
          'The file is probably still downloading from iCloud — wait a moment, then click Refresh.');
      }

      if (read.error) {
        if (read.error.code === 'ENOENT') {
          // The real file may be an iCloud placeholder not downloaded yet.
          const ph = await this._withTimeout(
            fs.promises.access(path.join(folder, `${this.constructor.fileName}.icloud`)),
            'check for iCloud placeholder'
          );
          if (!ph.timedOut && !ph.error) {
            return this._fail('placeholder',
              `${this.constructor.fileName} exists but is not downloaded from iCloud yet. Wait for it to sync, then click Refresh.`);
          }
          return this._fail('not-found', `No ${this.constructor.fileName} in the sync folder.`);
        }
        if (read.error.code === 'EPERM' || read.error.code === 'EACCES') {
          console.error('[Prompt Yourself] Permission error reading sync folder:', read.error);
          return this._fail('error',
            `macOS blocked access to the sync folder (${read.error.code}). Open System Settings → Privacy & Security → ` +
            'Full Disk Access and make sure Obsidian is listed and enabled, then click Refresh.');
        }
        console.error('[Prompt Yourself] Failed to read test.txt:', read.error);
        return this._fail('error', `Could not read ${this.constructor.fileName}: ${read.error.message}`);
      }

      console.info(`[Prompt Yourself] Test connector read ${target} (${read.value.length} chars)`);
      return { status: 'ok', content: read.value, detail: null };
    } catch (err) {
      console.error('[Prompt Yourself] Test connector crashed:', err);
      return { status: 'error', content: null, detail: `Test connector failed: ${err.message}` };
    }
  }

  _fail(status, detail) {
    return { status, content: null, detail };
  }

  _seconds() {
    return Math.round(this.timeoutMs / 1000);
  }

  /**
   * Race a promise against a timeout so a hung fs call (e.g. iCloud
   * materialization) resolves as `{ timedOut: true }` instead of hanging
   * the settings box forever.
   */
  _withTimeout(promise, label) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        console.warn(`[Prompt Yourself] ${label}: timed out after ${this.timeoutMs}ms`);
        resolve({ timedOut: true });
      }, this.timeoutMs);
      promise.then(
        (value) => { clearTimeout(timer); resolve({ timedOut: false, value }); },
        (error) => { clearTimeout(timer); resolve({ timedOut: false, error }); }
      );
    });
  }

  /** Expand a leading ~ to the user's home directory. */
  _expandHome(p) {
    const { os, path } = this._nodeModules();
    if (p === '~') return os.homedir();
    if (p.startsWith('~/') || p.startsWith('~\\')) {
      return path.join(os.homedir(), p.slice(2));
    }
    return path.resolve(p);
  }

  /**
   * Lazily require Node builtins. Only ever called on desktop; on mobile this
   * module loads but never reaches require(), so plugin startup stays safe.
   */
  _nodeModules() {
    if (!this._modules) {
      // eslint-disable-next-line no-undef
      this._modules = { fs: require('fs'), path: require('path'), os: require('os') };
    }
    return this._modules;
  }
}
