// Chrome's wildcard scheme covers normal HTTP and HTTPS pages.
export const GLOBAL_SCOPE = "*://*/*";

export function baseScope(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return ["http:", "https:"].includes(protocol) ? `${protocol}//${hostname}/*` : null;
  } catch {
    return null;
  }
}

export function widgetId({ name, storageKey }) {
  return `widget:${encodeURIComponent(JSON.stringify([storageKey, name]))}`;
}

export function registrationFor(widget, registrations) {
  // Existing installations used the widget name as the registration ID.
  // Only claim a legacy registration when its scope also matches.
  return registrations.find((entry) => entry.id === widgetId(widget)
    && entry.matches?.length === 1 && entry.matches[0] === widget.storageKey)
    || registrations.find((entry) => entry.id === widget.name
      && entry.matches?.length === 1 && entry.matches[0] === widget.storageKey);
}

const STATE_KEY = "tab_dev_widget_enabled_v1";
const MIGRATION_KEY = "tab_dev_global_migration_v1";
const migrations = new WeakMap();

function isLegacyScope(key) {
  if (key === "<all_urls>") return true;
  try { return ["http:", "https:", "file:", "ftp:"].includes(new URL(key).protocol); }
  catch { return false; }
}

async function migrate(api) {
  const stored = await api.storage.local.get(null);
  const registrations = await api.userScripts.getScripts();
  const states = stored[STATE_KEY] || {};
  let plan = stored[MIGRATION_KEY];
  if (!plan) {
    const legacyKeys = Object.keys(stored).filter((key) => key !== GLOBAL_SCOPE && isLegacyScope(key)
      && stored[key] && !Array.isArray(stored[key]) && typeof stored[key] === "object"
      && Object.keys(stored[key]).length > 0
      && Object.values(stored[key]).every((script) => typeof script === "string"));
    const global = stored[GLOBAL_SCOPE] || {};
    const globalWidgets = Object.entries(global).map(([name, script]) => ({ name, script, storageKey: GLOBAL_SCOPE }));
    if (!legacyKeys.length && !globalWidgets.some((row) => {
      const registered = registrationFor(row, registrations);
      return !Object.hasOwn(states, widgetId(row))
        || (states[widgetId(row)] && (!registered || registered.id !== widgetId(row)));
    })) return;

    const names = new Set(Object.keys(global));
    const rows = [...globalWidgets];
    for (const storageKey of legacyKeys.sort()) {
      for (const [name, script] of Object.entries(stored[storageKey])) {
        let uniqueName = name;
        let suffix = 2;
        while (names.has(uniqueName)) uniqueName = `${name} (${suffix++})`;
        names.add(uniqueName);
        rows.push({ name, script, storageKey, uniqueName });
      }
    }
    plan = { legacyKeys, widgets: rows.map((row) => ({
      ...row, targetName: row.uniqueName || row.name,
      registration: registrationFor(row, registrations) || null,
      enabled: states[widgetId(row)] ?? true,
    })) };
    // Persist the plan first so a failed migration retries with the same names
    // and enabled states, even if some registrations have already changed.
    await api.storage.local.set({ [MIGRATION_KEY]: plan });
  }

  const current = new Map(registrations.map((entry) => [entry.id, entry]));
  const targets = new Set();
  const global = {};
  const enabled = {};
  for (const row of plan.widgets) {
    const target = { name: row.targetName, script: row.script, storageKey: GLOBAL_SCOPE };
    Object.defineProperty(global, target.name, { value: target.script, enumerable: true });
    const id = widgetId(target);
    targets.add(id);
    enabled[id] = row.enabled;
    if (row.enabled) {
      const registration = { ...row.registration, id, matches: [GLOBAL_SCOPE], js: [{ code: row.script }] };
      // Drop old URL filters so legacy registrations truly run on every website.
      delete registration.excludeMatches;
      delete registration.includeGlobs;
      delete registration.excludeGlobs;
      if (current.has(id)) await api.userScripts.update([registration]);
      else await api.userScripts.register([registration]);
    }
  }
  const oldIds = plan.widgets.map((row) => row.registration?.id)
    .filter((id) => id && !targets.has(id) && current.has(id));
  if (oldIds.length) await api.userScripts.unregister({ ids: [...new Set(oldIds)] });
  // Commit all moves together. Unrelated storage (including API keys) is untouched.
  await api.storage.local.set({
    [GLOBAL_SCOPE]: global,
    ...Object.fromEntries(plan.legacyKeys.map((key) => [key, {}])),
    [MIGRATION_KEY]: null,
    [STATE_KEY]: enabled,
  });
}

