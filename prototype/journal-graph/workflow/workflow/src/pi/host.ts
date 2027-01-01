/** SPEC: pi-plugin.md, The tools pi provides. What the harness's texts say about pi. */

import { HARNESS_NAMES, type Host } from "../harness/host.ts";
import { APPROVED_SHELL, READ_TOOLS } from "../harness/permissions.ts";

export const PI_HOST: Host = {
	id: "pi",
	name: HARNESS_NAMES.pi,
	reload: "/reload",
	shellLines: [
		`Shell: \`${APPROVED_SHELL}\` runs one command after the human approves it. Prefer the read-only tools ${READ_TOOLS.join(", ")}.`,
	],
};
