import { useEffect, useRef } from "react";
export function useLive(callback: () => void, kind = "data") {
  const latest = useRef(callback);
  latest.current = callback;
  useEffect(() => {
    const fn = () => latest.current();
    window.addEventListener("hk-" + kind, fn);
    return () => window.removeEventListener("hk-" + kind, fn);
  }, [kind]);
}
