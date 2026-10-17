using System;
using System.Collections.Generic;
using UnityEngine;

namespace Tracking
{
    public class ObservationBuffer
    {
        public struct Sample
        {
            public Vector3 Position;
            public Quaternion Rotation;
            public float Yaw;
            public float Timestamp;

            public Sample(Vector3 pos, Quaternion rot, float yaw, float time)
            {
                Position = pos;
                Rotation = rot;
                Yaw = yaw;
                Timestamp = time;
            }
        }

        private readonly List<Sample> buffer = new();
        private readonly List<Sample> candidates = new();

        public int SampleCount => buffer.Count;
        public int CandidateCount => candidates.Count;
        public int SpikeDiscardCount { get; private set; } = 0;

        public bool HasTarget => buffer.Count >= minRequiredSamples;
        public Pose TargetPose { get; private set; }
        public bool IsTargetStable { get; private set; }

        private int minRequiredSamples = 5;

        // 計算用の作業バッファ
        private readonly List<float> xCoords = new();
        private readonly List<float> yCoords = new();
        private readonly List<float> zCoords = new();

        public void Clear()
        {
            buffer.Clear();
            candidates.Clear();
            IsTargetStable = false;
        }

        public void Add(Pose snappedPose, float currentTime, TrackingParameters parameters)
        {
            minRequiredSamples = parameters.minSamples;

            float yaw = snappedPose.rotation.eulerAngles.y;
            Sample newSample = new Sample(snappedPose.position, snappedPose.rotation, yaw, currentTime);

            PruneOldSamples(currentTime, parameters);

            // バッファが古くなって減少し、候補が存在する場合は速やかに候補を採用
            if (buffer.Count < parameters.minSamples && candidates.Count >= parameters.minSamples)
            {
                buffer.Clear();
                buffer.AddRange(candidates);
                candidates.Clear();
                UpdateTarget(parameters);
                return;
            }

            if (buffer.Count >= parameters.minSamples)
            {
                Vector3 currentMedian = CalculateMedianPosition(buffer);
                float distToMedian = Vector3.Distance(newSample.Position, currentMedian);

                if (distToMedian > parameters.spikeThreshold)
                {
                    // スパイク候補に追加
                    SpikeDiscardCount++;
                    candidates.Add(newSample);

                    // 候補バッファが安定、または候補が minSamples 件以上一貫してまとまっている場合
                    if (CheckStability(candidates, parameters) || (candidates.Count >= parameters.minSamples && CheckCandidateConsistency(candidates, parameters)))
                    {
                        // 観測全体がシフトした（再ローカライズや初期推定収束）と判定してバッファを置き換える
                        buffer.Clear();
                        buffer.AddRange(candidates);
                        candidates.Clear();
                    }
                    UpdateTarget(parameters);
                    return;
                }
            }

            // 通常の観測
            buffer.Add(newSample);
            if (candidates.Count > 0)
            {
                candidates.Clear();
            }

            if (buffer.Count > parameters.bufferSize)
            {
                buffer.RemoveAt(0);
            }

            UpdateTarget(parameters);
        }

        private void PruneOldSamples(float currentTime, TrackingParameters parameters)
        {
            float bufferCutoff = currentTime - parameters.bufferWindow;
            while (buffer.Count > 0 && buffer[0].Timestamp < bufferCutoff)
            {
                buffer.RemoveAt(0);
            }

            float candidateCutoff = currentTime - parameters.candidateTimeout;
            while (candidates.Count > 0 && candidates[0].Timestamp < candidateCutoff)
            {
                candidates.RemoveAt(0);
            }
        }

        private void UpdateTarget(TrackingParameters parameters)
        {
            if (buffer.Count < parameters.minSamples)
            {
                IsTargetStable = false;
                return;
            }

            Vector3 medianPos = CalculateMedianPosition(buffer);
            Quaternion meanRot = CalculateMeanRotation(buffer);

            TargetPose = new Pose(medianPos, meanRot);
            IsTargetStable = CheckStability(buffer, parameters);
        }

