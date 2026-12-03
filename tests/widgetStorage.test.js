import test from "node:test";
import assert from "node:assert/strict";
import {
  GLOBAL_SCOPE, baseScope, widgetId, loadWidgets, saveWidget, toggleWidget, deleteWidget, migrateWidgets,
} from "../src/components/widgetStorage.js";

const page = "https://example.com/article";
const otherPage = "https://another.test/home";
const widget = (storageKey = GLOBAL_SCOPE, name = "Timer") => ({ name, storageKey, script: "void 0;" });

function mockApi(stored = {}, registered = []) {
  let data = structuredClone(stored);
  let registrations = structuredClone(registered);
  const executed = [];
  const api = {
    tabs: { query: async () => [{ id: 7, url: page }] },
    storage: { local: {
      get: async (defaults) => defaults === null ? structuredClone(data) : structuredClone(Object.fromEntries(Object.entries(defaults)
        .map(([key, fallback]) => [key, data[key] ?? fallback]))),
      set: async (updates) => { data = { ...data, ...structuredClone(updates) }; },
    } },
    userScripts: {
      getScripts: async () => structuredClone(registrations),
      register: async (scripts) => {
        for (const script of scripts) {
          assert.ok(!registrations.some((entry) => entry.id === script.id), "registration IDs must be unique");
          registrations.push(structuredClone(script));
        }
      },
      update: async (scripts) => {
        for (const script of scripts) {
          const index = registrations.findIndex((entry) => entry.id === script.id);
          assert.notEqual(index, -1);
          registrations[index] = structuredClone(script);
        }
      },
      unregister: async ({ ids }) => { registrations = registrations.filter((entry) => !ids.includes(entry.id)); },
      execute: async (execution) => { executed.push(execution); },
    },
  };
  return { api, executed, data: () => data, registrations: () => registrations };
}

test("global widgets register for all websites and appear on unrelated pages", async () => {
  const mock = mockApi();
  await saveWidget(mock.api, widget());
  assert.deepEqual(mock.registrations()[0].matches, [GLOBAL_SCOPE]);
  assert.equal(mock.executed[0].target.tabId, 7);
  const rows = await loadWidgets(mock.api, otherPage);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].enabled, true);
  assert.equal(rows[0].script, widget().script);
});

test("every saved scope migrates from any page, preserving source, disabled state and unrelated settings", async () => {
  const mock = mockApi({
    [page]: { Timer: "page timer", Disabled: "off" },
    [baseScope(otherPage)]: { Other: "other site" },
    tab_dev_widget_enabled_v1: { [widgetId(widget(page, "Disabled"))]: false },
    api_key: "test-placeholder",
    preferences: { theme: "dark" },
  }, [{ id: "Timer", matches: [page], js: [{ code: "page timer" }] }]);
  const rows = await loadWidgets(mock.api, "https://unrelated.test/");
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.storageKey === GLOBAL_SCOPE));
  assert.equal(rows.find((row) => row.name === "Timer").enabled, true);
  assert.equal(rows.find((row) => row.name === "Disabled").enabled, false);
  assert.equal(rows.find((row) => row.name === "Other").script, "other site");
  assert.deepEqual(mock.data()[page], {});
  assert.deepEqual(mock.data()[baseScope(otherPage)], {});
  assert.deepEqual(mock.registrations().map((entry) => entry.matches), [[GLOBAL_SCOPE], [GLOBAL_SCOPE]]);
  assert.equal(mock.data().api_key, "test-placeholder");
  assert.deepEqual(mock.data().preferences, { theme: "dark" });
  assert.equal(mock.executed.length, 0, "migration does not execute scripts in open pages");
});

test("same-name widgets survive migration with unique names and independent actions", async () => {
  const scoped = widget(page);
  const mock = mockApi({
    [GLOBAL_SCOPE]: { Timer: "global", "Timer (2)": "reserved" },
    [page]: { Timer: "page" },
    [baseScope(page)]: { Timer: "website" },
  }, [{ id: widgetId(scoped), matches: [page] }]);
  let rows = await loadWidgets(mock.api);
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map((row) => row.name)).size, 4);
  assert.deepEqual(new Set(rows.map((row) => row.script)), new Set(["global", "reserved", "page", "website"]));
  const migrated = rows.find((row) => row.script === "page");
  assert.equal(migrated.enabled, true);
  await toggleWidget(mock.api, migrated, false);
  assert.ok(!mock.registrations().some((entry) => entry.id === widgetId(migrated)));
  await toggleWidget(mock.api, migrated, true);
  assert.ok(mock.registrations().every((entry) => entry.matches[0] === GLOBAL_SCOPE));
  await deleteWidget(mock.api, migrated);
  rows = await loadWidgets(mock.api);
  assert.equal(rows.length, 3);
  assert.ok(rows.some((row) => row.script === "global"));
  assert.ok(!rows.some((row) => row.script === "page"));
});

test("global widgets support edit, rename, toggle and delete", async () => {
  const mock = mockApi();
  const original = widget();
  await saveWidget(mock.api, original);
  const changed = { ...original, script: "void 1;" };
  await saveWidget(mock.api, changed, original);
  assert.equal(mock.registrations().length, 1);
  assert.equal(mock.registrations()[0].js[0].code, changed.script);
  const renamed = { ...changed, name: "Everywhere" };
  await saveWidget(mock.api, renamed, changed);
  assert.equal(mock.data()[GLOBAL_SCOPE].Timer, undefined);
  assert.equal(mock.data()[GLOBAL_SCOPE].Everywhere, changed.script);
  assert.deepEqual(mock.registrations().map((entry) => entry.id), [widgetId(renamed)]);
  await deleteWidget(mock.api, renamed);
  assert.equal((await loadWidgets(mock.api)).length, 0);
  assert.equal(mock.registrations().length, 0);
});

