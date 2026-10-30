"use client";

import { useEffect, useState } from "react";

/** Close an open reader at the deadline, including after a backgrounded tab resumes. */
export function useAfterStoryDeadline(until: string | null): "checking" | "valid" | "expired" {
  const [checked, setChecked] = useState<{ until: string; valid: boolean } | null>(null);
  const timestamp = until === null ? NaN : Date.parse(until);
  useEffect(() => {
    if (until === null || !Number.isFinite(timestamp)) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const remaining = timestamp - Date.now();
      setChecked({ until, valid: remaining > 0 });
      if (remaining > 0) timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
    };
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    timer = setTimeout(check, 0);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [until, timestamp]);
  if (!Number.isFinite(timestamp)) return "expired";
  if (checked?.until !== until) return "checking";
  return checked.valid ? "valid" : "expired";
}
