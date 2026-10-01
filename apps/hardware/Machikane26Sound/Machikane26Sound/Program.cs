namespace Machikane26Sound
{
    internal class Program
    {
        private const string spoSoundPath = "star-pattern-observed.wav";
        static async Task Main()
        {
            await SoundManager.Play(spoSoundPath);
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