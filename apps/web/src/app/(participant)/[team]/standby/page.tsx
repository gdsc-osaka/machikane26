import type { Metadata } from "next";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import { buildJoinWaitingScreen } from "@/content/participant";
import { parseTeamSegment } from "@/content/participant/routes";
import { Card, PageHeading } from "@/app/(participant)/_components/ui";


/** 画面には出さないが、タブ・共有時の説明として使う */
function waitingDescription(teamId: string) {
  return `チーム ${teamId} の研究端末として接続しました。`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ team: string }>;
}): Promise<Metadata> {
  const { team } = await params;
  const { meta } = buildJoinWaitingScreen(parseTeamSegment(team) ?? "A");
  return {
    title: meta.title,
    description: waitingDescription(parseTeamSegment(team) ?? "A"),
  };
}

function Emblem() {
  return (
    <svg
      viewBox="0 0 220 220"
      className="h-[200px] w-[200px]"
      aria-hidden
    >
      <defs>
        <radialGradient
          id="emblem-glow"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(110 110) scale(110)"
        >
          <stop offset="0" stopColor="var(--color-accent-blue)" stopOpacity="0.35" />
          <stop offset="1" stopColor="var(--color-accent-blue)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="110" cy="110" r="110" fill="url(#emblem-glow)" />
      <circle cx="110" cy="110" r="78" fill="none" stroke="var(--color-line-orbit)" />
      <circle
        cx="110"
        cy="110"
        r="58"
        fill="none"
        stroke="var(--color-accent-blue-soft)"
        strokeDasharray="2 5"
        strokeOpacity="0.8"
      />
      <circle cx="110" cy="110" r="40" fill="var(--color-surface)" stroke="var(--color-line)" />
      <circle cx="110" cy="110" r="15" fill="none" stroke="#ffffff" strokeWidth="2.2" />
      <ellipse
        cx="110"
        cy="110"
        rx="27"
        ry="8.5"
        transform="rotate(-28 110 110)"
        stroke="#ffffff"
        strokeWidth="2.2"
        fill="none"
      />
      <path
        d="M131 83 L132.39 88.61 L138 90 L132.39 91.39 L131 97 L129.61 91.39 L124 90 L129.61 88.61 Z"
        fill="#ffffff"
      />
      <circle cx="174.38" cy="65.96" r="3" fill="var(--color-accent)" />
      <circle cx="63.53" cy="144.71" r="2.6" fill="var(--color-accent-purple)" />
    </svg>
  );
}

export default async function StandbyPage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const { meta, infoCardLabel, infoRows, waitingLabel, keepOpenNotice } =
    buildJoinWaitingScreen(parseTeamSegment(team) ?? "A");

  return (
    <div className="stack-page flex flex-1 flex-col items-center">
      <Emblem />

      <PageHeading
        eyebrow={meta.eyebrow}
        title={meta.title}
        align="center"
      />

      <Card className="w-full px-4 py-3">
        <p className="text-caption font-bold tracking-[0.1em] text-accent">
          {infoCardLabel}
        </p>
        <dl className="mt-3 flex flex-col">
          {infoRows.map((row, index) => (
            <div
              key={row.key}
              className={`flex items-baseline gap-4 py-2.5 ${
                index > 0 ? "border-t border-line-soft" : ""
              }`}
            >
              <dt className="w-[6.5em] shrink-0 text-caption font-medium tracking-[0.05em] text-text-muted">
                {row.key}
              </dt>
              <dd className="text-body font-bold tracking-[0.04em] text-text-strong">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <WaitingNotice title={waitingLabel} detail="説明が始まると、画面は自動で切り替わります。" />

      <p className="text-center text-caption font-medium text-text-muted">{keepOpenNotice}</p>

    </div>
  );
}
