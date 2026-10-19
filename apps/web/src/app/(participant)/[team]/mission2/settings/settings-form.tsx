"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { SelectableGrid } from "@/app/(participant)/_components/selectable";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { Card, StatusChip, SunkenPanel } from "@/app/(participant)/_components/ui";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";
import { teamRoutes } from "@/content/participant/routes";
import {
  emptyInterference,
  isInterferenceCorrect,
  normalizeInterference,
  teamStorageKey,
  type InterferenceInput,
} from "@/content/participant/answers";

/** 干渉の解除を見せてから大謎へ進むまでの間 */
const CLEAR_DELAY_MS = 2500;

/**
 * 観測波長と感度を選ぶ。両方そろうたびに信号と照合する。
 * 一致したら干渉の解除を見せてから、大謎の画面へ移る。保存ボタンは置かない。
 */
export function SettingsForm({
  wavelength,
  sensitivity,
  waitTitle,
}: {
  wavelength: { heading: string; marks: readonly string[] };
  sensitivity: { heading: string; options: readonly { label: string }[] };
  waitTitle: string;
}) {
  const team = useTeamSegment();
  const router = useRouter();
  const routes = teamRoutes(team);
  const [stored, setInput] = useSessionState<InterferenceInput>(
    teamStorageKey(team, "interference"),
    emptyInterference,
  );
  const input = normalizeInterference(stored);
  const bothSet = Boolean(input.wavelength && input.sensitivity);
  const cleared = bothSet && isInterferenceCorrect(input);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!cleared) return;
    timer.current = setTimeout(() => router.push(routes.mission3), CLEAR_DELAY_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [cleared, router, routes.mission3]);

  return (
    <>
      <Card className="flex flex-col gap-3 px-4 py-3">
        <h2 className="text-header font-bold tracking-[0.06em] text-text-strong">
          {wavelength.heading}
        </h2>

        <SelectableGrid
          label={wavelength.heading}
          columns={4}
          allowDeselect
          value={input.wavelength}
          onChange={(next) => setInput({ ...input, wavelength: next })}
          options={wavelength.marks.map((mark) => ({ label: mark, sub: "nm" }))}
        />

        <h2 className="mt-1 text-header font-bold tracking-[0.06em] text-text-strong">
          {sensitivity.heading}
        </h2>

        <SelectableGrid
          label={sensitivity.heading}
          options={sensitivity.options}
          columns={2}
          allowDeselect
          value={input.sensitivity}
          onChange={(next) => setInput({ ...input, sensitivity: next })}
        />

        <SendStatus bothSet={bothSet} cleared={cleared} waitTitle={waitTitle} />
      </Card>
    </>
  );
}

function SendStatus({
  bothSet,
  cleared,
  waitTitle,
}: {
  bothSet: boolean;
  cleared: boolean;
  waitTitle: string;
}) {
  // 正解のあとは干渉の解除を見せる。参加者の操作はいらない
  if (cleared) {
    return (
      <WaitingNotice
        tone="success"
        title="信号と一致しました。干渉を解除しています"
        detail="解除が終わると、次の調査へ自動で進みます。"
      />
    );
  }

  // 解除されるまでは、どの表示にも「干渉 継続中」を添えて、まだ終わっていないことを伝える
  return (
    <SunkenPanel role="status" className="flex items-start gap-2.5 px-3 py-2">
      <StatusChip tone="danger">干渉 継続中</StatusChip>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {bothSet ? (
          // 一致しなければ何も起きない。待たせ続けず、選び直せることを伝える
          <>
            <p className="text-caption font-bold text-white">{waitTitle}</p>
            <p className="text-caption font-medium text-text-muted">
              一致すれば、すぐに干渉が解除されます。変化がなければ、研究資料を見直して選び直してください。
            </p>
          </>
        ) : (
          <p className="text-caption font-bold text-text-muted">
            波長と感度を両方選ぶと、研究室システムで照合されます
          </p>
        )}
      </div>
    </SunkenPanel>
  );
}
