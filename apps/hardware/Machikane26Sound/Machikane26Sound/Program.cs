namespace Machikane26Sound
{
    internal class Program
    {
        private const string spoSoundPath = "star-pattern-observed.wav";
        private const string usrSoundPath = "unknown-signal-received.wav";
        private const string ftSignalSoundPath = "final-transmission.wav";
        private const string ftSuccessSoundPath = "star-pattern-observed.wav";

        static async Task Main()
        {
            SoundManager.AdjustSystemVolume();
            await SoundManager.Play(ftSignalSoundPath);
            Console.WriteLine("Hello, World!");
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