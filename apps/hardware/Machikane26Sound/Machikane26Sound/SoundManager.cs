using NAudio.CoreAudioApi;
using NAudio.Wave;
using System;
using System.Collections.Generic;
using System.Text;

namespace Machikane26Sound
{
    internal class SoundManager
    {
        public static async Task Play(MMDevice mMDevice, string soundPath)
        {
            var player = new WasapiPlayerBuilder()
                .WithDevice(mMDevice)
                .Build();

            var audioFile = new AudioFileReader(soundPath);
            player.Init(audioFile);

            var tcs = new TaskCompletionSource();
            player.PlaybackStopped += (sender, args) => tcs.TrySetResult();

            player.Play();

            await tcs.Task;
        }

        public static MMDevice GetUserSelectDevice()
        {
            var deviceEnumerator = new MMDeviceEnumerator();
            MMDeviceCollection mMDevices = deviceEnumerator.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active);
            for (int i = 0; i < mMDevices.Count; i++)
            {
                Console.WriteLine($"{i}. {mMDevices[i].FriendlyName}");
            }

            Console.WriteLine("Input the number of audio device:");
            int deviceNumber = int.Parse(Console.ReadLine());

            MMDevice userSelectDevice = mMDevices[deviceNumber];
            return userSelectDevice;
        }

        public static void AdjustDeviceVolume(MMDevice mMDevice)
        {
            const int VolumePercent = 20;

            mMDevice.AudioEndpointVolume.MasterVolumeLevelScalar = (float)VolumePercent / 100;
            mMDevice.AudioEndpointVolume.Mute = false;
        }
    }
}
