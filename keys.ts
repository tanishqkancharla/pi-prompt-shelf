import { Key, type KeyId } from "@earendil-works/pi-tui";

/** Every key the extension listens for, with today's bindings as defaults. */
export const DEFAULT_KEYS = {
  shelve: ["alt+s"],
  clear: ["alt+x"],
  restore1: ["alt+1"],
  restore2: ["alt+2"],
  restore3: ["alt+3"],
  restore4: ["alt+4"],
  restore5: ["alt+5"],
  restore6: ["alt+6"],
  restore7: ["alt+7"],
  restore8: ["alt+8"],
  restore9: ["alt+9"],
  pickerUp: ["up"],
  pickerDown: ["down"],
  pickerRestore: ["enter"],
  pickerDelete: ["d", "delete"],
  pickerClose: ["escape"],
} as const satisfies Record<string, readonly string[]>;

export type ShelfAction = keyof typeof DEFAULT_KEYS;
export type ShelfKeys = Record<ShelfAction, KeyId[]>;

export const RESTORE_ACTIONS = [
  "restore1", "restore2", "restore3", "restore4", "restore5",
  "restore6", "restore7", "restore8", "restore9",
] as const satisfies readonly ShelfAction[];

// Same grammar as Pi's own keybindings.json schema: modifiers, then one base key ("+" included).
const KEY_ID = /^((?:(?:ctrl|shift|alt|super)\+)*)(.+)$/;
const BASE_KEYS = new Set<unknown>(Object.values(Key).filter((value) => typeof value === "string"));

export function isKeyId(value: unknown): value is KeyId {
  const match = typeof value === "string" ? KEY_ID.exec(value) : null;
  if (!match) return false;
  const modifiers = match[1]!.split("+").filter(Boolean);
  const base = match[2]!;
  return (
    (/^[a-z0-9]$/.test(base) || BASE_KEYS.has(base)) &&
    new Set(modifiers).size === modifiers.length
  );
}

function isAction(name: string): name is ShelfAction {
  return Object.hasOwn(DEFAULT_KEYS, name);
}

/**
 * Merge key overrides onto the defaults, later sources winning per action.
 * An action whose value is not an array of valid key ids keeps its default.
 * Picker actions cannot be emptied, or the picker could trap the user.
 */
export function resolveKeys(...sources: unknown[]): { keys: ShelfKeys; warnings: string[] } {
  const keys = Object.fromEntries(
    Object.entries(DEFAULT_KEYS).map(([action, ids]) => [action, [...ids]]),
  ) as ShelfKeys;
  const warnings: string[] = [];
  for (const source of sources) {
    if (source === undefined) continue;
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      warnings.push("keys must be an object mapping actions to key lists");
      continue;
    }
    for (const [action, value] of Object.entries(source)) {
      if (!isAction(action)) {
        warnings.push(`unknown action "${action}"`);
      } else if (!Array.isArray(value) || !value.every(isKeyId)) {
        warnings.push(`invalid keys for "${action}", using ${DEFAULT_KEYS[action].join(", ")}`);
      } else if (value.length === 0 && action.startsWith("picker")) {
        warnings.push(`"${action}" needs at least one key, using ${DEFAULT_KEYS[action].join(", ")}`);
      } else {
        keys[action] = [...new Set(value)];
      }
    }
  }
  return { keys, warnings };
}

/** Short label for the restore keys, e.g. "ctrl+alt+1-9". */
export function restoreHint(keys: ShelfKeys): string | undefined {
  const firsts = RESTORE_ACTIONS.map((action) => keys[action][0]);
  if (firsts.every((id) => id === undefined)) return undefined;
  const prefix = firsts[0]?.slice(0, -1);
  return prefix !== undefined && firsts.every((id, i) => id === `${prefix}${i + 1}`)
    ? `${prefix}1-9`
    : firsts.map((id) => id ?? "-").join(" ");
}
