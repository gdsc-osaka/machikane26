using NAudio.CoreAudioApi;
using System.Globalization;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using DotNetEnv;

namespace Machikane26Sound
{
    internal class Program
    {
        private const string warningSoundPath = "warning.wav";
        private const string successSoundPath = "success.wav";
        private const string teamSuccessSoundPath = "success_team_noise_remove.wav";
        private const string allSuccessSoundPath = "success_all.wav";
        private const string stopWave1SoundPath = "stopwave1.wav";
        private const string normalBgmPath = "bgm_normal.wav";
        private const string warningBgmPath = "bgm_warning.wav";

        private const int WarningLoudVolume = 100;
        private const int WarningQuietVolume = 60;
        private const int SuccessVolume = 100;
        private const int AllSuccessVolume = 100;
        private const int StopWaveVolume = 25;
        private const int NormalBgmVolume = 30;
        private const int WarningBgmVolume = 30;

        private const int MaxMessageBytes = 1 << 20;
        private static readonly TimeSpan ReconnectDelay = TimeSpan.FromSeconds(2);
        // Outlives connections: the Server is the same after a reconnect.
        private static readonly ServerClock Clock = new();

        static async Task Main()
        {
            MMDevice userSelectDevice = SoundManager.GetUserSelectDevice();

            Env.Load();
            var uri = new Uri(Environment.GetEnvironmentVariable("GAME_SERVER_URL")
                ?? throw new InvalidOperationException("GAME_SERVER_URL is not set"));

            using var sound = new SoundManager(userSelectDevice, TimeSpan.FromMilliseconds(OutputOffsetMilliseconds()), Clock);
            BgmPlayer? bgm = TryStartBgm(sound);
            SoundTrack stopWaveIntro = SoundTrack.Render(sound.Format, (stopWave1SoundPath, StopWaveVolume));
            var effects = new EffectPlayer(
                sound,
                bgm,
                warning: SoundTrack.Render(sound.Format, [
                    .. Enumerable.Repeat((warningSoundPath, WarningLoudVolume), 2),
                    .. Enumerable.Repeat((warningSoundPath, WarningQuietVolume), 6),
                ]),
                success: SoundTrack.Render(sound.Format, (teamSuccessSoundPath, SuccessVolume)),
                allSuccess: SoundTrack.Render(sound.Format, (allSuccessSoundPath, AllSuccessVolume)),
                stopWave: SoundTrack.Concat(
                    stopWaveIntro,
                    SoundTrack.Render(sound.Format, [.. Enumerable.Repeat((successSoundPath, StopWaveVolume), 6)])),
                stopWaveSuccessOffset: stopWaveIntro.Duration);
            Console.WriteLine($"Output latency: {sound.OutputLatency.TotalMilliseconds:0} ms");

            // The Hub replays the current state on every HELLO, so reconnecting is always safe. Playback
            // already scheduled keeps its Server times while the connection is down.
            while (true)
            {
                try
                {
                    await RunConnection(uri, effects);
                }
                // Whatever ends a connection, the venue PC must keep trying rather than exit.
                catch (Exception exception)
                {
                    Console.WriteLine($"{FormatTime(Clock.UtcNow)} Connection lost: {exception.Message}");
                }
                await Task.Delay(ReconnectDelay);
            }
        }

        public static string FormatTime(DateTimeOffset time) =>
            time.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture);

        private static double OutputOffsetMilliseconds() =>
            double.TryParse(Environment.GetEnvironmentVariable("SOUND_OUTPUT_OFFSET_MS"), NumberStyles.Float,
                CultureInfo.InvariantCulture, out double value) ? value : 0;

        private static BgmPlayer? TryStartBgm(SoundManager sound)
        {
            SoundTrack normal;
            try
            {
                normal = SoundTrack.Render(sound.Format, (normalBgmPath, NormalBgmVolume));
            }
            catch (Exception exception)
            {
                Console.WriteLine($"{FormatTime(Clock.UtcNow)} [bgm] Failed to load {normalBgmPath}: {exception.Message}");
                return null;
            }

            SoundTrack warning;
            try
            {
                warning = SoundTrack.Render(sound.Format, (warningBgmPath, WarningBgmVolume));
            }
            catch (Exception exception)
            {
                Console.WriteLine($"{FormatTime(Clock.UtcNow)} [bgm] Failed to load {warningBgmPath}: {exception.Message}");
                return null;
            }

            try
            {
                return sound.StartBgm(normal, warning);
            }
            catch (Exception exception)
            {
                Console.WriteLine($"{FormatTime(Clock.UtcNow)} [bgm] Failed to start BGM: {exception.Message}");
                return null;
            }
        }

