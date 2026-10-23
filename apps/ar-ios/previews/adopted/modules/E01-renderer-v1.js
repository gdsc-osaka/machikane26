// Sol: deterministic compositing of actual Draft04 Blender renders, no timers or simulation.
export function drawE01(host, {timeMs=0,fixture='standard'}, assets) {
  if(!host.querySelector('.e01-stage')) {
    host.innerHTML=`<div class="e01-stage" style="position:relative;aspect-ratio:4/3;width:100%;overflow:hidden;background:#111d27;color:#effbff;font:500 13px/1.5 system-ui,sans-serif">
      <img class="e01-covered" alt="透視前の床面、スキャン径80cm" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain" />
      <img class="e01-open" alt="既存Draft04結晶の実Blenderレンダー。床下25cmに48cmの未知物質" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain" />
      <div style="position:absolute;top:10px;left:10px;right:10px;display:flex;justify-content:space-between;gap:6px">
        <span style="padding:4px 8px;background:#08121de8;border:1px solid #74dce477;border-radius:4px">X-RAY / 床下観測</span>
        <span class="e01-phase" style="padding:4px 8px;background:#08121de8;border-radius:4px"></span>
      </div>
      <div class="e01-depth" style="position:absolute;top:54px;right:12px;width:112px;padding:8px;background:#08121dec;border:1px solid #71919e;border-radius:6px;display:none;font-size:12px">
        <div style="color:#cedee8">床面 0cm</div>
        <svg viewBox="0 0 100 55" style="display:block;width:100%;height:35px" role="img" aria-label="床面の下に物質中心がある関係図。縮尺図ではない">
          <path d="M4 5H96" stroke="#d4e4e9" stroke-width="2"/>
          <path d="M85 5V45m-4-36 4-4 4 4m-8 32 4 4 4-4" fill="none" stroke="#67dce5"/>
          <path d="M12 47 20 29 32 36 43 19 54 36 68 28 73 47Z" fill="#5d9ab1" stroke="#bbd8e1"/>
          <circle cx="43" cy="40" r="3" fill="#fff"/>
        </svg>
        <div>中心 −25cm</div><div style="color:#96b9c9">ヘリなし</div>
      </div>
      <div style="position:absolute;bottom:10px;left:10px;right:10px;padding:7px 9px;border-radius:5px;background:#08121dee;display:flex;justify-content:space-between;flex-wrap:wrap;gap:3px 10px">
        <span class="e01-message"></span><span>物質48cm · 中心−25cm · 走査径80cm</span>
      </div>
    </div>`;
    host.querySelector('.e01-open').src=assets.open;
    host.querySelector('.e01-covered').src=assets.covered;
  }
  const q=Math.max(0,Math.min(1,(timeMs-700)/1900));
  const p=q*q*(3-2*q);
  host.querySelector('.e01-open').style.clipPath=`inset(${(100-p*100).toFixed(3)}% 0 0 0)`;
  host.querySelector('.e01-phase').textContent=timeMs<700?'床面を捕捉':timeMs<2600?'透視を展開':'地下を観測';
  host.querySelector('.e01-message').textContent=timeMs<2600?'床の表面から地下へ':'床面を保持した透視表示';
  host.querySelector('.e01-depth').style.display=fixture==='depth-section'?'block':'none';
}
