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
        private readonly BgmPlayer? bgm;
        private readonly SoundTrack warning;
        private readonly SoundTrack success;
        private readonly SoundTrack allSuccess;
        private readonly SoundTrack stopWave;
        private readonly TimeSpan stopWaveSuccessOffset;
        private (DateTimeOffset startedAt, DateTimeOffset endsAt)? stopWaveSchedule;
        private TimedTrack? stopWavePlayback;

        /// <param name="stopWaveSuccessOffset">Where success.wav starts in the stop-wave track; the BGM is
        /// silent from there to the end of the wave.</param>
        public EffectPlayer(SoundManager sound, BgmPlayer? bgm, SoundTrack warning, SoundTrack success, SoundTrack allSuccess,
            SoundTrack stopWave, TimeSpan stopWaveSuccessOffset)
        {
            this.sound = sound;
            this.bgm = bgm;
            this.warning = warning;
            this.success = success;
            this.allSuccess = allSuccess;
            this.stopWave = stopWave;
            this.stopWaveSuccessOffset = stopWaveSuccessOffset;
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
            stopWaveSchedule = (startedAt, endsAt);
            stopWavePlayback = sound.Clock.UtcNow < endsAt ? sound.Play(stopWave, startedAt, endsAt, "stop wave") : null;

            if (bgm is not null)
            {
                // No BGM while success.wav plays: from its start in the track until the wave is cut or the track ends.
                DateTimeOffset trackEnd = startedAt + stopWave.Duration;
                bgm.Schedule = bgm.Schedule with { MuteFrom = startedAt + stopWaveSuccessOffset, MuteUntil = endsAt < trackEnd ? endsAt : trackEnd };
            }
        }

        /// <summary>A snapshot without STOP_WAVE cancels the reservation, including one not yet started.</summary>
        public void ClearStopWave()
        {
            stopWavePlayback?.Stop();
            stopWavePlayback = null;
            stopWaveSchedule = null;
            if (bgm is not null)
            {
                bgm.Schedule = bgm.Schedule with { MuteFrom = null, MuteUntil = null };
            }
        }
    }
}