        private static async Task RunConnection(Uri uri, EffectPlayer effects)
        {
            using var ws = new ClientWebSocket();
            await ws.ConnectAsync(uri, CancellationToken.None);
            Console.WriteLine($"{FormatTime(Clock.UtcNow)} Connected!");

            // WebSocket接続・再接続直後の最初の処理
            await CommunicateHello(ws);

            using var connection = new CancellationTokenSource();
            var timeSync = new TimeSync(Clock, ws);
            try
            {
                long lastStateVersion = -1;
                while (true)
                {
                    (string Text, double ReceivedAt)? message = await ReceiveMessage(ws);
                    if (message is not { } received) return;
                    try
                    {
                        lastStateVersion = HandleMessage(received.Text, received.ReceivedAt, effects, timeSync, connection.Token, lastStateVersion);
                    }
                    catch (Exception exception) when (exception is JsonException or InvalidOperationException or FormatException)
                    {
                        Console.WriteLine($"{FormatTime(Clock.UtcNow)} Ignored a malformed message: {exception.Message}");
                    }
                }
            }
            finally
            {
                connection.Cancel();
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
                ["timestamp"] = FormatTime(DateTimeOffset.UtcNow),
                ["payload"] = new Dictionary<string, string?>
                {
                    ["role"] = "HARDWARE",
                    ["clientId"] = "sound-pc-01",
                    ["clientVersion"] = "0.2.0",
                    ["deviceToken"] = Environment.GetEnvironmentVariable("DEVICE_TOKEN")
                }
            };

            string firstSendMessageJson = JsonSerializer.Serialize(firstSendMessage);
            await ws.SendAsync(Encoding.UTF8.GetBytes(firstSendMessageJson), WebSocketMessageType.Text, true, CancellationToken.None);
        }

