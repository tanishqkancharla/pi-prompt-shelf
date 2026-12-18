import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_KEYS, isKeyId, resolveKeys, restoreHint } from "./keys.ts";

test("isKeyId accepts Pi key ids and rejects the rest", () => {
  for (const id of ["alt+1", "ctrl+alt+1", "d", "escape", "ctrl++", "shift+pageUp"]) {
    assert.ok(isKeyId(id), id);
  }
  for (const id of ["", "alt+", "Alt+1", "alt+alt+1", "meta+1", "ctrl+ab", 1, null]) {
    assert.ok(!isKeyId(id), String(id));
  }
});

test("resolveKeys keeps the defaults without config", () => {
  const { keys, warnings } = resolveKeys(undefined, undefined);
  assert.deepEqual(keys, DEFAULT_KEYS);
  assert.deepEqual(warnings, []);
});

test("resolveKeys applies valid entries, later sources winning", () => {
  const { keys, warnings } = resolveKeys(
    { restore1: ["ctrl+alt+1", "alt+1"], clear: [] },
    { restore1: ["ctrl+alt+1"] },
  );
  assert.deepEqual(keys.restore1, ["ctrl+alt+1"]);
  assert.deepEqual(keys.clear, []);
  assert.deepEqual(warnings, []);
});

test("resolveKeys falls back per action with a warning", () => {
  const { keys, warnings } = resolveKeys(
    { shelve: ["bogus"], pickerClose: [], nope: ["alt+n"], restore2: "alt+2" },
    [],
  );
  assert.deepEqual(keys.shelve, ["alt+s"]);
  assert.deepEqual(keys.pickerClose, ["escape"]);
  assert.deepEqual(keys.restore2, ["alt+2"]);
  assert.equal(warnings.length, 5);
});

test("restoreHint summarises a regular pattern", () => {
  assert.equal(restoreHint(resolveKeys().keys), "alt+1-9");
  const custom = resolveKeys({ restore1: ["f1"] }).keys;
  assert.equal(restoreHint(custom), "f1 alt+2 alt+3 alt+4 alt+5 alt+6 alt+7 alt+8 alt+9");
  const none = resolveKeys(Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`restore${n}`, []]))).keys;
  assert.equal(restoreHint(none), undefined);
});
