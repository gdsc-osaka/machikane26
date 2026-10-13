import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-start justify-center gap-4 px-4 py-8">
      <h1 className="text-xl font-semibold tracking-tight">
        ページが見つかりません
      </h1>
      <Link href="/" className="text-sm underline underline-offset-4">
        トップへ戻る
      </Link>
    </div>
  );
}
