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

function ZodiacDirections() {
  const animals = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
  return <figure className={styles.material}>
    <svg viewBox="0 0 300 300" className="w-full" role="img" aria-label="子を12時に置き、干支を時計回りに並べると、卯は3時、90度になる">
      <circle cx="150" cy="150" r="104" fill="#edf0e9" stroke="#a9b9b3" />
      <circle cx="150" cy="150" r="77" fill="none" stroke="#cbd5cc" />
      <path d="M150 150V65M150 150H237l-9-5m9 5-9 5" fill="none" stroke="#46778b" strokeWidth="2" />
      <circle cx="150" cy="150" r="3" fill="#46778b" />
      {animals.map((animal,index)=>{const angle=index*Math.PI/6;return <text key={animal} x={150+104*Math.sin(angle)} y={150-104*Math.cos(angle)} dy=".35em" textAnchor="middle" fill={index===0||index===3?"#205d7c":"#526966"} stroke="#edf0e9" strokeWidth="7" paintOrder="stroke" fontSize={index===0||index===3?22:16} fontWeight={index===0||index===3?700:400}>{animal}</text>;})}
      <text x="150" y="18" textAnchor="middle" fill="#406a7c" fontSize="12">12時 / 0度</text>
      <text x="150" y="288" textAnchor="middle" fill="#205d7c" fontSize="14">卯は3時の方向 → 90度</text>
    </svg><figcaption>子を上にして、十二支を時計回りに並べた図</figcaption>
  </figure>;
}

