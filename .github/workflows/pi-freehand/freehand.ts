// Freehand mode for the HoshuHoo Pi agents (gh-aw `engine: pi`).
//
// Follows Freehand (Microsoft Research, https://github.com/microsoft/FreeHand,
// arXiv 2612.02442): a short descriptive prompt, one shell, a context the model
// manages itself, and a meter after every turn. The prompt below is adapted
// from Freehand's src/freehand/prompt.md:
//
//   MIT License. Copyright (c) Microsoft Corporation.
//   Permission is hereby granted, free of charge, to any person obtaining a copy
//   of this software and associated documentation files (the "Software"), to deal
//   in the Software without restriction, including without limitation the rights
//   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
//   copies of the Software, and to permit persons to whom the Software is
//   furnished to do so, subject to the following conditions: The above copyright
//   notice and this permission notice shall be included in all copies or
//   substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
//   WITHOUT WARRANTY OF ANY KIND.
//
// Where this differs from Freehand, on purpose:
// - Besides bash the model has Pi's codemode: the workflow's MCP tools (safe
//   outputs, GitHub, Context7, Exa) are reached only from codemode scripts
//   (engine.config mcp.exposure "codemode"). Pi's file tools are removed.
//   gh-aw's own instructions (--append-system-prompt) stay.
// - The model can shorten or drop its own messages and tool results, never the
//   instructions it was given (user and system messages) and never add new
//   messages. Edits are stored as Pi `context_edit` entries, so they carry over
//   to the next run with gh-aw's durable sessions.
//
// This file lives under .github/workflows/ so the agent's App token (no
// `workflows` permission) cannot change it through a PR. Pi loads it from the
// checkout inside the agent sandbox; nothing here runs on the host.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ContextEditEntryDraft, ExtensionAPI } from "@earendil-works/pi-coding-agent";

const TRANSCRIPT = "/tmp/gh-aw/agent/freehand/transcript.json";
const FILE_TOOLS = new Set(["read", "edit", "write", "grep", "find", "ls"]);
const EDITABLE = new Set(["assistant", "toolResult"]);

const PROMPT = `You are a coding agent. You run inside a minimal framework: one loop that sends this conversation to you, executes the tools you call, and appends their results. Nothing else is decided for you. How you approach the task, how you use your context, and so on are all yours to manage. We do not restrict how you complete the task; your goal is to complete it as efficiently and accurately as possible, giving it your best effort.

Tools: bash, and codemode for everything else. The tools the workflow instructions below name (safe outputs, GitHub, Context7, Exa) are MCP tools you call from codemode scripts: find them with searchTools() and call them as tools.<name>(...).

Your editable context is stored in ${TRANSCRIPT}. The framework writes it before every turn. Each entry has an "id", a "role" and its "text"; entries with "editable": false are instructions and cannot be changed. You can shorten the "text" of an editable entry or remove the entry; if the file changes, your version is what gets sent next. Removing an assistant entry also removes its tool results. Good context management should reduce overhead and remove irrelevant information from the context so you can stay more focused and do better work. Earlier runs of this workflow may already be in your context.

After each tool result the framework appends one line with the turn number, the current context size, tokens and cost so far, and elapsed time. When the task is done, reply without calling a tool: that reply ends the task, so say what was produced and where.`;

type Block = { type: string; text?: string; [key: string]: unknown };
type Message = { role: string; content?: string | Block[]; toolCallId?: string };
type Projection = { entries: { sourceEntry: { id: string; type: string }; messages: Message[] }[] };
type Draft = ContextEditEntryDraft;
type Item = { id: string; role: string; content: Block[]; toolCallIds: string[]; toolCallId?: string };

const blocks = (content: string | Block[] | undefined): Block[] =>
	typeof content === "string" ? [{ type: "text", text: content }] : (content ?? []);
const textOf = (content: Block[]) =>
	content
		.filter((b) => b.type === "text")
		.map((b) => b.text ?? "")
		.join("\n");

// What the model sees next, as Pi builds it (compaction and earlier edits
// applied). Only message entries can be edited; summaries and custom messages
// are shown read-only.
function itemsOf(projection: Projection): Item[] {
	return projection.entries.flatMap(({ sourceEntry, messages }) =>
		messages.map((m) => {
			const content = blocks(m.content);
			return {
				id: sourceEntry.type === "message" && messages.length === 1 ? sourceEntry.id : "",
				role: m.role,
				content,
				toolCallIds: content.filter((b) => b.type === "toolCall").map((b) => String(b.id)),
				toolCallId: m.toolCallId,
			};
		}),
	);
}

const editable = (it: Item) => it.id !== "" && EDITABLE.has(it.role);

function writeTranscript(items: Item[]) {
	// The system prompt is a message in Pi's session, but it is not the model's to edit.
	const view = items.filter((it) => it.role !== "system").map((it) => ({
		id: it.id,
		role: it.role,
		editable: editable(it),
		...(it.toolCallIds.length ? { toolCalls: it.content.filter((b) => b.type === "toolCall").map((b) => b.name) } : {}),
		text: textOf(it.content),
	}));
	mkdirSync(dirname(TRANSCRIPT), { recursive: true });
	const body = `${JSON.stringify(view, null, 1)}\n`;
	writeFileSync(TRANSCRIPT, body);
	return body;
}

