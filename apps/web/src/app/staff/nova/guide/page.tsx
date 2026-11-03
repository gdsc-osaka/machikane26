import Link from "next/link";

const progression = [
  ["Q1 導入", "進行の「ゲーム開始」でServerがゲーム中になると自動再生。"],
  ["Q1 観測案内", "フィルター選択・移動・登録の各案内をスタッフが手動開始。参加者の操作を待ってから次へ進める。"],
  ["Q2 解析", "Q1完了後、参加しているチーム全ての最新観測が正解。または進行の「解析開始」。流し始めると「解析開始」をServerへ送る。"],
  ["Q3 警告・復旧案内", "Q2を最後まで流すと「未知信号」をServerへ送る。Serverが干渉段階になると警告、続けて復旧案内を連続再生。"],
  ["Q4 逆探知", "Q3復旧案内完了後、干渉段階で1チーム以上のAR除去が完了。"],
  ["Q5 信号源", "Q4完了後、全4チームの大謎完了。座標READYだけでは開始しない。"],
  ["Q5 送信案内", "信号源説明終了、Serverが最終送信段階（全チームの座標入力で自動、または進行の「停止波ボタン表示」）。「送信ボタンを押してください。」で止まる。"],
  ["Q5 カウントダウン", "進行の「停止波演出」でServerが開始時刻を予約すると「停止波の送信を開始します。3、2、1……送信！」。「送信！」を停止波の開始時刻に合わせる。"],
  ["Q5 停止波", "Serverの開始・終了時刻に追従して表示。"],
  ["Q5 完了・Q6 退出案内", "送信案内終了、停止波演出が終わりServerが完了を確定。確認なしで完了台詞→Q6を連続再生。"],
] as const;

export default function NovaGuidePage() {
  return <main className="mx-auto max-w-5xl space-y-8 px-6 py-8 text-sm leading-7 text-slate-200">
    <header className="space-y-2"><h1 className="text-2xl font-bold text-white">NOVA 操作方法</h1><p>操作画面は上映中ずっと開きます。上映画面と進行は別タブで開いてください。</p><Link href="/staff/nova/control" className="text-cyan-300 underline">NOVA操作へ戻る</Link></header>
    <section className="space-y-2"><h2 className="text-lg font-bold text-white">開場前</h2><ol className="list-decimal space-y-1 pl-6"><li>Staffにログインし、対象セッションを確認します。認証が切れると上映画面も停止するため、開場前に両画面のログイン状態を確認します。</li><li>操作画面から上映画面を別窓で開きます。同じPC・origin・ブラウザプロファイルを使います。</li><li>上映画面の「素材・音声設定」で3Dライブ通信モードの準備と音声ロック解除を行い、テストチャイムを確認します。本番では試験用素材モードを使いません。</li><li>操作画面で上映画面の接続、素材READY、Server通信OPEN、対象セッションを確認します。</li></ol></section>
    <section className="space-y-2"><h2 className="text-lg font-bold text-white">自動再生条件</h2><p>AUTOマスターと対象台詞の個別AUTOを両方ONにします。素材準備、前の台詞の完了またはSKIP、通信条件も必要です。再生中と一時停止中は割り込みません。各台詞の現在の条件と待機理由は操作画面の一覧で確認できます。</p><div className="overflow-x-auto"><table className="w-full border-collapse text-left"><thead><tr><th className="border-b border-slate-600 p-2">場面</th><th className="border-b border-slate-600 p-2">開始条件</th></tr></thead><tbody>{progression.map(([cue, condition]) => <tr key={cue}><th className="border-b border-slate-800 p-2 align-top font-medium text-cyan-200">{cue}</th><td className="border-b border-slate-800 p-2">{condition}</td></tr>)}</tbody></table></div><p>AUTOマスターとQ2の個別AUTOがONなら、Q2に合わせて「解析開始」「未知信号」をNOVA操作がServerへ送ります（手動でQ2を流したときも同じ）。それ以外のNOVAの手動再生はServerの進行を変えません。停止波ボタン表示は全チームが座標を入力すると自動で、揃わないときは進行で押します。停止波演出は、送信案内のあと参加者がスマホを開いたのを確かめてから進行で押します。AUTOマスターはゲーム開始の前にONにします。</p></section>
    <section className="space-y-2"><h2 className="text-lg font-bold text-white">手動操作と復旧</h2><ul className="list-disc space-y-1 pl-6"><li>「次の台詞を再生」はスタッフ判断で開始します。Spaceも使えます。</li><li>一時停止中は進行しません。「再開」で続きから再生します。</li><li>「待機へ戻す」またはEscは再生を止め、AUTOマスターをOFFにします。</li><li>再演とスキップは「復旧操作」で台詞を選んで実行します。消化済みの台詞は通信の再取得だけでは再演しません。</li><li>再読み込み・セッション切替後はAUTOマスターがOFFになります。最新状態と履歴を確認し、必要な場合だけ再度ONにします。上映中の再読み込みでは復旧確認から「続きから」「先頭から」「完了扱い」を選びます。</li><li>通信の切断・再接続や、操作画面が応答しない間は「AUTO一時停止中」と表示して自動発話を止めます。AUTOマスターはONのままで、解消すると自動で再開します。通信の瞬断なら、通信が戻ってから10秒ほどで自動でつながり直します。止めておきたいときはAUTOマスターをOFFにします。</li><li>新規RunはNOVAの再生履歴だけを作り直します。Serverの回答や進行はリセットしません。</li></ul><p>上映画面のShift+Sで設定、Shift+Oで緊急ローカル操作を開きます。操作画面と上映画面がつながらない場合は、同じPC・ブラウザプロファイル・サイトか、重複した画面がないかを確認してください。</p></section>
  </main>;
}
