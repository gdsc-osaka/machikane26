"use client";

import { useEffect, useRef, useState } from "react";
import type { NovaSnapshot } from "./model";
import { novaServerNow, novaStopWaveFrame, novaStopWaveSessionEligible } from "./stop-wave";

type Renderer = {
  preloadAssets(): Promise<unknown>;
  render(host: HTMLElement, options: { timeMs: number; fixture: string; seed: number; reducedMotion: boolean }): void;
  dispose(host: HTMLElement): void;
};

/** Uses the same E37 module and PNGs as participant Web, with the landscape fixture. */
export function NovaStopWaveProjection({ snapshot, sessionId, dismissSignal }: {
  snapshot: NovaSnapshot | null;
  sessionId: string | null;
  dismissSignal: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const dismissed = useRef<string | null>(null);
  const previousDismiss = useRef(dismissSignal);
  const lastDraw = useRef("");
  const eligible = novaStopWaveSessionEligible(snapshot, sessionId);

  useEffect(() => {
    if (!eligible) return;
    let cancelled = false;
    const url = new URL("/stop-wave/modules/E37-v7.js", window.location.href).href;
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url).then(async (module: Renderer) => {
      await module.preloadAssets();
      if (!cancelled) { setRenderer(module); setFailed(false); }
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [eligible]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return () => { renderer?.dispose(element); lastDraw.current = ""; };
  }, [renderer]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let request = 0;
    let lastFrame = -Infinity;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const getFrame = () => novaStopWaveFrame(snapshot, sessionId, novaServerNow(
      snapshot?.serverClock, performance.timeOrigin + performance.now(), Date.now(),
    ));
    if (previousDismiss.current !== dismissSignal) {
      dismissed.current = getFrame().key;
      previousDismiss.current = dismissSignal;
    }
    const draw = (stamp: number) => {
      const current = getFrame();
      const show = current.visible && current.key !== dismissed.current;
      setVisible(previous => previous === show ? previous : show);
      if (document.hidden || !eligible || current.phase === "ended" || current.key === dismissed.current && current.key !== null) return;
      if (show && windowRef.current) {
        // Use the shared Server timeline, so a late join resumes instead of reopening the HUD.
        const smooth = (value: number) => { const x = Math.max(0, Math.min(1, value)); return x * x * (3 - 2 * x); };
        const age = current.elapsed;
        const opened = smooth(age / 220);
        const panel = windowRef.current;
        panel.style.setProperty("--hud-aperture", `${(1 - opened) * 49.7}%`);
        panel.style.setProperty("--hud-rail-distance", `${opened * 49.7}%`);
        panel.style.setProperty("--hud-line-width", `${smooth(age / 65) * 100}%`);
        panel.style.setProperty("--hud-line-opacity", String(0.9 * (1 - smooth((age - 70) / 160))));
        panel.style.setProperty("--hud-rail-opacity", String(0.9 * (1 - smooth((age - 170) / 80))));
        panel.style.setProperty("--hud-corner-opacity", String(0.85 * smooth((age - 185) / 35) * (1 - smooth((age - 240) / 280))));
      }
      if (show && renderer && !failed && element.clientWidth > 0 && element.clientHeight > 0 && stamp - lastFrame >= 1000 / 30) {
        const drawKey = `${current.key}:${current.elapsed}:${reduced.matches}:${element.clientWidth}:${element.clientHeight}`;
        if (lastDraw.current !== drawKey) {
          try {
            renderer.render(element, { timeMs: current.elapsed, fixture: "ar-aim-launch", seed: 37, reducedMotion: reduced.matches });
            lastDraw.current = drawKey;
          } catch { setFailed(true); }
        }
        lastFrame = stamp;
      }
      request = requestAnimationFrame(draw);
    };
    const resume = () => { cancelAnimationFrame(request); request = requestAnimationFrame(draw); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      dismissed.current = getFrame().key;
      setVisible(false);
      cancelAnimationFrame(request);
    };
    resume();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("resize", resume);
    window.addEventListener("keydown", escape);
    reduced.addEventListener("change", resume);
    return () => {
      cancelAnimationFrame(request);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("resize", resume);
      window.removeEventListener("keydown", escape);
      reduced.removeEventListener("change", resume);
    };
  }, [snapshot, sessionId, dismissSignal, renderer, eligible, failed]);

  // Hide immediately on a session switch, even before the next animation frame.
  const matches = !!sessionId && snapshot?.sessionId === sessionId;
  return (
    <section hidden={!visible || !matches || !eligible} aria-label="停止波送信演出"
      data-testid="nova-stop-wave-projection"
      className="pointer-events-none absolute inset-0 z-20">
      <div ref={windowRef} data-testid="nova-stop-wave-window"
        className="absolute left-1/2 top-[10.5%] w-[69%] -translate-x-1/2 overflow-hidden rounded-[3px] border border-[#8aeaff] bg-[#071523] shadow-[0_0_18px_#00bfff33]"
        style={{ clipPath: "inset(var(--hud-aperture, 49.7%) 0)" }}>
        <header className="flex h-7 items-center justify-between border-b border-[#5dbfd966] bg-[#102c3a] px-4 font-mono text-[14px] tracking-[0.08em] text-[#b3eef9]">
          <span>◈ ORBITAL ARRAY / LIVE LINK</span><span className="text-[#64ebd9]">UPLINK SECURE</span>
        </header>
        <div className="relative aspect-video w-full overflow-hidden">
          <div ref={host} data-testid="nova-stop-wave-scene" className="absolute inset-0" aria-hidden="true" />
          {(failed || !renderer) && <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-[#01030a] text-white">
            <p>{failed ? "停止波映像を読み込めませんでした。再読み込み、またはEscでNOVAへ戻れます。" : "停止波映像を準備しています。"}</p>
            {failed && <button type="button" className="pointer-events-auto min-h-11 rounded border border-cyan-200 px-6 py-3"
              onClick={() => window.location.reload()}>上映画面を再読み込み</button>}
          </div>}
        </div>
        <footer className="flex h-[25px] items-center border-t border-[#5dbfd933] px-4 font-mono text-[12px] text-[#91b9cb]">STOP-WAVE TRANSMISSION</footer>
        <div aria-hidden="true" className="absolute left-1/2 top-1/2 h-px -translate-x-1/2 bg-[#d6ffff] shadow-[0_0_12px_#38cfff]"
          style={{ width: "var(--hud-line-width, 0%)", opacity: "var(--hud-line-opacity, 0)" }} />
        <div aria-hidden="true" className="absolute inset-x-0 h-px bg-[#b9f9ff] shadow-[0_0_12px_#38cfff]"
          style={{ top: "calc(50% - var(--hud-rail-distance, 0%))", opacity: "var(--hud-rail-opacity, 0)" }} />
        <div aria-hidden="true" className="absolute inset-x-0 h-px bg-[#b9f9ff] shadow-[0_0_12px_#38cfff]"
          style={{ top: "calc(50% + var(--hud-rail-distance, 0%))", opacity: "var(--hud-rail-opacity, 0)" }} />
        <div aria-hidden="true" className="absolute inset-0" style={{ opacity: "var(--hud-corner-opacity, 0)" }}>
          <span className="absolute left-0 top-0 h-5 w-5 border-l-2 border-t-2 border-[#d3ffff]" />
          <span className="absolute right-0 top-0 h-5 w-5 border-r-2 border-t-2 border-[#d3ffff]" />
          <span className="absolute bottom-0 left-0 h-5 w-5 border-b-2 border-l-2 border-[#d3ffff]" />
          <span className="absolute bottom-0 right-0 h-5 w-5 border-b-2 border-r-2 border-[#d3ffff]" />
        </div>
      </div>
    </section>
  );
}