        /// <summary>
        /// Joins the frames of one message and notes when it was complete, for the clock samples.
        /// Returns null when the Server closes.
        /// </summary>
        private static async Task<(string Text, double ReceivedAt)?> ReceiveMessage(WebSocket ws)
        {
            var buffer = new byte[8192];
            using var message = new MemoryStream();
            while (true)
            {
                WebSocketReceiveResult result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), CancellationToken.None);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    Console.WriteLine($"{FormatTime(Clock.UtcNow)} Closed by the Server: {result.CloseStatus} {result.CloseStatusDescription}");
                    return null;
                }
                message.Write(buffer, 0, result.Count);
                if (message.Length > MaxMessageBytes) throw new InvalidDataException("A message exceeded the size limit");
                if (result.EndOfMessage) return (Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length), ServerClock.Monotonic());
            }
        }

        /// <returns>The highest Hub stateVersion seen on this connection.</returns>
        private static long HandleMessage(string raw, double receivedMonotonic, EffectPlayer effects, TimeSync timeSync,
            CancellationToken connection, long lastStateVersion)
        {
            DateTimeOffset receivedAt = Clock.UtcNow;
            using JsonDocument document = JsonDocument.Parse(raw);
            JsonElement root = document.RootElement;
            string? type = root.TryGetProperty("type", out JsonElement typeElement) && typeElement.ValueKind == JsonValueKind.String
                ? typeElement.GetString() : null;
            long? stateVersion = root.TryGetProperty("stateVersion", out JsonElement versionElement)
                && versionElement.ValueKind == JsonValueKind.Number ? versionElement.GetInt64() : null;
            JsonElement payload = root.TryGetProperty("payload", out JsonElement payloadElement)
                && payloadElement.ValueKind == JsonValueKind.Object ? payloadElement : default;

            if (timeSync.Handle(root, type, receivedMonotonic)) return lastStateVersion;

            switch (type)
            {
                case "CLIENT_HELLO_RESULT":
                    bool accepted = payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty("accepted", out JsonElement value)
                        && value.ValueKind == JsonValueKind.True;
                    Console.WriteLine($"{FormatTime(receivedAt)} HELLO {(accepted ? "accepted" : "rejected")}");
                    // The Hub answers TIME_SYNC only after HELLO.
                    if (accepted) timeSync.Start(connection);
                    break;

                case "STATE_SYNC":
                    // The Hub can publish a snapshot ahead of the event that produced it, so only snapshots
                    // are ordered by version. Events are one-shots and are never dropped this way.
                    if (stateVersion < lastStateVersion)
                    {
                        Console.WriteLine($"{FormatTime(receivedAt)} Ignored a stale STATE_SYNC (stateVersion {stateVersion})");
                        break;
                    }
                    ApplySnapshot(payload, effects, receivedAt);
                    break;

                case "INTERFERENCE_STARTED":
                    DateTimeOffset effectAt = ReadTime(payload, "effectAt") ?? receivedAt;
                    Console.WriteLine($"{FormatTime(receivedAt)} Received {type}: effectAt {FormatTime(effectAt)}");
                    effects.PlayWarning(effectAt);
                    break;

                case "INTERFERENCE_COMPLETED":
                    Console.WriteLine($"{FormatTime(receivedAt)} Received {type}");
                    effects.PlaySuccess();
                    break;

                case "STOP_WAVE_EFFECT_STARTED":
                    if (ReadTime(payload, "startedAt") is { } startedAt && ReadTime(payload, "endsAt") is { } endsAt && endsAt > startedAt)
                    {
                        Console.WriteLine($"{FormatTime(receivedAt)} Received {type}: {FormatTime(startedAt)} - {FormatTime(endsAt)}");
                        effects.SyncStopWave(startedAt, endsAt);
                    }
                    break;

                case "ERROR":
                    string? code = payload.ValueKind == JsonValueKind.Object && payload.TryGetProperty("code", out JsonElement codeElement)
                        ? codeElement.ToString() : null;
                    Console.WriteLine($"{FormatTime(receivedAt)} Server error: {code}");
                    break;

                case "INTERFERENCE_ALL_TEAMS_COMPLETED":
                    DateTimeOffset dimAt = ReadTime(payload, "effectAt") ?? receivedAt;
                    Console.WriteLine($"{FormatTime(receivedAt)} Received {type}: effectAt {FormatTime(dimAt)}");
                    effects.PlayAllSuccess(dimAt);
                    break;

                default:
                    Console.WriteLine($"{FormatTime(receivedAt)} Received {type}");
                    break;
            }
            return stateVersion is { } version ? Math.Max(lastStateVersion, version) : lastStateVersion;
        }

        /// <summary>
        /// A complete snapshot: a STOP_WAVE entry keeps or restores the reservation at its original times,
        /// and its absence cancels it. The warning light picks the BGM; the dim is an LED state with no sound.
        /// </summary>
        private static void ApplySnapshot(JsonElement payload, EffectPlayer effects, DateTimeOffset receivedAt)
        {
            if (payload.ValueKind != JsonValueKind.Object
                || !payload.TryGetProperty("activeEffects", out JsonElement activeEffects)
                || activeEffects.ValueKind != JsonValueKind.Array) return;

            bool warningLight = false;
            (DateTimeOffset startedAt, DateTimeOffset endsAt)? stopWave = null;
            foreach (JsonElement effect in activeEffects.EnumerateArray())
            {
                if (effect.ValueKind != JsonValueKind.Object || !effect.TryGetProperty("effectType", out JsonElement effectType)
                    || effectType.ValueKind != JsonValueKind.String) continue;
                switch (effectType.GetString())
                {
                    case "INTERFERENCE_WARNING_LIGHT":
                        warningLight = true;
                        break;
                    case "STOP_WAVE" when ReadTime(effect, "startedAt") is { } startedAt && ReadTime(effect, "endsAt") is { } endsAt && endsAt > startedAt:
                        stopWave ??= (startedAt, endsAt);
                        break;
                }
            }

            Console.WriteLine($"{FormatTime(receivedAt)} STATE_SYNC: warning light {(warningLight ? "on" : "off")}");
            effects.SyncWarningLight(warningLight, receivedAt);
            if (stopWave is { } wave)
            {
                Console.WriteLine($"{FormatTime(receivedAt)} STATE_SYNC: stop wave {FormatTime(wave.startedAt)} - {FormatTime(wave.endsAt)}");
                effects.SyncStopWave(wave.startedAt, wave.endsAt);
            }
            else
            {
                Console.WriteLine($"{FormatTime(receivedAt)} STATE_SYNC: no stop wave");
                effects.ClearStopWave();
            }
        }

        internal static DateTimeOffset? ReadTime(JsonElement element, string name)
        {
            if (element.ValueKind != JsonValueKind.Object || !element.TryGetProperty(name, out JsonElement value)
                || value.ValueKind != JsonValueKind.String) return null;
            return DateTimeOffset.TryParse(value.GetString(), CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out DateTimeOffset time) ? time : null;
        }
    }
}