// Turn the model's edits of the transcript file into context_edit entries.
// Only text changes and removals of editable entries are honoured; tool calls,
// thinking and signatures are kept, so the history stays valid for the provider.
function editsFrom(items: Item[], written: string): { edits: Draft[]; note?: string } {
	let raw: string;
	try {
		raw = readFileSync(TRANSCRIPT, "utf8");
	} catch {
		return { edits: [] };
	}
	if (raw === written) return { edits: [] };
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { edits: [], note: "transcript edit ignored: not valid JSON" };
	}
	if (!Array.isArray(parsed)) return { edits: [], note: "transcript edit ignored: not a JSON array" };
	const kept = new Map<string, string>();
	for (const v of parsed) {
		if (v && typeof v === "object" && typeof v.id === "string" && typeof v.text === "string") kept.set(v.id, v.text);
	}
	const removed = new Set(items.filter((it) => editable(it) && !kept.has(it.id)).map((it) => it.id));
	// Tool calls and their results go together: a removed assistant message
	// takes its results with it, and a result whose call stays is emptied
	// instead of removed.
	const callOwner = new Map<string, string>();
	for (const it of items) for (const id of it.toolCallIds) callOwner.set(id, it.id);
	const edits: Draft[] = [];
	const drop = (id: string) => edits.push({ type: "context_edit", targetId: id, replacement: null });
	const replace = (id: string, content: Block[]) => edits.push({ type: "context_edit", targetId: id, replacement: { content } as Draft["replacement"] });
	for (const it of items) {
		if (!editable(it)) continue;
		const text = kept.get(it.id);
		if (it.role === "assistant") {
			const rest = it.content.filter((b) => b.type !== "text");
			if (text === undefined || (!text && !rest.length)) drop(it.id);
			else if (text !== textOf(it.content)) replace(it.id, [...(text ? [{ type: "text", text }] : []), ...rest]);
			continue;
		}
		const owner = it.toolCallId ? callOwner.get(it.toolCallId) : undefined;
		if ((owner && removed.has(owner)) || (!owner && text === undefined)) drop(it.id);
		else if ((text ?? "[removed]") !== textOf(it.content)) replace(it.id, [{ type: "text", text: text ?? "[removed]" }]);
	}
	return { edits };
}

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export default function freehand(pi: ExtensionAPI) {
	const started = Date.now();
	let turn = 0;
	let tokens = 0;
	let cached = 0;
	let input = 0;
	let cost = 0;
	let written = "";
	let items: Item[] = [];
	let note: string | undefined;

	// gh-aw (v1.4.8) points Pi's Gemini model at the AWF proxy root
	// (http://api-proxy:10003). Pi's google-generative-ai client expects the
	// base URL to carry the API version and adds none, while the proxy forwards
	// the path as is, so every call hit /models/... and got 404. Add /v1beta to
	// that same proxy URL.
	pi.on("session_start", async (_event, ctx) => {
		const model = ctx.model;
		if (model?.api !== "google-generative-ai" || !model.baseUrl) return;
		const base = model.baseUrl.replace(/\/+$/, "");
		if (/\/v1(beta|alpha)?\d*$/.test(base)) return;
		pi.registerProvider(model.provider, { baseUrl: `${base}/v1beta` });
	});

	pi.on("before_agent_start", async (event) => {
		event.systemPromptOptions.customPrompt = PROMPT;
		pi.setActiveTools(pi.getActiveTools().filter((name) => !FILE_TOOLS.has(name)));
	});

	pi.on("turn_start", async (_event, ctx) => {
		turn++;
		items = itemsOf(ctx.sessionManager.buildSessionProjection() as unknown as Projection);
		written = writeTranscript(items);
	});

	pi.on("message_end", async (event) => {
		const m = event.message as { role: string; usage?: { totalTokens: number; input: number; cacheRead: number; cost: { total: number } } };
		if (m.role !== "assistant" || !m.usage) return;
		tokens += m.usage.totalTokens;
		input += m.usage.input + m.usage.cacheRead;
		cached += m.usage.cacheRead;
		cost += m.usage.cost.total;
	});

	pi.on("tool_result", async (event, ctx) => {
		// Calls made inside a codemode script return to the script, not the model.
		if (event.parentToolCallId) return;
		const usage = ctx.getContextUsage();
		const size = usage?.tokens != null ? `${k(usage.tokens)}/${k(usage.contextWindow)}` : "?";
		const share = input ? ` (${Math.round((cached / input) * 100)}% cached)` : "";
		const secs = Math.round((Date.now() - started) / 1000);
		const line = `[meter] turn ${turn} · context ${size} · tokens ${k(tokens)}${share} · $${cost.toFixed(2)} · ${Math.floor(secs / 60)}m${secs % 60}s${note ? ` · ${note}` : ""}`;
		note = undefined;
		// Replacing content drops structuredContent unless it is passed back.
		return { content: [...event.content, { type: "text", text: line }], structuredContent: event.structuredContent };
	});

	pi.on("turn_end", async (event) => {
		const result = editsFrom(items, written);
		note = result.note;
		if (!result.edits.length) return;
		return { entries: [...event.entries, ...result.edits] };
	});
}
