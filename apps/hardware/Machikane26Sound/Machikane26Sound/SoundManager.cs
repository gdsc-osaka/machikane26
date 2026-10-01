using NAudio.CoreAudioApi;
using NAudio.Wave;
using System;
using System.Collections.Generic;
using System.Text;

namespace Machikane26Sound
{
    internal class SoundManager
    {
        static private readonly string spoSoundPath = "star-pattern-observed.wav";
        static public async Task PlayUnknownSignalReceived()
        {

        }

        static public async Task PlayStarPatternObserved()
        {

        }

        static public async Task PlayFinalTransmission()
        {

        }

        static public async Task PlaySound(string soundPath)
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
