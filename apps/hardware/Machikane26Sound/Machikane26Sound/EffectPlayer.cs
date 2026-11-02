namespace Machikane26Sound
{
    /// <summary>
    /// Turns Hub messages into sound. Nothing here waits for playback, so the receive loop keeps reading
    /// while a sound plays, and every start time comes from the Server rather than from when the
    /// message happened to arrive.
    /// </summary>
    internal sealed class EffectPlayer
    {
        // The Hub drops STOP_WAVE once its clock passes endsAt, and this PC's reading of that clock can lag
        // a little, so a snapshot without it this close to endsAt is the wave's end, not a cancellation.
        private static readonly TimeSpan StopWaveEndTolerance = TimeSpan.FromSeconds(1);

        private readonly SoundManager sound;
        private readonly BgmPlayer? bgm;
        private readonly SoundTrack warning;
        private readonly SoundTrack success;
        private readonly SoundTrack allSuccess;
        private readonly SoundTrack stopWave;
        private readonly SoundTrack stopWaveSuccess;
        private (DateTimeOffset startedAt, DateTimeOffset endsAt)? stopWaveSchedule;
        private TimedTrack? stopWavePlayback;
        private TimedTrack? stopWaveSuccessPlayback;

        /// <param name="stopWave">Plays from startedAt and is cut at endsAt; the BGM is silent meanwhile.</param>
        /// <param name="stopWaveSuccess">Plays from endsAt, when the game is cleared, to its end; the BGM stays
        /// silent meanwhile.</param>
        public EffectPlayer(SoundManager sound, BgmPlayer? bgm, SoundTrack warning, SoundTrack success, SoundTrack allSuccess,
            SoundTrack stopWave, SoundTrack stopWaveSuccess)
        {
            this.sound = sound;
            this.bgm = bgm;
            this.warning = warning;
            this.success = success;
            this.allSuccess = allSuccess;
            this.stopWave = stopWave;
            this.stopWaveSuccess = stopWaveSuccess;
        }

        /// <summary>
        /// Starts at effectAt, the time AR shows the noise and the LED turns on its warning. The normal BGM
        /// is gone by then, and the warning BGM follows the warning sound.
        /// </summary>
        public void PlayWarning(DateTimeOffset effectAt)
        {
            if (bgm is not null)
            {
                BgmSchedule bgmSchedule = bgm.Schedule;
                // A relay retry carries the same effectAt and must not restart the warning BGM.
                if (bgmSchedule.WarningSilenceFrom != effectAt)
                {
                    bgm.Schedule = bgmSchedule with { WarningSilenceFrom = effectAt, WarningFrom = effectAt + warning.Duration, WarningUntil = null };
                }
            }

            // A relay retry can arrive after the whole warning would have played; stay silent then.
            if (sound.Clock.UtcNow >= effectAt + warning.Duration) return;
            sound.Play(warning, effectAt, null, "warning");
        }

        /// <summary>A team's success sound has no shared time; it plays on arrival.</summary>
        public void PlaySuccess() => sound.Play(success, null, null, "success");

        /// <summary>
        /// Starts at effectAt, the time the LED dims after every team has finished. The interference is
        /// over, so the normal BGM comes back at the same time.
        /// </summary>
        public void PlayAllSuccess(DateTimeOffset effectAt)
        {
            if (bgm is not null)
            {
                BgmSchedule bgmSchedule = bgm.Schedule;
                if (bgmSchedule.WarningSilenceFrom is not null && bgmSchedule.WarningUntil is null)
                {
                    bgm.Schedule = bgmSchedule with { WarningUntil = effectAt };
                }
            }

            // A relay retry can arrive after the whole sound would have played; stay silent then.
            if (sound.Clock.UtcNow >= effectAt + allSuccess.Duration) return;
            sound.Play(allSuccess, effectAt, null, "all success");
        }

        /// <summary>
        /// Follows the warning light in a snapshot. Snapshots carry no times, so a change found here takes
        /// effect now: a light that INTERFERENCE_STARTED did not announce (this PC was offline) starts the
        /// warning BGM without the warning sound, and a light that is gone ends it.
        /// </summary>
        public void SyncWarningLight(bool on, DateTimeOffset now)
        {
            if (bgm is null) return;
            BgmSchedule bgmSchedule = bgm.Schedule;
            if (on && !bgmSchedule.InWarningAt(now))
            {
                bgm.Schedule = bgmSchedule with { WarningSilenceFrom = now, WarningFrom = now, WarningUntil = null };
            }
            else if (!on && bgmSchedule.WarningSilenceFrom is not null && bgmSchedule.WarningUntil is null)
            {
                bgm.Schedule = bgmSchedule with { WarningUntil = now };
            }
        }

        /// <summary>
        /// Follows the stop-wave reservation from an event or a snapshot. Both carry the same times, so
        /// a repeat keeps the playback that is already scheduled or running instead of restarting it.
        /// </summary>
        public void SyncStopWave(DateTimeOffset startedAt, DateTimeOffset endsAt)
        {
            if (stopWaveSchedule == (startedAt, endsAt)) return;
            stopWavePlayback?.Stop();
            stopWaveSuccessPlayback?.Stop();
            stopWaveSchedule = (startedAt, endsAt);
            DateTimeOffset now = sound.Clock.UtcNow;
            stopWavePlayback = now < endsAt ? sound.Play(stopWave, startedAt, endsAt, "stop wave") : null;

            // success.wav outlasts the wave, so endsAt does not cut it. No BGM from the wave's start until it ends.
            DateTimeOffset successEnd = endsAt + stopWaveSuccess.Duration;
            stopWaveSuccessPlayback = now < successEnd ? sound.Play(stopWaveSuccess, endsAt, null, "stop wave success") : null;
            if (bgm is not null)
            {
                bgm.Schedule = bgm.Schedule with { MuteFrom = startedAt, MuteUntil = successEnd };
            }
        }

        /// <summary>
        /// A snapshot without STOP_WAVE. Before endsAt it cancels the reservation, including one not yet
        /// started. At endsAt it is the wave's end, and success.wav, which starts then, keeps playing.
        /// </summary>
        public void ClearStopWave()
        {
            if (stopWaveSchedule is not { } schedule) return;
            stopWavePlayback?.Stop();
            stopWavePlayback = null;
            stopWaveSchedule = null;
            if (sound.Clock.UtcNow >= schedule.endsAt - StopWaveEndTolerance) return;

            stopWaveSuccessPlayback?.Stop();
            stopWaveSuccessPlayback = null;
            if (bgm is not null)
            {
                bgm.Schedule = bgm.Schedule with { MuteFrom = null, MuteUntil = null };
            }
        }
    }
}
