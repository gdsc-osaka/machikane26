namespace Machikane26Sound
{
    /// <summary>
    /// Turns Hub messages into sound. Nothing here waits for playback, so the receive loop keeps reading
    /// while a sound plays, and every start time comes from the Server rather than from when the
    /// message happened to arrive.
    /// </summary>
    internal sealed class EffectPlayer
    {
        private readonly SoundManager sound;
        private readonly SoundTrack warning;
        private readonly SoundTrack success;
        private readonly SoundTrack stopWave;
        private (DateTimeOffset startedAt, DateTimeOffset endsAt)? stopWaveSchedule;
        private TimedTrack? stopWavePlayback;

        public EffectPlayer(SoundManager sound, SoundTrack warning, SoundTrack success, SoundTrack stopWave)
        {
            this.sound = sound;
            this.warning = warning;
            this.success = success;
            this.stopWave = stopWave;
        }

        /// <summary>Starts at effectAt, the time AR shows the noise and the LED turns on its warning.</summary>
        public void PlayWarning(DateTimeOffset effectAt)
        {
            // A relay retry can arrive after the whole warning would have played; stay silent then.
            if (DateTimeOffset.UtcNow >= effectAt + warning.Duration) return;
            sound.Play(warning, effectAt, null, "warning");
        }

        /// <summary>A team's success sound has no shared time; it plays on arrival.</summary>
        public void PlaySuccess() => sound.Play(success, null, null, "success");

        /// <summary>
        /// Follows the stop-wave reservation from an event or a snapshot. Both carry the same times, so
        /// a repeat keeps the playback that is already scheduled or running instead of restarting it.
        /// </summary>
        public void SyncStopWave(DateTimeOffset startedAt, DateTimeOffset endsAt)
        {
            if (stopWaveSchedule == (startedAt, endsAt)) return;
            stopWavePlayback?.Stop();
            stopWaveSchedule = (startedAt, endsAt);
            stopWavePlayback = DateTimeOffset.UtcNow < endsAt ? sound.Play(stopWave, startedAt, endsAt, "stop wave") : null;
        }

        /// <summary>A snapshot without STOP_WAVE cancels the reservation, including one not yet started.</summary>
        public void ClearStopWave()
        {
            stopWavePlayback?.Stop();
            stopWavePlayback = null;
            stopWaveSchedule = null;
        }
    }
}
