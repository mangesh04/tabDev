import { useState, useEffect, useCallback, useRef } from "react";
import Widget from "./widget";
import { loadWidgets, toggleWidget, deleteWidget, widgetId } from "./widgetStorage";

function WidgetList({ changePopup, setIsEdit }) {
  const [widgets, setWidgets] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const reload = useCallback(async () => {
    setWidgets(await loadWidgets(globalThis.chrome));
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadWidgets(globalThis.chrome).then((rows) => {
      if (active) { setWidgets(rows); setError(""); }
    }).catch((err) => {
      if (active) setError(err.message || "Could not load widgets. Check that user scripts are enabled.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function runAction(action) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      await reload();
    } catch (err) {
      setError(`${err.message || "Widget action failed"}. Reload the page to clear previously applied widgets.`);
      try { await reload(); } catch { /* Keep rows and the original error. */ }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function handleEdit(widget) {
    sessionStorage.setItem("edit_widget", JSON.stringify(widget));
    setIsEdit(true);
    changePopup("BuildWidget");
  }

  return (
    <div className="flex flex-col gap-4 w-full">
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {loading ? <p className="text-sm">Loading widgets...</p> : !error && widgets.length === 0 && (
        <p className="text-sm text-zinc-500 text-center">No widgets yet</p>
      )}
      {widgets.map((widget) => (
        <Widget key={widgetId(widget)} widget={widget} disabled={busy || loading}
          onToggle={(row, checked) => runAction(() => toggleWidget(globalThis.chrome, row, checked))}
          onDelete={(row) => runAction(() => deleteWidget(globalThis.chrome, row))}
          onEdit={handleEdit} />
      ))}
      {widgets.length > 0 && <p className="text-xs text-zinc-600 dark:text-zinc-400">Turning off or deleting a widget stops future runs. Reload open pages to remove it.</p>}
    </div>
  );
}

export default WidgetList;
