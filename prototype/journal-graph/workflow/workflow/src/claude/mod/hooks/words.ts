/**
 * What the human can type behind `/workflow`. A copy of `WORKFLOW` in `src/harness/triggers.ts`, because a mod
 * may import nothing outside its own folder. `test/unit/claude-host.test.ts` compares the two.
 */
export const WORDS: readonly { word: string; description: string }[] = [
	{ word: 'improve', description: 'Make the workflow scope current' },
	{ word: 'project', description: 'Make the project scope current' },
	{ word: 'repair', description: 'Enter repair mode' },
	{ word: 'disable', description: 'Turn the workflow off in this process' },
	{ word: 'enable', description: 'Turn the workflow back on' },
]
