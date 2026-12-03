import { useRef, useState, useEffect } from "react";
import { BackBtn } from "./backBtn";
import Button from "./button";
import { generateExtension } from "./apiAdapter";
import SettingsBtn from "./settingsBtn";
import Settings from "./settings";
import { buildWidgetPrompt, extractWidgetScript } from "./widgetConversation";

export default function BuildWidget({ changePopup, apiKey, apiConfig, appHost, isGuest, isEdit, setIsEdit }) {
  // Leave consumption to the effect so StrictMode can initialize twice safely.
  const [editWidget] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("edit_widget")) || null; }
    catch { return null; }
  });
  const [widgetName, setWidgetName] = useState(editWidget?.name || "");
  const [script, setScript] = useState(editWidget?.script || "");
  const [originalName, setOriginalName] = useState(editWidget?.name || "");
  const [storageKey, setStorageKey] = useState(editWidget?.storageKey || appHost);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState([]);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const requestRef = useRef(null);
  const savingRef = useRef(false);
  const transcriptRef = useRef(null);

  useEffect(() => {
    sessionStorage.removeItem("edit_widget");
    return () => requestRef.current?.abort();
  }, []);

  useEffect(() => {
    if (transcriptRef.current) transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight;
  }, [messages, generating]);

  async function handleGenerate(event) {
    event.preventDefault();
    const request = prompt.trim();
    if (!request || requestRef.current || savingRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setError("");
    setStatus("");
    setGenerating(true);
    setMessages((previous) => [...previous, { request, state: "pending" }]);
    try {
      const contextPrompt = buildWidgetPrompt({
        script,
        history: messages.filter((message) => message.state === "complete").map((message) => message.request),
        request,
      });
      let raw;
      if (isGuest.current) {
        const res = await fetch("http://localhost:3000/generate_script", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: contextPrompt }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Generation server returned ${res.status}. Try again.`);
        const data = await res.json();
        raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      } else {
        raw = await generateExtension({
          provider: apiConfig.current.provider, model: apiConfig.current.model,
          key: apiKey.current, prompt: contextPrompt, signal: controller.signal,
        });
      }
      const nextScript = extractWidgetScript(raw);
      if (controller.signal.aborted) return;
      setScript(nextScript);
      setPrompt("");
      setMessages((previous) => previous.map((message, index) => index === previous.length - 1
        ? { ...message, state: "complete" } : message));
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err.message || "Generation failed. Your draft has been kept.");
      setMessages((previous) => previous.map((message, index) => index === previous.length - 1
        ? { ...message, state: "failed" } : message));
    } finally {
      if (!controller.signal.aborted) {
        requestRef.current = null;
        setGenerating(false);
      }
    }
  }

  async function handleSaveApply() {
    if (requestRef.current || savingRef.current) return;
    const name = widgetName.trim();
    if (!name) { setError("Name your widget first."); return; }
    if (!script.trim()) { setError("No script to apply."); return; }
    savingRef.current = true;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const h = storageKey;
      if (!h) throw new Error("No page scope selected. Reopen the popup on a web page.");
      const result = await chrome.storage.local.get({ [h]: {} });
      if ((!isEdit || name !== originalName) && result[h][name] !== undefined) {
        throw new Error("A widget with this name already exists.");
      }
      const registered = await chrome.userScripts.getScripts({ ids: [name] });
      if (registered.length && (name !== originalName || !isEdit || registered[0].matches?.[0] !== h)) {
        throw new Error("This name is already registered. Choose another widget name.");
      }
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("No active tab available.");
      // Retain stored source until browser operations succeed.
      if (isEdit && originalName) {
        const existing = await chrome.userScripts.getScripts({ ids: [originalName] });
        if (existing.length && existing[0].matches?.[0] !== h) {
          throw new Error("This widget name is registered for a different scope. Resolve the duplicate name before applying.");
        }
        if (existing.length) await chrome.userScripts.unregister({ ids: [originalName] });
      }
      await chrome.userScripts.register([{ id: name, matches: [h], js: [{ code: script }] }]);
      await chrome.userScripts.execute({ target: { tabId: tab.id }, js: [{ code: script }] });
      const fresh = await chrome.storage.local.get({ [h]: {} });
      if (isEdit && originalName !== name) delete fresh[h][originalName];
      fresh[h][name] = script;
      await chrome.storage.local.set({ [h]: fresh[h] });
      setWidgetName(name);
      setOriginalName(name);
      setIsEdit(true);
      setStatus("Saved and applied. Reload the page if an earlier widget is still visible.");
    } catch (err) {
      setError(`Apply failed: ${err.message || "Browser APIs unavailable"}. Your draft is kept; the page or registration may have changed.`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const busy = generating || saving;
  return showSettings ? (
    <Settings appHost={appHost} apiKey={apiKey} apiConfig={apiConfig} isGuest={isGuest}
      setShowSettings={setShowSettings} storageKey={storageKey} setStorageKey={setStorageKey} isEdit={isEdit} />
  ) : (
    <div className="flex w-full flex-col gap-4 text-sm font-normal">
      <div className="flex items-center justify-between">
        <BackBtn popup="WidgetManager" changePopup={changePopup} />
        {!busy && <SettingsBtn setShowSettings={setShowSettings} />}
      </div>
      <div>
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{isEdit ? "Customize widget" : "Build a widget"}</h1>
          <span className="rounded-full border border-zinc-400 px-2 py-1 text-xs dark:border-zinc-600">Experimental</span>
        </div>
        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">Describe a change, review the draft, then apply it.</p>
      </div>
      <label className="flex flex-col gap-1 font-medium">
        Widget name
        <input value={widgetName} onChange={(event) => { setWidgetName(event.target.value); setStatus(""); }} disabled={busy}
          placeholder="Name this widget" className="rounded-md border border-zinc-400 bg-transparent p-2 dark:border-zinc-600" />
      </label>
      <div ref={transcriptRef} role="log" aria-label="Widget conversation" aria-live="polite"
        className="flex max-h-56 min-h-28 flex-col gap-3 overflow-y-auto rounded-lg border border-zinc-300 bg-zinc-100 p-3 dark:border-zinc-700 dark:bg-zinc-950">
        <p className="text-zinc-600 dark:text-zinc-400">{editWidget
          ? "Your saved code is loaded. What would you like to change?"
          : "What would you like to build? You can refine the draft with follow-up requests."}</p>
        {messages.map((message, index) => (
          <div key={index} className="flex flex-col gap-2">
            <div className="ml-4 whitespace-pre-wrap wrap-anywhere rounded-lg bg-zinc-800 p-3 text-zinc-100 dark:bg-zinc-700">
              <span className="mb-1 block text-xs font-semibold text-zinc-300">You</span>{message.request}
            </div>
            <p className="mr-4 text-zinc-600 dark:text-zinc-400">{message.state === "complete"
              ? "Draft updated. Review the code or describe the next change."
              : message.state === "failed" ? "Could not update the draft. Your previous code is kept." : "Updating your draft…"}</p>
          </div>
        ))}
      </div>
      {messages.length > 0 && <button type="button" disabled={busy} className="self-start text-xs underline disabled:opacity-50"
        onClick={() => setMessages([])}>Clear chat, keep code</button>}
      <form onSubmit={handleGenerate} className="flex flex-col gap-2">
        <label htmlFor="widget-request" className="font-medium">{script ? "Describe your next change" : "Describe your widget"}</label>
        <textarea id="widget-request" value={prompt} onChange={(event) => setPrompt(event.target.value)} disabled={busy}
          placeholder={script ? "e.g. Make it smaller and add a reset button…" : "e.g. A draggable focus timer…"}
          rows={3} className="w-full resize-y rounded-md border border-zinc-400 bg-transparent p-2 dark:border-zinc-600" />
        <Button buttonText={generating ? "Updating draft…" : script ? "Send change" : "Generate draft"}
          type="submit" disabled={busy || !prompt.trim()} variant="primary" />
        <p className="text-xs text-zinc-600 dark:text-zinc-400">Uses current code and recent requests. Chat lasts until you leave this editor.</p>
      </form>
      <details className="rounded-md border border-zinc-400 p-2 dark:border-zinc-600">
        <summary className="cursor-pointer font-medium">Review / edit code{script ? ` · ${script.length.toLocaleString()} characters` : ""}</summary>
        <textarea aria-label="Widget JavaScript" value={script} disabled={busy}
          onChange={(event) => { setScript(event.target.value); setStatus(""); }} rows={9}
          placeholder="Generated code appears here. You can also paste or edit JavaScript."
          className="mt-2 w-full resize-y rounded bg-zinc-900 p-2 font-mono text-xs text-green-400" />
      </details>
      {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
      {status && <p role="status" className="text-zinc-600 dark:text-zinc-400">{status}</p>}
      <Button buttonText={saving ? "Applying…" : "Apply widget"} onClick={handleSaveApply} disabled={busy || !script.trim()} variant="primary" />
    </div>
  );
}
