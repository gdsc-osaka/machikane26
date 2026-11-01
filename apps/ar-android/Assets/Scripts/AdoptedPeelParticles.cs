using System;
using System.Collections.Generic;
using Newtonsoft.Json;
using UnityEngine;

/// The same distance-indexed line/mesh intersections used by AdoptedPeelParticles.swift.
/// Particles originate at the advancing pattern wipe, rather than a random sphere.
public static class AdoptedPeelParticles
{
    [Serializable] private sealed class Sample { public float distance; public float[][] points; }
    [Serializable] private sealed class Layer { public float[] times; public Sample[] samples; }
    private static Dictionary<string, Layer> layers;
    private static bool triedLoading;
    private static Material particleMaterial;
    private static readonly ParticleSystem.Particle[] particles = new ParticleSystem.Particle[64];

    private static bool Load()
    {
        if (triedLoading) return layers != null && particleMaterial != null;
        triedLoading = true;
        try
        {
            var asset = Resources.Load<TextAsset>("adopted-peel-points");
            particleMaterial = Resources.Load<Material>("AdoptedPeelParticle");
            if (asset != null) layers = JsonConvert.DeserializeObject<Dictionary<string, Layer>>(asset.text);
            if (layers == null || !layers.ContainsKey("A") || !layers.ContainsKey("B") || particleMaterial == null)
                throw new InvalidOperationException("adopted particle resources are missing");
            return true;
        }
        catch (Exception e)
        {
            Debug.LogWarning("[AdoptedPeelParticles] Could not load adopted particles: " + e.Message);
            layers = null;
            return false;
        }
    }

    public static bool Prepare(ParticleSystem system)
    {
        if (system == null || !Load()) return false;
        var renderer = system.GetComponent<ParticleSystemRenderer>();
        if (renderer == null) return false;
        renderer.sharedMaterial = particleMaterial;
        system.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
        var main = system.main;
        main.playOnAwake = false;
        main.loop = true;
        main.maxParticles = particles.Length;
        main.simulationSpace = ParticleSystemSimulationSpace.Local;
        var emission = system.emission;
        emission.enabled = false;
        system.Play();
        return true;
    }

    public static int Apply(ParticleSystem system, Transform root, int step, float fraction, float distance)
    {
        if (system == null || root == null || !Load() || (step != 1 && step != 2) || fraction <= 0f || fraction >= 1f)
        {
            if (system != null) system.SetParticles(particles, 0);
            return 0;
        }
        var layer = layers[step == 1 ? "A" : "B"];
        if (layer.times == null || layer.samples == null || layer.samples.Length < 41) return 0;
        float d = float.IsNaN(distance) || float.IsInfinity(distance) ? 1.1f : Mathf.Clamp(distance, .5f, 2.5f);
        float x = (d - .5f) / .05f;
        int lo = Mathf.Clamp(Mathf.FloorToInt(x), 0, 40), hi = Mathf.Min(40, lo + 1);
        float blend = x - lo, smooth = fraction * fraction * (3f - 2f * fraction);
        Color from = step == 1 ? new Color(.39f,.88f,1f) : new Color(1f,.39f,.51f);
        Color to = step == 1 ? new Color(1f,.39f,.51f) : new Color(.71f,.43f,1f);
        var color = Color.Lerp(from, to, smooth);
        var low = layer.samples[lo].points;
        var high = layer.samples[hi].points;
        if (low == null || high == null) return 0;
        int used = 0;
        for (int i = 0; i < layer.times.Length && i < low.Length && i < high.Length && used < particles.Length; i++)
        {
            float age = (fraction - layer.times[i]) * 2.8f;
            if (age < 0f || age >= .66f) continue;
            var a = low[i] ?? high[i];
            var b = high[i] ?? low[i];
            if (a == null || b == null || a.Length < 3 || b.Length < 3) continue;
            var origin = Vector3.Lerp(new Vector3(a[0],a[1],a[2]), new Vector3(b[0],b[1],b[2]), blend);
            var normal = (origin - new Vector3(0f,-.25f,0f)).normalized;
            normal.y = Mathf.Max(.2f, normal.y);
            float phase = i * 2.39996f, q = age / .66f;
            var scatter = new Vector3(Mathf.Cos(phase)*.018f,.018f,Mathf.Sin(phase)*.018f);
            var p = origin + normal * (.001f + age * .05f) + scatter * (q*q);
            var particle = new ParticleSystem.Particle
            {
                position = system.transform.InverseTransformPoint(root.TransformPoint(p)),
                startColor = color,
                startSize = .0024f * Mathf.Max(.05f, (1f-q*q) * (.7f+(i%3)*.2f)),
                startLifetime = 1f,
                remainingLifetime = 1f
            };
            particles[used++] = particle;
        }
        system.SetParticles(particles, used);
        return used;
    }
}
