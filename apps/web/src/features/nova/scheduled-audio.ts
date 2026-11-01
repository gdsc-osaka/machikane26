type ScheduledAudioOptions = {
  now?: () => number;
  createContext?: () => AudioContext;
  fetchAudio?: (url: string) => Promise<ArrayBuffer>;
};

/** Schedule on the audio clock so background rendering cannot delay "send!". */
export class ScheduledNovaAudio {
  private context: AudioContext | null = null;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private generation = 0;
  private active: { source: AudioBufferSourceNode; startTime: number; offsetSec: number; durationSec: number;
    onInterrupted: (reason: string) => void } | null = null;
  private readonly now: () => number;
  private readonly createContext: () => AudioContext;
  private readonly fetchAudio: (url: string) => Promise<ArrayBuffer>;

  constructor(options: ScheduledAudioOptions = {}) {
    this.now = options.now ?? Date.now;
    this.createContext = options.createContext ?? (() => new AudioContext());
    this.fetchAudio = options.fetchAudio ?? (async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`カウントダウン音声を読み込めません (${response.status})`);
      return response.arrayBuffer();
    });
  }

  private getContext(): AudioContext {
    if (!this.context) {
      const context = this.createContext();
      context.onstatechange = () => {
        if (this.context !== context || context.state === "running" || !this.active) return;
        const onInterrupted = this.active.onInterrupted;
        this.stop();
        onInterrupted("音声出力が中断されました。停止波はServerの予約時刻に従います。");
      };
      this.context = context;
    }
    return this.context;
  }

  async unlock(): Promise<void> {
    const context = this.getContext();
    if (context.state !== "running") await context.resume();
  }

  preload(url: string): Promise<AudioBuffer> {
    const existing = this.buffers.get(url);
    if (existing) return existing;
    const context = this.getContext();
    const pending = this.fetchAudio(url).then((data) => context.decodeAudioData(data));
    this.buffers.set(url, pending);
    void pending.catch(() => {
      if (this.buffers.get(url) === pending) this.buffers.delete(url);
    });
    return pending;
  }

  async play(params: {
    url: string; startAtMs: number; audioStartSec: number; durationSec: number;
    onEnded: () => void;
    onInterrupted: (reason: string) => void;
  }): Promise<boolean> {
    this.stop();
    const token = this.generation;
    const context = this.getContext();
    if (context.state !== "running") throw new Error("上映画面をクリックして音声を有効にしてください。");
    const buffer = await this.preload(params.url);
    if (token !== this.generation) return false;
    if (context.state !== "running") throw new Error("音声出力が一時停止されています。上映画面で音声を有効にしてください。");
    const remainingMs = params.startAtMs - this.now();
    // Small delivery jitter can seek forward; a late countdown must not give a false cue.
    const offsetSec = Math.max(0, -remainingMs / 1000);
    if (offsetSec > 0.25 || offsetSec >= params.durationSec) {
      throw new Error("カウントダウンの開始時刻に間に合いませんでした。停止波はServerの予約時刻に従います。");
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const startTime = context.currentTime + Math.max(0, remainingMs / 1000);
    source.onended = () => {
      if (token !== this.generation) return;
      this.active = null;
      source.disconnect();
      params.onEnded();
    };
    source.start(startTime, params.audioStartSec + offsetSec, params.durationSec - offsetSec);
    this.active = { source, startTime, offsetSec, durationSec: params.durationSec, onInterrupted: params.onInterrupted };
    return true;
  }

  positionSec(): number | null {
    if (!this.active || !this.context) return null;
    return Math.min(this.active.durationSec, Math.max(0,
      this.context.currentTime - this.active.startTime + this.active.offsetSec));
  }

  stop(): void {
    this.generation += 1;
    if (!this.active) return;
    this.active.source.onended = null;
    this.active.source.stop();
    this.active.source.disconnect();
    this.active = null;
  }

  dispose(): void {
    this.stop();
    const context = this.context;
    this.context = null;
    this.buffers.clear();
    if (context && context.state !== "closed") void context.close();
  }
}
