import { SubButton } from "@/app/(participant)/_components/ui";
import { routes } from "@/content/participant/routes";
import { Answer, Material, Observation } from "./explanation-parts";
import styles from "../easy/page.module.css";


const example = [
  { number: "①", name: "ゲルマニウム", before: "", letter: "G", after: "e" },
  { number: "②", name: "ケイ素", before: "S", letter: "i", after: "" },
  { number: "③", name: "窒素", before: "", letter: "N", after: "" },
] as const;
const extraction = [
  { number: "④", name: "ホウ素", before: "", letter: "B", after: "" },
  { number: "⑤", name: "塩素", before: "C", letter: "l", after: "" },
  { number: "⑥", name: "銅", before: "C", letter: "u", after: "" },
  { number: "⑦", name: "ネオン", before: "N", letter: "e", after: "" },
] as const;
const planets = [
  ["S", "Sun", "太陽"], ["M", "Mercury", "水星"], ["V", "Venus", "金星"],
  ["E", "Earth", "地球"], ["M", "Mars", "火星"], ["J", "Jupiter", "木星"],
  ["S", "Saturn", "土星"], ["U", "Uranus", "天王星"], ["N", "Neptune", "海王星"],
] as const;

function ElementLetters({ rows, caption }: { rows: readonly (typeof example[number] | typeof extraction[number])[]; caption: string }) {
  return <table className={styles.table}><caption>{caption}</caption><thead><tr><th scope="col">番号</th><th scope="col">元素と元素記号</th><th scope="col">読む字</th></tr></thead><tbody>{rows.map(row => <tr key={row.number}><th scope="row">{row.number}</th><td>{row.name}<br /><span className="font-mono text-base">{row.before}<strong>{row.letter}</strong>{row.after}</span></td><td><strong className="font-mono text-lg">{row.letter}</strong></td></tr>)}</tbody></table>;
}

