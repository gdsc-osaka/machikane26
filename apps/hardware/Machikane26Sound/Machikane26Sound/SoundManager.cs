using NAudio.CoreAudioApi;
using NAudio.Wave;
using System;
using System.Collections.Generic;
using System.Text;

namespace Machikane26Sound
{
    internal class SoundManager
    {
        static public async Task Play(string soundPath)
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
    }
}
