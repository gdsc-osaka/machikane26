using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace Machikane26Sound
{
    /// <summary>
    /// Clips rendered back to back into memory in the mixer's format. Rendering happens once at
    /// start-up, so a sound never waits for file I/O or decoding when it has to start.
    /// </summary>
    internal sealed class SoundTrack
    {
        private SoundTrack(WaveFormat format, float[] samples)
        {
            Format = format;
            Samples = samples;
        }

        public WaveFormat Format { get; }
        public float[] Samples { get; }
        public long FrameCount => Samples.Length / Format.Channels;
        public TimeSpan Duration => TimeSpan.FromSeconds((double)FrameCount / Format.SampleRate);

        public static SoundTrack Render(WaveFormat format, params (string path, int volumePercent)[] clips)
        {
            var samples = new List<float>();
            var buffer = new float[format.SampleRate * format.Channels];
            foreach (var (path, volumePercent) in clips)
            {
                using var reader = new AudioFileReader(path);
                ISampleProvider source = reader;
                if (source.WaveFormat.Channels == 1 && format.Channels == 2) source = new MonoToStereoSampleProvider(source);
                if (source.WaveFormat.Channels != format.Channels)
                {
                    throw new InvalidDataException($"{path}: {source.WaveFormat.Channels} channels are not supported");
                }
                if (source.WaveFormat.SampleRate != format.SampleRate) source = new WdlResamplingSampleProvider(source, format.SampleRate);

                float gain = volumePercent / 100f;
                int read;
                while ((read = source.Read(buffer)) > 0)
                {
                    for (int i = 0; i < read; i++) samples.Add(buffer[i] * gain);
                }
            }
            return new SoundTrack(format, samples.ToArray());
        }

        /// <summary>Tracks rendered in the same format, back to back.</summary>
        public static SoundTrack Concat(params SoundTrack[] tracks)
        {
            WaveFormat format = tracks[0].Format;
            if (tracks.Any(track => !track.Format.Equals(format))) throw new ArgumentException("Tracks must share one format");
            return new SoundTrack(format, [.. tracks.SelectMany(track => track.Samples)]);
        }
    }

    /// <summary>
    /// Plays a SoundTrack against the Server's clock. The audio thread places the first sample where
    /// startAt falls in the output, so neither a timer nor the receive loop decides when sound starts,
    /// and a track that is already underway joins at its elapsed position instead of from the top.
    /// </summary>
    internal sealed class TimedTrack : ISampleProvider
    {
        private const double FadeOutSeconds = 0.03;

        private readonly SoundTrack track;
        private readonly DateTimeOffset? startAt;
        private readonly long endFrame;
        private readonly TimeSpan outputLatency;
        private readonly ServerClock clock;
        private readonly string label;
        // Next frame of the track to output; -1 until the first read places the start.
        private long position = -1;
        private volatile bool stopped;

        /// <param name="startAt">Shared start time from the Server; null starts at the next buffer.</param>
        /// <param name="endsAt">Cuts the track here, measured on the same timeline as startAt.</param>
        public TimedTrack(SoundTrack track, DateTimeOffset? startAt, DateTimeOffset? endsAt, TimeSpan outputLatency, ServerClock clock, string label)
        {
            this.track = track;
            this.clock = clock;
            this.startAt = startAt;
            this.outputLatency = outputLatency;
            this.label = label;
            endFrame = track.FrameCount;
            if (startAt is { } start && endsAt is { } end)
            {
                endFrame = Math.Clamp((long)((end - start).TotalSeconds * track.Format.SampleRate), 0, track.FrameCount);
            }
        }

        public WaveFormat WaveFormat => track.Format;

        /// <summary>Ends the track at the next buffer; the mixer then drops it.</summary>
        public void Stop() => stopped = true;

        public int Read(Span<float> buffer)
        {
            if (stopped) return 0;
            int channels = track.Format.Channels;
            int frames = buffer.Length / channels;
            int leadFrames = 0;
            if (position < 0)
            {
                // What is written now leaves the speaker after the output latency.
                DateTimeOffset playsAt = clock.UtcNow + outputLatency;
                long offset = startAt is { } start ? (long)Math.Round((playsAt - start).TotalSeconds * track.Format.SampleRate) : 0;
                if (offset < -frames)
                {
                    buffer.Clear();
                    return buffer.Length;
                }
                leadFrames = offset < 0 ? (int)-offset : 0;
                position = Math.Max(0, offset);
                ReportStart(offset);
                if (position >= endFrame) return 0;
            }

            buffer[..(leadFrames * channels)].Clear();
            int count = (int)Math.Min(frames - leadFrames, endFrame - position);
            if (count <= 0) return 0;
            Span<float> output = buffer.Slice(leadFrames * channels, count * channels);
            track.Samples.AsSpan((int)(position * channels), count * channels).CopyTo(output);
            if (endFrame < track.FrameCount) FadeBeforeCut(output, channels);
            position += count;
            return (leadFrames + count) * channels;
        }

        // A cut at endsAt lands mid-sound; a short fade keeps it from clicking.
        private void FadeBeforeCut(Span<float> output, int channels)
        {
            long fadeFrames = Math.Max(1, (long)(FadeOutSeconds * track.Format.SampleRate));
            long fadeStart = endFrame - fadeFrames;
            for (int frame = 0; frame < output.Length / channels; frame++)
            {
                long trackFrame = position + frame;
                if (trackFrame < fadeStart) continue;
                float gain = (float)(endFrame - trackFrame) / fadeFrames;
                for (int channel = 0; channel < channels; channel++) output[frame * channels + channel] *= gain;
            }
        }

        // Runs on the audio thread, so hand the console write to the thread pool.
        private void ReportStart(long offset)
        {
            double rate = track.Format.SampleRate;
            string detail = offset < 0
                ? $"starts in {-offset / rate * 1000:0} ms"
                : offset == 0 ? "starts now" : $"joined {offset / rate:0.000} s in";
            string scheduled = startAt is { } start ? $" (scheduled {Program.FormatTime(start)})" : "";
            string message = $"{Program.FormatTime(clock.UtcNow)} [{label}] {detail}{scheduled}";
            ThreadPool.QueueUserWorkItem(_ => Console.WriteLine(message));
        }
    }
}
