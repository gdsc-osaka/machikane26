// BLENDER_RENDER: actual E01 production frames, 640x480 / 15fps / 10s / no audio.
// The shared controller owns time. This module has no RAF, interval or autoplay.
export const durationMs=10000,loopHoldMs=2000,fixtures=['standard'];
const instances=new WeakMap();
export function render(host,{timeMs=0}) {
 let instance=instances.get(host);
 if(!instance) {
  const root=document.createElement('div');root.style.cssText='position:relative;width:100%;height:100%;background:#08101a';
  const video=document.createElement('video');video.muted=true;video.volume=0;video.playsInline=true;video.preload='auto';video.style.cssText='width:100%;height:100%;object-fit:contain';
  video.setAttribute('aria-label','Blender制作映像。実モデル・PBR・固定カメラ。GUIを含まない。本番iPad録画ではありません。');
  const label=document.createElement('span');label.textContent='BLENDER_RENDER · 15fps · GUIなし · 対象録画ではない';label.style.cssText='position:absolute;left:3%;bottom:3%;right:3%;color:#dceeff;background:#071421dd;padding:5px;font:11px/1.4 sans-serif';
  root.append(video,label);host.replaceChildren(root);instance={root,video,time:timeMs,disposed:false,abort:new AbortController(),objectUrl:null};instances.set(host,instance);host.dataset.mediaKind='BLENDER_RENDER';
  const sync=()=>{if(instance.disposed||video.readyState<2||video.seeking)return;const target=Math.min(instance.time/1000,video.duration-.00001);if(Math.abs(video.currentTime-target)>.03)video.currentTime=target;};
  video.addEventListener('loadeddata',sync);
  video.addEventListener('seeked',()=>{if(!instance.disposed){host.dataset.videoTimeMs=String(Math.round(video.currentTime*1000));sync();}});
  video.addEventListener('error',()=>{if(!instance.disposed)label.textContent='Blender映像を読み込めませんでした。Browser模型へ切り替えて確認してください。';});
  // A small, lazily requested movie (working version) is buffered as a Blob. Seeking then
  // uses local decoded bytes and does not depend on the host's Range support.
  const current=instance;
  fetch('/assets/E01/v3/E01-Blender-scan-v3.mp4',{signal:current.abort.signal})
   .then(response=>{if(!response.ok)throw Error('HTTP '+response.status);return response.blob();})
   .then(blob=>{if(current.disposed)return;current.objectUrl=URL.createObjectURL(blob);host.dataset.videoBytes=String(blob.size);video.src=current.objectUrl;video.load();})
   .catch(error=>{if(!current.disposed){host.dataset.videoLoadError=String(error);label.textContent='Blender映像の取得失敗。表示素材を切り替えて再試行してください。';}});
 }
 instance.time=Math.max(0,Math.min(durationMs,timeMs));
 const {video}=instance;video.pause();
 if(video.readyState>=1&&!video.seeking){const target=Math.min(instance.time/1000,video.duration-.00001);if(Math.abs(video.currentTime-target)>.03)video.currentTime=target;}
 host.dataset.videoPaused=String(video.paused);
}
export function dispose(host){const i=instances.get(host);if(!i)return;i.disposed=true;i.abort.abort();i.video.pause();i.video.removeAttribute('src');i.video.load();if(i.objectUrl)URL.revokeObjectURL(i.objectUrl);instances.delete(host);host.dataset.mediaKind='';host.dataset.videoPaused='true';}
