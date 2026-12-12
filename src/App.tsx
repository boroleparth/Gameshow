import { useMode, setMode } from "./mode";
import { usePhone, leave } from "./net/phone";
import { Home } from "./screens/Home";
import { HostScreen } from "./screens/HostScreen";
import { PlayerScreen } from "./screens/PlayerScreen";
import { RotateOverlay } from "./components/RotateOverlay";

export function App() {
  const { mode } = useMode();
  const { state, resuming, connected } = usePhone();

  if (mode === "host") return <HostScreen />;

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
      {mode === "phone" && state && !connected && <div className="offline" role="status">Reconnecting…</div>}
      {body}
      <RotateOverlay />
    </>
  );
}
