"""残り時間のお知らせ（TIME_LEFT_*）の音声を、3D Nova の場面として scenes_manifest.json に登録する。

public/nova/audio/TIME_LEFT_10.wav などを置いてから実行する（無いものは飛ばす）。
音声から口の開き（30fps の envelope）と喋り出し・喋り終わりを出し、同じ id の場面を置き換える。
場面が無いあいだ、上映画面は字幕だけ出す（live-studio-bridge.ts の buildTimeLeftPlan）。

    python apps/web/scripts/nova_time_left_scenes.py

台詞は cue-manifest.ts の scriptExcerpt、表情は live-studio-bridge.ts の TIME_LEFT_LOOK と揃える。
モニター（monitor_stage / comm_sub）は上映時に直前の台詞のものへ差し替わる。
scenes_manifest.json は Python の json（indent=2・ensure_ascii=False）で書かれているので、
ほかの場面の書式は変わらない。
"""

import json
import struct
import sys
import wave
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent
MANIFEST = WEB / "public" / "nova" / "scenes_manifest.json"
AUDIO_DIR = WEB / "public" / "nova" / "audio"

FPS = 30
# 喋り終わりから場面の終わりまでの余白（既存の場面と同じ）
TAIL_SEC = 0.45

LINES = {
    "TIME_LEFT_10": ("残り10分", "観測システムの自動遮断まで、残り10分です。", "serious_calm", "calm_hands"),
    "TIME_LEFT_05": ("残り5分", "自動遮断まで、残り5分です。急いでください。", "serious_calm", "urgent_address"),
    "TIME_LEFT_03": ("残り3分", "残り3分です。信号源の特定を急ぎましょう。", "determined", "urgent_address"),
    "TIME_LEFT_01": ("残り1分", "観測システムの自動遮断まで、あと1分です！", "determined", "urgent_address"),
}


def read_mono(path: Path) -> tuple[list[float], int]:
    with wave.open(str(path), "rb") as w:
        if w.getsampwidth() != 2:
            sys.exit(f"{path.name}: 16bit PCM の WAV にしてください")
        channels = w.getnchannels()
        rate = w.getframerate()
        raw = w.readframes(w.getnframes())
    values = struct.unpack(f"<{len(raw) // 2}h", raw)
    mono = [sum(values[i:i + channels]) / channels / 32768 for i in range(0, len(values), channels)]
    return mono, rate


def frame_rms(samples: list[float], rate: int) -> list[float]:
    hop = rate / FPS
    out = []
    i = 0
    while round(i * hop) < len(samples):
        frame = samples[round(i * hop):round((i + 1) * hop)]
        out.append((sum(s * s for s in frame) / len(frame)) ** 0.5 if frame else 0.0)
        i += 1
    return out


def build_scene(cue_id: str, path: Path) -> dict:
    label, line, emotion, gesture = LINES[cue_id]
    samples, rate = read_mono(path)
    duration = round(len(samples) / rate, 3)
    rms = frame_rms(samples, rate)
    loud = sorted(rms)[int(len(rms) * 0.9)] or 1.0
    voiced = [i for i, v in enumerate(rms) if v >= loud * 0.1]
    if not voiced:
        sys.exit(f"{path.name}: 声が見つかりません")
    onset = voiced[0] / FPS
    speech_end = (voiced[-1] + 1) / FPS
    start = max(0.0, onset - 0.03)
    first = int(start * FPS)
    envelope = [round(min(1.0, v / loud), 4) for v in rms[first:voiced[-1] + 1]]
    return {
        "id": cue_id,
        "phase": "TIME_LEFT",
        "title": f"残り時間のお知らせ（{label}）",
        "comm_status": "SIGNAL INTERFERENCE // EMERGENCY LINK",
        "cue": f"18分タイマーが{label}になったら、台詞の合間に自動で再生",
        "duration": duration,
        "audio": f"audio/{path.name}",
        "events": [],
        "chunks": [
            {
                "index": 0,
                "caption": f"「{line}」",
                "emotion": emotion,
                "gesture": gesture,
                "look": "camera",
                "monitor_stage": "PRISM_SHUTDOWN_TIMER_18M",
                "comm_sub": "PROTECTION ACTIVE // AUTO-SHUTDOWN: 18:00",
                "start": round(start, 3),
                "raw_start": round(start, 3),
                "speech_onset": round(onset, 3),
                "speech_end": round(speech_end, 3),
                "end": round(min(duration, speech_end + TAIL_SEC), 3),
                "envelope": envelope,
            }
        ],
    }


def main() -> None:
    scenes = json.loads(MANIFEST.read_text(encoding="utf-8"))
    changed = False
    for cue_id in LINES:
        path = AUDIO_DIR / f"{cue_id}.wav"
        if not path.exists():
            print(f"{cue_id}: {path.name} が無いので飛ばします")
            continue
        scene = build_scene(cue_id, path)
        scenes = [s for s in scenes if s["id"] != cue_id] + [scene]
        changed = True
        chunk = scene["chunks"][0]
        print(f"{cue_id}: {scene['duration']}秒（声 {chunk['speech_onset']}〜{chunk['speech_end']}秒）")
    if changed:
        MANIFEST.write_text(json.dumps(scenes, ensure_ascii=False, indent=2), encoding="utf-8", newline="")


if __name__ == "__main__":
    main()
