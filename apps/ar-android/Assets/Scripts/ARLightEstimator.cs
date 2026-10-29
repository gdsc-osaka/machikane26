using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.XR.ARFoundation;

public class ARLightEstimator : MonoBehaviour
{
    [SerializeField]
    private ARCameraManager cameraManager;

    [SerializeField]
    private Light directionalLight;

    private void OnEnable()
    {
        if (cameraManager == null)
        {
            cameraManager = GetComponent<ARCameraManager>() ?? FindAnyObjectByType<ARCameraManager>();
        }
        if (directionalLight == null)
        {
            directionalLight = GetComponent<Light>() ?? FindAnyObjectByType<Light>();
        }

        if (cameraManager != null)
        {
            cameraManager.frameReceived += OnFrameReceived;
        }
    }

    private void OnDisable()
    {
        if (cameraManager != null)
        {
            cameraManager.frameReceived -= OnFrameReceived;
        }
    }

    private void OnFrameReceived(ARCameraFrameEventArgs args)
    {
        ARLightEstimationData lightData = args.lightEstimation;

        if (directionalLight == null) return;

        // 1. メインライトの向き
        if (lightData.mainLightDirection.HasValue)
        {
            // 光源の照射方向に向ける
            directionalLight.transform.rotation = Quaternion.LookRotation(lightData.mainLightDirection.Value);
        }

        // 2. メインライトの色
        if (lightData.mainLightColor.HasValue)
        {
            directionalLight.color = lightData.mainLightColor.Value;
        }
        else if (lightData.colorCorrection.HasValue)
        {
            // mainLightColor がない場合は colorCorrection を使用
            directionalLight.color = lightData.colorCorrection.Value;
        }

        // 3. メインライトの明るさ（強度）
        if (lightData.averageMainLightBrightness.HasValue)
        {
            directionalLight.intensity = lightData.averageMainLightBrightness.Value;
        }
        else if (lightData.averageBrightness.HasValue)
        {
            directionalLight.intensity = lightData.averageBrightness.Value;
        }

        // 4. 色温度（色温度モードを使用している場合）
        if (lightData.averageColorTemperature.HasValue)
        {
            directionalLight.useColorTemperature = true;
            directionalLight.colorTemperature = lightData.averageColorTemperature.Value;
        }

        // 5. 球面調和関数（環境光 / Ambient Light）
        if (lightData.ambientSphericalHarmonics.HasValue)
        {
            RenderSettings.ambientMode = AmbientMode.Skybox;
            RenderSettings.ambientProbe = lightData.ambientSphericalHarmonics.Value;
        }
    }
}
