using UnityEngine;

namespace Tracking
{
    public class CameraMotionTracker
    {
        private Vector3 prevPosition;
        private Quaternion prevRotation;
        private bool isInitialized = false;

        public float Velocity { get; private set; } = 0f;       // 平滑化された移動速度 (m/s)
        public float AngularVelocity { get; private set; } = 0f; // 平滑化された回転速度 (deg/s)
        public float Motion { get; private set; } = 0f;          // 運動マスキング係数 (0.0〜1.0)

        public void Reset()
        {
            isInitialized = false;
            Velocity = 0f;
            AngularVelocity = 0f;
            Motion = 0f;
        }

        public void Update(Transform cameraTransform, float dt, TrackingParameters parameters)
        {
            if (cameraTransform == null || dt <= 0.0001f) return;

            Vector3 currentPos = cameraTransform.position;
            Quaternion currentRot = cameraTransform.rotation;

            if (!isInitialized)
            {
                prevPosition = currentPos;
                prevRotation = currentRot;
                isInitialized = true;
                Velocity = 0f;
                AngularVelocity = 0f;
                Motion = 0f;
                return;
            }

            float rawV = Vector3.Distance(currentPos, prevPosition) / dt;
            float rawW = Quaternion.Angle(currentRot, prevRotation) / dt;

            prevPosition = currentPos;
            prevRotation = currentRot;

            float alpha = 1.0f - Mathf.Exp(-dt / Mathf.Max(parameters.emaTime, 0.001f));
            Velocity = Mathf.Lerp(Velocity, rawV, alpha);
            AngularVelocity = Mathf.Lerp(AngularVelocity, rawW, alpha);

            float motionV = Mathf.InverseLerp(parameters.vMin, parameters.vFull, Velocity);
            float motionW = Mathf.InverseLerp(parameters.wMin, parameters.wFull, AngularVelocity);

            Motion = Mathf.Clamp01(Mathf.Max(motionV, motionW));
        }
    }
}
