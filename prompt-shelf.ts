/**
 * Prompt Shelf Extension
 *
 * Stash prompts from the editor into a per-session shelf instead of submitting them.
 * The shelf is always visible as a widget above the editor input.
 * Use the overlay to restore or delete shelved prompts.
 *
 * Default shortcuts (configurable, see README):
 *   Alt+S       — Shelve current editor text
 *   Alt+1..9    — Restore shelved prompt by number
 *   Alt+X       — Clear all shelved prompts
 *
 * Command:
 *   /shelf — Open shelf picker (restore/delete)
 */

import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import {
  matchesKey,
  visibleWidth,
  truncateToWidth,
} from "@earendil-works/pi-tui";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  RESTORE_ACTIONS,
  resolveKeys,
  restoreHint,
  type ShelfAction,
  type ShelfKeys,
} from "./keys";

function parseJson(label: string, text: string | undefined, warnings: string[]): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch (error) {
    warnings.push(`${label} is not valid JSON: ${(error as Error).message}`);
    return undefined;
  }
}

/** Keys from <agent-dir>/pi-prompt-shelf.json, overridden per action by $PI_PROMPT_SHELF_KEYS. */
function loadKeys(): { keys: ShelfKeys; warnings: string[] } {
  const configPath = join(getAgentDir(), "pi-prompt-shelf.json");
  const warnings: string[] = [];
  let configText: string | undefined;
  try {
    configText = readFileSync(configPath, "utf-8");
  } catch {
    // No config file: use the defaults.
  }
  const config = parseJson(configPath, configText, warnings);
  let fileKeys: unknown;
  if (config !== undefined) {
    if (config && typeof config === "object" && !Array.isArray(config)) {
      for (const field of Object.keys(config)) {
        if (field !== "keys") warnings.push(`${configPath}: unknown setting "${field}"`);
      }
      fileKeys = (config as { keys?: unknown }).keys;
    } else {
      warnings.push(`${configPath} must contain a JSON object`);
    }
  }
  const envKeys = parseJson("PI_PROMPT_SHELF_KEYS", process.env.PI_PROMPT_SHELF_KEYS, warnings);
  const resolved = resolveKeys(fileKeys, envKeys);
  return { keys: resolved.keys, warnings: [...warnings, ...resolved.warnings] };
}

const KEY_LABELS: Record<string, string> = { escape: "esc", up: "↑", down: "↓" };

function keyLabel(id: string | undefined): string | undefined {
  return id === undefined ? undefined : (KEY_LABELS[id] ?? id);
}

interface ShelfItem {
  id: string;
  text: string;
  timestamp: number;
}

function projectShelfDir(cwd: string): string {
  const projectName = basename(cwd) || "project";
  const safeProjectName = projectName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const cwdHash = createHash("sha256").update(cwd).digest("hex").slice(0, 12);
  return join(
    homedir(),
    ".pi",
    "prompt-shelf",
    `${safeProjectName}-${cwdHash}`,
  );
}

function shelfFile(cwd: string, sessionId: string): string {
  return join(projectShelfDir(cwd), `${sessionId}.json`);
}

function legacyShelfFile(cwd: string, sessionId: string): string {
  return join(cwd, ".pi", "prompt-shelf", `${sessionId}.json`);
}

function loadShelf(
  cwd: string,
  sessionId: string,
): { items: ShelfItem[]; nextId: number } {
  for (const file of [
    shelfFile(cwd, sessionId),
    legacyShelfFile(cwd, sessionId),
  ]) {
    try {
      const raw = readFileSync(file, "utf-8");
      const data = JSON.parse(raw) as { items?: ShelfItem[]; nextId?: number };
      return {
        items: Array.isArray(data.items) ? data.items : [],
        nextId: typeof data.nextId === "number" ? data.nextId : 1,
      };
    } catch {
      // Try the next location. This preserves shelves written by older versions.
    }
  }

  return { items: [], nextId: 1 };
}

