using NAudio.Wave;

namespace Machikane26Sound
{
    internal enum BgmMode { Normal, Warning, Silent }

    /// <summary>
    /// Which BGM may be heard when, on the Server's clock. The receive loop swaps in a new instance and
    /// the audio thread only reads it, so every buffer sees one consistent schedule.
    /// </summary>
    /// <param name="WarningSilenceFrom">The warning sound starts: the normal BGM is gone by then.</param>
    /// <param name="WarningFrom">The warning sound has finished: the warning BGM starts.</param>
    /// <param name="WarningUntil">Back to the normal BGM; null while the interference lasts.</param>
    /// <param name="MuteFrom">Start of a stretch with no BGM at all (the stop wave and its success.wav).</param>
    /// <param name="MuteUntil">End of that stretch.</param>
    internal sealed record BgmSchedule(
        DateTimeOffset? WarningSilenceFrom,
        DateTimeOffset? WarningFrom,
        DateTimeOffset? WarningUntil,
        DateTimeOffset? MuteFrom,
        DateTimeOffset? MuteUntil)
    {
        public static readonly BgmSchedule Normal = new(null, null, null, null, null);

        /// <summary>The interference section has started or is scheduled, and has not ended by this time.</summary>
        public bool InWarningAt(DateTimeOffset time) => WarningSilenceFrom is not null && !(WarningUntil <= time);

        public BgmMode ModeAt(DateTimeOffset time)
        {
            // Comparisons with a null time are false, so a missing bound never matches.
            if (MuteFrom <= time && time < MuteUntil) return BgmMode.Silent;
            if (WarningSilenceFrom <= time && !(WarningUntil <= time))
            {
                return WarningFrom <= time ? BgmMode.Warning : BgmMode.Silent;
            }
            return BgmMode.Normal;
        }

        /// <summary>The mode at from lasts at least until to, without a change in between.</summary>
        public bool StaysUntil(DateTimeOffset from, DateTimeOffset to)
        {
            // Each stretch includes its start and excludes its end, so the mode can only change at a bound.
            BgmMode mode = ModeAt(from);
            foreach (DateTimeOffset? bound in (DateTimeOffset?[])[WarningSilenceFrom, WarningFrom, WarningUntil, MuteFrom, MuteUntil])
            {
                if (bound > from && bound <= to && ModeAt(bound.Value) != mode) return false;
            }
            return true;
        }
    }

    /// <summary>
    /// The normal and warning BGM as one mixer input that never ends. Like TimedTrack, the audio thread
    /// reads the schedule against the time each sample is heard, so a BGM change lines up with the
    /// effect sound it makes way for instead of with when the message arrived.
    /// </summary>
    internal sealed class BgmPlayer : ISampleProvider
    {
        // A BGM that has to stop fades over this long and is silent exactly at the scheduled time.
        private const double FadeOutSeconds = 0.5;

        private readonly ServerClock clock;
        private readonly TimeSpan outputLatency;
        private readonly LoopingTrack normal;
        private readonly LoopingTrack warning;
        private readonly long fadeTicks = TimeSpan.FromSeconds(FadeOutSeconds).Ticks;
        private volatile BgmSchedule schedule = BgmSchedule.Normal;
        // Audio thread only, for the console log.
        private BgmMode? reportedMode;

        public BgmPlayer(SoundTrack normal, SoundTrack warning, TimeSpan outputLatency, ServerClock clock)
        {
            if (!normal.Format.Equals(warning.Format)) throw new ArgumentException("Both BGM must be rendered in the mixer's format");
            if (normal.FrameCount == 0 || warning.FrameCount == 0) throw new ArgumentException("A BGM file has no sound to loop");
            this.clock = clock;
            this.outputLatency = outputLatency;
            float fadeStep = (float)(1.0 / (FadeOutSeconds * normal.Format.SampleRate));
            this.normal = new LoopingTrack(normal, fadeStep);
            this.warning = new LoopingTrack(warning, fadeStep);
            WaveFormat = normal.Format;
        }

        public WaveFormat WaveFormat { get; }

        /// <summary>Read and replaced by the receive loop only.</summary>
        public BgmSchedule Schedule
        {
            get => schedule;
            set => schedule = value;
        }

        public int Read(Span<float> buffer)
        {
            BgmSchedule current = schedule;
            int channels = WaveFormat.Channels;
            int frames = buffer.Length / channels;
            double ticksPerFrame = (double)TimeSpan.TicksPerSecond / WaveFormat.SampleRate;
            // What is written now leaves the speaker after the output latency.
            DateTimeOffset playsAt = clock.UtcNow + outputLatency;
            buffer.Clear();
            for (int frame = 0; frame < frames; frame++)
            {
                DateTimeOffset time = playsAt.AddTicks((long)(frame * ticksPerFrame));
                BgmMode now = current.ModeAt(time);
                // Looking one fade ahead lets a BGM that must stop be silent by the boundary, not after it.
                bool stays = current.StaysUntil(time, time.AddTicks(fadeTicks));
                if (now != reportedMode) Report(now);
                Span<float> output = buffer.Slice(frame * channels, channels);
                normal.MixFrame(output, now == BgmMode.Normal, stays);
                warning.MixFrame(output, now == BgmMode.Warning, stays);
            }
            return frames * channels;
        }

        // Runs on the audio thread, so hand the console write to the thread pool.
        private void Report(BgmMode mode)
        {
            reportedMode = mode;
            string name = mode switch { BgmMode.Normal => "normal", BgmMode.Warning => "warning", _ => "silent" };
            string message = $"{Program.FormatTime(clock.UtcNow)} [bgm] {name}";
            ThreadPool.QueueUserWorkItem(_ => Console.WriteLine(message));
        }

        /// <summary>One BGM, looped. Audio thread only.</summary>
        private sealed class LoopingTrack(SoundTrack track, float fadeStep)
        {
            private long position;
            private float gain;

            /// <param name="audible">This BGM is scheduled at this frame.</param>
            /// <param name="staysAudible">It is still scheduled one fade later; false starts the fade-out.</param>
            public void MixFrame(Span<float> output, bool audible, bool staysAudible)
            {
                if (audible && gain <= 0)
                {
                    // Coming back from silence starts the BGM from the top, at full volume.
                    position = 0;
                    gain = 1;
                }
                float target = audible && staysAudible ? 1 : 0;
                gain = gain < target ? Math.Min(target, gain + fadeStep) : Math.Max(target, gain - fadeStep);
                if (gain <= 0) return;

                int channels = output.Length;
                ReadOnlySpan<float> samples = track.Samples.AsSpan((int)(position * channels), channels);
                for (int channel = 0; channel < channels; channel++) output[channel] += samples[channel] * gain;
                if (++position >= track.FrameCount) position = 0;
            }
        }
    }
}
