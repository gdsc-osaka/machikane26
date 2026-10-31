using NAudio.CoreAudioApi;
using System.Net.WebSockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using System.Windows.Forms;
using DotNetEnv;

namespace Machikane26Sound
{
    internal class Program
    {
        private const string warningSoundPath = "warning.wav";
        private const string successSoundPath = "success.wav";
        private const string stopWave1SoundPath = "stopwave1.wav";

        static async Task Main()
        {
            MMDevice userSelectDevice = SoundManager.GetUserSelectDevice();

            Env.Load();

            var ws = new ClientWebSocket();
            var uri = new Uri(Environment.GetEnvironmentVariable("GAME_SERVER_URL"));
            await ws.ConnectAsync(uri, CancellationToken.None);

            Console.WriteLine("Connected!");

            // WebSocket接続・再接続直後の最初の処理
            await CommunicateHello(ws);

            while (true)
            {
                Task<Dictionary<string, object>> task = GetJsonDictionary(ws);
                Dictionary<string, object> jsonDict = await task;

                bool isParseSuccess = Enum.TryParse<EventType>(jsonDict["type"].ToString(), out EventType eventType);

                if (!isParseSuccess) continue;

                switch (eventType)
                {
                    case EventType.INTERFERENCE_STARTED:
                        const int RepeatNum100 = 2;
                        for (int i = 0; i < RepeatNum100; i++)
                        {
                            await SoundManager.Play(userSelectDevice, warningSoundPath, 100);
                        }                        

                        const int RepeatNum60 = 6;
                        for (int i = 0; i < RepeatNum60; i++)
                        {
                            await SoundManager.Play(userSelectDevice, warningSoundPath, 60);
                        }
                        break;

                    case EventType.STOP_WAVE_EFFECT_STARTED:
                        await SoundManager.Play(userSelectDevice, stopWave1SoundPath, 25);
                        for (int i = 0; i < 6; i++)
                        {
                            await SoundManager.Play(userSelectDevice, successSoundPath, 25);
                        }
                        break;
                }

                Console.WriteLine($"{DateTime.Now:yyyy/MM/dd-HH:mm:ss} Received an event: {eventType}");
            }
        }

        private static async Task CommunicateHello(WebSocket ws)
        {
            var firstSendMessage = new Dictionary<string, object?>()
            {
                ["protocolVersion"] = "0.1",
                ["type"] = "CLIENT_HELLO",
                ["requestId"] = Guid.NewGuid(),
                ["sessionId"] = null,
                ["teamId"] = null,
                ["timestamp"] = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
                ["payload"] = new Dictionary<string, string>
                {
                    ["role"] = "HARDWARE",
                    ["clientId"] = "sound-pc-01",
                    ["clientVersion"] = "0.1.0",
                    ["deviceToken"] = Environment.GetEnvironmentVariable("DEVICE_TOKEN")
                }
            };

            string firstSendMessageJson = JsonSerializer.Serialize(firstSendMessage);
            await ws.SendAsync(Encoding.UTF8.GetBytes(firstSendMessageJson), WebSocketMessageType.Text, true, CancellationToken.None);
        }

        private static async Task<Dictionary<string, object>> GetJsonDictionary(WebSocket ws)
        {
            var buffer = new byte[1024];
            var segment = new ArraySegment<byte>(buffer);
            WebSocketReceiveResult result = await ws.ReceiveAsync(segment, CancellationToken.None);
            string message = Encoding.UTF8.GetString(buffer, 0, result.Count);
            var dict = JsonSerializer.Deserialize<Dictionary<string, object>>(message);

            return dict;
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