export function HardExplanation({ staff = false }: { staff?: boolean }) {
  return (
    <article className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>OBSERVATORY / ANSWER NOTES</p>
        <span className={styles.difficulty}>HARD</span>
        <h1>謎解き解説</h1>
        <p className={styles.lead}>文字に隠れた数字と、<br />壁に残った色を読み解こう。</p>
        <p>研究員の付箋、元素周期表、干支、そして残像。部屋にある手がかりをつなげて、観測条件をひとつずつ確かめます。</p>
        <nav aria-label="解説の目次" className={styles.contents}><a href="#noise">中謎</a><a href="#first">第1回観測</a><a href="#second">第2回観測</a><a href="#third">第3回観測</a></nav>
      </header>

      <section id="noise" className={styles.card} aria-labelledby="noise-title">
        <div className={styles.sectionLabel}>中謎 / ノイズ除去方法</div>
        <h2 id="noise-title">「Pr」は、何の数字を表す？</h2>
        <h3>スコープの名前から「Pr」を取り出す</h3>
        <p>赤木研究員の報告には「波長は観測スコープの名前の上の二文字からわかるはず」とあります。スコープの名前は<strong>Prizm</strong>。最初の2文字を取り出すと、<strong>Pr</strong>です。</p>
        <div className={styles.equation}><strong>Pr</strong>izm → <strong>Pr</strong></div>
        <h3>「Vさい」と「23歳」が教える法則</h3>
        <p>Prだけでは波長の数字になりません。自由記入メモを読むと、赤木さんは緑川さんの誕生日について<strong>「Vさい」</strong>と書いています。一方、緑川さん自身の付箋には<strong>「23歳」</strong>とあります。</p>
        <Material difficulty="hard" file="akagi-age-note" width={127} height={155} label="赤木さんの付箋：緑川さんはVさい" />
        <Material difficulty="hard" file="midorikawa-age-note" width={220} height={169} label="緑川さんの付箋：23歳の誕生日と、赤木さんの化学の趣味" />
        <p>同じ人の年齢を表しているので、<strong>V＝23</strong>と考えられます。緑川さんの付箋には、赤木さんが最近化学にハマり、会話にアルファベットが混ざるとも書かれています。</p>
        <p>会場の元素周期表でVを探すと、<strong>バナジウム（V）の原子番号は23</strong>。赤木さんは、数字を原子番号に対応する元素記号で表していたのです。</p>
        <details className={styles.source}><summary>会場の「元素周期表」を見る</summary><Material difficulty="normal" file="periodic-table" width={1055} height={1491} label="元素周期表：Vは23番、Prは59番" /></details>
        <h3>Prの原子番号は59</h3>
        <p>同じ法則でPrを調べると、<strong>プラセオジム（Pr）は原子番号59</strong>です。報告書にある波長候補は420・450・590・640nm。この中で59から始まる候補は、<strong>590nm</strong>だけです。</p>
        <div className={styles.equation}>Pr → 59 → <strong>590<span>nm</span></strong></div>
        <h3>感度：MIDの1段階上を選ぶ</h3>
        <p>青山研究員の報告には、感度を<strong>MID</strong>に設定したと記録されています。しかし付箋を見ると、青山さんの測定器は<strong>感度を1つ小さく表示してしまう</strong>ことが分かります。</p>
        <Material difficulty="normal" file="aoyama-note" width={241} height={180} label="自由記入メモ：青山さんの測定器は感度を1つ小さく表示する" />
        <p>感度は「LOW → MID → HARD → MAX」の順。表示されたMIDより1段階上なので、実際の感度は<strong>HARD</strong>です。</p>
        <div className={styles.equation}>MID → <strong>HARD</strong></div>
        <Answer>波長590nm / 感度HARD</Answer>
        <details className={styles.source}><summary>HARDの報告書を見る</summary><Material difficulty="hard" file="noise-report" width={417} height={680} label="HARD：ノイズ除去方法" /></details>
      </section>

      <aside className={styles.condition}><span>3回の観測に共通すること</span><strong>仰角は45度固定！</strong><p>方向とフィルターの色を変えながら観測します。</p></aside>

      <Observation id="first" number="01" title="卵から点を引いて、干支の方向へ">
        <h3>卵の絵を漢字にして、点を2つ除く</h3>
        <Material difficulty="hard" file="direction-puzzle" width={363} height={32} label="第1回の方向の謎：卵の絵から点を2つ引く。子供の絵が12時方向" />
        <p>卵のイラストを漢字の<strong>「卵」</strong>に置き換えます。そこから筆画の点を2つ取り除くと、<strong>「卯」</strong>という字になります。</p>
        <div className={styles.equation}>卵 − 点2つ = <strong>卯</strong></div>
        <h3>子を12時に置くと、卯は3時</h3>
        <p>「子供の絵が12時方向」という条件では、子供の<strong>「子」</strong>に注目します。子は十二支の<strong>子（ね）</strong>。子を12時に置き、「子・丑・寅・卯……」と時計回りに並べると、<strong>卯（う）は3時</strong>の方向になります。</p>
        <ZodiacDirections />
        <p>12時を0度として時計回りに読むので、3時の方向は<strong>90度</strong>です。</p>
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
        <p>第2回の方向を報告しているのは赤木研究員です。付箋には、赤木さんは<strong>実際より50大きい数字を書いてしまう</strong>とあります。記録された185度から、余分な50を引きましょう。</p>
        <Material difficulty="hard" file="akagi-offset-note" width={145} height={158} label="付箋：赤木さんの数字の記録は実際より50大きい" />
        <div className={styles.equation}>185 − 50 = <strong>135<span>度</span></strong></div>
        <h3>フィルター：天体名を英語にしてみる</h3>
        <p>「SMVEMJSUN」というアルファベットの並びは、太陽から外側へ並べた<strong>天体の英語名の頭文字</strong>です。「太陽系惑星」のポスターを手がかりに、太陽・水星・金星・地球・火星・木星・土星・天王星・海王星の順に英語名を当てはめてみましょう。</p>
        <ol className={styles.planets} aria-label="太陽から海王星までの英語名と頭文字">{planets.map(([initial, english, name], index) => <li key={english} className={english === "Mars" ? styles.mars : undefined}><span>{index + 1}</span><b>{initial}</b><span>{english}<br />{name}</span>{english === "Mars" && <em>↑ 矢印の位置</em>}</li>)}</ol>
        <p>矢印が指すのは、5番目の<strong>M</strong>。この位置のMは<strong>Mars（火星）</strong>の頭文字です。「太陽系惑星」のポスターで火星の色を確認すると、選ぶフィルターは<strong>赤</strong>です。</p>
        <Answer>方向135度 / 赤フィルター</Answer>
      </Observation>

      <Observation id="third" number="03" title="早見盤と、白い壁に見えた月">
        <h3>使う道具は、青山さんの付箋がヒント</h3>
        <p>第3回の記録者は青山研究員です。自由記入メモにある青山さんの付箋には、<strong>最近、手作りの星座早見表にハマっている</strong>と書かれています。このひとことから、今回の方向は<strong>手作りの星座早見盤を使って調べる</strong>と気づけます。</p>
        <Material difficulty="normal" file="planisphere-note" width={141} height={168} label="青山さんの付箋：最近、手作りの星座早見表にハマっている" />
        <h3>方向：ステッキが60度のときのいて座</h3>
        <p>記録には「乙女のステッキが60度を指すときの、いて座の角度」とあります。手作りの星座早見盤を回し、<strong>おとめ座が手に持っているステッキが60度を指す位置</strong>で止めます。その位置でいて座の角度を読み取ると、<strong>135度</strong>になります。</p>
        <Material file="third-observation" width={568} height={568} label="第3回解説：ステッキが60度のとき、いて座は135度" />
        <p>第3回は青山研究員の記録なので、赤木さんの「50を引く」補正は使いません。</p>
        <h3>壁に見えた月の色は、黄色</h3>
        <p>観測記録には、観測を続けてふと壁を見ると月の模様が見え、その色は実験室にある同じような模様の色と同じだった、とあります。会場の<strong>「宇宙の幾何学」</strong>を見ると、三日月の模様は<strong>黄色</strong>です。</p>
        <Material difficulty="hard" file="moon-pattern" width={600} height={960} label="宇宙の幾何学：黄色の三日月と星の模様" />
        <h3>見えたのは、フィルターの色の「残像」</h3>
        <p>ここで黄色のフィルターを選びたくなりますが、月が見えたのは<strong>スコープをのぞき続けたあと、白い壁に目を移したとき</strong>です。壁に映った模様は、観測していた画面の<strong>残像</strong>でした。</p>
        <p>色を見続けたあと白い面を見ると、見ていた色の<strong>補色の残像</strong>が現れることがあります。つまり、壁に見えた黄色から、元の画面の色を逆にたどる必要があります。</p>
        <p>会場の色相環では、向かい合う色が補色です。<strong>黄色の向かい側は紫</strong>なので、実験中に見ていた画面、つまりフィルターの色は<strong>紫</strong>だったと分かります。</p>
        <Material difficulty="normal" file="color-wheel" width={1054} height={1492} label="色相環：黄色と向かい合う補色は紫" />
        <div className={styles.answer}><span>色を逆にたどる</span><strong>壁の残像：黄色<br />観測中のフィルター：紫</strong></div>
        <h3>紫は赤と青を組み合わせる</h3>
        <p>使いたい色は紫ですが、装置に紫のボタンはありません。そこで、紫を作る2つの色を考えます。<strong>赤と青の両方を押す</strong>と、この観測装置では2色を組み合わせた紫のフィルターになります。</p>
        <div className={styles.mix} aria-label="赤と青を組み合わせると紫"><span className={styles.red}>赤</span><b>＋</b><span className={styles.blue}>青</span><b>＝</b><span className={styles.purple}>紫</span></div>
        <Answer>方向135度 / 赤＋青（紫）</Answer>
      </Observation>

      <section className={styles.card} aria-labelledby="summary-title">
        <div className={styles.sectionLabel}>ANSWER SHEET</div><h2 id="summary-title">答えを振り返る</h2>
        <dl className={styles.noiseSummary}><div><dt>波長</dt><dd>590nm</dd></div><div><dt>感度</dt><dd>HARD</dd></div></dl>
        <table className={styles.table}><caption>大謎の観測条件（仰角はすべて45度）</caption><thead><tr><th scope="col">観測</th><th scope="col">方向</th><th scope="col">フィルター</th></tr></thead><tbody><tr><th scope="row">第1回</th><td>90度</td><td>青（Blue）</td></tr><tr><th scope="row">第2回</th><td>135度</td><td>赤（Mars）</td></tr><tr><th scope="row">第3回</th><td>135度</td><td>赤＋青（紫）</td></tr></tbody></table>
        <details className={styles.source}><summary>HARDの「観測記録2」を見る</summary><Material difficulty="hard" file="observations" width={417} height={672} label="HARD：観測記録2" /></details>
      </section>
      <footer className={styles.footer}><p>元素記号を数字として読むこと、絵を漢字にすること、残像から元の色をたどること。それぞれの気づきをつなげると、観測条件がそろいました。</p>{!staff && <SubButton href={routes.afterStory} back>後日談へ戻る</SubButton>}</footer>
    </article>
  );
}

