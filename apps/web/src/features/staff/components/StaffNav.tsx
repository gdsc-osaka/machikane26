import Link from "next/link";

/**
 * スタッフ画面の行き来。
 *
 * session管理を起動する画面（準備・進行・チーム状況・NOVA）と、起動しない画面
 * （予約台帳）の両方から使うので、provider からは独立させている。ここに載っていない
 * 画面はURLを直接打つしかなくなるため、スタッフ画面を足したらこの表にも足す。
 */
export function StaffNav({ mock = false }: { mock?: boolean }) {
  return (
    <nav
      aria-label="スタッフ画面"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-base-line bg-base-panel px-6 py-3 text-sm"
    >
      <div className="flex flex-wrap gap-5">
        <Link href="/staff/cue">進行</Link>
        <Link href="/staff/teams">チーム状況</Link>
        <Link href="/staff">準備</Link>
        <Link href="/staff/nova/control">NOVA操作</Link>
        <Link href="/staff/reserve">予約台帳</Link>
        <Link href="/staff/puzzles">謎の解説</Link>
      </div>
      {mock && <span className="text-signal-amber">モック表示</span>}
    </nav>
  );
}
