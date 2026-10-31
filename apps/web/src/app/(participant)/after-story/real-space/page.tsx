import type { Metadata } from "next";
import { afterStoryMeta, realSpacePage, realStrip } from "@/content/participant/after-story";
import { routes } from "@/content/participant/routes";
import { SpaceBackground } from "@/app/(participant)/_components/space-background";
import { ActionArea, PrimaryButton, SubButton } from "@/app/(participant)/_components/ui";
import { HabitableZoneChart } from "../_components/figures";
import { NovaCard, Pager, SignalIcon, StoryHeading, StoryStrip, TelescopeIcon } from "../_components/parts";

export const metadata: Metadata = {
  title: `${realSpacePage.title} | ${afterStoryMeta.title}`,
  description: afterStoryMeta.description,
};

/** ここから先は実際の天体の解説。物語の記録と混ざらないよう、最初に言い切る */
function BoundaryCard() {
  const { boundary } = realSpacePage;
  return (
    <section className="flex items-center gap-3.5 rounded-card border border-real-line bg-surface/90 px-4 py-4 shadow-[0_0_26px_rgb(40_180_160/0.3)]">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-real-line bg-real-surface text-real">
        <TelescopeIcon className="h-[16px] w-[13px]" />
      </span>
      <div className="flex flex-col gap-0.5">
        <p className="text-label font-bold tracking-[0.06em] text-real">{boundary.eyebrow}</p>
        <p className="text-body font-bold leading-snug tracking-[0.04em] text-text-strong">
          {boundary.title.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </p>
      </div>
    </section>
  );
}

/** 8 後日談 2/3 プロキシマ・ケンタウリb（23_after_story_2.svg） */
export default function RealSpacePage() {
  const { zone } = realSpacePage;

  return (
    <div className="stack-page flex flex-1 flex-col">
      <SpaceBackground tone="real" planet={false} clearTextBand />
      <StoryStrip tone="real" label={realStrip.label} note={realStrip.note} />
      <BoundaryCard />
      <StoryHeading
        tone="real"
        tag={realSpacePage.tag}
        title={realSpacePage.title}
        sub={realSpacePage.sub}
      />

      <div className="flex flex-col gap-3">
        {realSpacePage.linesBefore.map((paragraphs) => (
          <NovaCard key={paragraphs[0]} tone="real" paragraphs={paragraphs} />
        ))}
      </div>

      <section className="overflow-hidden rounded-card border border-line bg-surface/90">
        <div className="flex flex-col gap-0.5 px-4 pb-2 pt-3">
          <h2 className="text-caption font-bold tracking-[0.04em] text-text-strong">{zone.title}</h2>
          <p className="text-label text-text-muted">{zone.sub}</p>
        </div>
        <HabitableZoneChart className="block w-full" labels={zone} />
      </section>

      {realSpacePage.linesAfter.map((paragraphs) => (
        <NovaCard key={paragraphs[0]} tone="real" paragraphs={paragraphs} />
      ))}

      <ActionArea>
        <Pager current={2} />
        <div className="h-3" aria-hidden />
        <PrimaryButton
          href={routes.afterStorySignal}
          tone="real"
          icon={
            <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white">
              <SignalIcon className="h-[11px] w-[14px]" />
            </span>
          }
        >
          {realSpacePage.next}
        </PrimaryButton>
        <SubButton href={routes.afterStory} back>
          {realSpacePage.back}
        </SubButton>
      </ActionArea>
    </div>
  );
}