        private Vector3 CalculateMedianPosition(List<Sample> list)
        {
            if (list.Count == 0) return Vector3.zero;

            xCoords.Clear();
            yCoords.Clear();
            zCoords.Clear();

            for (int i = 0; i < list.Count; i++)
            {
                xCoords.Add(list[i].Position.x);
                yCoords.Add(list[i].Position.y);
                zCoords.Add(list[i].Position.z);
            }

            xCoords.Sort();
            yCoords.Sort();
            zCoords.Sort();

            int mid = list.Count / 2;
            float medX = (list.Count % 2 != 0) ? xCoords[mid] : (xCoords[mid - 1] + xCoords[mid]) * 0.5f;
            float medY = (list.Count % 2 != 0) ? yCoords[mid] : (yCoords[mid - 1] + yCoords[mid]) * 0.5f;
            float medZ = (list.Count % 2 != 0) ? zCoords[mid] : (zCoords[mid - 1] + zCoords[mid]) * 0.5f;

            return new Vector3(medX, medY, medZ);
        }

        private Quaternion CalculateMeanRotation(List<Sample> list)
        {
            if (list.Count == 0) return Quaternion.identity;

            // 最新の姿勢を基準として、Forward と Up ベクトルの平均を求める
            Vector3 avgForward = Vector3.zero;
            Vector3 avgUp = Vector3.zero;

            for (int i = 0; i < list.Count; i++)
            {
                avgForward += list[i].Rotation * Vector3.forward;
                avgUp += list[i].Rotation * Vector3.up;
            }

            avgForward.Normalize();
            avgUp.Normalize();

            if (avgForward.sqrMagnitude < 0.001f || avgUp.sqrMagnitude < 0.001f)
            {
                float targetYaw = CalculateCircularMeanYaw(list);
                return Quaternion.Euler(0f, targetYaw, 0f);
            }

            return Quaternion.LookRotation(avgForward, avgUp);
        }

        private float CalculateCircularMeanYaw(List<Sample> list)
        {
            if (list.Count == 0) return 0f;

            float sumSin = 0f;
            float sumCos = 0f;

            for (int i = 0; i < list.Count; i++)
            {
                float rad = list[i].Yaw * Mathf.Deg2Rad;
                sumSin += Mathf.Sin(rad);
                sumCos += Mathf.Cos(rad);
            }

            float meanRad = Mathf.Atan2(sumSin, sumCos);
            float deg = meanRad * Mathf.Rad2Deg;
            if (deg < 0f) deg += 360f;
            return deg;
        }

        private bool CheckCandidateConsistency(List<Sample> list, TrackingParameters parameters)
        {
            // 候補同士のばらつきが十分小さいか (手持ちでのシフト受け入れ判定)
            Vector3 candidateMedian = CalculateMedianPosition(list);
            float maxAllowedDist = parameters.stableRadius * 1.5f;

            for (int i = 0; i < list.Count; i++)
            {
                if (Vector3.Distance(list[i].Position, candidateMedian) > maxAllowedDist)
                {
                    return false;
                }
            }
            return true;
        }

        public bool CheckStability(List<Sample> list, TrackingParameters parameters)
        {
            if (list.Count < parameters.stableMinSamples) return false;

            float duration = list[list.Count - 1].Timestamp - list[0].Timestamp;
            if (duration < parameters.stableMinDuration) return false;

            Vector3 medianPos = CalculateMedianPosition(list);
            float targetYaw = CalculateCircularMeanYaw(list);

            for (int i = 0; i < list.Count; i++)
            {
                if (Vector3.Distance(list[i].Position, medianPos) > parameters.stableRadius)
                {
                    return false;
                }

                float yawDiff = Mathf.Abs(Mathf.DeltaAngle(list[i].Yaw, targetYaw));
                if (yawDiff > parameters.stableYawRange)
                {
                    return false;
                }
            }

            return true;
        }
    }
}
