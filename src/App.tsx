import { useStore } from "./store";
import { Home } from "./screens/Home";
import { HostScreen } from "./screens/HostScreen";
import { PlayerScreen } from "./screens/PlayerScreen";
import { RotateOverlay } from "./components/RotateOverlay";

export function App() {
  const { state, resuming, connected } = useStore();

  let body;
  if (state?.host) body = <HostScreen state={state} />;
  else if (state?.me) body = <PlayerScreen me={state.me} code={state.code} sound={state.sound} />;
  else if (resuming) body = <div className="screen waiting"><h1>Rejoining…</h1></div>;
  else body = <Home />;

  return (
    <>
      {state && !connected && <div className="offline" role="status">Reconnecting…</div>}
      {body}
      <RotateOverlay />
    </>
  );
}
