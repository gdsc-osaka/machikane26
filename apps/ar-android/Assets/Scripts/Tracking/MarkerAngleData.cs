using System;

/// <summary>
/// マーカーとカメラ間の相対角度および距離データ
/// </summary>
[Serializable]
public struct MarkerAngleData
{
    /// <summary>
    /// 対象マーカーの画像参照名
    /// </summary>
    public string MarkerName;

    /// <summary>
    /// 現在トラッキング中かどうか
    /// </summary>
    public bool IsTracking;

    /// <summary>
    /// 方位角の生値 (-180° 〜 +180°)
    /// </summary>
    public float RawAzimuthDeg;

    /// <summary>
    /// 移動平均後の平滑化方位角 (-180° 〜 +180°)
    /// </summary>
    public float SmoothedAzimuthDeg;

    /// <summary>
    /// 仰角の生値 (-90° 〜 +90°)
    /// </summary>
    public float RawElevationDeg;

    /// <summary>
    /// 移動平均後の平滑化仰角 (-90° 〜 +90°)
    /// </summary>
    public float SmoothedElevationDeg;

    /// <summary>
    /// マーカーとカメラ間の生距離 (m)
    /// </summary>
    public float RawDistance;

    /// <summary>
    /// 移動平均後の平滑化距離 (m)
    /// </summary>
    public float SmoothedDistance;

    /// <summary>
    /// (参考) マーカー法線(+Y)との天頂角 (0° 〜 180°)
    /// </summary>
    public float PolarDeg;
}
