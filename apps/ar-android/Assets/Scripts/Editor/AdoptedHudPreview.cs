using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading.Tasks;
using UnityEditor;
using UnityEngine;

/// Editor-only companion browser; never contacts the game Server or modifies game state.
[InitializeOnLoad]
public static class AdoptedHudPreview
{
    private static HttpListener listener;
    private static volatile string state = "{\"active\":false,\"elapsed\":0,\"duration\":15}";
    static AdoptedHudPreview()
    {
        AdoptedStopWaveHud.PreviewStateChanged += json => state = json;
        AssemblyReloadEvents.beforeAssemblyReload += Stop;
        EditorApplication.quitting += Stop;
    }

    [MenuItem("Assets/MachikaneAR/Open Adopted Stop Wave Preview")]
    public static void Open()
    {
        Stop();
        var reserve = new TcpListener(IPAddress.Loopback, 0);
        reserve.Start();
        int port = ((IPEndPoint)reserve.LocalEndpoint).Port;
        reserve.Stop();
        string root = Path.GetFullPath(Path.Combine(Application.streamingAssetsPath, "StopWaveHUD"));
        var server = new HttpListener();
        server.Prefixes.Add($"http://127.0.0.1:{port}/");
        try { server.Start(); }
        catch (Exception) { server.Close(); Debug.LogError("Could not start loopback HUD preview."); return; }
        listener = server;
        _ = Serve(server, root);
        Application.OpenURL($"http://127.0.0.1:{port}/index.html");
    }

    private static async Task Serve(HttpListener server, string root)
    {
        while (server.IsListening)
        {
            HttpListenerContext context;
            try { context = await server.GetContextAsync(); }
            catch (Exception) { return; }
            try
            {
                string relative = Uri.UnescapeDataString(context.Request.Url.AbsolutePath).TrimStart('/');
                byte[] body;
                if (relative == "state")
                {
                    context.Response.ContentType = "application/json";
                    body = Encoding.UTF8.GetBytes(state);
                }
                else
                {
                    string path = Path.GetFullPath(Path.Combine(root, relative));
                    if (!path.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !File.Exists(path))
                    { context.Response.StatusCode = 404; context.Response.Close(); continue; }
                    if (relative == "index.html")
                    {
                        // Preview glue is response-only; the adopted package itself stays identical.
                        string html = File.ReadAllText(path) + "<script>setInterval(async()=>{try{window.updateStopWave(await(await fetch('/state',{cache:'no-store'})).json())}catch(e){}},100)</script>";
                        body = Encoding.UTF8.GetBytes(html);
                        context.Response.ContentType = "text/html; charset=utf-8";
                    }
                    else
                    {
                        body = File.ReadAllBytes(path);
                        context.Response.ContentType = path.EndsWith(".js") ? "text/javascript" : "image/png";
                    }
                }
                context.Response.Headers["Cache-Control"] = "no-store";
                context.Response.ContentLength64 = body.Length;
                await context.Response.OutputStream.WriteAsync(body, 0, body.Length);
            }
            catch (Exception) { }
            finally { context.Response.Close(); }
        }
    }

    private static void Stop()
    {
        listener?.Close();
        listener = null;
    }
}
