import type { Metadata } from "next";
import { afterStoryMeta, realStrip, signalPage } from "@/content/participant/after-story";
import { routes } from "@/content/participant/routes";
import { SpaceBackground } from "@/app/(participant)/_components/space-background";
import { ActionArea, Card, SubButton } from "@/app/(participant)/_components/ui";
import { DocumentIcon, NovaCard, Pager, StoryHeading, StoryStrip } from "../_components/parts";

export const metadata: Metadata = {
  title: `${signalPage.tag} | ${afterStoryMeta.title}`,
  description: afterStoryMeta.description,
};

/** BLC1 が調べられた流れ（発見 → 検証 → 結論）。結論だけ色を変える */
function Flow() {
  const { flow } = signalPage;
  return (
    <Card className="flex flex-col gap-3 px-4 py-4">
      <h2 className="text-caption font-bold tracking-[0.04em] text-text-strong">{flow.title}</h2>
      <ol className="flex flex-col">
        {flow.steps.map((step, index) => {
          const last = index === flow.steps.length - 1;
          const color = last ? "text-warning" : "text-accent";
          return (
            <li key={step.label} className="relative flex gap-3 pb-4 last:pb-0">
              {last ? null : (
                <span
                  aria-hidden
                  className="absolute bottom-0 left-[14px] top-8 border-l border-dashed border-line-strong"
                />
              )}
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border bg-[#182856] text-caption font-bold ${
                  last ? "border-warning text-warning" : "border-accent text-accent"
                }`}
              >
                {index + 1}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="flex items-baseline gap-2">
                  <span className={`text-sub font-bold ${color}`}>{step.label}</span>
                  <span className="text-label font-bold tracking-[0.1em] text-text-muted">{step.en}</span>
                </p>
                <p className="text-label leading-relaxed text-text">
                  {step.text.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** 物語の中のものと、本当の宇宙のことを並べて区別する */
function Compare() {
  const { compare } = signalPage;
  return (
    <Card className="flex flex-col gap-3 px-4 py-4">
      <h2 className="text-caption font-bold tracking-[0.04em] text-text-strong">{compare.title}</h2>
      <div className="grid grid-cols-2 gap-x-2">
        <span className="rounded-chip border border-story-line bg-story-surface py-1 text-center text-label font-bold text-story">
          {compare.story}
        </span>
        <span className="rounded-chip border border-real-line bg-real-surface py-1 text-center text-label font-bold text-real">
          {compare.real}
        </span>
      </div>
      <dl className="grid grid-cols-2">
        {compare.rows.map(([story, real], index) => (
          <div key={story} className={`col-span-2 grid grid-cols-subgrid ${index > 0 ? "border-t border-line-soft" : ""}`}>
            <dt className="px-2 py-2.5 text-label leading-snug text-text">{story}</dt>
            <dd className="border-l border-line-soft px-2 py-2.5 text-label leading-snug text-text">{real}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** 表示用の URL（https:// と www. を省く） */
function displayUrl(url: string) {
  return url.replace(/^https?:\/\//, "").replace(/^www\./, "");
}

function Sources() {
  const { sources } = signalPage;
  return (
    <section className="flex flex-col gap-3 rounded-card border border-line-sunken bg-surface-sunken/90 px-4 py-4">
      <div className="flex items-center gap-2.5">
        <DocumentIcon className="h-[17px] w-[14px] shrink-0 text-text-muted" />
        <h2 className="text-caption font-bold tracking-[0.04em] text-text-strong">{sources.heading}</h2>
        <span className="ml-auto text-label text-text-muted">{sources.checkedAt}</span>
      </div>
      <ol className="flex flex-col">
        {sources.items.map((source, index) => (
          <li
            key={source.url}
            className={`grid grid-cols-[1.25rem_1fr] gap-y-0.5 py-3 ${index > 0 ? "border-t border-line-soft" : "pt-1"}`}
          >
            <span className="text-label font-bold text-real">{index + 1}</span>
            <span className="text-label font-bold text-real">{source.site}</span>
            <span className="col-start-2 text-caption font-bold leading-snug text-text-strong">{source.title}</span>
            <span className="col-start-2 text-label text-text-muted">― {source.about}</span>
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="col-start-2 break-all text-label text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
            >
              {displayUrl(source.url)}
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 8 後日談 3/3 BLC1（23_after_story_3.svg） */
export default function SignalPage() {
  return (
    <div className="stack-page flex flex-1 flex-col">
      <SpaceBackground tone="real" planet={false} clearTextBand />
      <StoryStrip tone="real" label={realStrip.label} note={realStrip.note} />
      <StoryHeading tone="real" tag={signalPage.tag} title={signalPage.title} sub={signalPage.sub} />

      <Flow />

      <div className="flex flex-col gap-3">
        {signalPage.lines.map((paragraphs) => (
          <NovaCard key={paragraphs[0]} tone="real" paragraphs={paragraphs} />
        ))}
      </div>

      <div className="flex items-center gap-3" role="separator">
        <span className="h-px flex-1 bg-text-muted/40" />
        <span className="text-label font-bold tracking-[0.1em] text-text-muted">{signalPage.divider}</span>
        <span className="h-px flex-1 bg-text-muted/40" />
      </div>

      <Compare />
      <NovaCard tone="real" paragraphs={signalPage.closing} />
      <Sources />

      <ActionArea>
        <Pager current={3} />
        <div className="h-3" aria-hidden />
        <SubButton href={routes.afterStory} back>
          {signalPage.back}
        </SubButton>
      </ActionArea>
    </div>
  );
}
