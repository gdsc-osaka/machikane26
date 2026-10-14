using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// 角度（-180°〜+180° または 0°〜360°）の急激な変化を防ぎ、
/// -180°/+180°の境界でも破綻しない円周移動平均 (Circular Moving Average) を計算するクラス。
/// </summary>
public class AngleMovingAverage
{
    private readonly int windowSize;
    private readonly Queue<float> samples = new();

    public int Count => samples.Count;
    public int WindowSize => windowSize;

    public AngleMovingAverage(int windowSize = 10)
    {
        this.windowSize = Mathf.Max(1, windowSize);
    }

    /// <summary>
    /// 角度（度単位）のサンプルを追加する
    /// </summary>
    public void AddSample(float angleDeg)
    {
        if (samples.Count >= windowSize)
        {
            samples.Dequeue();
        }
        samples.Enqueue(angleDeg);
    }

    /// <summary>
    /// 現在の円周平均角度 (-180° 〜 +180°) を返す
    /// </summary>
    public float CurrentAverage
    {
        get
        {
            if (samples.Count == 0) return 0f;

            float sumSin = 0f;
            float sumCos = 0f;

            foreach (var angle in samples)
            {
                float rad = angle * Mathf.Deg2Rad;
                sumSin += Mathf.Sin(rad);
                sumCos += Mathf.Cos(rad);
            }

            if (Mathf.Abs(sumSin) < 1e-6f && Mathf.Abs(sumCos) < 1e-6f)
            {
                return 0f;
            }

            return Mathf.Atan2(sumSin, sumCos) * Mathf.Rad2Deg;
        }
    }

    /// <summary>
    /// バッファをクリアする
    /// </summary>
    public void Clear()
    {
        samples.Clear();
    }
}

/// <summary>
/// 浮動小数点数（距離など）の単純移動平均を計算するクラス。
/// </summary>
public class FloatMovingAverage
{
    private readonly int windowSize;
    private readonly Queue<float> samples = new();
    private float sum = 0f;

    public int Count => samples.Count;
    public int WindowSize => windowSize;

    public FloatMovingAverage(int windowSize = 10)
    {
        this.windowSize = Mathf.Max(1, windowSize);
    }

    /// <summary>
    /// サンプルを追加する
    /// </summary>
    public void AddSample(float value)
    {
        if (samples.Count >= windowSize)
        {
            sum -= samples.Dequeue();
        }
        samples.Enqueue(value);
        sum += value;
    }

    /// <summary>
    /// 現在の平均値を返す
    /// </summary>
    public float CurrentAverage => samples.Count > 0 ? sum / samples.Count : 0f;

    /// <summary>
    /// バッファをクリアする
    /// </summary>
    public void Clear()
    {
        samples.Clear();
        sum = 0f;
    }
}

/// <summary>
/// マーカー1つに対する角度・距離の移動平均フィルタをまとめて管理するクラス。
/// </summary>
public class MarkerAngleSmoother
{
    private readonly AngleMovingAverage azimuthFilter;
    private readonly AngleMovingAverage elevationFilter;
    private readonly FloatMovingAverage distanceFilter;

    public MarkerAngleSmoother(int windowSize = 10)
    {
        azimuthFilter = new AngleMovingAverage(windowSize);
        elevationFilter = new AngleMovingAverage(windowSize);
        distanceFilter = new FloatMovingAverage(windowSize);
    }

    /// <summary>
    /// 観測値（生の方位角・仰角・距離）をフィルタに追加する
    /// </summary>
    public void AddSample(float azimuthDeg, float elevationDeg, float distance)
    {
        azimuthFilter.AddSample(azimuthDeg);
        elevationFilter.AddSample(elevationDeg);
        distanceFilter.AddSample(distance);
    }

    public float SmoothedAzimuth => azimuthFilter.CurrentAverage;
    public float SmoothedElevation => elevationFilter.CurrentAverage;
    public float SmoothedDistance => distanceFilter.CurrentAverage;

    /// <summary>
    /// 蓄積されたサンプルをリセットする
    /// </summary>
    public void Reset()
    {
        azimuthFilter.Clear();
        elevationFilter.Clear();
        distanceFilter.Clear();
    }
}
