import { PluginSettingTab, Setting, Platform } from 'obsidian';
import { VIEW_TYPE } from './constants.js';
import { setApiKey, setApiBase, setTestMode, clearGameData } from '../core_wasm.js';
import { KeychainService } from './keychain.js';
import { ProfileManager } from './profiles.js';
import { TestConnector } from './connectors/test-connector.js';
import { EchoJournalAdapter } from './connectors/echo-journal-adapter.js';

export const DEFAULT_SETTINGS = {
  apiKey: '',
  apiBase: 'https://api.deepseek.com',
  folderPath: '',
  testMode: false,
  profiles: [{ id: 'default', name: 'Default', folderPath: '', testMode: false, model: 'deepseek-chat' }],
  activeProfileId: 'default',
  syncFolderPath: '',
};

export class PromptYourselfSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    const keychain = new KeychainService(this.app, this.plugin.settings);
    const profileManager = new ProfileManager(this.plugin, keychain);
    const activeProfile = profileManager.activeProfile;

    new Setting(containerEl).setName('Prompt Yourself').setHeading();

    // ── Profile selector ──────────────────────────────────────────────

    const profileSetting = new Setting(containerEl)
      .setName('Active Profile')
      .setDesc('Switch between provider configurations.');

    const profileDropdown = profileSetting.addDropdown((dropdown) => {
      const profiles = profileManager.list();
      for (const p of profiles) {
        dropdown.addOption(p.id, p.name);
      }
      dropdown.setValue(activeProfile?.id || 'default');
      dropdown.onChange(async (value) => {
        // Switch to new profile (display() re-renders everything)
        const switched = profileManager.setActive(value);
        if (switched) {
          await this.plugin.saveSettings();
          // Re-init chat with new profile's credentials
          this._applyActiveProfile(profileManager, keychain);
          // Refresh UI
          this.display();
        }
      });
    });

    // Add button to create new profile
    profileSetting.addButton((button) =>
      button.setButtonText('+').onClick(async () => {
        const name = `Profile ${profileManager.list().length + 1}`;
        const profile = profileManager.create(name);
        profileManager.setActive(profile.id);
        await this.plugin.saveSettings();
        this.display();
      })
    );

    // Delete button (only if more than one profile)
    if (profileManager.list().length > 1 && activeProfile) {
      profileSetting.addButton((button) => {
        button.buttonEl.addClass('mod-warning');
        button.setButtonText('×').onClick(async () => {
          if (await profileManager.delete(activeProfile.id)) {
            await this.plugin.saveSettings();
            this.display();
          }
        });
      });
    }

    // Rename input
    if (activeProfile) {
      new Setting(containerEl)
        .setName('Profile Name')
        .addText((text) =>
          text.setPlaceholder('Profile name')
            .setValue(activeProfile.name)
            .onChange(async (value) => {
              profileManager.rename(activeProfile.id, value);
              await this.plugin.saveSettings();
              // Refresh dropdown label by re-rendering
              this.display();
            })
        );
    }

    // ── Separator: Profile-specific settings ─────────────────────────

    if (activeProfile) {
      new Setting(containerEl).setName(`Profile: ${activeProfile.name}`).setHeading();

      const useKeychain = keychain.isAvailable;

      // API Key
      new Setting(containerEl)
        .setName('API Key')
        .setDesc(useKeychain
          ? 'Stored in your system keychain.'
          : 'Your API key for this profile.')
        .addText((text) => {
          text.inputEl.type = 'password';
          text.inputEl.spellcheck = false;

          const saved = profileManager.getApiKey(activeProfile.id);
          if (saved) text.setValue(saved);

          if (!this.plugin._secretsLoaded) {
            this._applyActiveProfile(profileManager, keychain);
          }

          text.setPlaceholder('sk-...').onChange(async (value) => {
            const trimmed = value.trim();
            if (trimmed) {
              await profileManager.setApiKey(trimmed, activeProfile.id);
              // If this is the active profile, push to WASM immediately
              if (activeProfile.id === profileManager.activeProfileId) {
                setApiKey(trimmed);
              }
            }
            await this.plugin.saveSettings();
          });
        });

      if (useKeychain) {
        // Append keychain badge to the name column
        const infoEl = containerEl.querySelector('.setting-item-info:last-of-type');
        if (infoEl && !infoEl.querySelector('.keychain-badge')) {
          const badge = infoEl.createEl('span', { cls: 'keychain-badge' });
          badge.textContent = '🔐';
          badge.style.cssText = 'font-size: 0.75em; opacity: 0.6; margin-left: 8px;';
        }
      }

      // Provider URL
      new Setting(containerEl)
        .setName('Provider URL')
        .setDesc(
          'Base URL of an OpenAI-compatible API. ' +
          'Examples: https://api.deepseek.com, https://api.openai.com/v1, ' +
          'http://localhost:11434/v1 (Ollama), http://localhost:8000/v1 (vLLM)'
        )
        .addText((text) => {
          const saved = profileManager.getApiBase(activeProfile.id);
          if (saved) {
            text.setValue(saved);
          } else {
            text.setValue(activeProfile.folderPath ? '' : 'https://api.deepseek.com');
          }

          text.setPlaceholder('https://api.deepseek.com').onChange(async (value) => {
            const url = value.trim().replace(/\/+$/, '');
            const finalUrl = url || 'https://api.deepseek.com';
            await profileManager.setApiBase(finalUrl, activeProfile.id);
            if (activeProfile.id === profileManager.activeProfileId) {
              setApiBase(finalUrl);
            }
            await this.plugin.saveSettings();
          });
        });

      // Model Name
      new Setting(containerEl)
        .setName('Model Name')
        .setDesc(
          'The model identifier for this provider (e.g. deepseek-chat, gpt-4o, ' +
          'llama3.2, qwen2.5). Default: deepseek-chat'
        )
        .addText((text) => {
          text.setPlaceholder('deepseek-chat')
            .setValue(activeProfile.model || 'deepseek-chat')
            .onChange(async (value) => {
              const model = value.trim() || 'deepseek-chat';
              profileManager.update(activeProfile.id, { model });
              await this.plugin.saveSettings();

              // Re-init chat with the new model
              const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
              if (leaves.length > 0) {
                const view = leaves[0].view;
                if (view && view.loadFolder) {
                  await view.loadFolder();
                }
              }
            });
        });

      // Folder
      const folderSetting = new Setting(containerEl)
        .setName('Folder')
        .setDesc(
          'Choose which vault folder to use as context for this profile. ' +
          'All text files inside are bundled into a YAML document for the AI.'
        );

      folderSetting.addDropdown((dropdown) => {
        const allFiles = this.app.vault.getAllLoadedFiles();
        const pathSet = new Set();
        for (const f of allFiles) {
          if (f.children) {
            const p = f.path === '/' ? '' : f.path;
            pathSet.add(p);
          }
        }
        const folders = Array.from(pathSet).sort();

        dropdown.addOption('', 'Whole vault');
        for (const p of folders) {
          dropdown.addOption(p, p || '/');
        }

        dropdown.setValue(activeProfile.folderPath);

        dropdown.onChange(async (value) => {
          profileManager.update(activeProfile.id, { folderPath: value });
          await this.plugin.saveSettings();

          // Refresh chat view if open
          const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
          if (leaves.length > 0) {
            const view = leaves[0].view;
            if (view && view.loadFolder) {
              await view.loadFolder();
            }
          }
        });
      });

      // Test Mode
      const testSetting = new Setting(containerEl)
        .setName('Testing Mode')
        .setDesc(
          'When enabled, the coaching personality is suspended. ' +
          'Use this to test game features (quests, timeline, etc.).'
        );

      testSetting.addToggle((toggle) => {
        toggle.setValue(activeProfile.testMode);
        toggle.onChange(async (value) => {
          profileManager.update(activeProfile.id, { testMode: value });
          await this.plugin.saveSettings();
          // Apply immediately if chat is initialized; otherwise it's applied
          // when the chat view calls initChat() and checks profile.testMode
          try { setTestMode(value); } catch (_) { /* chat not yet initialized */ }
        });
      });
    }

    // ── Data ───────────────────────────────────────────────────────────

    new Setting(containerEl).setName('Data').setHeading();

    new Setting(containerEl)
      .setName('Reset Game Data')
      .setDesc(
        'Clear all quests and timeline entries. Settings and profiles are preserved. ' +
        'Use this if you run into schema errors after an update.'
      )
      .addButton((button) =>
        button
          .setButtonText('Reset')
          .onClick(async () => {
            const data = await this.plugin.loadData();
            data.quests = [];
            data.timeline = [];
            await this.plugin.saveData(data);

            clearGameData();

            for (const viewType of ['prompt-yourself-view', 'prompt-yourself-quest-view']) {
              const leaves = this.app.workspace.getLeavesOfType(viewType);
              for (const leaf of leaves) {
                const view = leaf.view;
                if (view && view.render) {
                  await view.render();
                }
              }
            }
          })
      );

    // ── File Sharing ────────────────────────────────────────────────────

    new Setting(containerEl).setName('File Sharing').setHeading();

    const sharingDesc = Platform.isDesktopApp
      ? 'Folder shared with your other apps (e.g. a folder in iCloud Drive). ' +
        'Connectors look for files they understand inside it. Use an absolute ' +
        'path or ~/… — only the desktop app can access paths outside the vault.'
      : 'Folder shared with your other apps (e.g. a folder in iCloud Drive). ' +
        'Only available on desktop — configure it there.';

    let folderInputEl = null;
    new Setting(containerEl)
      .setName('Sync Folder')
      .setDesc(sharingDesc)
      .addText((text) => {
        folderInputEl = text.inputEl;
        text
          .setPlaceholder('~/Library/Mobile Documents/com~apple~CloudDocs/shared')
          .setValue(this.plugin.settings.syncFolderPath || '')
          .onChange(async (value) => {
            this.plugin.settings.syncFolderPath = value.trim();
            await this.plugin.saveSettings();
            // Re-read the connector boxes only — no full re-render, so the
            // text input keeps focus while typing.
            for (const box of boxes) {
              box.refresh();
            }
          });
      });

    // Rebuild the chat's loadEntries callback when the sync folder is
    // committed (blur or Enter), so a running chat picks up the new folder.
    // Only reloads when the value actually differs from the last committed
    // one — clicking elsewhere without editing must not wipe the chat.
    let committedSyncFolder = this.plugin.settings.syncFolderPath || '';
    const reloadChatIfOpen = () => {
      const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
      for (const leaf of leaves) {
        const view = leaf.view;
        if (view && view.loadFolder) {
          view.loadFolder();
        }
      }
    };
    const commitIfChanged = () => {
      const value = (folderInputEl?.value || '').trim();
      if (value !== committedSyncFolder) {
        committedSyncFolder = value;
        reloadChatIfOpen();
      }
    };
    if (folderInputEl) {
      folderInputEl.addEventListener('blur', commitIfChanged);
      folderInputEl.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter') {
          commitIfChanged();
          evt.target?.blur();
        }
      });
    }


    // Connector output boxes (bottom of the page). UI plumbing only — the
    // connectors stay concrete implementations.
    const plugin = this.plugin;
    const testConnector = new TestConnector();
    const echoConnector = new EchoJournalAdapter();

    const boxes = [
      {
        title: `${TestConnector.name} — ${TestConnector.fileName}`,
        render: async () => {
          if (!Platform.isDesktopApp) {
            return { cls: 'file-sharing-box-message', text: 'File sharing is only available in the desktop app.' };
          }
          const r = await testConnector.read(plugin.settings.syncFolderPath);
          switch (r.status) {
            case 'ok':
              return r.content === ''
                ? { cls: 'file-sharing-box-message', text: '(empty file)' }
                : { pre: true, text: r.content };
            case 'timed-out':
            case 'placeholder':
              return { cls: 'file-sharing-box-warning', text: r.detail };
            case 'not-configured':
            case 'missing-folder':
            case 'not-a-folder':
            case 'not-found':
            case 'desktop-only':
              return { cls: 'file-sharing-box-message', text: r.detail };
            default:
              return { cls: 'file-sharing-box-error', text: r.detail || r.status };
          }
        },
      },
      {
        title: `${EchoJournalAdapter.name} — ${EchoJournalAdapter.subfolder}/*.yml`,
        render: async () => {
          if (!Platform.isDesktopApp) {
            return { cls: 'file-sharing-box-message', text: 'File sharing is only available in the desktop app.' };
          }
          const r = await echoConnector.listFiles(plugin.settings.syncFolderPath);
          switch (r.status) {
            case 'ok': {
              const lines = r.files.map((f) => `  ${f.path} (${f.messages} messages)`).join('\n');
              const head = r.files.length === 1 ? '1 file detected' : `${r.files.length} files detected`;
              return { pre: true, text: `${head}:\n${lines}` };
            }
            case 'no-echo-folder':
            case 'not-configured':
            case 'missing-folder':
            case 'not-a-folder':
            case 'desktop-only':
              return { cls: 'file-sharing-box-message', text: r.detail };
            case 'timed-out':
              return { cls: 'file-sharing-box-warning', text: r.detail };
            default:
              return { cls: 'file-sharing-box-error', text: r.detail || r.status };
          }
        },
      },
    ];

    for (const box of boxes) {
      box.refresh = renderConnectorBox(containerEl, box);
    }
  }

  /**
   * Render one connector box (header + refresh + body) and keep it live.
   *
   * `config.render` must return a normalized result for the box:
   *   { cls: 'file-sharing-box-message' | 'file-sharing-box-warning' | 'file-sharing-box-error', text }
   * or { pre: true, text } for a scrollable <pre> with file content.
   * The refresh button and the initial render both call it. A render token
   * guards against stale async results overwriting newer ones.
   */
  renderConnectorBox(parentEl, { title, render }) {
    const boxEl = parentEl.createDiv({ cls: 'file-sharing-box' });

    const headerEl = boxEl.createEl('div', { cls: 'file-sharing-box-header' });
    headerEl.createEl('span', { text: title });
    headerEl.createEl('button', { text: 'Refresh', cls: 'file-sharing-refresh' })
      .addEventListener('click', () => renderBox());

    const bodyEl = boxEl.createEl('div', { cls: 'file-sharing-box-body' });
    const showMessage = (cls, text) => {
      bodyEl.empty();
      bodyEl.createEl('div', { cls, text });
    };

    let token = 0;
    async function renderBox() {
      const myToken = ++token;
      showMessage('file-sharing-box-message', 'Reading…');
      let result;
      try {
        result = await render();
      } catch (err) {
        console.error('[Prompt Yourself] Connector render crashed:', err);
        result = { cls: 'file-sharing-box-error', text: `Connector crashed: ${err.message}` };
      }
      if (myToken !== token) return; // superseded by a newer render

      bodyEl.empty();
      if (result.pre) {
        bodyEl.createEl('pre', { text: result.text, cls: 'file-sharing-box-content' });
      } else {
        bodyEl.createEl('div', { cls: result.cls || 'file-sharing-box-message', text: result.text });
      }
    }

    renderBox();
    return renderBox;
  }

  /**
   * Push the active profile's credentials to the WASM adapter.
   */
  _applyActiveProfile(profileManager, keychain) {
    const profile = profileManager.activeProfile;
    if (!profile) return;

    const apiKey = profileManager.getApiKey(profile.id);
    if (apiKey) setApiKey(apiKey);

    const apiBase = profileManager.getApiBase(profile.id);
    if (apiBase) setApiBase(apiBase);

    if (profile.testMode) {
      try { setTestMode(true); } catch (_) {}
    }

    this.plugin._secretsLoaded = true;
  }
}
