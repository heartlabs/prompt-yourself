/**
 * SPEC: workflow.md, Gates, Build. Which commands run for the agent beside the turn. Claude Code lists
 * them only at the end of a turn, so between two ends the mod follows their starts and ends. Subagents
 * are not in here: `$.agent.list()` knows them at any time.
 */

/** The task a tool call has left running, or null. */
export function startedTask(tool: string, result: unknown): string | null {
	const { backgroundTaskId, taskId } = fields(result)
	if (typeof backgroundTaskId === 'string') return backgroundTaskId
	return tool === 'Monitor' && typeof taskId === 'string' ? taskId : null
}

/** The task a tool call has stopped, or null. */
export function stoppedTask(tool: string, result: unknown): string | null {
	const { task_id } = fields(result)
	return tool === 'TaskStop' && typeof task_id === 'string' ? task_id : null
}

/** The task whose end a notification reports. A monitor also reports events, which have no status. */
export function endedTask(notification: string): string | null {
	if (!/<status>/.test(notification)) return null
	return /<task-id>([^<]+)<\/task-id>/.exec(notification)?.[1] ?? null
}

function fields(value: unknown): Record<string, unknown> {
	return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}
