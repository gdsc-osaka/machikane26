using NAudio.CoreAudioApi;
using NAudio.Wave;
using System;
using System.Collections.Generic;
using System.Text;

namespace Machikane26Sound
{
    internal class SoundManager
    {
        public static async Task Play(string soundPath)
        {
            var deviceEnumerator = new MMDeviceEnumerator();
            var defaultDevice = deviceEnumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);

            var player = new WasapiPlayerBuilder()
                .WithDevice(defaultDevice)
                .Build();

            var audioFile = new AudioFileReader(soundPath);
            player.Init(audioFile);

            var tcs = new TaskCompletionSource();
            player.PlaybackStopped += (sender, args) => tcs.TrySetResult();

            player.Play();

            await tcs.Task;
        }

        public static List<string> GetDeviceNameList()
        {
            var deviceEnumerator = new MMDeviceEnumerator();

            List<string> deviceNames;
            foreach (var device in deviceEnumerator.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
            {

            }
        }

        public static void AdjustSystemVolume()
        {
            var deviceEnumerator = new MMDeviceEnumerator();

            var defaultDevice = deviceEnumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
            int formFactorValue = Convert.ToInt32(defaultDevice.Properties[PropertyKeys.PKEY_AudioEndpoint_FormFactor].Value);

            const int VolumePercent = 20;

            defaultDevice.AudioEndpointVolume.MasterVolumeLevelScalar = (float)VolumePercent / 100;
            defaultDevice.AudioEndpointVolume.Mute = false;
        }
    }
}
