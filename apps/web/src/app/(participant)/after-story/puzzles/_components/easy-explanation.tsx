import { SubButton } from "@/app/(participant)/_components/ui";
import { routes } from "@/content/participant/routes";
import { Answer, Material, Observation } from "./explanation-parts";
import styles from "../easy/page.module.css";


const planets = [
  ["た", "太陽"], ["す", "水星"], ["き", "金星"], ["ち", "地球"],
  ["か", "火星"], ["も", "木星"], ["ど", "土星"], ["て", "天王星"], ["か", "海王星"],
] as const;

/** 解答を含むため、既存のクリア後閲覧制限が適用される後日談配下に置く。 */
export function EasyExplanation({ staff = false }: { staff?: boolean }) {
  return (
    <article className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>OBSERVATORY / ANSWER NOTES</p>
        <span className={styles.difficulty}>EASY</span>
        <h1>謎解き解説</h1>
        <p className={styles.lead}>研究室に残された記録を、<br />ひとつずつ読み解こう。</p>
        <p>報告書の数字、付箋のひとこと、壁のポスター。それぞれの手がかりを組み合わせると、正しい観測条件が見えてきます。</p>
        <nav aria-label="解説の目次" className={styles.contents}>
          <a href="#noise">中謎</a><a href="#first">第1回観測</a><a href="#second">第2回観測</a><a href="#third">第3回観測</a>
        </nav>
      </header>

      <section id="noise" className={styles.card} aria-labelledby="noise-title">
        <div className={styles.sectionLabel}>中謎 / ノイズ除去方法</div>
        <h2 id="noise-title">数字を、そのまま信じていい？</h2>
        <h3>波長は「640」から50を引く</h3>
        <p>赤木研究員は「波長を640nmに固定した」と報告しています。しかし、自由記入メモには、赤木さんは<strong>実際の数字よりいつも50大きく書いてしまう</strong>とありました。</p>
        <Material file="akagi-note" width={235} height={187} label="自由記入メモ：赤木さんの記録のこと" />
        <p>報告された640nmから、余分に書かれた50を引きましょう。</p>
        <div className={styles.equation}>640 − 50 = <strong>590<span>nm</span></strong></div>
        <h3>感度は青山研究員の報告から</h3>
        <p>青山研究員は「感度をHARDに設定したところ、微弱な反応を検出できた」と記録しています。EASYでは、この記録の<strong>HARD</strong>を採用します。</p>
        <Answer>波長590nm / 感度HARD</Answer>
        <details className={styles.source}><summary>報告書「ノイズ除去方法」を見る</summary><Material file="noise-report" width={417} height={680} label="EASY：ノイズ除去方法" /></details>
      </section>

      <aside className={styles.condition}><span>3回の観測に共通すること</span><strong>仰角は45度固定！</strong><p>ここからは、かざす方向とフィルターの色を変えて観測します。</p></aside>

      <Observation id="first" number="01" title="かに座と、海王星の色">
        <h3>方向：十二星座時計盤の「かに座」へ</h3>
        <p>緑川研究員の記録にある「かに座の方向」は、十二星座時計盤で確認できます。かに座は<strong>3時の位置</strong>。12時を0度として時計回りに読むので、方向は<strong>90度</strong>です。</p>
        <Material file="zodiac-clock" width={1600} height={1600} label="十二星座時計盤：かに座は3時の方向" />
        <h3>フィルター：「海王星の色」を探す</h3>
        <p>「太陽系惑星」のポスターを見ると、海王星は青く描かれています。したがって、選ぶフィルターは<strong>青</strong>です。</p>
        <Answer>方向90度 / 青フィルター</Answer>
      </Observation>

      <Observation id="second" number="02" title="数字の補正と、惑星の頭文字">
        <h3>方向：「185度」にも同じ補正を</h3>
        <p>第2回の方向を報告しているのも赤木研究員です。中謎で使った付箋を思い出し、185度から50を引きます。</p>
        <div className={styles.equation}>185 − 50 = <strong>135<span>度</span></strong></div>
        <h3>フィルター：「か」はどの惑星？</h3>
        <p>黄島研究員の図は、太陽から外側へ並べた天体名の<strong>最初のひらがな</strong>です。順番に読み直すと、次のようになります。</p>
        <ol className={styles.planets} aria-label="太陽から海王星までの順番と頭文字">
          {planets.map(([initial, name], index) => <li key={name} className={name === "火星" ? styles.mars : undefined}><span>{index + 1}</span><b>{initial}</b><span>{name}</span>{name === "火星" && <em>↑ 矢印の位置</em>}</li>)}
        </ol>
        <p>矢印は5番目の「か」を指しています。最後の海王星ではなく、ここに当てはまるのは<strong>火星</strong>。ポスターで火星の色を確かめると、答えは<strong>赤</strong>になります。</p>
        <Answer>方向135度 / 赤フィルター</Answer>
      </Observation>

      <Observation id="third" number="03" title="早見表を回して、色を重ねる">
        <h3>使う道具は、青山さんの付箋がヒント</h3>
        <p>第3回の記録者は青山研究員です。自由記入メモにある青山さんの付箋には、<strong>最近、手作りの星座早見表にハマっている</strong>と書かれています。このひとことから、今回の方向は<strong>手作りの星座早見盤を使って調べる</strong>と気づけます。</p>
        <Material file="planisphere-note" width={141} height={168} label="青山さんの付箋：最近、手作りの星座早見表にハマっている" />
        <h3>方向：おとめ座のステッキを60度へ</h3>
        <p>青山研究員の記録に従って、手作りの星座早見表を回します。<strong>おとめ座が手に持っているステッキが60度を指す位置</strong>で止め、そのときのいて座の角度を読み取ります。</p>
        <Material file="third-observation" width={568} height={568} label="第3回解説：ステッキが60度のとき、いて座は135度" />
        <p>図の赤い目印のとおり、いて座が指すのは<strong>135度</strong>。今回は青山研究員の報告なので、赤木さんの「50を引く」補正は使いません。</p>
        <h3>フィルター：紫がなければ、組み合わせる</h3>
        <p>記録には「紫」とありますが、紫のボタンはありません。そこで、<strong>赤と青の両方を押します</strong>。この観測装置では2色を組み合わせることで、紫のフィルターになります。</p>
        <div className={styles.mix} aria-label="赤と青を組み合わせると紫"><span className={styles.red}>赤</span><b>＋</b><span className={styles.blue}>青</span><b>＝</b><span className={styles.purple}>紫</span></div>
        <Answer>方向135度 / 赤＋青（紫）</Answer>
      </Observation>

      <section className={styles.card} aria-labelledby="summary-title">
        <div className={styles.sectionLabel}>ANSWER SHEET</div>
        <h2 id="summary-title">答えを振り返る</h2>
        <dl className={styles.noiseSummary}><div><dt>波長</dt><dd>590nm</dd></div><div><dt>感度</dt><dd>HARD</dd></div></dl>
        <table className={styles.table}><caption>大謎の観測条件（仰角はすべて45度）</caption><thead><tr><th scope="col">観測</th><th scope="col">方向</th><th scope="col">フィルター</th></tr></thead><tbody><tr><th scope="row">第1回</th><td>90度</td><td>青</td></tr><tr><th scope="row">第2回</th><td>135度</td><td>赤</td></tr><tr><th scope="row">第3回</th><td>135度</td><td>赤＋青（紫）</td></tr></tbody></table>
        <details className={styles.source}><summary>問題の「観測記録2」を見る</summary><Material file="observations" width={417} height={672} label="EASY：観測記録2" /></details>
      </section>
      <footer className={styles.footer}><p>研究員ごとの記録のくせと、部屋にある資料を結びつけることが、この謎の鍵でした。</p>{!staff && <SubButton href={routes.afterStory} back>後日談へ戻る</SubButton>}</footer>
    </article>
  );
}

