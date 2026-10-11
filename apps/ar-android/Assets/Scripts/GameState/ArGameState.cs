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

    [Serializable]
    public struct Coordinates
    {
        public float RightAscension; // 赤経 (RA)
        public float Declination;    // 赤緯 (DEC)

        public Coordinates(float ra, float dec)
        {
            RightAscension = ra;
            Declination = dec;
        }

        public override string ToString() => $"RA: {RightAscension:F2}, DEC: {Declination:F2}";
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

        // ノイズ・妨害関連
        public bool InterferenceCleared = false;
        public bool InterferenceRemovalPresented = false;

        // 大謎関連
        public bool FinalPuzzleUnlocked = false;
        public int FinalPuzzleStep = 0; // 0〜3 (ローカルメモリ保持)
        public bool CoordinatesRevealed = false;
        public Coordinates? RevealedCoordinates = null;

        // 停止波・クリア演出
        public bool StopWaveEffectStarted = false;
        public string StopWaveStartedAt = "";
        public string StopWaveEndsAt = "";
        public string GameClearedAt = "";

        public ArGameState Clone()
        {
            return new ArGameState
            {
                Assigned = this.Assigned,
                SessionId = this.SessionId,
                TeamId = this.TeamId,
                Phase = this.Phase,
                InterferenceCleared = this.InterferenceCleared,
                InterferenceRemovalPresented = this.InterferenceRemovalPresented,
                FinalPuzzleUnlocked = this.FinalPuzzleUnlocked,
                FinalPuzzleStep = this.FinalPuzzleStep,
                CoordinatesRevealed = this.CoordinatesRevealed,
                RevealedCoordinates = this.RevealedCoordinates,
                StopWaveEffectStarted = this.StopWaveEffectStarted,
                StopWaveStartedAt = this.StopWaveStartedAt,
                StopWaveEndsAt = this.StopWaveEndsAt,
                GameClearedAt = this.GameClearedAt
            };
        }
    }
}
