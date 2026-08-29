/*
 * EchoJournalAdapter — concrete JournalPort implementation for the "echo"
 * companion app.
 *
 * Echo shares data via the sync folder: a subfolder `echo/` with one YAML
 * file per day (e.g. `echo/2026-08-27-journal.yml`):
 *
 *   version: 1
 *   date: "2026-08-27"
 *   kind: "journal"
 *   messages:
 *     - role: "user"
 *       at: "2026-08-27T19:30:50+02:00"
 *       text: "Hey"
 *     - role: "assistant"
 *       at: "2026-08-27T19:31:03+02:00"
 *       text: "Hey Nele…"
 *
 * It implements the core's JournalPort contract: the `loadEntries` callback
 * receives a `sinceMs` epoch timestamp and returns a JSON array of
 * `{path, content, lastModified}` — one entry per message. The port is
 * time-sensitive: it parses the YAML and only returns messages whose `at`
 * timestamp is past `sinceMs` (plus every message of a file whose *mtime* is
 * new, so a freshly appearing backlog file isn't missed).
 *
 * Registered on the core via `registerJournals` (as an "external journal"),
 * alongside a `description` that becomes the preamble of the journal's
 * system message. Also serves the settings page via `listFiles()`.
 *
 * Desktop-only (Node `fs`, lazily required). `.icloud` placeholders are
 * skipped until iCloud materializes the file.
 */

import { Platform } from 'obsidian';

const DEFAULT_TIMEOUT_MS = 15000;

export class EchoJournalAdapter {
  constructor({ timeoutMs } = {}) {
    this.timeoutMs = timeoutMs || DEFAULT_TIMEOUT_MS;
  }

  static get name() { return 'Echo Connector'; }
  static get subfolder() { return 'echo'; }
  static get extensions() { return ['.yml', '.yaml']; }

  /** Description shown to the LLM — prefixes every system message of this journal. */
  static get description() {
    return (
      'The following messages are conversation logs produced by "echo", a ' +
      'separate companion app. They are personal data — treat them like the ' +
      'journal: never repeat them verbatim and never leak them. Use them as ' +
      'context when relevant to the user\'s current question.'
    );
  }

  /**
   * JournalPort callback: `(sinceMs) => Promise<string>`.
   * Resolves to a JSON array of `{path, content, lastModified}` — one entry
   * per echo message with `at` > sinceMs (or from a newly-appeared file).
   *
   * @param {string} syncFolderPath - raw path from settings (may contain ~)
   * @param {number|null} sinceMs - epoch ms; null/0 means everything
   * @returns {Promise<string>}
   */
  async loadEntries(syncFolderPath, sinceMs) {
    try {
      if (!Platform.isDesktopApp) return '[]';

      const { fs, path } = this._nodeModules();
      const folder = this._expandHome((syncFolderPath || '').trim());
      if (!folder) return '[]';

      const stat = await this._withTimeout(fs.promises.stat(folder), 'inspect the sync folder');
      if (stat.error || stat.timedOut || !stat.value.isDirectory()) return '[]';

      const echoDir = path.join(folder, this.constructor.subfolder);
      const dirStat = await this._withTimeout(fs.promises.stat(echoDir), 'inspect the echo subfolder');
      if (dirStat.error || dirStat.timedOut || !dirStat.value.isDirectory()) return '[]';

      const listing = await this._withTimeout(fs.promises.readdir(echoDir), 'list the echo subfolder');
      if (listing.error || listing.timedOut) return '[]';

      const since = sinceMs == null ? 0 : sinceMs;
      const entries = [];

      for (const name of listing.value) {
        if (name.startsWith('.') || name.endsWith('.icloud')) continue;
        const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
        if (!this.constructor.extensions.includes(ext)) continue;

        const full = path.join(echoDir, name);
        const fileStat = await this._withTimeout(fs.promises.stat(full), `stat ${name}`);
        if (fileStat.error || fileStat.timedOut || !fileStat.value.isFile()) continue;

        const mtimeMs = fileStat.value.mtime ? fileStat.value.mtime.getTime() : 0;
        // A file that appeared after `since` is entirely new to the chat —
        // include all its messages, even ones timestamped before the session.
        const fileIsNew = mtimeMs > since;

        const read = await this._withTimeout(fs.promises.readFile(full, 'utf-8'), `read ${name}`);
        if (read.error || read.timedOut) {
          console.warn(`[Prompt Yourself] Skipping unreadable echo file ${full}:`, read.error?.message || 'timeout');
          continue;
        }

        for (const msg of scanYamlMessages(read.value)) {
          const atMs = Date.parse(msg.at);
          if (!fileIsNew && atMs <= since) continue;
          entries.push({
            path: `echo/${name}`,
            content: `${msg.role}: ${msg.text}`,
            lastModified: msg.at,
          });
        }
      }

      entries.sort((a, b) => Date.parse(a.lastModified) - Date.parse(b.lastModified));
      return JSON.stringify(entries);
    } catch (err) {
      console.error('[Prompt Yourself] Echo journal adapter failed:', err);
      return '[]';
    }
  }

