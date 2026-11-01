using NAudio.CoreAudioApi;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace Machikane26Sound
{
    /// <summary>
    /// One output stream that stays open for the whole run. Every sound is a mixer input, so starting
    /// one costs no device initialisation and sounds can overlap instead of queueing behind each other.
    /// </summary>
    internal sealed class SoundManager : IDisposable
    {
        // Short enough that the start position the audio thread computes is close to what is heard.
        private const int RequestedLatencyMilliseconds = 40;

        private readonly WasapiPlayer player;
        private readonly MixingSampleProvider mixer;

        /// <param name="outputOffset">Extra delay to the speaker beyond the stream latency (Bluetooth,
        /// an external mixer). Measure it on site and set SOUND_OUTPUT_OFFSET_MS.</param>
        public SoundManager(MMDevice device, TimeSpan outputOffset, ServerClock clock)
        {
            Clock = clock;
            player = new WasapiPlayerBuilder()
                .WithDevice(device)
                .WithSharedMode()
                .WithEventSync()
                .WithLatency(RequestedLatencyMilliseconds)
                .WithMmcssThreadPriority("Pro Audio")
                .Build();
            // Shared mode never resamples for us, so mix at the device rate.
            Format = WaveFormat.CreateIeeeFloatWaveFormat(player.DeviceMixFormat.SampleRate, 2);
            mixer = new MixingSampleProvider(Format) { ReadFully = true };
            player.Init(mixer.ToWaveProvider());
            OutputLatency = TimeSpan.FromMilliseconds(player.LatencyMilliseconds) + outputOffset;
            player.Play();
        }

        public WaveFormat Format { get; }

        /// <summary>Start and end times are read on this clock, the Server's.</summary>
        public ServerClock Clock { get; }

        /// <summary>Time from handing samples to the stream until they are heard.</summary>
        public TimeSpan OutputLatency { get; }

        public TimedTrack Play(SoundTrack track, DateTimeOffset? startAt, DateTimeOffset? endsAt, string label)
        {
            var playback = new TimedTrack(track, startAt, endsAt, OutputLatency, Clock, label);
            mixer.AddMixerInput(playback);
            return playback;
        }

        /// <summary>Adds the BGM, which stays in the mixer for the whole run.</summary>
        public BgmPlayer StartBgm(SoundTrack normal, SoundTrack warning)
        {
            var bgm = new BgmPlayer(normal, warning, OutputLatency, Clock);
            mixer.AddMixerInput(bgm);
            return bgm;
        }

        public void Dispose() => player.Dispose();

        public static MMDevice GetUserSelectDevice()
        {
            var deviceEnumerator = new MMDeviceEnumerator();
            MMDeviceCollection mMDevices = deviceEnumerator.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active);
            for (int i = 0; i < mMDevices.Count; i++)
            {
                Console.WriteLine($"{i}. {mMDevices[i].FriendlyName}");
            }

            Console.WriteLine("Input the number of audio device:");
            int deviceNumber = int.Parse(Console.ReadLine() ?? "");

            MMDevice userSelectDevice = mMDevices[deviceNumber];
            return userSelectDevice;
        }
    }
}
