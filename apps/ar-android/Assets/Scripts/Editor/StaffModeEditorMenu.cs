#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

/// <summary>
/// Unity エディタメニューから即座にスタッフ緊急操作モードの ON/OFF を切り替えるヘルパー
/// ショートカット: F1 キー
/// </summary>
public static class StaffModeEditorMenu
{
    [MenuItem("MachikaneAR/Toggle Staff Emergency Mode _F1", priority = 100)]
    public static void ToggleStaffMode()
    {
        var bgm = Object.FindAnyObjectByType<ButtonGamePhaseManager>();
        if (bgm != null)
        {
            bgm.ToggleStaffMode();
            Debug.Log($"[StaffMode] エディタメニューからスタッフモードを切り替えました (現在のアクティブ状態: {bgm.IsStaffModeActive})");
        }
        else
        {
            Debug.LogWarning("[StaffMode] シーン内に ButtonGamePhaseManager が見つかりません。PlayMode 実行中であることを確認してください。");
        }
    }
}
#endif