export function NormalExplanation({ staff = false }: { staff?: boolean }) {
  return (
    <article className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>OBSERVATORY / ANSWER NOTES</p>
        <span className={styles.difficulty}>NORMAL</span>
        <h1>謎解き解説</h1>
        <p className={styles.lead}>記録のずれを直して、<br />隠された色を読み解こう。</p>
        <p>研究員の報告と付箋を照らし合わせ、元素周期表や色相環を使って、3回の観測条件を確かめていきます。</p>
        <nav aria-label="解説の目次" className={styles.contents}><a href="#noise">中謎</a><a href="#first">第1回観測</a><a href="#second">第2回観測</a><a href="#third">第3回観測</a></nav>
      </header>

      <section id="noise" className={styles.card} aria-labelledby="noise-title">
        <div className={styles.sectionLabel}>中謎 / ノイズ除去方法</div>
        <h2 id="noise-title">2人の記録を、それぞれ補正する</h2>
        <h3>波長：赤木さんの数字から50を引く</h3>
        <p>赤木研究員の報告書には、波長を640nmに固定してノイズを除去できたとあります。しかし、自由記入メモの付箋には、赤木さんは<strong>実際より50大きい数字を書いてしまう</strong>と書かれています。記録された640nmから50を引くと、実際に使った波長が分かります。</p>
        <Material file="akagi-note" width={235} height={187} label="自由記入メモ：赤木さんの数字は50大きい" />
        <div className={styles.equation}>640 − 50 = <strong>590<span>nm</span></strong></div>
        <h3>感度：MIDの1段階上を選ぶ</h3>
        <p>青山研究員の報告には、感度を<strong>MID</strong>に設定したと記録されています。しかし付箋を見ると、青山さんの測定器は<strong>感度を1つ小さく表示してしまう</strong>ことが分かります。</p>
        <Material difficulty="normal" file="aoyama-note" width={241} height={180} label="自由記入メモ：青山さんの測定器は感度を1つ小さく表示する" />
        <p>感度は「LOW → MID → HARD → MAX」の順。表示されたMIDより1段階上なので、実際の感度は<strong>HARD</strong>です。</p>
        <div className={styles.equation}>MID → <strong>HARD</strong></div>
        <Answer>波長590nm / 感度HARD</Answer>
        <details className={styles.source}><summary>NORMALの報告書を見る</summary><Material difficulty="normal" file="noise-report" width={417} height={680} label="NORMAL：ノイズ除去方法" /></details>
      </section>

      <aside className={styles.condition}><span>3回の観測に共通すること</span><strong>仰角は45度固定！</strong><p>方向とフィルターの色を変えながら観測します。</p></aside>

      <Observation id="first" number="01" title="かに座と、元素記号の文字">
        <h3>方向：かに座は90度</h3>
        <p>緑川研究員の記録には「かに座の方向」とあります。部屋にある十二星座時計盤でかに座を探すと、<strong>3時の位置</strong>にあります。12時を0度として時計回りに読むと、観測する方向は<strong>90度</strong>になります。</p>
        <Material file="zodiac-clock" width={1600} height={1600} label="十二星座時計盤：かに座は3時、90度の方向" />
        <h3>フィルター：空欄の表を元素周期表と重ねる</h3>
        <p>記録にある枠は、元素周期表の<strong>11〜18族・第1〜4周期</strong>を切り取ったもの。会場の「元素周期表」で同じ位置の元素を探します。</p>
        <Material difficulty="normal" file="periodic-puzzle" width={363} height={110} label="観測記録の手がかり：①②③ → GiN、フィルター → ④⑤⑥⑦" />
        <details className={styles.source}><summary>会場の「元素周期表」を見る</summary><Material difficulty="normal" file="periodic-table" width={1055} height={1491} label="元素周期表：空欄の表と同じ位置を探す" /></details>
        <p>「①②③ → GiN」は読み方のお手本です。番号のある位置に入る<strong>元素記号の、その位置の1文字</strong>を抜き出します。大文字・小文字もそのまま読みます。</p>
        <ElementLetters rows={example} caption="まず①〜③で読み方を確かめる" />
        <p className="mt-4">GeのG、Siのi、NのNをつなぐと、確かに<strong>GiN</strong>になります。同じ読み方で④〜⑦を見てみましょう。</p>
        <ElementLetters rows={extraction} caption="④〜⑦からフィルターの色を読む" />
        <div className={styles.equation}>B + l + u + e = <strong>Blue</strong></div>
        <p>Blueは英語で<strong>青</strong>。青のフィルターを選べば正解です。</p>
        <Answer>方向90度 / 青フィルター</Answer>
      </Observation>

      <Observation id="second" number="02" title="数字の補正と、英語の頭文字">
        <h3>方向：「185度」から50を引く</h3>
        <p>第2回の方向を報告しているのは赤木研究員です。中謎と同じように、記録の数字から50を引きます。</p>
        <div className={styles.equation}>185 − 50 = <strong>135<span>度</span></strong></div>
        <h3>フィルター：天体名を英語にしてみる</h3>
        <p>丸の中のアルファベットは、太陽から外側へ並べた<strong>天体の英語名の頭文字</strong>です。「太陽系惑星」のポスターを手がかりに、太陽・水星・金星・地球・火星・木星・土星・天王星・海王星の順に英語名を当てはめてみましょう。</p>
        <ol className={styles.planets} aria-label="太陽から海王星までの英語名と頭文字">{planets.map(([initial, english, name], index) => <li key={english} className={english === "Mars" ? styles.mars : undefined}><span>{index + 1}</span><b>{initial}</b><span>{english}<br />{name}</span>{english === "Mars" && <em>↑ 矢印の位置</em>}</li>)}</ol>
        <p>矢印が指すのは、5番目の<strong>M</strong>。この位置のMは<strong>Mars（火星）</strong>の頭文字です。「太陽系惑星」のポスターで火星の色を確認すると、選ぶフィルターは<strong>赤</strong>です。</p>
        <Answer>方向135度 / 赤フィルター</Answer>
      </Observation>

      <Observation id="third" number="03" title="早見表と、黄色の反対の色">
        <h3>使う道具は、青山さんの付箋がヒント</h3>
        <p>第3回の記録者は青山研究員です。自由記入メモにある青山さんの付箋には、<strong>最近、手作りの星座早見表にハマっている</strong>と書かれています。このひとことから、今回の方向は<strong>手作りの星座早見盤を使って調べる</strong>と気づけます。</p>
        <Material difficulty="normal" file="planisphere-note" width={141} height={168} label="青山さんの付箋：最近、手作りの星座早見表にハマっている" />
        <h3>方向：ステッキが60度のときのいて座</h3>
        <p>記録には「乙女のステッキが60度を指すときの、いて座の角度」とあります。手作りの星座早見盤を回し、<strong>おとめ座が手に持っているステッキが60度を指す位置</strong>で止めます。その位置でいて座の角度を読み取ると、<strong>135度</strong>になります。</p>
        <Material file="third-observation" width={568} height={568} label="第3回解説：ステッキが60度のとき、いて座は135度" />
        <p>第3回は青山研究員の記録なので、赤木さんの「50を引く」補正は使いません。</p>
        <h3>フィルター：黄色を際立たせる補色</h3>
        <p>「黄色を最も際立たせる色」は、会場の<strong>色相環</strong>が手がかりです。色相環で向かい合う色は<strong>補色</strong>の関係にあり、互いを引き立てます。</p>
        <Material difficulty="normal" file="color-wheel" width={1054} height={1492} label="色相環：黄色と向かい合う補色は紫" />
        <p>黄色の反対側にあるのは<strong>紫</strong>。したがって、使いたいフィルターは紫です。</p>
        <h3>紫は赤と青を組み合わせる</h3>
        <p>使いたい色は紫ですが、装置に紫のボタンはありません。そこで、紫を作る2つの色を考えます。<strong>赤と青の両方を押す</strong>と、この観測装置では2色を組み合わせた紫のフィルターになります。</p>
        <div className={styles.mix} aria-label="赤と青を組み合わせると紫"><span className={styles.red}>赤</span><b>＋</b><span className={styles.blue}>青</span><b>＝</b><span className={styles.purple}>紫</span></div>
        <Answer>方向135度 / 赤＋青（紫）</Answer>
      </Observation>

      <section className={styles.card} aria-labelledby="summary-title">
        <div className={styles.sectionLabel}>ANSWER SHEET</div><h2 id="summary-title">答えを振り返る</h2>
        <dl className={styles.noiseSummary}><div><dt>波長</dt><dd>590nm</dd></div><div><dt>感度</dt><dd>HARD</dd></div></dl>
        <table className={styles.table}><caption>大謎の観測条件（仰角はすべて45度）</caption><thead><tr><th scope="col">観測</th><th scope="col">方向</th><th scope="col">フィルター</th></tr></thead><tbody><tr><th scope="row">第1回</th><td>90度</td><td>青（Blue）</td></tr><tr><th scope="row">第2回</th><td>135度</td><td>赤（Mars）</td></tr><tr><th scope="row">第3回</th><td>135度</td><td>赤＋青（紫）</td></tr></tbody></table>
        <details className={styles.source}><summary>NORMALの「観測記録2」を見る</summary><Material difficulty="normal" file="observations" width={417} height={672} label="NORMAL：観測記録2" /></details>
      </section>
      <footer className={styles.footer}><p>記録の補正に加えて、元素記号の文字・英語の頭文字・補色の関係をたどることで、答えがつながりました。</p>{!staff && <SubButton href={routes.afterStory} back>後日談へ戻る</SubButton>}</footer>
    </article>
  );
}

