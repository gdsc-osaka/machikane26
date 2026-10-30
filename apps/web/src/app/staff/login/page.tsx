"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { isMock } from "@/lib/api";

type LoginState = "idle" | "submitting";

export default function StaffLoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [state, setState] = useState<LoginState>("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    if (isMock) { router.replace("/staff"); return; }
    void fetch("/api/auth/staff/session", { credentials: "same-origin", cache: "no-store" })
      .then((response) => { if (response.ok) router.replace("/staff"); })
      .catch(() => {});
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "submitting" || password.length === 0) return;
    setState("submitting");
    setError("");
    try {
      const response = await fetch("/api/auth/staff/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ password }),
      });
      setPassword("");
      if (!response.ok) {
        setError(response.status === 401 ? "パスワードが違います。" : response.status === 429
          ? "試行回数の上限に達しました。しばらく待ってください。"
          : response.status === 503 ? "ログイン用サーバーを利用できません。しばらくしてからお試しください。"
          : "ログインできません。もう一度お試しください。");
        return;
      }
      const session = await fetch("/api/auth/staff/session", { credentials: "same-origin", cache: "no-store" });
      if (!session.ok) {
        setError("ログイン状態を確認できません。もう一度お試しください。");
        return;
      }
      router.push("/staff");
    } catch {
      setError("サーバーに接続できません。通信状態を確認してください。");
    } finally {
      setState("idle");
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md items-center px-6 py-12">
      <form onSubmit={submit} className="w-full space-y-6 rounded-xl border border-white/20 bg-white/5 p-6">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">スタッフログイン</h1>
          <p className="text-sm text-signal-dim">運営から共有されたパスワードを入力してください。</p>
        </div>
        <div className="space-y-2">
          <label htmlFor="staff-password" className="block text-sm font-medium">共通パスワード</label>
          <input
            id="staff-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={state === "submitting"}
            className="min-h-11 w-full rounded border border-white/30 bg-base-bg px-3 text-white focus:outline-2 focus:outline-offset-2 focus:outline-white"
          />
        </div>
        {error && <p role="alert" className="text-sm text-signal-red">{error}</p>}
        <button type="submit" disabled={state === "submitting" || !password}
          className="min-h-11 w-full rounded bg-white px-4 py-2 font-semibold text-base-bg disabled:opacity-50">
          {state === "submitting" ? "確認中…" : "ログイン"}
        </button>
      </form>
    </main>
  );
}
