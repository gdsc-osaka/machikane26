using UnityEngine;

namespace Tracking
{
    public static class RelativeAngleCalculator
    {
        public struct AngleMeasurement
        {
            public float Distance;       // r (m)
            public float AzimuthDeg;     // φ (-180° 〜 +180°)
            public float ElevationDeg;   // θ (-90° 〜 +90°)
            public float ZenithDeg;      // マーカー法線(+Y)との角度 (0°〜180°)
            public Vector3 LocalCamPos;

            public override string ToString()
            {
                return $"Azimuth: {AzimuthDeg:F1}°, Elev: {ElevationDeg:F1}°, Dist: {Distance:F2}m";
            }
        }

        /// <summary>
        /// マーカーのTransformを原点・基準座標系として、カメラの相対的な方位角・仰角を計算する
        /// </summary>
        public static AngleMeasurement Measure(Transform markerTransform, Vector3 camWorldPos)
        {
            if (markerTransform == null)
            {
                return default;
            }

            Vector3 localCamPos = markerTransform.InverseTransformPoint(camWorldPos);
            float r = localCamPos.magnitude;

            if (r < 0.001f)
            {
                return new AngleMeasurement
                {
                    Distance = 0f,
                    AzimuthDeg = 0f,
                    ElevationDeg = 0f,
                    ZenithDeg = 0f,
                    LocalCamPos = localCamPos
                };
            }

            // 1. 方位角 φ (Azimuth): マーカー表面 (XZ平面) における水平回転角 (-180° 〜 +180°)
            // マーカーの上方向 (+Z) を 0°、右 (+X) を +90° とする
            float azimuthDeg = Mathf.Atan2(localCamPos.x, localCamPos.z) * Mathf.Rad2Deg;

            // 2. 仰角 θ (Elevation): マーカー平面 (XZ平面) からの角度 (0°: 水平、90°: 真上から見下ろし)
            float elevationDeg = Mathf.Asin(Mathf.Clamp(localCamPos.y / r, -1f, 1f)) * Mathf.Rad2Deg;

            // 3. マーカー法線 (+Y) からの天頂角
            float zenithDeg = Vector3.Angle(Vector3.up, localCamPos);

            return new AngleMeasurement
            {
                Distance = r,
                AzimuthDeg = azimuthDeg,
                ElevationDeg = elevationDeg,
                ZenithDeg = zenithDeg,
                LocalCamPos = localCamPos
            };
        }

        /// <summary>
        /// 目標角度との差が許容範囲内かを判定する
        /// </summary>
        public static bool IsAngleWithinTolerance(
            AngleMeasurement measurement,
            float targetAzimuth,
            float azimuthTolerance,
            float targetElevation,
            float elevationTolerance)
        {
            float azimuthDiff = Mathf.Abs(Mathf.DeltaAngle(measurement.AzimuthDeg, targetAzimuth));
            float elevationDiff = Mathf.Abs(measurement.ElevationDeg - targetElevation);

            return azimuthDiff <= azimuthTolerance && elevationDiff <= elevationTolerance;
        }
    }
}
