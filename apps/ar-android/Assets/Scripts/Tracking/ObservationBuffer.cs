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
            public float Yaw;
            public float Timestamp;

            public Sample(Vector3 pos, float yaw, float time)
            {
                Position = pos;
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
            Sample newSample = new Sample(snappedPose.position, yaw, currentTime);

            PruneOldSamples(currentTime, parameters);

            if (buffer.Count >= parameters.minSamples)
            {
                Vector3 currentMedian = CalculateMedianPosition(buffer);
                float distToMedian = Vector3.Distance(newSample.Position, currentMedian);

                if (distToMedian > parameters.spikeThreshold)
                {
                    // スパイク候補に追加
                    SpikeDiscardCount++;
                    candidates.Add(newSample);

                    if (CheckStability(candidates, parameters))
                    {
                        // 候補バッファが安定したため、観測全体が跳んだと判定してバッファを置き換える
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
            float targetYaw = CalculateCircularMeanYaw(buffer);

            TargetPose = new Pose(medianPos, Quaternion.Euler(0f, targetYaw, 0f));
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
