"use client";

export default function Error({ retry }: { retry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <h1 className="text-xl font-semibold tracking-tight">
        エラーが発生しました
      </h1>
      <button
        type="button"
        onClick={() => retry()}
        className="rounded border border-black/15 px-3 py-1.5 text-sm dark:border-white/20"
      >
        再試行
      </button>
    </div>
  );
}
