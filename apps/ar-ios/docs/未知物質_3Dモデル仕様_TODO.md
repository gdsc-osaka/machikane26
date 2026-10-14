# 未知物質の現行仕様と制作TODO

現行の判断は[AR班TODO](../AR班_TODO.md)を優先します。[詳細な制作履歴](archive/未知物質_3Dモデル仕様_2026-10-11.md)には旧寸法・旧イベント・過去の実装待ちが残るため、本番仕様として採用しません。

- X-Rayで床下を見る。地表に物理的な穴のヘリを作らない。
- 未知物質の外接球直径48cm、中心は床下25cm、スキャン径80cm。旧42cm/40cm/70cmは制作履歴。
- Filterなしは模様を非表示。適用時は残存模様全体をFilter色で表示し、ベース材質を別制御する。
- 大謎はSCAN時だけ判定。Step1/2で模様A/Bを除き、Step3で星座を強調。現在の本体は16個の汎用星と簡易バンドで、Blenderの17星・接続線とは未統合。
- 中謎は干渉解除の表示をServerが受理して解禁する。指定床への再観測は追加しない。
- [Draft04](../assets/unknown_substance/draft04/README.md)の外観、[Draft06](../assets/unknown_substance/draft06/README.md)の星座投影、[Draft07](../assets/unknown_substance/draft07/README.md)の比較カードを制作資産として同梱。
- 現行ARの大謎判定は、Step 1=`Yaw 0° / Elevation 35°`、Step 2=`60° / 40°`、Step 3=`-60° / 50°`、全Step共通で`Yaw ±15° / Elevation ±12°`（境界値を含む）。これは`FinalPuzzleConfig`の暫定実装値。
- 45°・1.1mはBlenderの制作基準であり、現行ARのゲーム判定値とは別。ゲームの本番正解角度・許容誤差・本番RA/DECは未確定。

## 未完了

- [ ] 紙の謎・星海図とモデルの接続関係、A1〜A4共通外観を他班と確定。
- [ ] 本番3層模様、Filter連動、剥離・星座強調・停止波演出の統合。
- [ ] 正解方位と仰角を固定した距離補正、視点依存の虹色ベース。
- [ ] 単位・原点・床面・Z-up/Y-up変換を確認し、ガイドを除いてUSDZ/Android向け形式へ書出し。
- [ ] Playgrounds組込みと実機の結像・負荷・会場品質を確認。

[制作手順・依存関係](ASSET_PIPELINE.md)、[Android移植ガイド](ANDROID_PORTING.md)を参照。配布用コピーのパス修正は上の完了条件の合格ではありません。
