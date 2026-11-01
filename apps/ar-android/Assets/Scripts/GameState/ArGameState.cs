using System;
using UnityEngine;

namespace GameState
{
    public enum GamePhase
    {
        None,
        Observation,
        Analysis,
        Interference,
        FinalTransmission,
        Finished
    }

    public enum MarkerFilter
    {
        None = 0,
        Red = 1,
        Blue = 2,
        Purple = 3,         // Red + Blue
        Yellow = 4,
        Green = 5,
        Orange = 6,         // Red + Yellow
        Cyan = 7,           // Blue + Green
        YellowGreen = 8,    // Yellow + Green
        Olive = 9,          // Red + Green
        BlueYellow = 10     // Blue + Yellow (青+黄 / ミントグリーン)
    }

    [Serializable]
    public struct Coordinates
    {
        public int RightAscension; // 赤経 (RA: 0〜359° 整数)
        public int Declination;    // 赤緯 (DEC: -90〜+90° 整数)

        public Coordinates(int ra, int dec)
        {
            RightAscension = (ra % 360 + 360) % 360;
            Declination = Mathf.Clamp(dec, -90, 90);
        }

        public Coordinates(float ra, float dec)
        {
            RightAscension = (Mathf.RoundToInt(ra) % 360 + 360) % 360;
            Declination = Mathf.Clamp(Mathf.RoundToInt(dec), -90, 90);
        }

        public override string ToString() => $"RA: {RightAscension}°, DEC: {Declination}°";
    }

    [Serializable]
    public struct ParticipantJoinQrData
    {
        public string JoinUrl;
        public string ExpiresAt;
        public string IssueRequestId;

        public ParticipantJoinQrData(string joinUrl, string expiresAt, string issueRequestId)
        {
            JoinUrl = joinUrl;
            ExpiresAt = expiresAt;
            IssueRequestId = issueRequestId;
        }
    }

    public enum StopWaveStatus
    {
        NotStarted,
        Pending,   // 共通開始時刻まで待機 (now < startedAt)
        Playing,   // 演出再生中 (startedAt <= now < endsAt)
        Completed  // 演出終了済み (now >= endsAt)
    }

    [Serializable]
    public sealed class ArGameState
    {
        // 端末割り当て
        public bool Assigned = false;
        public string SessionId = "";
        public string TeamId = ""; // "A"〜"D"

        // ゲームフェーズ
        public GamePhase Phase = GamePhase.None;

        // フィルター状態
        public MarkerFilter CurrentFilter = MarkerFilter.None;

        // ノイズ・妨害関連
        public bool InterferenceCleared = false;
        public bool InterferenceRemovalPresented = false;

        // 大謎関連
        public bool FinalPuzzleUnlocked = false;
        public int FinalPuzzleStep = 0; // 0〜3 (ローカルメモリ保持)
        public bool CoordinatesRevealed = false;
        [NonSerialized]
        public Coordinates? RevealedCoordinates = null;

        // 参加者用QRコード (PR #34, #36)
        [NonSerialized]
        public ParticipantJoinQrData? ParticipantQr = null;

        // 停止波・クリア演出
        public bool StopWaveEffectStarted = false;
        public string StopWaveEffectStartedAt = "";
        public string StopWaveEffectEndsAt = "";
        public string GameClearedAt = "";

        // 後方互換プロパティ
        public string StopWaveStartedAt
        {
            get => StopWaveEffectStartedAt;
            set => StopWaveEffectStartedAt = value;
        }

        public string StopWaveEndsAt
        {
            get => StopWaveEffectEndsAt;
            set => StopWaveEffectEndsAt = value;
        }

        /// <summary>
        /// 現在時刻から停止波演出の進行状況（待機中/再生中/完了）とシーク位置（秒）を計算する
        /// </summary>
        public StopWaveStatus GetStopWaveStatus(DateTimeOffset now, out double seekSeconds)
        {
            seekSeconds = 0.0;
            if (!StopWaveEffectStarted)
            {
                return StopWaveStatus.NotStarted;
            }

            if (!DateTimeOffset.TryParse(StopWaveEffectStartedAt, out var startedAt))
            {
                // 時刻が取得できない場合はフォールバックとして Playing
                return StopWaveStatus.Playing;
            }

            if (now < startedAt)
            {
                // 開始前: startedAt まで待機
                return StopWaveStatus.Pending;
            }

            if (DateTimeOffset.TryParse(StopWaveEffectEndsAt, out var endsAt) && now >= endsAt)
            {
                // 終了後: 演出スキップ
                return StopWaveStatus.Completed;
            }

            // 演出中: 途中合流用のシーク時間を算出
            seekSeconds = (now - startedAt).TotalSeconds;
            return StopWaveStatus.Playing;
        }

        public ArGameState Clone()
        {
            return new ArGameState
            {
                Assigned = this.Assigned,
                SessionId = this.SessionId,
                TeamId = this.TeamId,
                Phase = this.Phase,
                CurrentFilter = this.CurrentFilter,
                InterferenceCleared = this.InterferenceCleared,
                InterferenceRemovalPresented = this.InterferenceRemovalPresented,
                FinalPuzzleUnlocked = this.FinalPuzzleUnlocked,
                FinalPuzzleStep = this.FinalPuzzleStep,
                CoordinatesRevealed = this.CoordinatesRevealed,
                RevealedCoordinates = this.RevealedCoordinates,
                ParticipantQr = this.ParticipantQr,
                StopWaveEffectStarted = this.StopWaveEffectStarted,
                StopWaveEffectStartedAt = this.StopWaveEffectStartedAt,
                StopWaveEffectEndsAt = this.StopWaveEffectEndsAt,
                GameClearedAt = this.GameClearedAt
            };
        }
    }
}
