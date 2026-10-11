using NAudio.CoreAudioApi;
using System.Runtime.InteropServices;

namespace Machikane26Sound
{
    internal class Program
    {
        private const string spoSoundPath = "star-pattern-observed.wav";
        private const string usrSoundPath = "unknown-signal-received.wav";
        private const string ftSignalSoundPath = "final-transmission.wav";
        private const string ftSuccessSoundPath = "star-pattern-observed.wav";

        const int SW_HIDE = 0;
        const int SW_SHOWNORMAL = 1;

        [DllImport("kernel32.dll")]
        static extern IntPtr GetConsoleWindow();

        [DllImport("user32.dll")]
        static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        static async Task Main()
        {
        START:
            MMDevice userSelectDevice = SoundManager.GetUserSelectDevice();

            IntPtr hwnd = GetConsoleWindow();
            ShowWindow(hwnd, SW_HIDE);

            Thread.Sleep(1000);

            Console.WriteLine("Hello World!");
            ShowWindow(hwnd, SW_SHOWNORMAL);

            return;

            SoundManager.AdjustDeviceVolume(userSelectDevice);
            await SoundManager.Play(userSelectDevice, ftSignalSoundPath);
        }
    }
}

public enum Event
{
    UNKNOWN_SIGNAL_RECEIVED,
    STAR_PATTERN_OBSERVED,
    FINAL_TRANSMISSION,
    SESSION_RESET
}