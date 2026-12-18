# pi-prompt-shelf

A [Pi](https://github.com/earendil-works/pi-mono) extension that lets you stash prompts from the editor into a persistent, per-session shelf instead of submitting them. Each session in each project gets its own shelf, and shelved prompts survive restarts. The shelf is always visible as a widget above the editor input.

https://github.com/user-attachments/assets/cb8b28b4-bd8b-41d4-9e0f-a3dc3bac4981

## Installation

```bash
# From GitHub
pi install https://github.com/tanishqkancharla/pi-prompt-shelf

# Try without installing
pi -e https://github.com/tanishqkancharla/pi-prompt-shelf
```

## Features

- **Session-scoped persistence** — each Pi session gets its own shelf under `~/.pi/prompt-shelf/<project>-<hash>/<sessionId>.json`; starting a new Pi session starts with an empty shelf, and resuming a session restores its shelf
- **Widget display** — a bordered widget above the editor shows all shelved prompts with timestamps
- **Quick restore** — restore any prompt by number with `Alt+1..9`
- **Configurable keys** — every shortcut and picker key can be rebound
- **Interactive picker** — browse, restore, or delete shelved prompts with the `/shelf` command

## Shortcuts

| Key       | Action                           |
|-----------|----------------------------------|
| `Alt+S`   | Shelve current editor text       |
| `Alt+1-9` | Restore shelved prompt by number |
| `Alt+X`   | Clear all shelved prompts        |

In the `/shelf` picker: `↑`/`↓` navigate, `Enter` restores, `d` or `Delete`
deletes, `Esc` closes.

## Configuring keys

All keys above are defaults. To change them, create
`~/.pi/agent/pi-prompt-shelf.json` (or `$PI_CODING_AGENT_DIR/pi-prompt-shelf.json`)
mapping actions to lists of [Pi key ids](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/keybindings.md),
the same format as Pi's own `keybindings.json`. Each key in a list triggers
the action. For example, to restore with `Ctrl+Alt+1-9` while keeping
`Alt+1-9` as a fallback (useful where a terminal or window manager takes
`Alt+digit` for itself):

```json
{
  "keys": {
    "restore1": ["ctrl+alt+1", "alt+1"],
    "restore2": ["ctrl+alt+2", "alt+2"],
    "restore3": ["ctrl+alt+3", "alt+3"],
    "restore4": ["ctrl+alt+4", "alt+4"],
    "restore5": ["ctrl+alt+5", "alt+5"],
    "restore6": ["ctrl+alt+6", "alt+6"],
    "restore7": ["ctrl+alt+7", "alt+7"],
    "restore8": ["ctrl+alt+8", "alt+8"],
    "restore9": ["ctrl+alt+9", "alt+9"]
  }
}
```

| Action                    | Default           |
|---------------------------|-------------------|
| `shelve`                  | `["alt+s"]`       |
| `clear`                   | `["alt+x"]`       |
| `restore1` … `restore9`   | `["alt+1"]` …     |
| `pickerUp`                | `["up"]`          |
| `pickerDown`              | `["down"]`        |
| `pickerRestore`           | `["enter"]`       |
| `pickerDelete`            | `["d", "delete"]` |
| `pickerClose`             | `["escape"]`      |

Actions you leave out keep their defaults. An empty list disables a global
shortcut (`shelve`, `clear`, `restoreN`); picker actions always need at least
one key. If an action's value is not a list of valid key ids, or names an
unknown action, the extension keeps the default for it and shows a warning
when the session starts. The footer hints show the first key of each action.

The `PI_PROMPT_SHELF_KEYS` environment variable takes the same object as
`"keys"`, as JSON, and overrides the file per action:

```bash
PI_PROMPT_SHELF_KEYS='{"shelve": ["ctrl+alt+s"]}' pi
```

Keys are read when the extension loads; run `/reload` or restart Pi after
changing them.

## Command

| Command  | Description                          |
|----------|--------------------------------------|
| `/shelf` | Open shelf picker (restore / delete) |

## License

MIT
