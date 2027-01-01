/** SPEC: workflow.md, Actions; artifacts.md. The text of `PLAN.md`: heading and end mark. */

export function planHeading(id: number): string {
	return `# Plan — iteration ${id}`;
}

export function newPlan(id: number, template: string): string {
	return `${planHeading(id)}\n\n${template}`;
}

export type EndStatus = "completed" | "abandoned";

export function endMark(status: EndStatus, date: Date): string {
	const day = [
		date.getFullYear(),
		String(date.getMonth() + 1).padStart(2, "0"),
		String(date.getDate()).padStart(2, "0"),
	].join("-");
	return `> ${status} ${day}`;
}

/** The mark stands on its own line below the heading, or first when the plan lost its heading. */
export function markPlan(plan: string, mark: string): string {
	const lines = plan.split("\n");
	const heading = lines.findIndex((line) => line.startsWith("# "));
	if (heading === -1) return `${mark}\n\n${plan}`;
	lines.splice(heading + 1, 0, "", mark);
	return lines.join("\n");
}