test("passing an old website scope cannot create a site-only widget", async () => {
  const mock = mockApi();
  await saveWidget(mock.api, widget(page));
  assert.equal(mock.data()[page], undefined);
  assert.equal(mock.data()[GLOBAL_SCOPE].Timer, widget().script);
  assert.deepEqual(mock.registrations()[0].matches, [GLOBAL_SCOPE]);
});

test("duplicate global names are rejected without changing the original", async () => {
  const mock = mockApi({ [GLOBAL_SCOPE]: { Timer: "existing" } });
  await assert.rejects(saveWidget(mock.api, widget()), /already exists/);
  assert.equal(mock.data()[GLOBAL_SCOPE].Timer, "existing");
  assert.equal(mock.registrations().length, 1);
});

test("legacy global name-only registrations migrate once", async () => {
  const mock = mockApi({ [GLOBAL_SCOPE]: { Timer: "global" } }, [{ id: "Timer", matches: [GLOBAL_SCOPE] }]);
  await migrateWidgets(mock.api);
  assert.deepEqual(mock.registrations().map((entry) => entry.id), [widgetId(widget())]);
  const before = structuredClone(mock.data());
  await migrateWidgets(mock.api);
  assert.deepEqual(mock.data(), before);
});

test("concurrent initialization shares one migration and does not duplicate widgets", async () => {
  const mock = mockApi({ [page]: { Timer: "page" } }, [{ id: "Timer", matches: [page] }]);
  const [first, second] = await Promise.all([loadWidgets(mock.api), loadWidgets(mock.api)]);
  assert.deepEqual(first, second);
  assert.equal(first.length, 1);
  assert.equal(mock.registrations().length, 1);
});

test("migration retries after registration failure without losing originals or renaming twice", async () => {
  const mock = mockApi({ [GLOBAL_SCOPE]: { Timer: "global" }, [page]: { Timer: "page" } }, [
    { id: "Timer", matches: [page] },
  ]);
  const register = mock.api.userScripts.register;
  mock.api.userScripts.register = async () => { throw new Error("Registration denied"); };
  await assert.rejects(migrateWidgets(mock.api), /Registration denied/);
  assert.equal(mock.data()[page].Timer, "page");
  mock.api.userScripts.register = register;
  await migrateWidgets(mock.api);
  const rows = await loadWidgets(mock.api);
  assert.deepEqual(rows.map((row) => row.name), ["Timer", "Timer (2)"]);
  assert.equal(rows[1].enabled, true);
});

test("migration retries after final storage commit fails, retaining enabled states", async () => {
  const mock = mockApi({ [page]: { Timer: "page" } }, [{ id: "Timer", matches: [page] }]);
  const set = mock.api.storage.local.set;
  mock.api.storage.local.set = async (updates) => {
    if (Object.hasOwn(updates, GLOBAL_SCOPE)) throw new Error("Storage denied");
    await set(updates);
  };
  await assert.rejects(migrateWidgets(mock.api), /Storage denied/);
  assert.equal(mock.data()[page].Timer, "page");
  mock.api.storage.local.set = set;
  const rows = await loadWidgets(mock.api);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].enabled, true);
  assert.equal(mock.registrations().length, 1);
});

test("unregister failure keeps migration sources intact and retries safely", async () => {
  const mock = mockApi({ [page]: { Timer: "original" } }, [{ id: "Timer", matches: [page] }]);
  const unregister = mock.api.userScripts.unregister;
  mock.api.userScripts.unregister = async () => { throw new Error("Unregister denied"); };
  await assert.rejects(migrateWidgets(mock.api), /Unregister denied/);
  assert.equal(mock.data()[page].Timer, "original");
  mock.api.userScripts.unregister = unregister;
  assert.equal((await loadWidgets(mock.api)).length, 1);
  assert.equal(mock.registrations().length, 1);
});

test("invalid and browser internal pages still list global widgets but cannot apply them", async () => {
  const mock = mockApi({ [GLOBAL_SCOPE]: { Timer: "global" } });
  for (const url of ["", "not a URL", "chrome://extensions"]) {
    assert.equal(baseScope(url), null);
    assert.equal((await loadWidgets(mock.api, url)).length, 1);
  }
  mock.api.tabs.query = async () => [{ id: 7, url: "chrome://extensions" }];
  await assert.rejects(saveWidget(mock.api, widget(GLOBAL_SCOPE, "New")), /normal HTTP/);
  assert.equal(mock.registrations().length, 1);
});


test("updates restore enabled global widgets and retain widgets explicitly turned off", async () => {
  const mock = mockApi();
  await saveWidget(mock.api, widget());
  const off = widget(GLOBAL_SCOPE, "Off");
  await saveWidget(mock.api, off);
  await toggleWidget(mock.api, off, false);
  // Chrome removes registrations when an extension updates.
  await mock.api.userScripts.unregister({ ids: mock.registrations().map((entry) => entry.id) });
  const rows = await loadWidgets(mock.api);
  assert.equal(rows.find((row) => row.name === "Timer").enabled, true);
  assert.equal(rows.find((row) => row.name === "Off").enabled, false);
});

test("legacy widgets whose registrations were cleared by an update become enabled globally", async () => {
  const mock = mockApi({ [page]: { Timer: "legacy" } });
  const rows = await loadWidgets(mock.api);
  assert.equal(rows[0].enabled, true);
  assert.deepEqual(mock.registrations()[0].matches, [GLOBAL_SCOPE]);
});
