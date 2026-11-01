/** Owns the asynchronous lifecycle of one ordinary NOVA audio segment. */
export class LiveNovaAudio {
  private generation = 0;
  private audio: HTMLAudioElement | null = null;
  ready = false;

  stop() {
    this.generation += 1;
    this.ready = false;
    if (!this.audio) return;
    this.audio.onloadedmetadata = null;
    this.audio.onseeked = null;
    this.audio.onended = null;
    this.audio.onerror = null;
    this.audio.pause();
  }

  play(options: {
    audio: HTMLAudioElement;
    url: string;
    startSec: number;
    onStarted: () => void;
    onEnded: () => void;
    onBlocked: (reason: string) => void;
  }) {
    this.stop();
    const generation = this.generation;
    const { audio } = options;
    this.audio = audio;
    const current = () => generation === this.generation;
    const fail = (error: unknown) => {
      if (!current()) return;
      this.stop();
      options.onBlocked(error instanceof Error ? error.message : "音声を再生できません。");
    };
    let started = false;
    const start = () => {
      if (!current() || started) return;
      started = true;
      audio.onseeked = null;
      void audio.play().then(() => {
        if (!current()) return;
        this.ready = true;
        options.onStarted();
      }).catch(fail);
    };
    const seek = () => {
      if (!current()) return;
      audio.onloadedmetadata = null;
      audio.onseeked = start;
      try {
        audio.currentTime = options.startSec;
        if (!audio.seeking) start();
      } catch (error) { fail(error); }
    };
    audio.muted = false;
    audio.volume = 1;
    audio.onended = () => {
      if (!current()) return;
      this.ready = false;
      options.onEnded();
    };
    audio.onerror = () => fail(new Error(audio.error?.message || "音声素材を読み込めません。"));
    const url = new URL(options.url, document.baseURI).href;
    if (audio.src === url && audio.readyState >= 1) {
      seek();
    } else {
      audio.onloadedmetadata = seek;
      audio.src = url;
      audio.load();
    }
  }
}
