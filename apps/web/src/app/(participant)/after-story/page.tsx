import type { Metadata } from "next";
import { afterStoryMeta, storyPage, storyStrip } from "@/content/participant/after-story";
import { routes } from "@/content/participant/routes";
import { SpaceBackground } from "@/app/(participant)/_components/space-background";
import { ActionArea, PrimaryButton, SubButton, SunkenPanel } from "@/app/(participant)/_components/ui";
import { SIGNAL_SPLIT, SignalBars, StarPatternChart } from "./_components/figures";
import { NovaCard, Pager, StoryHeading, StoryStrip, TelescopeIcon } from "./_components/parts";

export const metadata: Metadata = {
  title: afterStoryMeta.title,
  description: afterStoryMeta.description,
};

/** 物語の中の通信記録（星の模様と、受信していた信号の波形） */
function CommunicationLog() {
  const { log } = storyPage;
  const split = `${(SIGNAL_SPLIT * 100).toFixed(1)}%`;

  return (
    <section className="flex flex-col gap-3 rounded-card border border-story-line bg-surface/90 px-3.5 py-3.5 shadow-story">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-label font-bold tracking-[0.06em] text-story">{log.eyebrow}</p>
          <h2 className="text-body font-bold tracking-[0.04em] text-text-strong">{log.title}</h2>
        </div>
        <span className="shrink-0 rounded-full border border-story-line bg-story-surface px-2.5 py-0.5 text-label font-bold text-story">
          {log.badge}
        </span>
      </div>

      <SunkenPanel className="flex items-center gap-2 overflow-hidden pr-3">
        <StarPatternChart className="w-[50%] shrink-0" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-caption font-bold tracking-[0.04em] text-text-strong">
            {log.pattern.title}
          </p>
          <p className="text-label leading-relaxed text-text-muted">
            {log.pattern.detail.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-label text-danger-soft">
            <span aria-hidden className="h-[5px] w-[5px] rounded-full bg-danger" />
            {log.pattern.source}
          </p>
        </div>
      </SunkenPanel>

      <SunkenPanel className="flex flex-col gap-2 px-3 py-3">
        <p className="text-caption font-bold tracking-[0.04em] text-text-strong">{log.wave.title}</p>
        <div className="flex text-label font-bold tracking-[0.04em]">
          <span className="shrink-0 text-text-muted" style={{ flexBasis: split }}>
            {log.wave.before}
          </span>
          <span className="pl-1.5 text-real">{log.wave.after}</span>
        </div>
        <SignalBars className="w-full" />
        <div className="flex text-label tracking-[0.04em]">
          <span className="shrink-0 font-bold text-story" style={{ flexBasis: split }}>
            {log.wave.repeat}
          </span>
          <span className="pl-1.5 leading-relaxed text-text-muted">
            {log.wave.lights.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </span>
        </div>
      </SunkenPanel>
    </section>
  );
}

/**
 * 8 後日談 1/3 物語の続き（23_after_story_1.svg）。
 * チームによらず同じ内容なので /[team] の下に置かない（/setup と同じ扱い）。
 * クリア画面の「後日談を読む」から開く。session 終了後も読み返せる。
 */
export default function AfterStoryPage() {
  return (
    <div className="stack-page flex flex-1 flex-col">
      <SpaceBackground planet={false} clearTextBand />
      <StoryStrip tone="story" label={storyStrip.label} note={storyStrip.note} />
      <StoryHeading tone="story" tag={storyPage.tag} title={storyPage.title} sub={storyPage.sub} />

      <CommunicationLog />

      <SubButton href={routes.afterStoryEasyExplanation}>EASYの謎解き解説を読む</SubButton>
      <SubButton href={routes.afterStoryNormalExplanation}>NORMALの謎解き解説を読む</SubButton>
      <SubButton href={routes.afterStoryHardExplanation}>HARDの謎解き解説を読む</SubButton>

      <div className="flex flex-col gap-3">
        {storyPage.lines.map((paragraphs) => (
          <NovaCard key={paragraphs[0]} tone="story" paragraphs={paragraphs} />
        ))}
      </div>

      <ActionArea>
        <Pager current={1} />
        <div className="h-3" aria-hidden />
        <PrimaryButton
          href={routes.afterStoryRealSpace}
          tone="real"
          icon={
            <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white">
              <TelescopeIcon className="h-[14px] w-[11px]" />
            </span>
          }
        >
          {storyPage.next}
        </PrimaryButton>
      </ActionArea>
    </div>
  );
}
