/**
 * SPEC: claude-plugin.md, The key. The human's keybindings run `/proceed`, and Claude Code does not say
 * whether a key or Enter ran it. The prompt box does: a typed command has left it empty, a key has not.
 */

/** The text the key found in the prompt box, or null when there is nothing to send. */
export function draftOfKey(args: string, box: string): string | null {
	const typed = args.trim() !== '' || box.trim() === '' || box.trim() === '/proceed'
	return typed ? null : box
}

/** What Claude Code 2.1.352 shows in place of a text, beside the images. */
const SHORTENED = /\[(?:(?:Pasted text|\u2726 Team setup guide) #\d+(?: \+\d+ lines?)?|\.\.\.Truncated text #\d+ \+\d+ lines\.\.\.)\]/

/** Why the text would reach the agent incomplete, or null. Claude Code expands these only when the human presses Enter. */
export function unsendable(draft: string): string | null {
	if (/\[Image #\d+\]/.test(draft)) return 'the input holds an image'
	if (SHORTENED.test(draft)) return 'the input shows a shortened text'
	if (/(^|\s)@\S/.test(draft)) return 'the input holds an @file mention'
	return null
}
