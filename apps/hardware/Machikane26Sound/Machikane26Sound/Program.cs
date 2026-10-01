namespace Machikane26Sound
{
    internal class Program
    {
        static void Main(string[] args)
        {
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