using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

namespace Tracking
{
    public class PlaneSnapper
    {
        private readonly ARRaycastManager raycastManager;
        private readonly ARPlaneManager planeManager;
        private readonly List<ARRaycastHit> hits = new();

        public SnapResult LastResult { get; private set; }
        public ARPlane LastSnappedPlane { get; private set; }

        public PlaneSnapper(ARRaycastManager raycastManager, ARPlaneManager planeManager)
        {
            this.raycastManager = raycastManager;
            this.planeManager = planeManager;
        }

        public SnapResult Snap(Pose rawPose, Vector3 camPos, TrackingParameters parameters)
        {
            Vector3 rawPos = rawPose.position;
            Quaternion rawRot = rawPose.rotation;
            Vector3 rawForward = rawRot * Vector3.forward;
            Vector3 toRaw = rawPos - camPos;
            float rawDist = toRaw.magnitude;

            // 平面が見つからない場合のフォールバック（傾きだけ鉛直に投影）
            Vector3 fallbackUp = Vector3.up;
            Vector3 fallbackForward = Vector3.ProjectOnPlane(rawForward, fallbackUp).normalized;
            if (fallbackForward.sqrMagnitude < 0.001f)
            {
                fallbackForward = Vector3.ProjectOnPlane(rawRot * Vector3.up, fallbackUp).normalized;
                if (fallbackForward.sqrMagnitude < 0.001f) fallbackForward = Vector3.forward;
            }
            Pose fallbackPose = new Pose(rawPos, Quaternion.LookRotation(fallbackForward, fallbackUp));

            if (rawDist < 0.05f)
            {
                LastResult = SnapResult.Unsnapped(fallbackPose);
                LastSnappedPlane = null;
                return LastResult;
            }

            Vector3 dir = toRaw / rawDist;
            // 下向き見下ろし角度の計算 (カメラから下を向く角度)
            float pitchAngle = -Mathf.Asin(Mathf.Clamp(dir.y, -1f, 1f)) * Mathf.Rad2Deg;

            // 1. Raycast によるポリゴン内交点判定 (PlaneWithinPolygon を最優先)
            hits.Clear();
            bool hasHits = false;
            if (raycastManager != null)
            {
                hasHits = raycastManager.Raycast(new Ray(camPos, dir), hits, TrackableType.PlaneWithinPolygon);

                // ポリゴン内に無い場合、見下ろし角が 20度以上ある場合のみ Infinity を限定試行
                // （角度が水平に近いと交点が奥に発散するため除外）
                if ((!hasHits || hits.Count == 0) && pitchAngle >= 20.0f)
                {
                    hasHits = raycastManager.Raycast(new Ray(camPos, dir), hits, TrackableType.PlaneWithinInfinity);
                }
            }

            if (hasHits && hits.Count > 0)
            {
                ARRaycastHit bestHit = default;
                bool foundValidHit = false;
                float minDistanceDiff = float.MaxValue;
                ARPlane bestPlane = null;

                for (int i = 0; i < hits.Count; i++)
                {
                    var hit = hits[i];
                    ARPlane plane = planeManager != null ? planeManager.GetPlane(hit.trackableId) : null;

                    bool isHorizontalUp = false;
                    if (plane != null)
                    {
                        isHorizontalUp = plane.alignment == PlaneAlignment.HorizontalUp;
                    }
                    else
                    {
                        isHorizontalUp = Vector3.Dot(hit.pose.up, Vector3.up) > 0.7f;
                    }

                    if (!isHorizontalUp) continue;

                    float distDiff = Mathf.Abs(hit.distance - rawDist);
                    if (distDiff < minDistanceDiff)
                    {
                        minDistanceDiff = distDiff;
                        bestHit = hit;
                        bestPlane = plane;
                        foundValidHit = true;
                    }
                }

                if (foundValidHit)
                {
                    float depthDiff = Mathf.Abs(bestHit.distance - rawDist);
                    float heightDiff = Mathf.Abs(bestHit.pose.position.y - rawPos.y);

                    float maxAllowedDepthDiff = Mathf.Max(parameters.snapMaxDepthDiff, parameters.snapMaxDepthRatio * rawDist);
                    bool depthOk = depthDiff <= maxAllowedDepthDiff;
                    bool heightOk = heightDiff <= parameters.snapMaxHeightDiff;

                    // 水平方向のズレも検証（交点が rawPos から離れすぎて奥へ行っていないか）
                    float horizontalDrift = Vector2.Distance(
                        new Vector2(bestHit.pose.position.x, bestHit.pose.position.z),
                        new Vector2(rawPos.x, rawPos.z)
                    );
                    bool driftOk = horizontalDrift <= Mathf.Max(parameters.snapMaxDepthDiff, 0.25f);

                    if (depthOk && heightOk && driftOk)
                    {
                        Vector3 planeUp = bestHit.pose.up;
                        if (Vector3.Dot(planeUp, Vector3.up) < 0.7f) planeUp = Vector3.up;

                        Vector3 forwardOnPlane = Vector3.ProjectOnPlane(rawForward, planeUp).normalized;
                        if (forwardOnPlane.sqrMagnitude < 0.001f)
                        {
                            forwardOnPlane = Vector3.ProjectOnPlane(rawRot * Vector3.up, planeUp).normalized;
                            if (forwardOnPlane.sqrMagnitude < 0.001f) forwardOnPlane = Vector3.forward;
                        }

                        Pose snappedPose = new Pose(bestHit.pose.position, Quaternion.LookRotation(forwardOnPlane, planeUp));

                        LastResult = new SnapResult
                        {
                            Success = true,
                            PlaneId = bestPlane != null ? bestPlane.trackableId.ToString() : bestHit.trackableId.ToString(),
                            Pose = snappedPose,
                            DepthDiff = depthDiff,
                            HeightDiff = heightDiff
                        };
                        LastSnappedPlane = bestPlane;
                        return LastResult;
                    }
                }
            }

            // 2. 垂直投影スナップ (Vertical Projection):
            // Raycast交点が奥に発散した、またはヒットしなかった場合、マーカー直下にある水平面を探し、(x, z) を維持して高さ y だけ合わせる
            if (planeManager != null)
            {
                ARPlane nearestFloorPlane = null;
                float minHeightDiff = float.MaxValue;

                foreach (var plane in planeManager.trackables)
                {
                    if (plane.alignment != PlaneAlignment.HorizontalUp) continue;

                    Vector3 planeCenter = plane.center;
                    float hDiff = Mathf.Abs(planeCenter.y - rawPos.y);

                    // 高低差が許容内 (snapMaxHeightDiff以内)
                    if (hDiff <= parameters.snapMaxHeightDiff && hDiff < minHeightDiff)
                    {
                        Vector3 localMarkerPos = plane.transform.InverseTransformPoint(rawPos);
                        // マーカーが平面ポリゴン近傍にあるか
                        if (Mathf.Abs(localMarkerPos.x) <= plane.size.x * 0.75f && Mathf.Abs(localMarkerPos.y) <= plane.size.y * 0.75f)
                        {
                            minHeightDiff = hDiff;
                            nearestFloorPlane = plane;
                        }
                    }
                }

                if (nearestFloorPlane != null)
                {
                    Vector3 planeUp = nearestFloorPlane.transform.up;
                    if (Vector3.Dot(planeUp, Vector3.up) < 0.7f) planeUp = Vector3.up;

                    Vector3 projectedPos = new Vector3(rawPos.x, nearestFloorPlane.center.y, rawPos.z);
                    Vector3 forwardOnPlane = Vector3.ProjectOnPlane(rawForward, planeUp).normalized;
                    if (forwardOnPlane.sqrMagnitude < 0.001f) forwardOnPlane = fallbackForward;

                    Pose projectedPose = new Pose(projectedPos, Quaternion.LookRotation(forwardOnPlane, planeUp));

                    LastResult = new SnapResult
                    {
                        Success = true,
                        PlaneId = nearestFloorPlane.trackableId.ToString(),
                        Pose = projectedPose,
                        DepthDiff = 0f,
                        HeightDiff = minHeightDiff
                    };
                    LastSnappedPlane = nearestFloorPlane;
                    return LastResult;
                }
            }

            // 3. スナップ不可時はフォールバック (生位置 rawPos)
            LastResult = new SnapResult
            {
                Success = false,
                PlaneId = "none",
                Pose = fallbackPose,
                DepthDiff = 0f,
                HeightDiff = 0f
            };
            LastSnappedPlane = null;
            return LastResult;
        }
    }
}
