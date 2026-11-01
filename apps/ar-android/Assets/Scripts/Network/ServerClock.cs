using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace Network
{
    /// <summary>
    /// Server の時計に合わせた時刻（message-catalog 2.7 の TIME_SYNC）。
    /// effectAt・startedAt・endsAt は Server の時計で決まるので、NTP と同じ式で測った差を足して判断する。
    /// 測定が返るまでは OS の時計をそのまま使う。受信スレッドから測定を足し、メインスレッドから読む。
    /// </summary>
    public class ServerClock
    {
        /// <summary>演出の時刻判断に使う共有の時計。接続を張り直しても相手は同じ Server なので測定を引き継ぐ</summary>
        public static ServerClock Shared { get; } = new ServerClock();

        /// <summary>往復がこれより長い測定は使わない</summary>
        public const double MaxDelaySeconds = 3;
        /// <summary>delay が最小の測定を、この期間の中から選ぶ。水晶のずれが積もらない長さにする</summary>
        private const double WindowSeconds = 120;
        /// <summary>2つの測定の誤差の範囲がこれ以上離れたら、時計が止まった（スリープ）か飛んだとみなす</summary>
        private const double JumpMarginSeconds = 0.02;

        /// <summary>offset は「Server の時刻 − 単調な時計」、delay は往復時間（Server 内の処理時間を除く）。単位は秒</summary>
        private readonly struct Sample
        {
            public readonly double Offset;
            public readonly double Delay;
            public readonly double At;
            public Sample(double offset, double delay, double at) { Offset = offset; Delay = delay; At = at; }
        }

        private static readonly DateTimeOffset UnixEpoch = new DateTimeOffset(1970, 1, 1, 0, 0, 0, TimeSpan.Zero);

        private readonly object gate = new object();
        private readonly Func<double> monotonicNow;
        private readonly Func<DateTimeOffset> wallNow;
        private List<Sample> samples = new List<Sample>();

        public ServerClock(Func<double> monotonicNow = null, Func<DateTimeOffset> wallNow = null)
        {
            this.monotonicNow = monotonicNow ?? MonotonicSeconds;
            this.wallNow = wallNow ?? (() => DateTimeOffset.UtcNow);
        }

        /// <summary>送受信の時刻を測る単調な時計（秒）。OS の時計が直されても飛ばない</summary>
        public static double MonotonicSeconds() => (double)Stopwatch.GetTimestamp() / Stopwatch.Frequency;

        public double Monotonic() => monotonicNow();

        /// <summary>Server の時計に合わせた今の時刻</summary>
        public DateTimeOffset UtcNow
        {
            get
            {
                lock (gate)
                {
                    if (!TryBest(out var best)) return wallNow();
                    return UnixEpoch.AddTicks((long)Math.Round((monotonicNow() + best.Offset) * TimeSpan.TicksPerSecond));
                }
            }
        }

        /// <summary>OS の時計が Server より何秒進んでいるかと、その誤差。測定前は false</summary>
        public bool TryEstimate(out double deviceAheadSeconds, out double errorSeconds)
        {
            lock (gate)
            {
                deviceAheadSeconds = errorSeconds = 0;
                if (!TryBest(out var best)) return false;
                deviceAheadSeconds = wallNow().ToUnixTimeMilliseconds() / 1000.0 - (monotonicNow() + best.Offset);
                errorSeconds = best.Delay / 2;
                return true;
            }
        }

        /// <summary>sentAt・receivedAt は Monotonic() で測った送信・受信時刻。使えない測定なら false</summary>
        public bool AddSample(double sentAt, DateTimeOffset serverReceivedAt, DateTimeOffset serverSentAt, double receivedAt)
        {
            double t1 = serverReceivedAt.ToUnixTimeMilliseconds() / 1000.0, t2 = serverSentAt.ToUnixTimeMilliseconds() / 1000.0;
            double delay = (receivedAt - sentAt) - (t2 - t1);
            if (!(delay >= 0 && delay <= MaxDelaySeconds)) return false;
            var sample = new Sample(((t1 - sentAt) + (t2 - receivedAt)) / 2, delay, receivedAt);
            lock (gate)
            {
                if (TryBest(out var best) && Math.Abs(sample.Offset - best.Offset) > (sample.Delay + best.Delay) / 2 + JumpMarginSeconds)
                {
                    samples = new List<Sample>();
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
            best = samples[0];
            foreach (var sample in samples) if (sample.Delay < best.Delay) best = sample;
            return true;
        }
    }
}
