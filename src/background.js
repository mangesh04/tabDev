import { migrateWidgets } from "./components/widgetStorage.js";

function migrateSavedWidgets() {
  // A failed migration retains its journal and sources for retry on popup open.
  migrateWidgets(globalThis.chrome).catch((error) => {
    console.error("Widget migration could not finish:", error.message);
  });
}

globalThis.chrome.runtime.onInstalled.addListener(migrateSavedWidgets);
globalThis.chrome.runtime.onStartup.addListener(migrateSavedWidgets);