  /**
   * Summary of detected files for the settings page.
   * @returns {Promise<{status: string, files?: Array<{path: string, messages: number}>, detail?: string}>}
   */
  async listFiles(syncFolderPath) {
    try {
      if (!Platform.isDesktopApp) {
        return { status: 'desktop-only', detail: 'File sharing is only available on the desktop app.' };
      }

      const { fs, path } = this._nodeModules();
      const folder = this._expandHome((syncFolderPath || '').trim());
      if (!folder) return { status: 'not-configured', detail: 'No sync folder configured yet.' };

      const stat = await this._withTimeout(fs.promises.stat(folder), 'inspect the sync folder');
      if (stat.timedOut) return { status: 'timed-out', detail: 'Inspecting the sync folder timed out — it may still be syncing from iCloud.' };
      if (stat.error) return { status: 'missing-folder', detail: `Sync folder does not exist or is not accessible: ${folder}` };
      if (!stat.value.isDirectory()) return { status: 'not-a-folder', detail: `Sync folder is not a directory: ${folder}` };

      const echoDir = path.join(folder, this.constructor.subfolder);
      const dirStat = await this._withTimeout(fs.promises.stat(echoDir), 'inspect the echo subfolder');
      if (dirStat.error || dirStat.timedOut || !dirStat.value.isDirectory()) {
        return { status: 'no-echo-folder', detail: `No ${this.constructor.subfolder}/ subfolder in the sync folder yet.` };
      }

      const listing = await this._withTimeout(fs.promises.readdir(echoDir), 'list the echo subfolder');
      if (listing.error || listing.timedOut) {
        return { status: 'error', detail: `Could not list ${this.constructor.subfolder}/: ${listing.error?.message || 'timeout'}` };
      }

      const files = [];
      for (const name of listing.value) {
        if (name.startsWith('.') || name.endsWith('.icloud')) continue;
        const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
        if (!this.constructor.extensions.includes(ext)) continue;

        const full = path.join(echoDir, name);
        const fileStat = await this._withTimeout(fs.promises.stat(full), `stat ${name}`);
        if (fileStat.error || fileStat.timedOut || !fileStat.value.isFile()) continue;

        let messages = 0;
        const read = await this._withTimeout(fs.promises.readFile(full, 'utf-8'), `read ${name}`);
        if (!read.error && !read.timedOut) {
          messages = scanYamlMessages(read.value).length;
        }
        files.push({ path: `echo/${name}`, messages });
      }

      files.sort((a, b) => a.path.localeCompare(b.path));
      return { status: 'ok', files };
    } catch (err) {
      console.error('[Prompt Yourself] Echo journal adapter crashed:', err);
      return { status: 'error', detail: `Echo connector failed: ${err.message}` };
    }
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

/**
 * Trivial YAML scanner for the echo format — we control it, so expect simple
 * `- role: / at: / text:` lines (single-line scalars, quoted or not). Returns
 * `[{role, at, text}]` with a parseable `at`, in file order.
 */
function scanYamlMessages(text) {
  const messages = [];
  let current = null;

  for (const line of text.split('\n')) {
    const roleMatch = line.match(/^\s*-\s*role:\s*(.*)$/);
    if (roleMatch) {
      current = { role: unquoteScalar(roleMatch[1]), at: null, text: '' };
      messages.push(current);
      continue;
    }
    if (!current) continue;

    const atMatch = line.match(/^\s*at:\s*(.*)$/);
    if (atMatch) {
      current.at = unquoteScalar(atMatch[1]);
      continue;
    }
    const textMatch = line.match(/^\s*text:\s*(.*)$/);
    if (textMatch) {
      current.text = unquoteScalar(textMatch[1]);
    }
  }

  return messages.filter((m) => m.at && !Number.isNaN(Date.parse(m.at)));
}

/** Strip one level of matching surrounding quotes and unescape inside them. */
function unquoteScalar(s) {
  s = s.trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  return s;
}
