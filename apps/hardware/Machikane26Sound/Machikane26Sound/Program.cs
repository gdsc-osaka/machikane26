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
        START:

            Console.WriteLine("Input the number of audio device.");
            Console.WriteLine("1. ");
            Console.WriteLine("2. ");

            int deviceNumber = int.Parse(Console.ReadLine());
            switch (deviceNumber)
            {
                case 1:
                    break;

                case 2:
                    break;

                default:
                    goto START;
            }

            SoundManager.AdjustSystemVolume();
            await SoundManager.Play(ftSignalSoundPath);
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