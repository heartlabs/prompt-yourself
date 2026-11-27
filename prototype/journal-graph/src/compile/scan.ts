import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

export type JournalFile = {
  /** Path relative to the journal root, always with forward slashes. */
  path: string;
  absPath: string;
  content: string;
};

export async function scanJournal(root: string): Promise<JournalFile[]> {
  const found: JournalFile[] = [];

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const absPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(absPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        const content = await readFile(absPath, 'utf8');
        found.push({
          path: relative(root, absPath).split(sep).join('/'),
          absPath,
          content,
        });
      }
    }
  }

  await walk(root);
  found.sort((a, b) => a.path.localeCompare(b.path));
  return found;
}