export function migrateWidgets(api) {
  if (!api) return Promise.reject(new Error("Extension APIs are unavailable."));
  if (migrations.has(api)) return migrations.get(api);
  const run = () => migrate(api);
  // Web Locks serialize background and popup migration, including StrictMode mounts.
  const pending = (globalThis.navigator?.locks
    ? globalThis.navigator.locks.request(MIGRATION_KEY, run) : run())
    .finally(() => migrations.delete(api));
  migrations.set(api, pending);
  return pending;
}

export async function loadWidgets(api) {
  await migrateWidgets(api);
  const stored = await api.storage.local.get({ [GLOBAL_SCOPE]: {} });
  const registrations = await api.userScripts.getScripts();
  return Object.entries(stored[GLOBAL_SCOPE]).map(([name, script]) => {
    const widget = { name, script, storageKey: GLOBAL_SCOPE };
    return { ...widget, enabled: Boolean(registrationFor(widget, registrations)) };
  });
}

async function activeTab(api) {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !baseScope(tab.url)) throw new Error("Open a normal HTTP(S) page to apply a widget.");
  return tab;
}

export async function saveWidget(api, widget, original = null) {
  await migrateWidgets(api);
  widget = { ...widget, storageKey: GLOBAL_SCOPE };
  const { name, script, storageKey } = widget;
  const stored = await api.storage.local.get({ [storageKey]: {} });
  const sameWidget = original && widgetId(original) === widgetId(widget);
  if (!sameWidget && Object.hasOwn(stored[storageKey], name)) {
    throw new Error("A widget with this name already exists.");
  }
  const tab = await activeTab(api);
  const registrations = await api.userScripts.getScripts();
  const previous = original && registrationFor(original, registrations);
  const id = widgetId(widget);
  const registration = { id, matches: [storageKey], js: [{ code: script }] };
  if (registrations.some((entry) => entry.id === id)) {
    if (!sameWidget || previous?.id !== id) throw new Error("This registration ID is already in use.");
    await api.userScripts.update([registration]);
  } else {
    await api.userScripts.register([registration]);
  }
  await api.userScripts.execute({ target: { tabId: tab.id }, js: [{ code: script }] });
  if (previous && previous.id !== id) await api.userScripts.unregister({ ids: [previous.id] });

  // Read again after browser operations; keep the previous source on API failure.
  const keys = [...new Set([storageKey, original?.storageKey].filter(Boolean))];
  const fresh = await api.storage.local.get(Object.fromEntries(keys.map((key) => [key, {}])));
  if (original && !sameWidget) delete fresh[original.storageKey][original.name];
  Object.defineProperty(fresh[storageKey], name, { value: script, enumerable: true, configurable: true, writable: true });
  const metadata = await api.storage.local.get({ [STATE_KEY]: {} });
  if (original) delete metadata[STATE_KEY][widgetId(original)];
  metadata[STATE_KEY][id] = true;
  await api.storage.local.set({ ...fresh, ...metadata });
}

export async function toggleWidget(api, widget, enabled) {
  await migrateWidgets(api);
  widget = { ...widget, storageKey: GLOBAL_SCOPE };
  const registrations = await api.userScripts.getScripts();
  const registered = registrationFor(widget, registrations);
  if (!enabled) {
    if (registered) await api.userScripts.unregister({ ids: [registered.id] });
    await setEnabled(api, widget, false);
    return;
  }
  if (registered) { await setEnabled(api, widget, true); return; }
  const tab = await activeTab(api);
  await api.userScripts.register([{
    id: widgetId(widget), matches: [widget.storageKey], js: [{ code: widget.script }],
  }]);
  await api.userScripts.execute({ target: { tabId: tab.id }, js: [{ code: widget.script }] });
  await setEnabled(api, widget, true);
}

export async function deleteWidget(api, widget) {
  await migrateWidgets(api);
  widget = { ...widget, storageKey: GLOBAL_SCOPE };
  const registered = registrationFor(widget, await api.userScripts.getScripts());
  if (registered) await api.userScripts.unregister({ ids: [registered.id] });
  const stored = await api.storage.local.get({ [widget.storageKey]: {} });
  delete stored[widget.storageKey][widget.name];
  const metadata = await api.storage.local.get({ [STATE_KEY]: {} });
  delete metadata[STATE_KEY][widgetId(widget)];
  await api.storage.local.set({ ...stored, ...metadata });
}

async function setEnabled(api, widget, enabled) {
  const stored = await api.storage.local.get({ [STATE_KEY]: {} });
  stored[STATE_KEY][widgetId(widget)] = enabled;
  await api.storage.local.set(stored);
}
