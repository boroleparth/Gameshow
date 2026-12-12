import { useMode, setMode } from "./mode";
import { usePhone, leave } from "./net/phone";
import { Home } from "./screens/Home";
import { HostScreen } from "./screens/HostScreen";
import { PlayerScreen } from "./screens/PlayerScreen";
import { RotateOverlay } from "./components/RotateOverlay";
import { useUpdate } from "./update";

export function App() {
  const { mode } = useMode();
  const { state, resuming, connected } = usePhone();
  const { updating } = useUpdate();
  const banner = updating && <div className="offline updating" role="status">Updating to the latest version…</div>;

  if (mode === "host") return <>{banner}<HostScreen /></>;

  let body;
  if (mode === "phone" && state) body = <PlayerScreen me={state.me} code={state.code} sound={state.sound} />;
  else if (mode === "phone" && resuming) {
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
      {mode === "phone" && state && !connected && !updating && <div className="offline" role="status">Reconnecting…</div>}
      {body}
      <RotateOverlay />
    </>
  );
}
