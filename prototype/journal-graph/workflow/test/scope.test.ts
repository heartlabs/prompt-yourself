/**
 * A scope is a name plus a root; everything else is derived here.
 *
 * SPEC: ../../specs/workflow-scopes.md → Scope, The scope boundary
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
	DEFAULT_SCOPE,
	SCOPES,
	archiveDirOf,
	editableInScope,
	isScope,
	planFileOf,
	rootOf,
	scopeMarker,
	specsDirOf,
	templateFileOf,
	within,
} from "../src/scope.ts";

const root = "/repo";

describe("roots and artifacts", () => {
	test("the project scope is the working directory, the workflow scope its subdirectory", () => {
		assert.deepEqual(SCOPES, ["project", "workflow"]);
		assert.equal(DEFAULT_SCOPE, "project");
		assert.equal(rootOf(root, "project"), "/repo");
		assert.equal(rootOf(root, "workflow"), "/repo/workflow");
	});

	test("each artifact path is relative to the scope's root", () => {
		assert.equal(specsDirOf(root, "project"), "/repo/specs");
		assert.equal(planFileOf(root, "project"), "/repo/PLAN.md");
		assert.equal(archiveDirOf(root, "project"), "/repo/archive");

		assert.equal(specsDirOf(root, "workflow"), "/repo/workflow/specs");
		assert.equal(planFileOf(root, "workflow"), "/repo/workflow/PLAN.md");
		assert.equal(archiveDirOf(root, "workflow"), "/repo/workflow/archive");
	});

	test("the plan template is not scoped: it belongs to the plugin", () => {
		assert.equal(templateFileOf(root), "/repo/workflow/templates/PLAN.md");
	});

	test("only the two scopes are scopes", () => {
		assert.equal(isScope("project"), true);
		assert.equal(isScope("workflow"), true);
		for (const value of ["", "PROJECT", "other", null, undefined, 1]) {
			assert.equal(isScope(value), false, String(value));
		}
	});
});

describe("the boundary", () => {
	test("inside means the root itself or below it, never a name that merely starts the same", () => {
		assert.equal(within("/repo", "/repo"), true);
		assert.equal(within("/repo", "/repo/specs/a.md"), true);
		assert.equal(within("/repo", "/repository/a.md"), false);
		assert.equal(within("/repo/workflow", "/repo/workflowx/a.md"), false);
	});

	test("the project scope may edit the project, but never the plugin", () => {
		for (const path of ["/repo/src/a.ts", "/repo/specs/a.md", "/repo/PLAN.md"]) {
			assert.equal(editableInScope(root, "project", path), true, path);
		}
		for (const path of ["/repo/workflow", "/repo/workflow/src/x.ts", "/repo/workflow/templates/PLAN.md"]) {
			assert.equal(editableInScope(root, "project", path), false, path);
		}
	});

	test("the workflow scope may edit only the plugin", () => {
		for (const path of ["/repo/workflow/src/x.ts", "/repo/workflow/specs/a.md", "/repo/workflow/PLAN.md"]) {
			assert.equal(editableInScope(root, "workflow", path), true, path);
		}
		for (const path of ["/repo", "/repo/src/a.ts", "/repo/specs/a.md", "/elsewhere/x", "/repo/workflowx/a"]) {
			assert.equal(editableInScope(root, "workflow", path), false, path);
		}
	});
});

describe("the badge marker", () => {
	test("only the workflow scope is marked", () => {
		assert.equal(scopeMarker("project"), null);
		assert.equal(scopeMarker("workflow"), "WORKFLOW");
	});
});
