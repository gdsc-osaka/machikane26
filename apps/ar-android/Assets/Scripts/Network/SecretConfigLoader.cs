using System;
using System.IO;
using UnityEngine;

namespace Network
{
    [Serializable]
    public class SecretConfig
    {
        public string deviceToken;
        public string managementUrl;
        public string serverBaseUrl;
        public string clientId;
        public string slot;
        public string sessionId;
        public string teamId;
    }

    /// <summary>
    /// Git管理外のローカル secrets.json からシークレット設定（deviceToken等）を読み込むユーティリティ。
    /// 探索優先度:
    /// 1. プロジェクトルート (Application.dataPath/../secrets.json) - Unity Editor / PC実行用
    /// 2. 作業ディレクトリ (Directory.GetCurrentDirectory()/secrets.json)
    /// 3. アプリ永続データ領域 (Application.persistentDataPath/secrets.json) - Android実機ストレージ用
    /// 4. StreamingAssets (Application.streamingAssetsPath/secrets.json)
    /// </summary>
    public static class SecretConfigLoader
    {
        private static SecretConfig cachedConfig = null;
        private static bool isLoaded = false;

        /// <summary>
        /// 設定を読み込みます。キャッシュがある場合は再利用します。
        /// </summary>
        public static SecretConfig LoadConfig(bool forceReload = false)
        {
            if (isLoaded && !forceReload)
            {
                return cachedConfig;
            }

            isLoaded = true;
            cachedConfig = null;

            string[] candidatePaths = new[]
            {
                Path.Combine(Application.dataPath, "../secrets.json"),
                Path.Combine(Directory.GetCurrentDirectory(), "secrets.json"),
                Path.Combine(Application.persistentDataPath, "secrets.json"),
                Path.Combine(Application.streamingAssetsPath, "secrets.json")
            };

            foreach (var path in candidatePaths)
            {
                try
                {
                    if (!string.IsNullOrEmpty(path) && File.Exists(path))
                    {
                        string json = File.ReadAllText(path);
                        if (!string.IsNullOrWhiteSpace(json))
                        {
                            var parsed = JsonUtility.FromJson<SecretConfig>(json);
                            if (parsed != null)
                            {
                                cachedConfig = parsed;
                                Debug.Log($"[SecretConfigLoader] Loaded secret config from: {Path.GetFileName(path)}");
                                return cachedConfig;
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    Debug.LogWarning($"[SecretConfigLoader] Failed to read {path}: {ex.Message}");
                }
            }

            return null;
        }

        /// <summary>
        /// キャッシュをクリアします（テスト用）。
        /// </summary>
        public static void ClearCache()
        {
            cachedConfig = null;
            isLoaded = false;
        }
    }
}
