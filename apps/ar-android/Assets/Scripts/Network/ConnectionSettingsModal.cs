using System;
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Network
{
    /// <summary>
    /// 実機・初回起動時およびゲームプレイ中に sessionId / clientId / teamId / サーバーURL / トークンを
    /// 手動で設定・変更できるようにするモーダルダイアログ。
    /// iOS版の DeviceControlSetupSection / DebugMenuView の思想に準拠。
    /// </summary>
    public class ConnectionSettingsModal : MonoBehaviour
    {
        [Header("UI Root")]
        [Tooltip("モーダル全体のルートGameObject")]
        [SerializeField]
        private GameObject modalRoot;

        [Header("Input Fields")]
        [SerializeField]
        private TMP_InputField sessionIdInput;

        [SerializeField]
        private TMP_InputField clientIdInput;

        [SerializeField]
        private TMP_InputField serverUrlInput;

        [SerializeField]
        private TMP_InputField deviceTokenInput;

        [Header("Team Selection")]
        [SerializeField]
        private Button teamAButton;

        [SerializeField]
        private Button teamBButton;

        [SerializeField]
        private Button teamCButton;

        [SerializeField]
        private Button teamDButton;

        [SerializeField]
        private TextMeshProUGUI selectedTeamText;

        [Header("Action Buttons")]
        [SerializeField]
        private Button newSessionButton;

        [SerializeField]
        private Button saveAndConnectButton;

        [SerializeField]
        private Button closeButton;

        [SerializeField]
        private Button bottomCloseButton;

        [Header("Status Text")]
        [SerializeField]
        private TextMeshProUGUI statusMessageText;

        [Header("Behavior")]
        [Tooltip("初回起動時（未設定時）に自動的にこのモーダルを表示するか")]
        [SerializeField]
        private bool showOnStartupIfUnconfigured = true;

        private GamePhaseManager gamePhaseManager;
        [SerializeField]
        private DeviceControlClient deviceControlClient;
        private string currentSelectedTeam = "A";

        public bool IsOpen => modalRoot != null && modalRoot.activeSelf;

        private void Awake()
        {
            if (modalRoot == null)
            {
                modalRoot = gameObject;
            }

            if (gamePhaseManager == null)
            {
                gamePhaseManager = FindAnyObjectByType<GamePhaseManager>();
            }
            if (deviceControlClient == null)
            {
                deviceControlClient = FindAnyObjectByType<DeviceControlClient>();
            }

            BindButtons();
        }

        private void Start()
        {
            // 初回起動時チェック
            if (showOnStartupIfUnconfigured)
            {
                bool configured = PlayerPrefs.GetInt("gameServer.manualConfigured", 0) == 1;
                var secret = SecretConfigLoader.LoadConfig();
                bool hasSecret = secret != null && !string.IsNullOrWhiteSpace(secret.deviceToken);

                // 手動設定もsecrets.jsonも未設定の場合は初回起動モーダルを表示
                if (!configured && !hasSecret)
                {
                    Show();
                    SetStatusMessage("【初回設定】登録済みのClient IDとDevice Tokenを設定してください。");
                }
            }
        }

        private void BindButtons()
        {
            if (newSessionButton != null)
            {
                newSessionButton.onClick.RemoveListener(OnNewSessionClicked);
                newSessionButton.onClick.AddListener(OnNewSessionClicked);
            }

            if (saveAndConnectButton != null)
            {
                saveAndConnectButton.onClick.RemoveListener(OnSaveAndConnectClicked);
                saveAndConnectButton.onClick.AddListener(OnSaveAndConnectClicked);
            }

            if (closeButton != null)
            {
                closeButton.onClick.RemoveListener(Hide);
                closeButton.onClick.AddListener(Hide);
            }

            if (bottomCloseButton != null)
            {
                bottomCloseButton.onClick.RemoveListener(Hide);
                bottomCloseButton.onClick.AddListener(Hide);
            }

            if (teamAButton != null)
            {
                teamAButton.onClick.RemoveAllListeners();
                teamAButton.onClick.AddListener(() => SetSelectedTeam("A"));
            }
            if (teamBButton != null)
            {
                teamBButton.onClick.RemoveAllListeners();
                teamBButton.onClick.AddListener(() => SetSelectedTeam("B"));
            }
            if (teamCButton != null)
            {
                teamCButton.onClick.RemoveAllListeners();
                teamCButton.onClick.AddListener(() => SetSelectedTeam("C"));
            }
            if (teamDButton != null)
            {
                teamDButton.onClick.RemoveAllListeners();
                teamDButton.onClick.AddListener(() => SetSelectedTeam("D"));
            }
        }

        public void Show()
        {
            if (modalRoot == null)
            {
                modalRoot = gameObject;
            }

            if (gamePhaseManager == null)
            {
                gamePhaseManager = FindAnyObjectByType<GamePhaseManager>();
            }
            if (deviceControlClient == null)
            {
                deviceControlClient = FindAnyObjectByType<DeviceControlClient>();
            }

            // 初期非アクティブ状態から直接呼ばれた場合でも確実にイベントリスナーを接続
            BindButtons();

            if (modalRoot != null)
            {
                modalRoot.SetActive(true);
                modalRoot.transform.SetAsLastSibling();
            }

            // 現在の設定値を UI に反映
            if (gamePhaseManager != null)
            {
                // Direct session selection must be an explicit operator action.
                if (sessionIdInput != null) sessionIdInput.text = "";
                if (clientIdInput != null) clientIdInput.text = gamePhaseManager.ClientId;
                if (serverUrlInput != null) serverUrlInput.text = gamePhaseManager.ServerBaseUrl;
                if (deviceTokenInput != null) deviceTokenInput.text = gamePhaseManager.DeviceToken;
                SetSelectedTeam(gamePhaseManager.TeamId);
            }
            else
            {
                SetSelectedTeam("A");
            }

            SetStatusMessage("");
        }

        public void Hide()
        {
            if (modalRoot != null)
            {
                modalRoot.SetActive(false);
            }
        }

        private void SetSelectedTeam(string team)
        {
            currentSelectedTeam = string.IsNullOrWhiteSpace(team) ? "A" : team.Trim().ToUpperInvariant();
            if (selectedTeamText != null)
            {
                selectedTeamText.text = $"TEAM: {currentSelectedTeam}";
            }

            // ボタンの視覚フィードバック（選択中ボタンの色を変える）
            UpdateTeamButtonHighlight(teamAButton, currentSelectedTeam == "A");
            UpdateTeamButtonHighlight(teamBButton, currentSelectedTeam == "B");
            UpdateTeamButtonHighlight(teamCButton, currentSelectedTeam == "C");
            UpdateTeamButtonHighlight(teamDButton, currentSelectedTeam == "D");
        }

        private void UpdateTeamButtonHighlight(Button btn, bool selected)
        {
            if (btn == null) return;
            var colors = btn.colors;
            colors.normalColor = selected ? new Color(0.2f, 0.6f, 1f, 1f) : new Color(0.2f, 0.2f, 0.25f, 0.9f);
            btn.colors = colors;
        }

        private void OnNewSessionClicked()
        {
            if (sessionIdInput != null)
            {
                sessionIdInput.text = "";
            }
            SetStatusMessage("管理接続からの自動割当を待ちます。");
        }

        private void OnSaveAndConnectClicked()
        {
            string newSession = sessionIdInput != null ? sessionIdInput.text.Trim() : "";
            string newClient = clientIdInput != null ? clientIdInput.text.Trim() : "";
            string newUrl = serverUrlInput != null ? serverUrlInput.text.Trim() : "";
            string newToken = deviceTokenInput != null ? deviceTokenInput.text.Trim() : "";

            if (string.IsNullOrWhiteSpace(newClient))
            {
                SetStatusMessage("エラー: Client ID を入力してください。");
                return;
            }

            if (string.IsNullOrWhiteSpace(newToken))
            {
                SetStatusMessage("エラー: 登録済み端末のDevice Tokenを入力してください。");
                return;
            }

            if (gamePhaseManager != null)
            {
                gamePhaseManager.ApplyManualSettings(newSession, newClient, currentSelectedTeam, newUrl, newToken, reconnect: true);
                SetStatusMessage(string.IsNullOrWhiteSpace(newSession)
                    ? "設定を保存し、管理接続からの割当を待ちます。"
                    : "設定を保存し、指定セッションへ接続します。");
            }

            if (deviceControlClient == null)
            {
                deviceControlClient = FindAnyObjectByType<DeviceControlClient>();
            }

            if (deviceControlClient != null)
            {
                deviceControlClient.Configure(gamePhaseManager != null ? gamePhaseManager.ServerBaseUrl : newUrl,
                    newClient, currentSelectedTeam, newToken);
            }

            // 設定完了後、少し待って閉じるか即時閉じる
            Hide();
        }

        public void SetStatusMessage(string message)
        {
            if (statusMessageText != null)
            {
                statusMessageText.text = message;
            }
        }
    }
}
