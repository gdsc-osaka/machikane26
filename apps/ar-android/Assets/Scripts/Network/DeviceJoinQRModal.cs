using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
using TMPro;

namespace Network
{
    /// <summary>
    /// PR #34 / #36 仕様に基づく参加者向け QR コード表示モーダル
    /// ゲーム接続から PARTICIPANT_JOIN_QR_SET を受信した際に画面中央に描画し、READY 報告を発火する
    /// </summary>
    public class DeviceJoinQRModal : MonoBehaviour
    {
        [Header("UI Elements")]
        [SerializeField]
        private GameObject modalRoot;

        [SerializeField]
        private TextMeshProUGUI teamText;

        [SerializeField]
        private RawImage qrCodeImage;

        [SerializeField]
        private TextMeshProUGUI guideText;

        [SerializeField]
        private Button enterExperienceButton;

        // イベント
        public event Action<string> ReadyReportRequested;
        public event Action<string, string> FailedReportRequested;
        public event Action ExperienceEntered;

        public bool IsShowing => modalRoot != null && modalRoot.activeSelf;

        private string currentIssueId;
        private DateTimeOffset? currentExpiry;
        private Coroutine expiryCoroutine;
        private Texture2D currentQrTexture;

        private void Awake()
        {
            if (enterExperienceButton != null)
            {
                enterExperienceButton.onClick.AddListener(OnEnterExperienceClicked);
            }

            // modalRoot が未設定、または自分自身を指している場合の自動分離・解決 (PR #64 コメント[8]対応)
            if (modalRoot == null || modalRoot == gameObject)
            {
                var childRoot = transform.Find("ModalRoot") ?? transform.Find("QRCard");
                if (childRoot != null)
                {
                    modalRoot = childRoot.gameObject;
                }
            }

            // 自分自身（コントローラー）でなければ非表示化（自身を非アクティブ化してコルーチンが止まるのを防止）
            if (modalRoot != null && modalRoot != gameObject)
            {
                modalRoot.SetActive(false);
            }
        }

        private void OnDestroy()
        {
            if (enterExperienceButton != null)
            {
                enterExperienceButton.onClick.RemoveListener(OnEnterExperienceClicked);
            }
            DestroyCurrentTexture();
        }

        /// <summary>
        /// QR コードを画面に描画・表示する
        /// </summary>
        public void ShowQR(string joinUrl, string expiresAtIso, string issueRequestId, string teamId)
        {
            // コントローラー本体が非アクティブな場合は有効化してコルーチン起動を保証 (PR #64 コメント[8]対応)
            if (!gameObject.activeSelf)
            {
                gameObject.SetActive(true);
            }

            currentIssueId = issueRequestId;

            if (teamText != null)
            {
                teamText.text = $"TEAM {teamId}";
            }

            // QR コードテクスチャの生成
            DestroyCurrentTexture();
            try
            {
                currentQrTexture = QRCodeGenerator.GenerateQRCodeTexture(joinUrl, 256);
                if (qrCodeImage != null)
                {
                    qrCodeImage.texture = currentQrTexture;
                    qrCodeImage.gameObject.SetActive(true);
                }
            }
            catch (Exception ex)
            {
                Debug.LogError($"[DeviceJoinQRModal] QR Generation failed: {ex.Message}");
                FailedReportRequested?.Invoke(issueRequestId, "QR_RENDER_FAILED");
                return;
            }

            if (modalRoot != null)
            {
                modalRoot.SetActive(true);
            }

            // 有効期限のタイマー監視
            if (DateTimeOffset.TryParse(expiresAtIso, out var expiry))
            {
                currentExpiry = expiry;
                if (expiryCoroutine != null) StopCoroutine(expiryCoroutine);
                expiryCoroutine = StartCoroutine(CoWatchExpiry(expiry, issueRequestId));
            }

            // 描画完了を少し遅延させて通知 (iOS 仕様: 0.1秒後に READY 報告)
            StartCoroutine(CoNotifyReadyDelayed(issueRequestId));
        }

        private IEnumerator CoNotifyReadyDelayed(string issueRequestId)
        {
            yield return new WaitForSeconds(0.1f);
            if (modalRoot != null && modalRoot.activeSelf && currentIssueId == issueRequestId)
            {
                ReadyReportRequested?.Invoke(issueRequestId);
            }
        }

        private IEnumerator CoWatchExpiry(DateTimeOffset expiry, string issueRequestId)
        {
            while (DateTimeOffset.UtcNow < expiry)
            {
                yield return new WaitForSeconds(1.0f);
            }

            // 期限切れ
            Debug.LogWarning($"[DeviceJoinQRModal] QR Expired for Issue: {issueRequestId}");
            HideQR();
            FailedReportRequested?.Invoke(issueRequestId, "QR_EXPIRED");
        }

        public void HideQR()
        {
            if (expiryCoroutine != null)
            {
                StopCoroutine(expiryCoroutine);
                expiryCoroutine = null;
            }

            // 表示対象パネルのみを非表示化し、コントローラー自身はアクティブを維持
            if (modalRoot != null && modalRoot != gameObject)
            {
                modalRoot.SetActive(false);
            }
            else if (modalRoot == gameObject)
            {
                // 自身と同じだった場合は子要素を非表示化
                var childRoot = transform.Find("ModalRoot") ?? transform.Find("QRCard");
                if (childRoot != null)
                {
                    childRoot.gameObject.SetActive(false);
                }
            }

            DestroyCurrentTexture();
            currentIssueId = null;
            currentExpiry = null;
        }

        private void OnEnterExperienceClicked()
        {
            HideQR();
            ExperienceEntered?.Invoke();
        }

        private void DestroyCurrentTexture()
        {
            if (currentQrTexture != null)
            {
                Destroy(currentQrTexture);
                currentQrTexture = null;
            }
            if (qrCodeImage != null)
            {
                qrCodeImage.texture = null;
            }
        }
    }
}
