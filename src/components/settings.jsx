import { useState } from "react";
import { BackBtn } from "./backBtn";
import Button from "./button";
import UseApi from "./use_api";

export default function Settings(props) {
  const [showUseApi, setShowUseApi] = useState(false);
  return showUseApi ? (
    <UseApi apiKey={props.apiKey} apiConfig={props.apiConfig} isGuest={props.isGuest} setShowUseApi={setShowUseApi} />
  ) : (
    <>
      <div className="flex w-full items-center"><BackBtn setShow={props.setShowSettings} /></div>
      <div className="text-xl font-medium text-zinc-800 dark:text-zinc-300">Settings</div>
      <p className="text-xs text-zinc-600 dark:text-zinc-400">All widgets are available on all HTTP and HTTPS websites.</p>
      <div>Set API key</div>
      <Button buttonText="use own api key" onClick={() => setShowUseApi(true)} />
    </>
  );
}
