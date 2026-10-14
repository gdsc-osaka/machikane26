using TMPro;
using UnityEngine;

/// <summary>
/// UI表示（演出テキスト・角度情報・診断情報など）を管理するクラス
/// </summary>
public class UIManager : MonoBehaviour
{
    private GameManagerScript gameManager;

    [Header("Angle Display")]
    [SerializeField]
    private TextMeshProUGUI angleText;

    [Tooltip("生値 (Raw) や距離情報も含めて詳細に表示するか")]
    [SerializeField]
    private bool showDetailedInfo = true;

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;

        if (angleText == null)
        {
            // フォールバック: シーン内または子からTextMeshProUGUIを検索
            angleText = GetComponentInChildren<TextMeshProUGUI>();
            if (angleText == null)
            {
                angleText = FindAnyObjectByType<TextMeshProUGUI>();
            }
        }

        ClearAngleDisplay();
    }

    /// <summary>
    /// マーカーとの角度および距離情報をUIに表示・更新する
    /// </summary>
    public void UpdateAngleDisplay(MarkerAngleData data)
    {
        if (angleText == null) return;

        if (data.IsTracking)
        {
            if (showDetailedInfo)
            {
                angleText.text = $"[Marker: {data.MarkerName}]\n" +
                                 $"Azimuth  : {data.SmoothedAzimuthDeg,6:F1}° (Raw: {data.RawAzimuthDeg,6:F1}°)\n" +
                                 $"Elevation: {data.SmoothedElevationDeg,6:F1}° (Raw: {data.RawElevationDeg,6:F1}°)\n" +
                                 $"Distance : {data.SmoothedDistance:F2} m";
            }
            else
            {
                angleText.text = $"[Marker: {data.MarkerName}]\n" +
                                 $"Azimuth  : {data.SmoothedAzimuthDeg,6:F1}°\n" +
                                 $"Elevation: {data.SmoothedElevationDeg,6:F1}°";
            }
        }
        else
        {
            angleText.text = "Marker: Searching...\n" +
                             "Azimuth  : --\n" +
                             "Elevation: --";
        }
    }

    /// <summary>
    /// 角度表示を待機状態（未検出）のテキストに戻す
    /// </summary>
    public void ClearAngleDisplay()
    {
        if (angleText == null) return;

        angleText.text = "Marker: Searching...\n" +
                         "Azimuth  : --\n" +
                         "Elevation: --";
    }
}
