using NAudio.CoreAudioApi;
using System.Runtime.InteropServices;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace Machikane26Sound
{
    internal class Program
    {
        private const string warningSoundPath = "warning.wav";
        private const string successSoundPath = "success.wav";

        const int SW_HIDE = 0;
        const int SW_SHOWNORMAL = 1;

        [DllImport("kernel32.dll")]
        static extern IntPtr GetConsoleWindow();

        [DllImport("user32.dll")]
        static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        static async Task Main()
        {
            MMDevice userSelectDevice = SoundManager.GetUserSelectDevice();

            /*
            IntPtr hwnd = GetConsoleWindow();
            ShowWindow(hwnd, SW_HIDE);
            */

            var ws = new ClientWebSocket();
            var uri = new Uri("wss://machi26.gdgoc-osaka.jp/ws?sessionId=hardware-integration-001");
            await ws.ConnectAsync(uri, CancellationToken.None);

            // WebSocket接続・再接続直後の最初の処理
            var firstSendMessage = new Dictionary<string, object>
            {
                ["type"] = "CLIENT_HELLO",
                ["payload"] = new Dictionary<string, object>
                {
                    ["role"] = "Hardware",
                    ["clientId"] = "windows-11-pro",
                    ["clientVersion"] = "0.1.0",
                    ["deviceToken"] = "AUKQKXtV1lix31bw16eF9pFWOLnEO4UbdPzsLUij96kjEbfeWpSipTrIPbQ"
                }
            };

            string firstSendMessageJson = JsonSerializer.Serialize(firstSendMessage);
            ws.SendAsync(Encoding.UTF8.GetBytes(firstSendMessageJson), WebSocketMessageType.Text, true, CancellationToken.None);

            while (true)
            {
                var buffer = new byte[1024];
                var segment = new ArraySegment<byte>(buffer);
                WebSocketReceiveResult result = await ws.ReceiveAsync(segment, CancellationToken.None);
                string message = Encoding.UTF8.GetString(buffer, 0, result.Count);
                var dict = JsonSerializer.Deserialize<Dictionary<string, string>>(message);

                var eventType = Enum.Parse<EventType>(dict["type"]);

                SoundManager.AdjustDeviceVolume(userSelectDevice);

                switch (eventType)
                {
                    case EventType.INTERFERENCE_STARTED:
                        SoundManager.Play(userSelectDevice, warningSoundPath);
                        break;

                    case EventType.STOP_WAVE_EFFECT_STARTED:
                        SoundManager.Play(userSelectDevice, successSoundPath);
                        break;
                }
            }
        }
    }

    public enum EventType
    {
        INTERFERENCE_STARTED,
        INTERFERENCE_COMPLETED,
        FINAL_TRANSMISSION_STARTED,
        STOP_WAVE_EFFECT_STARTED
    }
}