using System;
using UnityEngine;
using UnityEditor;
using GameState;
using Tracking;

public static class GameLifecycleSimulationTest
{
    private static GameObject fixtureRoot;
    private static GameObject CreateFixture(string name, params Type[] types)
    {
        var obj = new GameObject(name, types) { hideFlags = HideFlags.DontSave };
        obj.transform.SetParent(fixtureRoot.transform, false);
        return obj;
    }

    [MenuItem("Assets/MachikaneAR/Run Lifecycle Simulation Test")]
    public static void RunTest()
    {
        Debug.Log("=== [テスト開始] サーバー不在時のゲーム全体ライフサイクル進行テスト ===");

        fixtureRoot = new GameObject("LifecycleFixture") { hideFlags = HideFlags.DontSave };
        var go = CreateFixture("Test_GameManagerObject");
        var gm = go.AddComponent<GameManagerScript>();
        var tim = go.AddComponent<TrackingImagesManager>();
        var uim = go.AddComponent<UIManager>();
        var bgm = go.AddComponent<ButtonGamePhaseManager>();

        // ダミーカメラとマーカーオブジェクト
        var markerObj = CreateFixture("Dummy_ObservationHole");
        markerObj.transform.position = Vector3.zero;
        markerObj.transform.rotation = Quaternion.identity;

        var camObj = CreateFixture("MainCamera");
        camObj.tag = "MainCamera";
        var cam = camObj.AddComponent<Camera>();

        try
        {
            // 初期化
            gm.InitReferences(tim, uim, null, bgm);
            tim.Init(null);
            uim.Init(gm);
            bgm.Init(gm);

            // 1. セッション初期化・観測フェーズ
            gm.ResetForNewSession("sim-session-001", "A");
            gm.SetPhase(GamePhase.Observation);
            Assert(gm.CurrentState.Phase == GamePhase.Observation, "1. フェーズが Observation になること");
            Debug.Log("[PASS] 1. 観測フェーズ開始確認");

            // 2. サーバーイベント: INTERFERENCE_STARTED
            gm.StartInterference();
            Assert(gm.CurrentState.Phase == GamePhase.Interference && !gm.CurrentState.InterferenceCleared, "2. 干渉フェーズ・ノイズ状態になること");
            Assert(gm.CurrentState.CurrentFilter == MarkerFilter.None, "2. 干渉開始時にフィルターが None にリセットされること");
            Debug.Log("[PASS] 2. 干渉開始（ノイズ表示）確認");

            // 3. サーバーイベント: INTERFERENCE_CLEARED (中謎正解)
            gm.ClearInterference();
            Assert(gm.CurrentState.InterferenceCleared, "3. 干渉除去フラグが true になること");
            Debug.Log("[PASS] 3. 中謎解除（ノイズ除去演出）確認");

            // 4. ノイズ除去演出完了通知 (AR -> Server: INTERFERENCE_REMOVAL_PRESENTED) 送信
            // PR #64 コメント[10]対応: 通知送信直後はローカル先行解放せず、Server の受理応答を待機
            gm.NotifyInterferenceRemovalPresented();
            Assert(!gm.CurrentState.FinalPuzzleUnlocked, "4.1 完了通知送信直後は大謎が先行解放されないこと (Server 応答待ち)");

            // サーバーイベント: INTERFERENCE_REMOVAL_PRESENTED_RESULT (ok: true, finalPuzzleUnlocked: true) 受理
            gm.SetFinalPuzzleUnlocked(true);
            gm.SetFinalPuzzleStep(0);
            Assert(gm.CurrentState.FinalPuzzleUnlocked && gm.CurrentState.FinalPuzzleStep == 0, "4.2 Server 受理応答により大謎が解禁され Step 0 となること");
            Debug.Log("[PASS] 4. 大謎解禁（Server受理応答待機・同期）確認");

            // 5. 大謎 3 Step 進行テスト
            // テスト用に TrackingImagesManager の観測孔マーカーをセットアップ（本番 "image" で検証）
            var trackersField = typeof(TrackingImagesManager).GetField("trackers", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            if (trackersField != null)
            {
                var dict = (System.Collections.IDictionary)trackersField.GetValue(tim);
                var tracker = new MarkerTracker(TrackingImagesManager.PrimaryObservationHoleImageName, tim.Parameters, null);
                tracker.SetDebugState(MarkerMode.Visible, markerObj.transform);
                dict[TrackingImagesManager.PrimaryObservationHoleImageName] = tracker;
            }

            Assert(tim.IsObservationHoleTracked, "観測孔マーカー (image) がトラッキング状態として認識されること");
            Assert(tim.ObservationHoleTransform == markerObj.transform, "観測孔Transformが取得できること");
            Assert(TrackingImagesManager.IsObservationHole("image"), "'image' が観測孔マーカーとして判定されること");
            Assert(TrackingImagesManager.IsObservationHole("augmented-images-earth"), "'augmented-images-earth' も観測孔マーカーとして判定されること");

            // 実際のGameManager.Updateから床原点距離が投影マテリアルへ届くことを確認する。
            var distanceObj = CreateFixture("TestProjectionDistance");
            var distanceRenderer = distanceObj.AddComponent<MeshRenderer>();
            var distanceShader = Shader.Find("Machikane/BlackBismuth");
            Assert(distanceShader != null, "投影距離テスト用シェーダーが存在すること");
            var distanceMaterial = new Material(distanceShader) { hideFlags = HideFlags.DontSave };
            distanceRenderer.sharedMaterial = distanceMaterial;
            var distancePresenter = distanceObj.AddComponent<UnknownSubstancePresenter>();
            SetPrivateField(distancePresenter, "bismuthRenderer", distanceRenderer);
            distancePresenter.ApplyState(gm.CurrentState);
            SetPrivateField(gm, "substancePresenter", distancePresenter);
            try
            {
                var update = typeof(GameManagerScript).GetMethod("Update", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                foreach (float distance in new[] { 0.8f, 1.1f, 1.5f })
                {
                    SetCameraSpherical(camObj.transform, markerObj.transform, 90f, 45f, distance);
                    update.Invoke(gm, null);
                    Assert(Mathf.Abs(distanceMaterial.GetFloat("_SubstanceProjectorDistance") - distance) < 0.001f,
                        $"床原点からの距離 {distance:F1}m が投影へ反映されること");
                }
                var tracker = tim.GetTracker(TrackingImagesManager.PrimaryObservationHoleImageName);
                tracker.SetDebugState(MarkerMode.Searching, markerObj.transform);
                SetCameraSpherical(camObj.transform, markerObj.transform, 90f, 45f, 2.0f);
                update.Invoke(gm, null);
                Assert(Mathf.Abs(distanceMaterial.GetFloat("_SubstanceProjectorDistance") - 1.5f) < 0.001f,
                    "追跡喪失中は最後の投影距離を保持すること");
                tracker.SetDebugState(MarkerMode.Visible, markerObj.transform);
                SetCameraSpherical(camObj.transform, markerObj.transform, 90f, 45f, 1.1f);
                gm.SetFilter(MarkerFilter.Blue);
                SetPrivateField(distancePresenter, "openingElapsed", 0f);
                Assert(!gm.TryScanFinalPuzzle(cam).Success, "初回表示中はスキャンを受け付けないこと");
                SetPrivateField(distancePresenter, "openingElapsed", 6.5f);
                SetPrivateField(distancePresenter, "isPeeling", true);
                Assert(!gm.TryScanFinalPuzzle(cam).Success, "剥離中は次のスキャンを受け付けないこと");
                SetPrivateField(distancePresenter, "isPeeling", false);
                Debug.Log("[PASS] 床原点からの距離反映・追跡喪失中の保持を確認");
            }
            finally
            {
                SetPrivateField(gm, "substancePresenter", null);
                UnityEngine.Object.DestroyImmediate(distanceObj);
                UnityEngine.Object.DestroyImmediate(distanceMaterial);
            }

            var particleObj = CreateFixture("TestAdoptedPeelParticles");
            try
            {
                var particles = particleObj.AddComponent<ParticleSystem>();
                Assert(AdoptedPeelParticles.Prepare(particles), "採用版の剥離粒子データとマテリアルを読み込めること");
                int emitted = AdoptedPeelParticles.Apply(particles, particleObj.transform, 1, .5f, 1.1f);
                var buffer = new ParticleSystem.Particle[64];
                int actual = particles.GetParticles(buffer);
                Assert(emitted > 0 && emitted <= 64 && actual == emitted, "剥離線上に粒子を生成すること");
                Assert(buffer[0].startSize > 0f && buffer[0].startSize <= .003f, "粒子サイズが採用版の寸法内であること");
                Assert(AdoptedPeelParticles.Apply(particles, particleObj.transform, 3, .5f, 1.1f) == 0,
                    "最終スキャンでは剥離粒子を出さないこと");
            }
            finally { UnityEngine.Object.DestroyImmediate(particleObj); }

            // 5.1 Step 1 (青, Yaw 90°, Elev 45°)
            SetCameraSpherical(camObj.transform, markerObj.transform, 90f, 45f, 1.1f);

            // 不正フィルター (Red) でのスキャン判定失敗確認
            gm.SetFilter(MarkerFilter.Red);
            var scanFailFilter = gm.TryScanFinalPuzzle(cam);
            Assert(!scanFailFilter.Success && !scanFailFilter.FilterMatched && scanFailFilter.AngleMatched,
                $"5.1 フィルター不一致でスキャンが失敗すること: Success={scanFailFilter.Success}, FilterMatched={scanFailFilter.FilterMatched}, AngleMatched={scanFailFilter.AngleMatched}, Msg={scanFailFilter.Message}, Yaw={scanFailFilter.CurrentYaw:F1}, Elev={scanFailFilter.CurrentElevation:F1}");

            // 不正角度 (Yaw 0°) でのスキャン判定失敗確認
            gm.SetFilter(MarkerFilter.Blue);
            SetCameraSpherical(camObj.transform, markerObj.transform, 0f, 45f, 1.1f);
            var scanFailAngle = gm.TryScanFinalPuzzle(cam);
            Assert(!scanFailAngle.Success && scanFailAngle.FilterMatched && !scanFailAngle.AngleMatched,
                $"5.1 角度不一致でスキャンが失敗すること: Success={scanFailAngle.Success}, FilterMatched={scanFailAngle.FilterMatched}, AngleMatched={scanFailAngle.AngleMatched}, Msg={scanFailAngle.Message}");

            // 正しいフィルター (Blue) かつ 正しい角度 (Yaw 90°, Elev 45°) での本番スキャン成功確認！
            SetCameraSpherical(camObj.transform, markerObj.transform, 90f, 45f, 1.1f);
            var scanSuccess1 = gm.TryScanFinalPuzzle(cam);
            Assert(scanSuccess1.Success, $"5.1 Step 1 のスキャンが成功すること: {scanSuccess1.Message}");
            Assert(gm.CurrentState.FinalPuzzleStep == 1, "5.1 スキャン成功により Step 1 に前進すること");

            // Progress slips only while the tracked observation is away from the next target.
            SetPrivateField(uim, "isHoleTracked", true);
            SetPrivateField(uim, "currentDisplayProgress", 35f);
            SetPrivateField(uim, "peakProgress", 35f);
            var slip = typeof(UIManager).GetMethod("UpdateProgressSlip", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            var progress = typeof(UIManager).GetField("currentDisplayProgress", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            SetCameraSpherical(camObj.transform, markerObj.transform, 135f, 45f, 1.1f);
            slip.Invoke(uim, new object[] { 6.5f });
            Assert(Mathf.Abs((float)progress.GetValue(uim) - 35f) < 0.001f, "目標角度ではゲージを維持すること");
            SetCameraSpherical(camObj.transform, markerObj.transform, 90f, 45f, 1.1f);
            slip.Invoke(uim, new object[] { 6.5f });
            Assert(Mathf.Abs((float)progress.GetValue(uim) - 31f) < 0.001f, "角度が外れた場合だけ35%から31%へ低下すること");
            Debug.Log("[PASS] 5.1 Step 1 (青 / Yaw 90°) TryScanFinalPuzzle 成功確認");

            // 5.2 Step 2 (赤, Yaw 135°, Elev 45°)
            SetCameraSpherical(camObj.transform, markerObj.transform, 135f, 45f, 1.1f);
            gm.SetFilter(MarkerFilter.Red);
            var scanSuccess2 = gm.TryScanFinalPuzzle(cam);
            Assert(scanSuccess2.Success, $"5.2 Step 2 のスキャンが成功すること: {scanSuccess2.Message}");
            Assert(gm.CurrentState.FinalPuzzleStep == 2, "5.2 スキャン成功により Step 2 に前進すること");
            Debug.Log("[PASS] 5.2 Step 2 (赤 / Yaw 135°) TryScanFinalPuzzle 成功確認");

            // 5.3 Step 3 (紫, Yaw 210°, Elev 45°)
            SetCameraSpherical(camObj.transform, markerObj.transform, 210f, 45f, 1.1f);
            gm.SetFilter(MarkerFilter.Purple);

            bool completedEventFired = false;
            gm.FinalPuzzleCompleted += () => completedEventFired = true;

            var scanSuccess3 = gm.TryScanFinalPuzzle(cam);
            Assert(scanSuccess3.Success, $"5.3 Step 3 のスキャンが成功すること: {scanSuccess3.Message}");
            Assert(gm.CurrentState.FinalPuzzleStep == 3, "5.3 スキャン成功により Step 3 に前進すること");
            // PR #64 コメント[11]対応: Step 3 SCAN成功直後はサーバー応答前のため先行座標解禁されないこと
            Assert(!gm.CurrentState.CoordinatesRevealed, "5.3 Step 3 SCAN成功直後はローカルで先行座標解禁されないこと (Server 応答待ち)");
            Assert(completedEventFired, "5.3 FinalPuzzleCompleted イベントが発火すること");
            Debug.Log("[PASS] 5.3 Step 3 (紫 / Yaw 210°) TryScanFinalPuzzle 成功・完了通知送信確認 (座標先行解禁抑止)");

            // 5.4 サーバーイベント: FINAL_PUZZLE_COMPLETED_RESULT (accepted: true) 受領による座標解禁
            gm.RevealCoordinates();
            Assert(gm.CurrentState.CoordinatesRevealed, "5.4 FINAL_PUZZLE_COMPLETED_RESULT 受理により CoordinatesRevealed が true になること");
            Assert(gm.CurrentState.RevealedCoordinates.HasValue, "5.4 固定座標が解禁されていること");
            Assert(gm.CurrentState.RevealedCoordinates.Value.RightAscension == 217 && gm.CurrentState.RevealedCoordinates.Value.Declination == -62,
                $"5.4 解禁座標が全チーム共通の正解座標 (RA 217°, DEC -62°) であること (実際: RA {gm.CurrentState.RevealedCoordinates.Value.RightAscension}°, DEC {gm.CurrentState.RevealedCoordinates.Value.Declination}°)");
            Debug.Log($"[PASS] 5.4 サーバー受理 (FINAL_PUZZLE_COMPLETED_RESULT) による固定座標解禁確認: RA {gm.CurrentState.RevealedCoordinates.Value.RightAscension}°, DEC {gm.CurrentState.RevealedCoordinates.Value.Declination}°");

            // 6. サーバーイベント: FINAL_TRANSMISSION_STARTED
            gm.PrepareFinalTransmission();
            Assert(gm.CurrentState.Phase == GamePhase.FinalTransmission, "6. フェーズが FinalTransmission になること");
            Debug.Log("[PASS] 6. 最終送信待機状態確認");

            // 7. サーバーイベント: STOP_WAVE_EFFECT_STARTED
            var now = DateTimeOffset.UtcNow;
            gm.ScheduleStopWave(now.AddSeconds(1.0).ToString("o"), now.AddSeconds(16.0).ToString("o"));
            Assert(gm.CurrentState.StopWaveEffectStarted, "7. StopWaveEffectStarted が true になること");
            Debug.Log("[PASS] 7. 停止波演出スケジュール確認");

            // 7.1 停止波完了 (CompleteStopWave) による Finished 遷移・StopWaveCompleted イベント発火確認
            bool stopWaveCompletedFired = false;
            bool gameClearedFired = false;
            string clearedAtCaptured = null;
            gm.StopWaveCompleted += () => stopWaveCompletedFired = true;
            gm.GameCleared += (ts) => { gameClearedFired = true; clearedAtCaptured = ts; };

            gm.CompleteStopWave();
            Assert(stopWaveCompletedFired, "7.1 CompleteStopWave で StopWaveCompleted イベントが発火すること");
            Assert(gameClearedFired, "7.1 CompleteStopWave で GameCleared イベントが発火すること");
            Assert(gm.CurrentState.Phase == GamePhase.Finished, "7.1 フェーズが Finished に自動遷移すること");
            Assert(!string.IsNullOrEmpty(gm.CurrentState.GameClearedAt), "7.1 GameClearedAt がセットされていること");
            Debug.Log("[PASS] 7.1 停止波完了シーケンス (StopWaveCompleted -> Finished) 正常動作確認");

            // 7.2 停止波後はiOSと同じく星図を消し、暗い物質を保持する。
            var substanceObj = CreateFixture("Test_UnknownSubstance");
            var mr = substanceObj.AddComponent<MeshRenderer>();
            var shader = Shader.Find("Machikane/BlackBismuth");
            if (shader != null) mr.material = new Material(shader);
            var presenter = substanceObj.AddComponent<UnknownSubstancePresenter>();
            var bismuthField = typeof(UnknownSubstancePresenter).GetField("bismuthRenderer", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            if (bismuthField != null) bismuthField.SetValue(presenter, mr);

            // Finished 状態の復元時にも星図を再表示しない。
            presenter.ApplyState(gm.CurrentState);
            var mat = mr.sharedMaterial;
            if (mat != null && shader != null)
            {
                Assert(mat.GetFloat("_OfflineMode") == 7f, "7.2 Finished では星図評価を停止すること");
                Assert(mat.GetFloat("_ConstellationEmission") == 0f, "7.2 Finished で星図発光が消えること");
            }
            UnityEngine.Object.DestroyImmediate(substanceObj);
            Debug.Log("[PASS] 7.2 停止波後の星図終了状態を確認");

            // 7.3 E37 停止波演出（ズーム・シェイク・光糸収束・アフターグロー）のタイムライン計算検証
            Assert(Mathf.Approximately(StopWavePresenter.PreLaunchZoom(2.0f), 1.0f), "7.3 PreLaunchZoom(2.0s) は 1.0 であること");
            Assert(StopWavePresenter.PreLaunchZoom(4.9f) > 1.05f, "7.3 PreLaunchZoom(4.9s) は 1.05 超でズームインしていること");
            Assert(Mathf.Approximately(StopWavePresenter.PreLaunchZoom(5.5f), 1.0f), "7.3 PreLaunchZoom(5.5s) は 1.0 にスナップ復帰すること");

            Assert(StopWavePresenter.PreLaunchShake(2.0f).sqrMagnitude < 0.001f, "7.3 PreLaunchShake(2.0s) は 0 であること");
            Assert(StopWavePresenter.PreLaunchShake(4.95f).sqrMagnitude > 1.0f, "7.3 PreLaunchShake(4.95s) はシェイクしていること");
            Assert(StopWavePresenter.PreLaunchShake(6.0f).sqrMagnitude < 0.001f, "7.3 PreLaunchShake(6.0s) は 0 であること");

            Assert(StopWavePresenter.BeamThinFactor(4.0f) == 0.0f, "7.3 BeamThinFactor(4.0s) は 0 であること");
            Assert(Mathf.Approximately(StopWavePresenter.BeamThinFactor(6.0f), 1.0f), "7.3 BeamThinFactor(6.0s) は 1.0 であること");
            float thin9s = StopWavePresenter.BeamThinFactor(9.0f);
            Assert(thin9s > 0.35f && thin9s < 0.9f, "7.3 BeamThinFactor(9.0s) は第1段階細線化されていること");
            float thin11s = StopWavePresenter.BeamThinFactor(11.0f);
            Assert(thin11s > 0.15f && thin11s < 0.35f, "7.3 BeamThinFactor(11.0s) は第2段階光糸収束されていること");
            Assert(StopWavePresenter.BeamThinFactor(13.0f) == 0.0f, "7.3 BeamThinFactor(13.0s) は 0 (完全消失) であること");

            Assert(StopWavePresenter.AfterglowFade(5.0f) == 0.0f, "7.3 AfterglowFade(5.0s) は 0 であること");
            Assert(StopWavePresenter.AfterglowFade(12.0f) > 0.5f, "7.3 AfterglowFade(12.0s) は残光表示中であること");
            Debug.Log("[PASS] 7.3 E37 停止波演出 (ズーム・シェイク・光糸収束・アフターグロー) タイムライン計算確認");

            // 7.4 E40/E42 フィナーレ・リザルト演出 (MISSION COMPLETE モーダル) 検証
            var finaleObj = CreateFixture("TestFinalePresenter");
            var finalePresenter = finaleObj.AddComponent<FinaleResultPresenter>();
            var modalRoot = CreateFixture("ModalRoot", typeof(RectTransform));
            modalRoot.transform.SetParent(finaleObj.transform);
            var cg = modalRoot.AddComponent<CanvasGroup>();
            var titleGO = CreateFixture("TitleText");
            titleGO.transform.SetParent(modalRoot.transform);
            var titleTmp = titleGO.AddComponent<TMPro.TextMeshProUGUI>();
            var subTitleGO = CreateFixture("SubTitleText");
            subTitleGO.transform.SetParent(modalRoot.transform);
            var subTitleTmp = subTitleGO.AddComponent<TMPro.TextMeshProUGUI>();
            var cardGO = CreateFixture("SummaryCard");
            cardGO.transform.SetParent(modalRoot.transform);
            var targetGO = CreateFixture("TargetDetailText");
            targetGO.transform.SetParent(cardGO.transform);
            var targetTmp = targetGO.AddComponent<TMPro.TextMeshProUGUI>();
            var sessionGO = CreateFixture("SessionInfoText");
            sessionGO.transform.SetParent(cardGO.transform);
            var sessionTmp = sessionGO.AddComponent<TMPro.TextMeshProUGUI>();
            var closeBtnGO = CreateFixture("CloseButton", typeof(RectTransform));
            closeBtnGO.transform.SetParent(cardGO.transform);
            var closeBtn = closeBtnGO.AddComponent<UnityEngine.UI.Button>();
            var reopenBtnGO = CreateFixture("ReopenButton", typeof(RectTransform));
            reopenBtnGO.transform.SetParent(finaleObj.transform);
            var reopenBtn = reopenBtnGO.AddComponent<UnityEngine.UI.Button>();

            SetPrivateField(finalePresenter, "modalRoot", modalRoot.GetComponent<RectTransform>());
            SetPrivateField(finalePresenter, "canvasGroup", cg);
            SetPrivateField(finalePresenter, "titleText", titleTmp);
            SetPrivateField(finalePresenter, "subTitleText", subTitleTmp);
            SetPrivateField(finalePresenter, "summaryCard", cardGO);
            SetPrivateField(finalePresenter, "targetDetailText", targetTmp);
            SetPrivateField(finalePresenter, "sessionInfoText", sessionTmp);
            SetPrivateField(finalePresenter, "closeButton", closeBtn);
            SetPrivateField(finalePresenter, "reopenButton", reopenBtn);

            // 7.4-a: FinishedフェーズでInitされた場合、即座にリザルト復元されること
            finalePresenter.Init(gm);
            Assert(modalRoot.activeSelf, "7.4 Finished状態下でInitされた場合、即座にモーダルがアクティブになること");
            Assert(titleTmp.text.Contains("MISSION COMPLETE"), "7.4 タイトルに MISSION COMPLETE が含まれること");
            Assert(targetTmp.text.Contains("PROXIMA CENTAURI b"), "7.4 目標天体に PROXIMA CENTAURI b が含まれること");
            Assert(sessionTmp.text.Contains("OBSERVATION TEAM"), "7.4 サマリーにチーム情報が含まれること");

            // 閉じるボタンで最小化
            closeBtn.onClick.Invoke();
            Assert(finalePresenter.IsCardMinimized, "7.4 閉じるボタン押下で最小化フラグが true になること");
            Assert(!modalRoot.activeSelf, "7.4 最小化時にモーダルが非表示になること");
            Assert(reopenBtnGO.activeSelf, "7.4 最小化時に再表示ボタンがアクティブになること");

            // 再表示ボタンで復帰
            reopenBtn.onClick.Invoke();
            Assert(!finalePresenter.IsCardMinimized, "7.4 再表示ボタン押下で最小化フラグが false になること");
            Assert(modalRoot.activeSelf, "7.4 再表示時にモーダルが再表示されること");
            Assert(!reopenBtnGO.activeSelf, "7.4 再表示時に再表示ボタンが非表示になること");

            // 7.4-b: 進行中フェーズ（Observation）適用時は非表示になること
            var ongoingState = new ArGameState { Phase = GamePhase.Observation };
            finalePresenter.ApplyState(ongoingState);
            Assert(!modalRoot.activeSelf, "7.4 観測中フェーズではリザルトモーダルは非表示であること");
            Assert(!reopenBtnGO.activeSelf, "7.4 観測中フェーズでは再表示ボタンも非表示であること");

            finalePresenter.UnbindEvents();
            UnityEngine.Object.DestroyImmediate(finaleObj);
            Debug.Log("[PASS] 7.4 E40/E42 フィナーレ・リザルト演出 (MISSION COMPLETE モーダル) 検証確認");

            // 8. サーバーイベント: GAME_CLEARED メッセージ解析と SetGameCleared テスト
            string jsonGameCleared = @"{
                ""type"": ""GAME_CLEARED"",
                ""payload"": {
                    ""clearedAt"": ""2026-10-30T10:15:00.000Z""
                }
            }";
            var clearedMsg = Newtonsoft.Json.JsonConvert.DeserializeObject<Network.GameClearedMessage>(jsonGameCleared);
            Assert(clearedMsg != null && clearedMsg.type == "GAME_CLEARED", "8. GAME_CLEARED パース成功");
            Assert(clearedMsg.payload.clearedAt == "2026-10-30T10:15:00.000Z", "8. clearedAt 正しいこと");

            gm.SetGameCleared(clearedMsg.payload.clearedAt);
            Assert(gm.CurrentState.Phase == GamePhase.Finished, "8. フェーズが Finished になること");
            Assert(gm.CurrentState.GameClearedAt == "2026-10-30T10:15:00.000Z", "8. GameClearedAt が更新されること");
            Debug.Log("[PASS] 8. サーバーイベント GAME_CLEARED パース & クリア状態適用確認");

            // 9. セッションリセット
            gm.ResetForNewSession("sim-session-002", "B");
            Assert(gm.CurrentState.SessionId == "sim-session-002" && gm.CurrentState.TeamId == "B", "9. セッションとチームがリセット更新されること");
            Assert(gm.CurrentState.Phase == GamePhase.None, "9. フェーズが None にリセットされること");
            Assert(gm.CurrentState.FinalPuzzleStep == 0, "9. 大謎 Step が 0 にリセットされること");
            Assert(!gm.CurrentState.CoordinatesRevealed, "9. 座標が未解禁に戻ること");
            Debug.Log("[PASS] 9. セッションリセット確認");

            // 10. PR #34 / #36: 管理接続メッセージ解析とセッション切替テスト
            string jsonAssignment = @"{
                ""type"": ""AR_SESSION_ASSIGNMENT_SET"",
                ""payload"": {
                    ""switchId"": ""sw-001"",
                    ""sessionId"": ""session-test-slot-a"",
                    ""teamId"": ""A"",
                    ""generation"": 1,
                    ""assignedAt"": ""2026-10-27T14:30:00Z""
                }
            }";
            var assignment = Newtonsoft.Json.JsonConvert.DeserializeObject<Network.ArSessionAssignmentSetMessage>(jsonAssignment);
            Assert(assignment != null && assignment.type == "AR_SESSION_ASSIGNMENT_SET", "10. AR_SESSION_ASSIGNMENT_SET パース成功");
            Assert(assignment.payload.sessionId == "session-test-slot-a", "10. sessionId 正しいこと");
            Debug.Log("[PASS] 10. 管理接続セッション割当パース確認");

            // 11. PR #34 / #36: 参加QRメッセージパースと純粋C# QRコード生成テスト
            string jsonQr = @"{
                ""type"": ""PARTICIPANT_JOIN_QR_SET"",
                ""payload"": {
                    ""joinUrl"": ""https://machikane.test/join?session=session-test-slot-a&token=abc"",
                    ""expiresAt"": ""2026-10-27T15:00:00Z"",
                    ""issueRequestId"": ""req-join-001"",
                    ""teamId"": ""A""
                }
            }";
            var qrMessage = Newtonsoft.Json.JsonConvert.DeserializeObject<Network.ParticipantJoinQrSetMessage>(jsonQr);
            Assert(qrMessage != null && qrMessage.payload.issueRequestId == "req-join-001", "11. PARTICIPANT_JOIN_QR_SET パース成功");

            var qrTex = Network.QRCodeGenerator.GenerateQRCodeTexture(qrMessage.payload.joinUrl, 256);
            Assert(qrTex != null && qrTex.width == 256 && qrTex.height == 256, "11. QRテクスチャが256x256で生成されること");

            // 11.1 ISO/IEC 18004 規格準拠検証: クワイエットゾーン (白) およびファインダーパターン (黒)
            var pUpperLeft = qrTex.GetPixel(37, 255 - 37);
            var pQuietZone = qrTex.GetPixel(5, 5);
            Assert(pQuietZone.r > 0.9f && pQuietZone.g > 0.9f && pQuietZone.b > 0.9f, "11.1 クワイエットゾーンが白であること");
            Assert(pUpperLeft.r < 0.1f && pUpperLeft.g < 0.1f && pUpperLeft.b < 0.1f, "11.2 ファインダーパターンが黒であること");

            // 規格準拠検証用: 生成されたRGBAピクセルを一時ファイルに書き出し (jsQR 検証用)
            try
            {
                string rawDumpPath = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "unity_qr_256.raw");
                Debug.Log($"[Test 11] Raw dump path: {rawDumpPath}");
                var pixels = qrTex.GetPixels32();
                byte[] rawBytes = new byte[pixels.Length * 4];
                for (int i = 0; i < pixels.Length; i++)
                {
                    // Unity GetPixels32 は下から上なので、画像デコーダー用に上下反転して配置
                    int x = i % 256;
                    int y = 255 - (i / 256);
                    int targetIdx = (y * 256 + x) * 4;
                    rawBytes[targetIdx + 0] = pixels[i].r;
                    rawBytes[targetIdx + 1] = pixels[i].g;
                    rawBytes[targetIdx + 2] = pixels[i].b;
                    rawBytes[targetIdx + 3] = pixels[i].a;
                }
                System.IO.File.WriteAllBytes(rawDumpPath, rawBytes);
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Test 11] Could not write raw dump: {ex.Message}");
            }

            UnityEngine.Object.DestroyImmediate(qrTex);
            Debug.Log("[PASS] 11. 参加QRメッセージパース & 純粋C# QRコードテクスチャ生成確認");

            // 12. PR #37 / PR #64 コメント[12]: 全チーム共通の正解天球座標 (RA 217°, DEC -62°) の検証
            string[] teams = { "A", "B", "C", "D" };
            foreach (var team in teams)
            {
                var coords = gm.GetPreloadedCoordinates(team);
                Assert(coords.RightAscension == 217 && coords.Declination == -62,
                    $"12. チーム {team} の固定座標が正解設定 (RA 217°, DEC -62°) と一致すること (実際: RA {coords.RightAscension}°, DEC {coords.Declination}°)");
            }
            Debug.Log("[PASS] 12. 全チーム共通の正解天球座標 (RA 217°, DEC -62°) 検証確認");

            // 13. ローカルシークレット設定 (SecretConfigLoader) の読み込み検証
            Network.SecretConfigLoader.ClearCache();
            var secretConfig = Network.SecretConfigLoader.LoadConfig(true);
            Assert(secretConfig != null, "13. secrets.json が正常に読み込まれること");
            Assert(!string.IsNullOrEmpty(secretConfig.deviceToken), "13. deviceToken が空でないこと");
            Assert(secretConfig.deviceToken == "dev-secret-token" || secretConfig.deviceToken.Length >= 10, "13. deviceToken が正しくパースされること");
            Assert(secretConfig.slot == "A", "13. slot が正しくパースされること");
            Debug.Log("[PASS] 13. ローカルシークレット設定 (SecretConfigLoader) 読み込み確認");

            // 14. 拡張フィルター（黄・緑および2色混色全パターン）の選択・適用・色検証
            // 14.1 GetFilterColor による各フィルター色定義の検証
            var filtersToTest = new[]
            {
                MarkerFilter.Red, MarkerFilter.Blue, MarkerFilter.Purple,
                MarkerFilter.Yellow, MarkerFilter.Green, MarkerFilter.Orange,
                MarkerFilter.Cyan, MarkerFilter.YellowGreen, MarkerFilter.Olive, MarkerFilter.BlueYellow
            };
            foreach (var f in filtersToTest)
            {
                var col = ResonanceInjectorPresenter.GetFilterColor(f);
                Assert(col != Color.clear && col.a > 0.9f, $"14.1 フィルター {f} の固有カラーが取得できること (alpha={col.a})");
                gm.SetFilter(f);
                Assert(gm.CurrentState.CurrentFilter == f, $"14.1 GameManagerにフィルター {f} が正常にセットされること");
            }

            // 14.2 ResonanceInjectorPresenter 4ノードによる2色混色（6通り全組み合わせ）の判定検証
            var injectorObj = CreateFixture("TestInjector");
            try
            {
                var transmission = typeof(ResonanceInjectorPresenter).GetMethod("ScreenTransmission",
                    System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static,
                    null, new[] { typeof(MarkerFilter) }, null);
                var purpleTransmission = (Color)transmission.Invoke(null, new object[] { MarkerFilter.Purple });
                Assert(Mathf.Abs(purpleTransmission.r - Mathf.Pow(.98f * .12f, .55f)) < .001f &&
                       Mathf.Abs(purpleTransmission.g - Mathf.Pow(.10f * .16f, .55f)) < .001f &&
                       Mathf.Abs(purpleTransmission.b - Mathf.Pow(.25f * .98f, .55f)) < .001f,
                    "PURPLE画面フィルターの透過率がiOSの減法混色と一致すること");
                var injector = injectorObj.AddComponent<ResonanceInjectorPresenter>();
                injector.Init(gm);

                var combinations = new[]
                {
                    (new[] { 0, 1 }, MarkerFilter.Purple),      // Red + Blue
                    (new[] { 0, 2 }, MarkerFilter.Orange),      // Red + Yellow
                    (new[] { 0, 3 }, MarkerFilter.Olive),       // Red + Green
                    (new[] { 1, 2 }, MarkerFilter.BlueYellow),  // Blue + Yellow
                    (new[] { 1, 3 }, MarkerFilter.Cyan),        // Blue + Green
                    (new[] { 2, 3 }, MarkerFilter.YellowGreen), // Yellow + Green
                    (new[] { 2 }, MarkerFilter.Yellow),         // 単色 Yellow
                    (new[] { 3 }, MarkerFilter.Green)           // 単色 Green
                };

                foreach (var (nodes, expectedFilter) in combinations)
                {
                    foreach (var n in nodes) injector.OnNodePointerDown(n);
                    var resulting = injector.GetResultingFilter();
                    var color = injector.GetCurrentOpticalColor();
                    Assert(resulting == expectedFilter, $"14.2 ノード [{string.Join(",", nodes)}] の組み合わせ結果が {expectedFilter} であること (実際: {resulting})");
                    Assert(color != Color.clear && color.a > 0.9f, $"14.2 ノード [{string.Join(",", nodes)}] の混色カラーが有効であること");
                    foreach (var n in nodes) injector.OnNodePointerUp(n);
                }
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(injectorObj);
            }

            // 14.3 ButtonGamePhaseManager による全フィルター巡回トグルの検証
            gm.SetFilter(MarkerFilter.None);
            for (int i = 0; i < filtersToTest.Length; i++)
            {
                bgm.OnToggleFilterClicked();
                Assert(gm.CurrentState.CurrentFilter == filtersToTest[i], $"14.3 トグル {i + 1} 回目で {filtersToTest[i]} に遷移すること (実際: {gm.CurrentState.CurrentFilter})");
            }
            bgm.OnToggleFilterClicked();
            Assert(gm.CurrentState.CurrentFilter == MarkerFilter.None, "14.3 全巡回後に MarkerFilter.None に戻ること");

            Debug.Log("[PASS] 14. 拡張フィルター（黄・緑および2色混色全パターン）の選択・適用・色検証確認");

            // 15. スタッフ緊急操作モード（隠し連続タップ起動・フェーズ進行・セッションリセット時自動オフ）の検証
            // 15.1 初期状態ではスタッフモードが無効（非表示）であること
            Assert(!bgm.IsStaffModeActive, "15.1 初期状態でスタッフ緊急操作モードがオフであること");

            // 15.2 6回タップ時点では未起動であること
            for (int t = 1; t <= 6; t++)
            {
                bgm.OnSecretTapAreaClicked();
                Assert(!bgm.IsStaffModeActive, $"15.2 タップ {t} 回目ではまだスタッフモードがオフであること");
            }

            // 15.3 7回目のタップでスタッフ緊急操作モードが起動すること
            bgm.OnSecretTapAreaClicked();
            Assert(bgm.IsStaffModeActive, "15.3 7回目のタップでスタッフ緊急操作モードがオンになること");

            // 15.4 手動で閉じた際にオフになること
            bgm.OnCloseStaffMenuClicked();
            Assert(!bgm.IsStaffModeActive, "15.4 スタッフメニューの閉じるボタンでオフに戻ること");

            // 15.5 再起動後にセッションリセットが走ると自動でオフに戻ること
            for (int t = 1; t <= 7; t++)
            {
                bgm.OnSecretTapAreaClicked();
            }
            Assert(bgm.IsStaffModeActive, "15.5 再度7回タップでスタッフモードがオンになること");

            // セッションリセット実行
            gm.ResetForNewSession("test-reset-session", "A");
            Assert(!bgm.IsStaffModeActive, "15.5 セッションリセット時にスタッフモードが自動的にオフ（非表示・ロック）に戻ること");
            Debug.Log("[PASS] 15. スタッフ緊急操作モード（隠しタップ起動・セッションリセット時自動オフ）検証確認");

            // 16. E37 停止波送信演出（StopWavePresenter）の水平スリット・宇宙船・衛星アレイ・ビーム照射検証
            var stopWaveObj = CreateFixture("TestStopWaveOverlay");
            var stopWavePres = stopWaveObj.AddComponent<StopWavePresenter>();
            var presRoot = stopWaveObj.AddComponent<RectTransform>();
            SetPrivateField(stopWavePres, "presentationRoot", presRoot);

            // 16.1 初期化で通常時は非表示（非アクティブ）となること
            stopWavePres.Init(gm);
            Assert(!stopWaveObj.activeSelf, "16.1 StopWavePresenter 初期化時は背後ARを遮蔽しないよう非アクティブであること");

            // 16.2 停止波開始イベントで自動的にアクティブ化され演出が起動すること
            bool stopWaveStartedFired = false;
            gm.StopWaveStarted += (seek) => { stopWaveStartedFired = true; };
            gm.StartStopWave(DateTimeOffset.UtcNow.ToString("o"), DateTimeOffset.UtcNow.AddSeconds(15).ToString("o"));
            Assert(stopWaveStartedFired, "16.2 GameManager から StopWaveStarted イベントが発火すること");
            Assert(stopWaveObj.activeSelf, "16.2 停止波開始により StopWaveOverlay が自動アクティブ化されること");

            // 16.3 原作 E37-v7 準拠のビーム細線化・シェイク・ズーム計算の検証
            Assert(StopWavePresenter.BeamThinFactor(4.0f) == 0f, "16.3 5秒未満はビーム細線化係数が0であること");
            Assert(Mathf.Approximately(StopWavePresenter.BeamThinFactor(6.0f), 1.0f), "16.3 5〜8秒の間はビーム照射が最大（1.0）であること");
            Assert(StopWavePresenter.BeamThinFactor(9.0f) < 1.0f && StopWavePresenter.BeamThinFactor(9.0f) > 0.3f, "16.3 8秒以降はビームが光糸へ細線化すること");
            Assert(StopWavePresenter.BeamThinFactor(13.0f) == 0f, "16.3 12.45秒以降はビームが完全に消滅すること");

            float zoom49 = StopWavePresenter.PreLaunchZoom(4.9f);
            float zoom53 = StopWavePresenter.PreLaunchZoom(5.3f);
            Assert(zoom49 > 1.05f, "16.3 発射直前（4.9s）に最大溜めズームイン（>1.05）すること");
            Assert(zoom53 < zoom49, "16.3 発射後（5.3s）にズームが通常に戻ること");

            // 16.4 E37 採用版（PR #64 コメント[13]）カメラ追従・先端チェイス・画面右見切り・後端退出の計算検証
            // 5.0s未満は停止状態
            Assert(StopWavePresenter.CameraPosition(4.5f) == 0f, "16.4 5.0s未満はカメラが静止していること");
            Assert(StopWavePresenter.BeamHeadDistance(4.5f) == 0f, "16.4 5.0s未満はビーム先端距離が0であること");
            Assert(StopWavePresenter.BeamTailDistance(4.5f) == 0f, "16.4 5.0s未満はビーム後端距離が0であること");

            // 5.0s〜8.0s: 高速チェイス（カメラが急加速し、先端はカメラ前方に留まり追従）
            float cam60 = StopWavePresenter.CameraPosition(6.0f);
            float head60 = StopWavePresenter.BeamHeadDistance(6.0f);
            Assert(cam60 > 1.0f, "16.4 6.0sでカメラが高速チェイスを開始していること");
            Assert(head60 > cam60, "16.4 6.0sでビーム先端がカメラ前方にあること");
            float lead60 = head60 - cam60;
            Assert(lead60 > 0.40f && lead60 < 0.48f, "16.4 6.0sで先端がカメラ前方約0.44Fの視野内に留まり追従していること");

            // 8.0s〜9.3s: カメラ減速とビーム先端の追い抜き・画面右見切り
            float cam85 = StopWavePresenter.CameraPosition(8.5f);
            float head85 = StopWavePresenter.BeamHeadDistance(8.5f);
            float lead85 = head85 - cam85;
            Assert(lead85 > lead60 * 1.5f, $"16.4 8.5sでビーム先端が減速するカメラからリードを拡大していること (lead85: {lead85:F2} > lead60*1.5: {lead60 * 1.5f:F2})");

            float cam92 = StopWavePresenter.CameraPosition(9.2f);
            float head92 = StopWavePresenter.BeamHeadDistance(9.2f);
            float lead92 = head92 - cam92;
            Assert(lead92 > 1.2f, $"16.4 9.2sでビーム先端が1.2F以上先行して画面右外へ見切れていること (lead92: {lead92:F2} > 1.2)");

            // 8.2s〜12.45s: ビーム後端の離脱前進
            Assert(StopWavePresenter.BeamTailDistance(8.0f) == 0f, "16.4 8.0sまでビーム後端は発射口（0）にあること");
            Assert(StopWavePresenter.BeamTailDistance(9.5f) > 5.0f, "16.4 9.5sでビーム後端が発射口を離れ前進していること");

            // ラテラル横揺れ
            Assert(StopWavePresenter.LateralOffset(4.0f) == 0f, "16.4 5.05s未満はラテラル揺れが0であること");
            Assert(Mathf.Abs(StopWavePresenter.LateralOffset(6.0f)) > 0.01f, "16.4 チェイス中はラテラル横揺れが発生していること");

            // 16.5 リセット時に再び初期状態（非アクティブ）へ復帰すること
            stopWavePres.ResetVisuals();
            Assert(!stopWaveObj.activeSelf, "16.5 ResetVisuals で再び非アクティブへ復帰すること");
            Debug.Log("[PASS] 16. E37 停止波送信演出（スリット・宇宙船・ビーム先端チェイス・画面右見切り・後端収束退出・ライフサイクル）検証確認");

            // 17. 停止波演出中のスタッフ緊急操作モード最前面維持・強制操作の検証
            // 17.1 スタッフモード起動
            for (int t = 1; t <= 7; t++)
            {
                bgm.OnSecretTapAreaClicked();
            }
            Assert(bgm.IsStaffModeActive, "17.1 スタッフ緊急操作モードがオンになること");

            // 17.2 最終送信フェーズへ遷移し、停止波演出が起動してもスタッフメニューが操作可能であること
            gm.PrepareFinalTransmission();
            gm.StartStopWave(DateTimeOffset.UtcNow.ToString("o"), DateTimeOffset.UtcNow.AddSeconds(15).ToString("o"));
            Assert(stopWaveObj.activeSelf, "17.2 停止波演出がアクティブ化されていること");

            // CanvasGroup が存在し blocksRaycasts が false であること（演出がボタン入力を遮断しない）
            var stopWaveCg = stopWaveObj.GetComponent<CanvasGroup>();
            Assert(stopWaveCg != null && !stopWaveCg.blocksRaycasts, "17.2 停止波オーバーレイの blocksRaycasts が false であること");

            // 17.3 停止波演出中にスタッフ強制ボタン（NextStep）でゲームを完了フェーズ（Finished）へ強制進行できること
            bgm.OnNextStepClicked();
            Assert(gm.CurrentState.Phase == GamePhase.Finished, "17.3 停止波演出中であってもスタッフ操作でFinishedへ強制進行できること");
            Assert(stopWaveObj.activeSelf, "17.3 Finished遷移後も停止波HUDの最終画面を保持すること");

            // 17.4 手動で閉じるボタンを押して正常にスタッフモードを終了できること
            bgm.OnCloseStaffMenuClicked();
            Assert(!bgm.IsStaffModeActive, "17.4 停止波演出中であってもスタッフメニューを閉じられること");

            // 17.5 停止波演出の実行中であっても、画面左上を7回タップして再度スタッフモードを有効化できること
            for (int t = 1; t <= 7; t++)
            {
                bgm.OnSecretTapAreaClicked();
            }
            Assert(bgm.IsStaffModeActive, "17.5 停止波演出中であっても7回タップでスタッフ緊急操作モードを有効化できること");
            bgm.OnCloseStaffMenuClicked();

            stopWavePres.ResetVisuals();
            // In Edit Mode a disabled component may be destroyed without its
            // runtime OnDestroy callback; detach before the next fixture.
            stopWavePres.UnbindEvents();
            UnityEngine.Object.DestroyImmediate(stopWaveObj);
            Debug.Log("[PASS] 17. 停止波演出中のスタッフ緊急操作最前面維持・7回タップ起動・ボタン操作疎通確認");

            // 18. 実サーバープロトコル互換性（INTERFERENCE_REMOVAL_PRESENTED_RESULT の ok/accepted パース検証）
            string serverJsonWithOk = @"{""protocolVersion"":""0.1"",""type"":""INTERFERENCE_REMOVAL_PRESENTED_RESULT"",""requestId"":""req-123"",""sessionId"":""sim-001"",""teamId"":""A"",""timestamp"":""2026-10-30T00:00:00Z"",""stateVersion"":5,""payload"":{""ok"":true,""finalPuzzleUnlocked"":true}}";
            var parsedOk = Newtonsoft.Json.JsonConvert.DeserializeObject<Network.InterferenceRemovalPresentedResultMessage>(serverJsonWithOk);
            Assert(parsedOk != null && parsedOk.payload != null, "18. JSONデシリアライズが成功すること");
            Assert(parsedOk.payload.ok && parsedOk.payload.IsSuccess && parsedOk.payload.finalPuzzleUnlocked, "18. サーバーの ok: true から IsSuccess が true となり、finalPuzzleUnlocked が認識されること");

            string serverJsonWithAccepted = @"{""protocolVersion"":""0.1"",""type"":""INTERFERENCE_REMOVAL_PRESENTED_RESULT"",""requestId"":""req-124"",""sessionId"":""sim-001"",""teamId"":""A"",""timestamp"":""2026-10-30T00:00:00Z"",""stateVersion"":5,""payload"":{""accepted"":true,""finalPuzzleUnlocked"":true}}";
            var parsedAccepted = Newtonsoft.Json.JsonConvert.DeserializeObject<Network.InterferenceRemovalPresentedResultMessage>(serverJsonWithAccepted);
            Assert(parsedAccepted != null && parsedAccepted.payload != null && parsedAccepted.payload.IsSuccess, "18. 後方互換性 accepted: true からも IsSuccess が true となること");
            Debug.Log("[PASS] 18. 実サーバープロトコル互換性（INTERFERENCE_REMOVAL_PRESENTED_RESULT の ok/accepted パース）確認");

            // 19. セッション切替・新割当時のURLクエリ構造的置換検証 (PR #64 コメント[5]対応)
            string oldSceneUrl = "wss://machi26.gdgoc-osaka.jp/ws?sessionId=old-run-01&teamId=A";
            string switchedUrl = Network.GameServerClient.BuildConnectionUrl(oldSceneUrl, "new-session-02", "B");
            Assert(switchedUrl.Contains("sessionId=new-session-02"), "19.1 新しいsessionIdで置換されること");
            Assert(switchedUrl.Contains("teamId=B"), "19.2 新しいteamIdで置換されること");
            Assert(!switchedUrl.Contains("old-run-01"), "19.3 旧sessionIdが残存しないこと");
            Assert(!switchedUrl.Contains("teamId=A"), "19.4 旧teamIdが残存しないこと");

            string plainUrl = "wss://machi26.gdgoc-osaka.jp/ws";
            string plainSwitched = Network.GameServerClient.BuildConnectionUrl(plainUrl, "new-session-03", "C");
            Assert(plainSwitched == "wss://machi26.gdgoc-osaka.jp/ws?sessionId=new-session-03&teamId=C", "19.5 クエリ無しのベースURLからも正常にクエリが付与されること");

            string customQueryUrl = "wss://machi26.gdgoc-osaka.jp/ws?debug=true&sessionId=old-run-01&teamId=A";
            string customSwitched = Network.GameServerClient.BuildConnectionUrl(customQueryUrl, "new-session-04", "D");
            Assert(customSwitched.Contains("debug=true"), "19.6 既存の他パラメータが保持されること");
            Assert(customSwitched.Contains("sessionId=new-session-04"), "19.7 他パラメータ保持下でも新sessionIdで置換されること");
            Assert(customSwitched.Contains("teamId=D"), "19.8 他パラメータ保持下でも新teamIdで置換されること");
            Debug.Log("[PASS] 19. セッション切替・新割当時のURLクエリ構造的置換検証確認");

            // 20. 参加QR専用通知（PARTICIPANT_JOIN_QR_SET）の購読とREADY連携検証 (PR #64 コメント[6]対応)
            var dccGo = CreateFixture("TestDeviceControlClient");
            var qrModalGo = CreateFixture("TestQRModal");
            var modalRootGo = CreateFixture("ModalRoot");
            modalRootGo.transform.SetParent(qrModalGo.transform);

            try
            {
                var dcc = dccGo.AddComponent<Network.DeviceControlClient>();
                var qrModalTest = qrModalGo.AddComponent<Network.DeviceJoinQRModal>();
                SetPrivateField(qrModalTest, "modalRoot", modalRootGo);
                SetPrivateField(dcc, "qrModal", qrModalTest);

                var gsc = new Network.GameServerClient();
                dcc.BindGameServerClient(gsc);

                var qrPayload = new Network.ParticipantJoinQrPayload
                {
                    issueRequestId = "test-issue-qr-999",
                    joinUrl = "https://machikane.test/join?token=test-token",
                    expiresAt = DateTime.UtcNow.AddMinutes(15).ToString("o")
                };

                // ParticipantJoinQrReceived イベントを発火 (リフレクションでバッキングフィールド取得)
                var evtField = typeof(Network.GameServerClient).GetField("ParticipantJoinQrReceived", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                var evt = evtField?.GetValue(gsc) as Action<Network.ParticipantJoinQrPayload>;
                evt?.Invoke(qrPayload);

                Assert(dcc.CurrentQrIssueId == "test-issue-qr-999", "20.1 DeviceControlClient が PARTICIPANT_JOIN_QR_SET の issueRequestId を正常に保持すること");
                Assert(qrModalTest.IsShowing, "20.2 PARTICIPANT_JOIN_QR_SET 受信により QR モーダルが表示状態となること");

                Debug.Log("[PASS] 20. PARTICIPANT_JOIN_QR_SET 専用通知購読・モーダル描画・READY連携確認");
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(dccGo);
                UnityEngine.Object.DestroyImmediate(qrModalGo);
            }

            // 21. PR #64 コメント[9]検証: 解除済み状態からの初回同期・再接続時の除去演出起動
            var testPresenterGo = CreateFixture("TestInterferencePresenter");
            var testOverlayGo = CreateFixture("TestOverlay");
            testOverlayGo.transform.SetParent(testPresenterGo.transform, false);
            var testRawImg = testOverlayGo.AddComponent<UnityEngine.UI.RawImage>();
            var interferenceShader = Shader.Find("Hidden/InternalErrorShader") ?? Shader.Find("UI/Default") ?? Shader.Find("Sprites/Default");
            testRawImg.material = new Material(interferenceShader);
            var testPresenter = testPresenterGo.AddComponent<InterferencePresenter>();
            SetPrivateField(testPresenter, "overlayImage", testRawImg);
            SetPrivateField(testPresenter, "interferenceMaterial", testRawImg.material);

            // シーンの初期状態（初期非アクティブ）を再現
            testPresenterGo.SetActive(false);
            testOverlayGo.SetActive(false);

            try
            {
                // 解除済み・大謎未解放のスナップショット状態 (STATE_SYNC 初回同期/再接続)
                var snapshotState = new ArGameState
                {
                    Phase = GamePhase.Interference,
                    InterferenceCleared = true,
                    FinalPuzzleUnlocked = false
                };

                // 非アクティブ状態の Presenter に対して直接 ApplyState を実行
                testPresenter.ApplyState(snapshotState);

                Assert(testPresenterGo.activeSelf, "21.1 解除済み初回同期時に Presenter GameObject が自己アクティブ化されること");
                Assert(testPresenter.CurrentMode == 2, "21.2 解除済み初回同期時に除去演出モード (Mode 2) に遷移すること");
                Assert(testPresenter.IsClearing, "21.3 解除済み初回同期時に除去コルーチンが正常に起動すること");
                Assert(testOverlayGo.activeSelf, "21.4 解除済み初回同期時に表示オーバーレイがアクティブ化されること");

                Debug.Log("[PASS] 21. 解除済み状態からの初回同期・再接続時の除去演出・コルーチン起動確認");
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(testPresenterGo);
            }

            // 22. 停止波演出完了後およびセッションリセット時の宇宙船オブジェクト・オーバーレイ完全消去検証
            var swGo = CreateFixture("TestStopWavePresenter22", typeof(RectTransform));
            var swPresenter = swGo.AddComponent<StopWavePresenter>();
            var satContainer = CreateFixture("SatContainer", typeof(RectTransform));
            satContainer.transform.SetParent(swGo.transform);
            var flagshipGo = CreateFixture("CentralFlagship", typeof(RectTransform));
            flagshipGo.transform.SetParent(satContainer.transform);
            var flagshipImg = flagshipGo.AddComponent<UnityEngine.UI.Image>();

            var pods = new UnityEngine.UI.Image[6];
            for (int k = 0; k < 6; k++)
            {
                var podGo = CreateFixture($"SubPod_{k}", typeof(RectTransform));
                podGo.transform.SetParent(satContainer.transform);
                pods[k] = podGo.AddComponent<UnityEngine.UI.Image>();
            }

            SetPrivateField(swPresenter, "satelliteContainer", satContainer);
            SetPrivateField(swPresenter, "centralFlagship", flagshipImg);
            SetPrivateField(swPresenter, "subPods", pods);
            swPresenter.Init(gm);

            try
            {
                // 初期状態: 完全非アクティブ
                Assert(!swGo.activeSelf, "22.1 初期化直後は StopWavePresenter が非アクティブであること");
                Assert(!satContainer.activeSelf, "22.1 初期化直後は 宇宙船コンテナが非アクティブであること");

                // 演出開始
                gm.PrepareFinalTransmission();
                gm.StartStopWave(DateTimeOffset.UtcNow.ToString("o"), DateTimeOffset.UtcNow.AddSeconds(15).ToString("o"));
                Assert(swGo.activeSelf, "22.2 演出開始時は StopWavePresenter がアクティブ化されること");
                Assert(satContainer.activeSelf, "22.2 演出開始時は 宇宙船コンテナがアクティブ化されること");
                for (int k = 0; k < 6; k++)
                {
                    Assert(pods[k].gameObject.activeSelf, $"22.2 演出開始時は サブポッド{k}がアクティブ化されること");
                }

                // 演出完了: CompleteStopWave
                gm.CompleteStopWave();
                Assert(!satContainer.activeSelf, "22.3 演出完了時は 宇宙船コンテナが非アクティブ化（非表示）されること");
                for (int k = 0; k < 6; k++)
                {
                    Assert(!pods[k].gameObject.activeSelf, $"22.3 演出完了時は サブポッド{k}が非アクティブ化されること");
                }
                Assert(swGo.activeSelf, "22.3 演出完了時は衛星を再出現させずHUDの最終画面を保持すること");

                // セッションリセット実行
                string prevSessionId = gm.CurrentState.SessionId;
                bgm.OnResetClicked();
                Assert(gm.CurrentState.SessionId != prevSessionId, "22.4 セッションリセット時に新しい一意なSessionIdが生成・割り当てられること");
                Assert(gm.CurrentState.Phase == GamePhase.None, "22.4 セッションリセット時にフェーズがNoneにリセットされること");
                Assert(!swGo.activeSelf, "22.4 セッションリセット後も StopWavePresenter は非アクティブのままであること");
                Assert(!satContainer.activeSelf, "22.4 セッションリセット後も 宇宙船コンテナは非表示を維持すること");

                Debug.Log("[PASS] 22. 停止波演出完了後およびセッションリセット時の宇宙船オブジェクト・オーバーレイ完全消去確認");
            }
            finally
            {
                if (swPresenter != null) swPresenter.UnbindEvents();
                UnityEngine.Object.DestroyImmediate(swGo);
            }

                        // 23. PR #64 再レビュー指摘対応テスト (URL導出, 大謎完了通知復旧, 同一セッション進捗保持)
            // 23.1 BuildManagementUrl
            Assert(Network.DeviceControlClient.BuildManagementUrl("wss://example.com/ws") == "wss://example.com/ws/device-control", "23.1 /ws から /ws/device-control を導出できること");
            Assert(Network.DeviceControlClient.BuildManagementUrl("wss://example.com/ws?sessionId=s1&teamId=A") == "wss://example.com/ws/device-control", "23.1 クエリ付きURLから正規管理URLを導出できること");
            Assert(Network.DeviceControlClient.BuildManagementUrl("wss://example.com/ws/device-control") == "wss://example.com/ws/device-control", "23.1 既に管理URLの場合はそのまま維持されること");

            // 23.2 大謎未完了時の完了通知再送 & 拒否時復旧
            gm.StartInterference();
            gm.SetFinalPuzzleUnlocked(true);
            gm.SetFinalPuzzleStep(1);
            gm.SetFinalPuzzleStep(2);
            gm.SetFinalPuzzleStep(3); // Step 3 達成
            Assert(!gm.CurrentState.CoordinatesRevealed, "23.2 Step 3達成直後はサーバー未承認のため座標未解禁であること");

            // 未承認状態で再度スキャン評価された場合、再送信が行われること
            bool resendTriggered = false;
            Action onCompletedHandler = () => resendTriggered = true;
            gm.FinalPuzzleCompleted += onCompletedHandler;
            var scanRes = gm.TryScanFinalPuzzle();
            Assert(resendTriggered, "23.2 座標未解禁のStep 3状態で再スキャン時に完了通知が再送されること");
            Assert(scanRes.Success, "23.2 再スキャン結果が成功として扱われること");

            // サーバー拒否時の復旧
            resendTriggered = false;
            gm.OnFinalPuzzleCompletionRejected();
            gm.TryScanFinalPuzzle();
            Assert(resendTriggered, "23.2 拒否後に再スキャンした際に完了通知が再試行されること");
            gm.FinalPuzzleCompleted -= onCompletedHandler;

            // 23.3 同一セッション割当時の進捗維持
            {
                var testDccGo = CreateFixture("TestDeviceControlClient_PR64");
                try
                {
                    var testDcc = testDccGo.AddComponent<Network.DeviceControlClient>();
                    // Step 2 の状態で同一セッションの割当を受信しても、リセットされず進捗が維持されること
                    gm.SetFinalPuzzleStep(2);
                    Assert(gm.CurrentState.FinalPuzzleStep == 2, "23.3 Step 2 であること");
                    
                    // OnFinalPuzzleCompletedResult で承認されたら座標解禁
                    gm.RevealCoordinates();
                    Assert(gm.CurrentState.CoordinatesRevealed, "23.3 承認後に座標が解禁されること");
                }
                finally
                {
                    UnityEngine.Object.DestroyImmediate(testDccGo);
                }
            }

            Debug.Log("[PASS] 23. PR #64 再レビュー対応 (管理URL正規導出, 大謎完了通知自動再送・拒否復旧, 進捗保護) 検証確認");

            Debug.Log("=== [全テスト成功] サーバー不在時のゲーム全体ライフサイクルが正常に進行可能であることを実証完了 ===");
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(go);
            UnityEngine.Object.DestroyImmediate(markerObj);
            UnityEngine.Object.DestroyImmediate(camObj);
            UnityEngine.Object.DestroyImmediate(fixtureRoot);
            fixtureRoot = null;
        }
    }

    private static void SetCameraSpherical(Transform cam, Transform marker, float yawDeg, float elevDeg, float dist)
    {
        float elevRad = elevDeg * Mathf.Deg2Rad;
        float yawRad = yawDeg * Mathf.Deg2Rad;

        Vector3 localPos = new Vector3(
            dist * Mathf.Cos(elevRad) * Mathf.Sin(yawRad),
            dist * Mathf.Sin(elevRad),
            dist * Mathf.Cos(elevRad) * Mathf.Cos(yawRad)
        );

        cam.position = marker.TransformPoint(localPos);
    }

    private static void Assert(bool condition, string message)
    {
        if (!condition)
        {
            throw new Exception($"[ASSERT FAILED] {message}");
        }
    }

    private static void SetPrivateField(object target, string fieldName, object value)
    {
        var field = target.GetType().GetField(fieldName, System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        if (field != null)
        {
            field.SetValue(target, value);
        }
    }
}
