#pragma warning disable 0067, 0649
// Only Unity/UI boundaries are stubbed. Network clients, wire DTOs and GamePhaseManager are real.
using System;
using System.Collections.Generic;
using GameState;
namespace UnityEngine
{
    public sealed class HeaderAttribute : Attribute { public HeaderAttribute(string s) {} }
    public sealed class TooltipAttribute : Attribute { public TooltipAttribute(string s) {} }
    public sealed class SerializeField : Attribute {}
    public enum FindObjectsInactive { Include }
    public class MonoBehaviour
    {
        public static readonly Dictionary<Type, object> Objects = new Dictionary<Type, object>();
        public static T FindAnyObjectByType<T>(FindObjectsInactive option = default) where T : class
            => Objects.TryGetValue(typeof(T), out var value) ? (T)value : null;
    }
    public static class Debug { public static void Log(object s) {} public static void LogWarning(object s) {} public static void LogError(object s) {} }
    public static class Mathf
    {
        public static int Clamp(int v,int min,int max) => Math.Min(max,Math.Max(min,v));
        public static int RoundToInt(float v) => (int)Math.Round(v);
        public static float Min(float a,float b) => Math.Min(a,b);
        public static float Pow(float a,float b) => (float)Math.Pow(a,b);
    }
    public static class SystemInfo { public static string deviceUniqueIdentifier = "fixture-device"; public const string unsupportedIdentifier = "unsupported"; }
    public static class PlayerPrefs
    {
        static readonly Dictionary<string,string> Values = new Dictionary<string,string>();
        public static string GetString(string k,string fallback = "") => Values.TryGetValue(k,out var v) ? v : fallback;
        public static int GetInt(string k,int fallback = 0) => int.TryParse(GetString(k),out var v) ? v : fallback;
        public static void SetString(string k,string v) => Values[k]=v;
        public static void SetInt(string k,int v) => SetString(k,v.ToString());
        public static void Save() {}
    }
}
namespace Network
{
    public sealed class SecretConfig
    {
        public string deviceToken, serverBaseUrl, managementUrl, clientId, slot, sessionId, teamId;
    }
    public static class SecretConfigLoader { public static SecretConfig LoadConfig() => null; }
    public sealed class DeviceJoinQRModal
    {
        public bool IsShowing;
        public event Action<string> ReadyReportRequested;
        public event Action<string,string> FailedReportRequested;
        public event Action ExperienceEntered;
        public void HideQR() => IsShowing = false;
        public void ShowQR(string url,string expiry,string issue,string team) => IsShowing = true;
    }
}
public sealed class GameManagerScript
{
    public ArGameState CurrentState = new ArGameState();
    public GamePhaseManager PhaseManager;
    public int ResetCount;
    public event Action InterferenceRemovalPresented;
    public event Action FinalPuzzleCompleted;
    public void ApplyState(ArGameState s) => CurrentState = s.Clone();
    public void ResetForNewSession(string s,string t) { ResetCount++; CurrentState = new ArGameState { Assigned=true, SessionId=s, TeamId=t }; }
    public void ResetToInitialSessionState() => ResetForNewSession(CurrentState.SessionId,CurrentState.TeamId);
    public void StartInterference() {}
    public void ClearInterference() {}
    public void SetFinalPuzzleUnlocked(bool value) => CurrentState.FinalPuzzleUnlocked=value;
    public void SetFinalPuzzleStep(int n,string id) => CurrentState.FinalPuzzleStep=n;
    public void RevealCoordinates() => CurrentState.CoordinatesRevealed=true;
    public void OnFinalPuzzleCompletionRejected() {}
    public void PrepareFinalTransmission() {}
    public void ScheduleStopWave(string a,string b) {}
    public void SetGameCleared(string t) {}
}
