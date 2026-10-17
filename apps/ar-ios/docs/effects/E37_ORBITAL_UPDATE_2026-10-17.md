# E37 軌道改修版（2026-10-17）

PR #21を取り込んだmain 20a013587ffb0b2a1103df09a854582d9a31ecc7 からの差分です。DSHで更新されたcollectors-choreography.jsとE37-v7.js、レビュー、実録画を同期しました。

奥2機は地球の地平線に沿う曲線で上昇し、機首を進行方向へ向け、後方へ推進ジェットを噴きます。到着時は主衛星先端へ約66度回頭します。15秒の尺、Web下→上／AR左→右と右側コンパス、Sol設定は変更しません。

新しい録画を独立デコードし、Web390×844は14.964122秒、AR1024×768は14.964441秒、発射白フラッシュ各1フレームを確認しました。実時間5周は85,107ms、canvasは1枚を維持。390/768/1365pxでの統合表示・操作もPASSです。

- [専用プレビュー](../../previews/effects/e37/v7/preview/index.html)
- [現行レビュー](../../previews/effects/reviews/E37-orbital-20261017.json)
- [新しい動画検証](../../previews/effects/e37/v7/evidence/codex-video-verification.json)
- [既存の移植上の注意点](E37_FINAL_2026-10-17.md)

元のblendは同一です。サブ衛星6方向のレンダーPNGとUVメタデータ、新しいrender_v7_pods.pyを同期しました。今回の同期作業で再レンダーは実行していません。前回のレビューは履歴として残し、manifestの参照を今回の版に更新しました。今回の軌道改修への人の審美承認はPENDING_HUMAN_REVIEW、実機/HW/実ServerはNOT_TESTEDです。