function saveShelf(
  cwd: string,
  sessionId: string,
  items: ShelfItem[],
  nextId: number,
): void {
  const file = shelfFile(cwd, sessionId);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ items, nextId }, null, 2));
}

export default function (pi: ExtensionAPI) {
  const { keys, warnings: keyWarnings } = loadKeys();
  const pressed = (data: string, action: ShelfAction) =>
    keys[action].some((id) => matchesKey(data, id));
  const shelveKey = keyLabel(keys.shelve[0]);
  const emptyShelfMessage = shelveKey
    ? `Shelf is empty — use ${shelveKey} to shelve`
    : "Shelf is empty";

  let shelf: ShelfItem[] = [];
  let nextId = 1;
  let currentCtx: ExtensionContext | undefined;
  let currentCwd: string | undefined;
  let currentSessionId: string | undefined;

  function persist() {
    if (currentCwd && currentSessionId) {
      saveShelf(currentCwd, currentSessionId, shelf, nextId);
    }
  }

  function updateWidget() {
    const ctx = currentCtx;
    if (!ctx) return;

    if (shelf.length === 0) {
      ctx.ui.setWidget("prompt-shelf", undefined);
      return;
    }

    ctx.ui.setWidget("prompt-shelf", (_tui, theme) => {
      return {
        render(width: number) {
          const w = Math.max(width, 30);
          const lines: string[] = [];

          // Helper: build a bordered line that fits exactly w visible chars
          function borderedLine(content: string, contentWidth: number): string {
            const pad = Math.max(0, w - 4 - contentWidth); // 4 = "│ " + " │"
            return (
              theme.fg("border", "│") +
              " " +
              content +
              " ".repeat(pad) +
              " " +
              theme.fg("border", "│")
            );
          }

          // Top border with embedded title
          const title = " Prompt Shelf ";
          const topFill = w - 2 - title.length; // 2 for ╭╮
          lines.push(
            theme.fg("border", "╭─") +
              theme.fg("border", title) +
              theme.fg("border", "─".repeat(Math.max(0, topFill - 1)) + "╮"),
          );

          // Prompt items (numbered)
          for (let i = 0; i < shelf.length; i++) {
            const item = shelf[i]!;
            const time = new Date(item.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });

            const numPrefix = `${i + 1}. `;
            const firstLine = item.text.split("\n")[0] ?? "";
            const multilineTag = item.text.includes("\n") ? " [+lines]" : "";
            const timeStr = `  ${time}`;
            // 4 = "│ " + " │"
            const maxPreview =
              w - 4 - numPrefix.length - multilineTag.length - timeStr.length;
            const preview = truncateToWidth(
              firstLine,
              Math.max(0, maxPreview),
              "…",
            );

            const content =
              theme.fg("dim", numPrefix) +
              theme.fg("text", preview) +
              theme.fg("dim", multilineTag) +
              theme.fg("dim", timeStr);
            const contentWidth =
              numPrefix.length +
              visibleWidth(preview) +
              multilineTag.length +
              timeStr.length;

            lines.push(borderedLine(content, contentWidth));
          }

          // Bottom border with keyboard shortcuts (keys darker than actions)
          const hints = (
            [
              [keyLabel(keys.shelve[0]), "shelve"],
              [restoreHint(keys), "restore"],
              [keyLabel(keys.clear[0]), "clear"],
            ] as const
          ).flatMap(([key, action]) => (key ? [[` ${key} `, action]] : []));
          const sep = " · ";
          let hintsStr = "";
          let hintsWidth = 0;
          for (let i = 0; i < hints.length; i++) {
            if (i > 0) {
              hintsStr += theme.fg("border", sep);
              hintsWidth += sep.length;
            }
            hintsStr +=
              theme.fg("muted", hints[i]![0]) + theme.fg("dim", hints[i]![1]);
            hintsWidth += hints[i]![0].length + hints[i]![1].length;
          }
          hintsStr += " ";
          hintsWidth += 1;
          const bottomFill = w - 2 - hintsWidth; // 2 for ╰ and ╯
          const leftDashes = Math.max(1, bottomFill - 1); // -1 for trailing ─ before ╯
          lines.push(
            theme.fg("border", "╰" + "─".repeat(leftDashes)) +
              hintsStr +
              theme.fg("border", "─╯"),
          );

          return lines;
        },
        invalidate() {},
      };
    });
  }

  function shelveText(text: string, ctx: ExtensionContext) {
    const id = String(nextId++);
    const item: ShelfItem = { id, text, timestamp: Date.now() };
    shelf.push(item);
    persist();
    ctx.ui.setEditorText("");
    updateWidget();
    ctx.ui.notify(`Shelved (${shelf.length} total)`, "info");
  }

  function removeItem(id: string) {
    shelf = shelf.filter((item) => item.id !== id);
    persist();
    updateWidget();
  }

  function clearShelf() {
    shelf = [];
    persist();
    updateWidget();
  }

  async function openShelfPicker(ctx: ExtensionContext) {
    if (shelf.length === 0) {
      ctx.ui.notify(emptyShelfMessage, "info");
      return;
    }

    const result = await ctx.ui.custom<{
      action: "restore" | "delete";
      item: ShelfItem;
    } | null>(
      (tui, theme, _kb, done) => {
        let selected = 0;

        function render(width: number): string[] {
          const w = Math.max(width, 30);
          const lines: string[] = [];

          // Helper: build a bordered line that fits exactly w visible chars
          function borderedLine(content: string, contentWidth: number): string {
            const pad = Math.max(0, w - 4 - contentWidth); // 4 = "│ " + " │"
            return (
              theme.fg("border", "│") +
              " " +
              content +
              " ".repeat(pad) +
              " " +
              theme.fg("border", "│")
            );
          }

          // Top border with title
          const title = " Prompt Shelf ";
          const topFill = w - 2 - title.length;
          lines.push(
            theme.fg("border", "╭─") +
              theme.fg("border", title) +
              theme.fg("border", "─".repeat(Math.max(0, topFill - 1)) + "╮"),
          );

          // Prompt items
          for (let i = 0; i < shelf.length; i++) {
            const item = shelf[i]!;
            const isSelected = i === selected;
            const prefix = isSelected ? "▶ " : "  ";
            const time = new Date(item.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });

            const numPrefix = `${i + 1}. `;
            const firstLine = item.text.split("\n")[0] ?? "";
            const multilineTag = item.text.includes("\n") ? " [+lines]" : "";
            const timeStr = `  ${time}`;
            const maxPreview =
              w -
              4 -
              prefix.length -
              numPrefix.length -
              multilineTag.length -
              timeStr.length;
            const preview = truncateToWidth(
              firstLine,
              Math.max(0, maxPreview),
              "…",
            );

            const styledPrefix = isSelected
              ? theme.fg("accent", prefix)
              : theme.fg("dim", prefix);
            const styledNum = theme.fg("dim", numPrefix);
            const styledPreview = isSelected
              ? theme.fg("accent", preview)
              : theme.fg("text", preview);
            const content =
              styledPrefix +
              styledNum +
              styledPreview +
              theme.fg("dim", multilineTag) +
              theme.fg("dim", timeStr);
            const contentWidth =
              prefix.length +
              numPrefix.length +
              visibleWidth(preview) +
              multilineTag.length +
              timeStr.length;

            lines.push(borderedLine(content, contentWidth));
          }

          // Bottom border with help (keys darker than actions)
          const up = keyLabel(keys.pickerUp[0]);
          const down = keyLabel(keys.pickerDown[0]);
          const hints = [
            [up === "↑" && down === "↓" ? " ↑↓ " : ` ${up}/${down} `, "navigate"],
            [` ${keyLabel(keys.pickerRestore[0])} `, "restore"],
            [` ${keyLabel(keys.pickerDelete[0])} `, "delete"],
            [` ${keyLabel(keys.pickerClose[0])} `, "close"],
          ];
          const sep = " · ";
          let hintsStr = "";
          let hintsWidth = 0;
          for (let i = 0; i < hints.length; i++) {
            if (i > 0) {
              hintsStr += theme.fg("border", sep);
              hintsWidth += sep.length;
            }
            hintsStr +=
              theme.fg("muted", hints[i]![0]) + theme.fg("dim", hints[i]![1]);
            hintsWidth += hints[i]![0].length + hints[i]![1].length;
          }
          hintsStr += " ";
          hintsWidth += 1;
          const bottomFill = w - 2 - hintsWidth;
          const leftDashes = Math.max(1, bottomFill - 1);
          lines.push(
            theme.fg("border", "╰" + "─".repeat(leftDashes)) +
              hintsStr +
              theme.fg("border", "─╯"),
          );

          return lines;
        }

        return {
          render,
          invalidate() {},
          handleInput(data: string) {
            if (pressed(data, "pickerClose")) {
              done(null);
            } else if (pressed(data, "pickerUp") && selected > 0) {
              selected--;
              tui.requestRender();
            } else if (
              pressed(data, "pickerDown") &&
              selected < shelf.length - 1
            ) {
              selected++;
              tui.requestRender();
            } else if (pressed(data, "pickerRestore")) {
              done({ action: "restore", item: shelf[selected]! });
            } else if (pressed(data, "pickerDelete")) {
              done({ action: "delete", item: shelf[selected]! });
            }
          },
        };
      },
      { overlay: true },
    );

    if (!result) return;

    if (result.action === "restore") {
      ctx.ui.setEditorText(result.item.text);
      removeItem(result.item.id);
    } else if (result.action === "delete") {
      removeItem(result.item.id);
      if (shelf.length > 0) {
        await openShelfPicker(ctx);
      } else {
        ctx.ui.notify(emptyShelfMessage, "info");
      }
    }
  }

  // Load shelf scoped to cwd + session ID
  pi.on("session_start", async (_event, ctx) => {
    currentCtx = ctx;
    currentCwd = ctx.cwd;
    currentSessionId = ctx.sessionManager.getSessionId();
    const loaded = loadShelf(currentCwd, currentSessionId);
    shelf = loaded.items;
    nextId = loaded.nextId;
    updateWidget();
    if (keyWarnings.length > 0) {
      // One notification, since a later one replaces an earlier one.
      ctx.ui.notify(`pi-prompt-shelf key config:\n${keyWarnings.join("\n")}`, "warning");
    }
  });

  function registerShortcuts(
    action: ShelfAction,
    options: Parameters<ExtensionAPI["registerShortcut"]>[1],
  ) {
    for (const id of keys[action]) pi.registerShortcut(id, options);
  }

  // Shortcuts
  registerShortcuts("shelve", {
    description: "Shelve current editor text",
    handler: async (ctx) => {
      const text = ctx.ui.getEditorText();
      if (!text.trim()) {
        ctx.ui.notify("Nothing to shelve", "warning");
        return;
      }
      shelveText(text, ctx);
    },
  });

  registerShortcuts("clear", {
    description: "Clear all shelved prompts",
    handler: async (ctx) => {
      if (shelf.length === 0) {
        ctx.ui.notify("Shelf is empty", "info");
        return;
      }
      const count = shelf.length;
      clearShelf();
      ctx.ui.notify(
        `Cleared ${count} shelved prompt${count === 1 ? "" : "s"}`,
        "info",
      );
    },
  });

  // Restore by number
  for (const [index, action] of RESTORE_ACTIONS.entries()) {
    const n = index + 1;
    registerShortcuts(action, {
      description: `Restore shelved prompt #${n}`,
      handler: async (ctx) => {
        if (n > shelf.length) {
          ctx.ui.notify(`No prompt #${n} on shelf`, "warning");
          return;
        }
        const item = shelf[n - 1]!;
        ctx.ui.setEditorText(item.text);
        removeItem(item.id);
        ctx.ui.notify(`Restored prompt #${n}`, "info");
      },
    });
  }

  // Command alias
  pi.registerCommand("shelf", {
    description: "Browse and restore shelved prompts",
    handler: async (_args, ctx) => {
      await openShelfPicker(ctx);
    },
  });
}
