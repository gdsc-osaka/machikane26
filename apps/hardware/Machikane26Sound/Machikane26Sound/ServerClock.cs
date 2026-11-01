using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace Machikane26Sound
{
    /// <summary>
    /// The Server's clock as seen from this PC (message-catalog 2.7). Every effect time comes from the
    /// Server, and a Windows clock left to itself drifts by hundreds of milliseconds between syncs, so
    /// schedule against this instead. Until the first sample it is the PC clock. The receive loop adds
    /// samples while the audio thread reads it.
    /// </summary>
    internal sealed class ServerClock
    {
        /// <summary>A longer round trip says too little about the offset to use.</summary>
        public const double MaxDelaySeconds = 3;
        // The best sample is picked from this window, short enough that crystal drift stays negligible.
        private const double WindowSeconds = 120;
        // Two samples further apart than their error bounds mean the PC clock jumped.
        private const double JumpMarginSeconds = 0.02;

        private readonly record struct Sample(double Offset, double Delay, double At);

        private readonly object gate = new();
        private readonly List<Sample> samples = [];

        /// <summary>Seconds on a clock that never jumps, for send and receive times.</summary>
        public static double Monotonic() => (double)Stopwatch.GetTimestamp() / Stopwatch.Frequency;

        public DateTimeOffset UtcNow
        {
            get
            {
                lock (gate)
                {
                    return TryBest(out Sample best)
                        ? DateTimeOffset.UnixEpoch.AddTicks((long)Math.Round((Monotonic() + best.Offset) * TimeSpan.TicksPerSecond))
                        : DateTimeOffset.UtcNow;
                }
            }
        }

        /// <summary>How far the PC clock is ahead of the Server, and the error of that figure, in seconds.</summary>
        public bool TryEstimate(out double pcAhead, out double error)
        {
            lock (gate)
            {
                pcAhead = error = 0;
                if (!TryBest(out Sample best)) return false;
                pcAhead = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() / 1000.0 - (Monotonic() + best.Offset);
                error = best.Delay / 2;
                return true;
            }
        }

        /// <summary>The NTP formula. sentAt and receivedAt come from Monotonic(); false for an unusable sample.</summary>
        public bool AddSample(double sentAt, DateTimeOffset serverReceivedAt, DateTimeOffset serverSentAt, double receivedAt)
        {
            double t1 = serverReceivedAt.ToUnixTimeMilliseconds() / 1000.0, t2 = serverSentAt.ToUnixTimeMilliseconds() / 1000.0;
            // Time the Server spent between receiving and answering is not network delay.
            double delay = (receivedAt - sentAt) - (t2 - t1);
            if (!(delay >= 0 && delay <= MaxDelaySeconds)) return false;
            var sample = new Sample(((t1 - sentAt) + (t2 - receivedAt)) / 2, delay, receivedAt);
            lock (gate)
            {
                if (TryBest(out Sample best) && Math.Abs(sample.Offset - best.Offset) > (sample.Delay + best.Delay) / 2 + JumpMarginSeconds)
                {
                    samples.Clear();
                }
                samples.RemoveAll(kept => receivedAt - kept.At > WindowSeconds);
                samples.Add(sample);
            }
            return true;
        }

        private bool TryBest(out Sample best)
        {
            best = default;
            if (samples.Count == 0) return false;
            best = samples.MinBy(sample => sample.Delay);
            return true;
        }
    }

    /// <summary>
    /// Measures the clock on one connection: eight TIME_SYNC_REQUESTs 100 ms apart right after HELLO,
    /// then three every 30 s. Replies go to the ServerClock, which outlives the connection.
    /// </summary>
    internal sealed class TimeSync
    {
        private const int FirstBurst = 8;
        private const int ResyncBurst = 3;
        private static readonly TimeSpan Spacing = TimeSpan.FromMilliseconds(100);
        private static readonly TimeSpan ResyncInterval = TimeSpan.FromSeconds(30);
        // The console stays readable: report only a move this large.
        private const double ReportStepSeconds = 0.005;

        private readonly ServerClock clock;
        private readonly WebSocket ws;
        private readonly ConcurrentDictionary<string, double> sentAt = new();
        private readonly CancellationTokenSource unsupported = new();
        private double? reportedAhead;

        public TimeSync(ServerClock clock, WebSocket ws)
        {
            this.clock = clock;
            this.ws = ws;
        }

        public void Start(CancellationToken connection) =>
            _ = RunAsync(CancellationTokenSource.CreateLinkedTokenSource(connection, unsupported.Token).Token);

        /// <summary>Takes a TIME_SYNC_RESULT, or the ERROR an older Server returns for a request. False for anything else.</summary>
        public bool Handle(JsonElement root, string? type, double receivedAt)
        {
            string? requestId = root.TryGetProperty("requestId", out JsonElement id) && id.ValueKind == JsonValueKind.String ? id.GetString() : null;
            double requestSentAt = 0;
            bool ours = requestId is not null && sentAt.TryRemove(requestId, out requestSentAt);
            if (type == "TIME_SYNC_RESULT")
            {
                if (ours && root.TryGetProperty("payload", out JsonElement payload)
                    && Program.ReadTime(payload, "receivedAt") is { } serverReceivedAt && Program.ReadTime(payload, "sentAt") is { } serverSentAt)
                {
                    clock.AddSample(requestSentAt, serverReceivedAt, serverSentAt, receivedAt);
                }
                return true;
            }
            if (type == "ERROR" && ours)
            {
                Console.WriteLine($"{Program.FormatTime(clock.UtcNow)} The Server does not answer TIME_SYNC; keeping the clock measured so far");
                unsupported.Cancel();
                return true;
            }
            return false;
        }

        private async Task RunAsync(CancellationToken token)
        {
            try
            {
                for (int count = FirstBurst; ; count = ResyncBurst)
                {
                    for (int i = 0; i < count; i++)
                    {
                        await SendAsync(token);
                        await Task.Delay(Spacing, token);
                    }
                    Report();
                    await Task.Delay(ResyncInterval, token);
                }
            }
            // The connection ended or the Server does not support it; the receive loop handles reconnecting.
            catch (Exception exception) when (exception is OperationCanceledException or WebSocketException) { }
        }

        private async Task SendAsync(CancellationToken token)
        {
            string requestId = Guid.NewGuid().ToString();
            // A clock sample belongs to the connection, so it names no session or team.
            string json = JsonSerializer.Serialize(new Dictionary<string, object?>
            {
                ["protocolVersion"] = "0.1",
                ["type"] = "TIME_SYNC_REQUEST",
                ["requestId"] = requestId,
                ["sessionId"] = null,
                ["teamId"] = null,
                ["timestamp"] = Program.FormatTime(DateTimeOffset.UtcNow),
                ["payload"] = new Dictionary<string, object>(),
            });
            double now = ServerClock.Monotonic();
            foreach ((string pending, double at) in sentAt)
            {
                if (now - at > ServerClock.MaxDelaySeconds) sentAt.TryRemove(pending, out _);
            }
            sentAt[requestId] = now;
            // HELLO went out before this loop started, so sends never overlap.
            await ws.SendAsync(Encoding.UTF8.GetBytes(json), WebSocketMessageType.Text, true, token);
        }

        private void Report()
        {
            if (!clock.TryEstimate(out double pcAhead, out double error)) return;
            if (reportedAhead is { } last && Math.Abs(pcAhead - last) < ReportStepSeconds) return;
            reportedAhead = pcAhead;
            Console.WriteLine($"{Program.FormatTime(clock.UtcNow)} Clock: this PC is {pcAhead * 1000:+0;-0;0} ms off the Server (±{error * 1000:0} ms)");
        }
    }
}
