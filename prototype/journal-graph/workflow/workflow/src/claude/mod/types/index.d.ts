/** The mod's own tools, which `tool.list` adds under these names. */

export type WorkflowAdvanceInput = { state: string }
export type WorkflowStateInput = Record<string, never>

declare module 'claude-code' {
	interface BuiltinToolInputs {
		workflow_advance: WorkflowAdvanceInput
		workflow_state: WorkflowStateInput
	}
}
