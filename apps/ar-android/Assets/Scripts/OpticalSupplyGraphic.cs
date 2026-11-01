using UnityEngine;
using UnityEngine.UI;

/// <summary>Short-lived light packets from the held wavelength nodes to the forming film.</summary>
public sealed class OpticalSupplyGraphic : MaskableGraphic
{
    private RectTransform[] nodes;
    private RectTransform film;
    private int heldMask;
    private float elapsed;
    private float fill;
    private readonly Vector3[] corners = new Vector3[4];
    private static readonly Color[] Colors = {
        ResonanceInjectorPresenter.ColorRed, ResonanceInjectorPresenter.ColorBlue,
        ResonanceInjectorPresenter.ColorYellow, ResonanceInjectorPresenter.ColorGreen
    };

    public void SetState(RectTransform[] sourceNodes, RectTransform targetFilm, int mask, float time, float filled)
    {
        nodes = sourceNodes; film = targetFilm; heldMask = mask; elapsed = time; fill = filled;
        SetVerticesDirty();
    }

    protected override void OnPopulateMesh(VertexHelper vh)
    {
        vh.Clear();
        if (heldMask == 0 || nodes == null || film == null) return;
        film.GetWorldCorners(corners);
        Vector3 lower = transform.InverseTransformPoint(corners[0]);
        Vector3 upper = transform.InverseTransformPoint(corners[2]);
        float front = Mathf.Lerp(lower.y, upper.y, Mathf.Clamp01(fill));
        int latest = Mathf.FloorToInt(elapsed / .024f);
        for (int channel = 0; channel < 4; channel++)
        {
            if ((heldMask & (1 << channel)) == 0 || channel >= nodes.Length || nodes[channel] == null) continue;
            Vector3 from = transform.InverseTransformPoint(nodes[channel].position);
            for (int emission = Mathf.Max(0, latest - 16); emission <= latest; emission++)
            {
                float age = elapsed - emission * .024f;
                float t = age / .20f;
                if (t < 0f || t > 1f) continue;
                float x = Mathf.Lerp(lower.x, upper.x, .08f + ((emission * 7) % 19) / 22f);
                Vector3 to = new Vector3(x, front, 0);
                Vector3 control = new Vector3(from.x + (to.x-from.x)*.55f + Mathf.Sin(emission*1.7f)*20f,
                    from.y + (to.y-from.y)*.30f, 0);
                Vector3 a = Bezier(from, control, to, Mathf.Max(0f, t-.12f));
                Vector3 b = Bezier(from, control, to, t);
                var glow = Colors[channel]; glow.a = .25f;
                AddLine(vh, a, b, 4f, glow);
                var bright = Color.white; bright.a = .85f;
                AddLine(vh, Bezier(from, control, to, Mathf.Max(0f,t-.035f)), b, 1f, bright);
            }
        }
    }

    private static Vector3 Bezier(Vector3 a, Vector3 b, Vector3 c, float t)
        => (1-t)*(1-t)*a + 2*(1-t)*t*b + t*t*c;

    private static void AddLine(VertexHelper vh, Vector3 a, Vector3 b, float width, Color color)
    {
        var d = b-a;
        if (d.sqrMagnitude < .0001f) return;
        var n = new Vector3(-d.y, d.x, 0).normalized * width * .5f;
        int start = vh.currentVertCount;
        var vertex = UIVertex.simpleVert; vertex.color = color;
        vertex.position = a-n; vh.AddVert(vertex);
        vertex.position = a+n; vh.AddVert(vertex);
        vertex.position = b+n; vh.AddVert(vertex);
        vertex.position = b-n; vh.AddVert(vertex);
        vh.AddTriangle(start, start+1, start+2); vh.AddTriangle(start, start+2, start+3);
    }
}
