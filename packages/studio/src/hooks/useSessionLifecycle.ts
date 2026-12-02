// useSessionLifecycle — binds one SessionLifecycle (lib/sessionLifecycle.ts) to
// a host component's mount: created once, its autosave torn down on unmount.
// The host calls `bootRestore()` from its own mount effect, declared after this
// hook so the teardown effect is registered first (StrictMode re-runs both).

import { useEffect, useState } from "react";
import { createSessionLifecycle, type SessionLifecycle } from "../lib/sessionLifecycle.ts";

export function useSessionLifecycle(onStartOver: () => void): SessionLifecycle {
  const [lifecycle] = useState(() => createSessionLifecycle({ onStartOver }));
  useEffect(() => () => lifecycle.dispose(), [lifecycle]);
  return lifecycle;
}
