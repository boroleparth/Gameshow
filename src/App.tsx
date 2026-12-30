import { useMode, setMode } from "./mode";
import { usePhone, leave } from "./net/phone";
import { useHost } from "./net/host";
import { Home } from "./screens/Home";
import { HostScreen } from "./screens/HostScreen";
import { PlayerScreen } from "./screens/PlayerScreen";
import { OnlineGame } from "./games/offscript/Online";
import { GlintGame } from "./games/glint/Glint";
import { GlintLocal } from "./games/glint/Local";
import { TasteGame } from "./games/taste/Taste";
import { RotateOverlay } from "./components/RotateOverlay";
import { useUpdate } from "./update";

export function App() {
  const { mode } = useMode();
  const { state, resuming, connected, hostGone } = usePhone();
  const host = useHost();
  const { updating } = useUpdate();
  const banner = updating && <div className="offline updating" role="status">Updating to the latest version…</div>;

  // TV mode: this screen is the shared TV, and players use their phones.
  if (mode === "host" && host.game === "offscript" && host.view?.mode !== "online") return <>{banner}<HostScreen /></>;

  if (mode === "local") return <>{banner}<GlintLocal /><RotateOverlay /></>;

  // A player whose link is down: is it their connection, or the host's device?
  const link = connected || updating ? null : hostGone ? "Waiting for the host's device…" : "Reconnecting…";

  let body;
  if (mode === "host") {
    // Online: the host plays on this device too, with the controls on screen.
    const status = host.status === "ready" ? null : host.status === "starting" ? "Connecting…" : host.error ?? "Reconnecting…";
    body = state?.glint
      ? <GlintGame state={state} status={status} />
      : state?.taste
      ? <TasteGame state={state} status={status} />
      : state?.table
      ? <OnlineGame state={state} host={host.view} status={status} />
      : <div className="screen waiting"><h1>Opening the room…</h1>{host.error && <p className="error">{host.error}</p>}</div>;
  } else if (mode === "phone" && state) {
    body = state.glint
      ? <GlintGame state={state} status={link} />
      : state.taste
      ? <TasteGame state={state} status={link} />
      : state.table
      ? <OnlineGame state={state} host={state.host} status={link} />
      : <PlayerScreen me={state.me} code={state.code} sound={state.sound} />;
  } else if (mode === "phone" && resuming) {
    body = (
      <div className="screen waiting">
        <h1>Rejoining…</h1>
        <p className="muted">Looking for the host. Keep this open.</p>
        <button className="btn ghost" onClick={() => { leave(); setMode("home"); }}>Leave the room</button>
      </div>
    );
  } else body = <Home />;

  return (
    <>
      {banner}
      {mode === "phone" && state && !state.table && !state.glint && !state.taste && link && <div className="offline" role="status">{link}</div>}
      {body}
      <RotateOverlay />
    </>
  );
}
