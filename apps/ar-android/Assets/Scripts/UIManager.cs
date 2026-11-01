using System;
using UnityEngine;
using TMPro;
using GameState;
using Tracking;

public class UIManager : MonoBehaviour
{
    private GameManagerScript gameManager;

    [Header("UI Elements")]
    [Tooltip("参加者向けメイン状態表示テキスト")]
    [SerializeField]
    private TextMeshProUGUI statusText;

    private bool isHoleTracked = false;

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;

        if (gameManager != null)
        {
            gameManager.StateChanged -= ApplyState;
            gameManager.StateChanged += ApplyState;
        }

        // シーン内のメインテキストを自動バインド
        if (statusText == null)
        {
            var allTexts = FindObjectsByType<TextMeshProUGUI>(FindObjectsInactive.Include);
            for (int i = 0; i < allTexts.Length; i++)
            {
                if (allTexts[i].gameObject.name.Contains("Text") || allTexts[i].gameObject.name.Contains("TMP"))
                {
                    statusText = allTexts[i];
                    break;
                }
            }
        }

        // 初期表示を反映
        if (gameManager != null)
        {
            ApplyState(gameManager.CurrentState);
        }
    }

    private void Update()
    {
        // 毎フレーム観測孔（Earthマーカー）のトラッキング状態を確認
        if (gameManager != null && gameManager.TrackingImages != null)
        {
            bool currentHoleTracked = gameManager.TrackingImages.IsObservationHoleTracked;
            if (currentHoleTracked != isHoleTracked)
            {
                isHoleTracked = currentHoleTracked;
                ApplyState(gameManager.CurrentState);
            }
        }
    }

    /// <summary>
    /// ゲーム状態の変更を参加者向け本番UIに反映する（内部デバッグ情報は除外）
    /// </summary>
    public void ApplyState(ArGameState state)
    {
        if (statusText == null || state == null) return;

        var sb = new System.Text.StringBuilder(512);

        // 1. フェーズおよび状況テキスト
        switch (state.Phase)
        {
            case GamePhase.None:
            case GamePhase.Observation:
                sb.AppendLine("<size=120%><b>[PHASE: OBSERVATION] 観測フェーズ</b></size>");
                sb.AppendLine("Point camera at observation hole (Earth marker).");
                sb.AppendLine("<size=85%><color=#CCCCCC>床面の観測孔マーカー（Earth）にカメラを向けてください。</color></size>");
                break;

            case GamePhase.Analysis:
                sb.AppendLine("<size=120%><b>[PHASE: ANALYSIS] 分析フェーズ</b></size>");
                sb.AppendLine("Analyzing unknown matter inside observation hole...");
                sb.AppendLine("<size=85%><color=#CCCCCC>観測孔内部の未知物質データを解析中...</color></size>");
                break;

            case GamePhase.Interference:
                if (!state.InterferenceCleared)
                {
                    sb.AppendLine("<size=120%><color=#FF4444><b>[WARNING] INTERFERENCE DETECTED!</b></color></size>");
                    sb.AppendLine("<color=#FFAAAA>Strong noise jamming observation feed.</color>");
                    sb.AppendLine("<size=85%><color=#FFAAAA>【警告】未知信号干渉中！暗号を解きノイズを除去してください。</color></size>");
                }
                else if (!state.FinalPuzzleUnlocked)
                {
                    sb.AppendLine("<size=120%><color=#44FF44><b>[CLEARED] NOISE REMOVED</b></color></size>");
                    sb.AppendLine("Observation feed restored. Ready for spectrum analysis.");
                    sb.AppendLine("<size=85%><color=#CCCCCC>【干渉解除】ノイズ除去完了。大謎分析を開始できます。</color></size>");
                }
                else
                {
                    // 大謎 Step 進行中
                    sb.AppendLine($"<size=120%><b>[FINAL PUZZLE] Step {state.FinalPuzzleStep}/3</b></size>");
                    string requiredFilter = GetRequiredFilterText(state.FinalPuzzleStep);
                    sb.AppendLine($"Required Filter: <b>{requiredFilter}</b>");
                    sb.AppendLine("<size=85%><color=#CCCCCC>所定の角度から未知物質を観測してください。</color></size>");
                }
                break;

            case GamePhase.FinalTransmission:
                var status = state.GetStopWaveStatus(Network.ServerClock.Shared.UtcNow, out double seekSec);
                sb.AppendLine("<size=120%><b>[FINAL TRANSMISSION] 停止波発信</b></size>");
                switch (status)
                {
                    case StopWaveStatus.Pending:
                        sb.AppendLine("Syncing all teams... Waiting for transmission start.");
                        sb.AppendLine("<size=85%><color=#CCCCCC>全チーム同期中... 停止波発信開始を待機しています。</color></size>");
                        break;
                    case StopWaveStatus.Playing:
                        sb.AppendLine($"<color=#44AAFF>Stop Wave Transmitting: {seekSec:F1}s elapsed</color>");
                        sb.AppendLine($"<size=85%><color=#44AAFF>停止波発信中: {seekSec:F1}秒経過</color></size>");
                        break;
                    case StopWaveStatus.Completed:
                        sb.AppendLine("<color=#44FF44>Stop Wave Transmission Completed!</color>");
                        sb.AppendLine("<size=85%><color=#44FF44>停止波発信シーケンス完了！</color></size>");
                        break;
                    default:
                        sb.AppendLine("Stop Wave Transmission Standby...");
                        break;
                }
                break;

            case GamePhase.Finished:
                sb.AppendLine("<size=130%><color=#44FF44><b>MISSION COMPLETE</b></color></size>");
                sb.AppendLine("Neutralization and observation successful!");
                sb.AppendLine("<size=85%><color=#44FF44>未知物質の無力化と観測任務に成功しました！</color></size>");
                break;
        }

        // 2. 解禁された星間座標（Step 3 または完了時）
        if (state.CoordinatesRevealed && state.RevealedCoordinates.HasValue)
        {
            var coords = state.RevealedCoordinates.Value;
            sb.AppendLine();
            sb.AppendLine($"<color=#44FFFF><b>TARGET COORDS: RA {coords.RightAscension:F2}h / DEC {coords.Declination:F2} deg</b></color>");
            sb.AppendLine($"<size=85%><color=#44FFFF>★ 目標星間座標: 赤経 {coords.RightAscension:F2}h / 赤緯 {coords.Declination:F2}°</color></size>");
        }

        sb.AppendLine();
        sb.AppendLine("----------------------------------------");

        // 3. 観測孔（ARマーカー）認識状態
        string holeStatus = isHoleTracked ? "<color=#44FF44>TRACKED (Earth)</color>" : "<color=#FFAA44>SEARCHING (Scan Earth marker)</color>";
        sb.AppendLine($"Hole Status  : {holeStatus}");

        // 4. フィルター装着状態
        string filterStr = state.CurrentFilter switch
        {
            MarkerFilter.Red => "<color=#FF4444>RED (赤: RedFilter)</color>",
            MarkerFilter.Blue => "<color=#4488FF>BLUE (青: BlueFilter)</color>",
            MarkerFilter.Purple => "<color=#CC44FF>PURPLE (紫: PurpleFilter)</color>",
            _ => "<color=#AAAAAA>NONE (未装着)</color>"
        };
        sb.AppendLine($"Filter State : {filterStr}");

        statusText.text = sb.ToString();
    }

    private string GetRequiredFilterText(int step)
    {
        return step switch
        {
            1 => "<color=#4488FF>BLUE (BlueFilter / 青)</color>",
            2 => "<color=#FF4444>RED (RedFilter / 赤)</color>",
            3 => "<color=#CC44FF>PURPLE (PurpleFilter / 紫)</color>",
            _ => "NONE"
        };
    }

    public void OnMarkerStateChanged(string imageName, MarkerMode mode, MarkerEventType eventType)
    {
        if (gameManager != null)
        {
            ApplyState(gameManager.CurrentState);
        }
    }

    private void OnDestroy()
    {
        if (gameManager != null)
        {
            gameManager.StateChanged -= ApplyState;
        }
    }
}
