import { useState } from "react";
import { isIOS, isStandalone, useInstallPrompt } from "../device";

const IOS_KEY = "offscript.iosHintSeen";

/** Android: an Install app button. iPhone/iPad: a one-time Add to Home Screen hint. */
export function InstallHint() {
  const { available, install } = useInstallPrompt();
  const [iosHidden, setIosHidden] = useState(() => localStorage.getItem(IOS_KEY) === "1");
  if (isStandalone()) return null;
  if (available) return <button className="btn ghost small" onClick={install}>Install app</button>;
  if (isIOS() && !iosHidden) {
    return (
      <div className="ios-hint" role="note">
        <span>Install: tap <b>Share</b>, then <b>Add to Home Screen</b>.</span>
        <button className="btn ghost small" onClick={() => { localStorage.setItem(IOS_KEY, "1"); setIosHidden(true); }}>Got it</button>
      </div>
    );
  }
  return null;
}
