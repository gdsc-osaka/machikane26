const clamp=v=>Math.max(0,Math.min(1,v));
export const REVIEW_SCENES={locked:0,scan:1200,matched:2200,proxima:3500,planet:6600};
export function identificationAt(ms) {
  const t=Math.max(0,ms);
  const elapsed=t;
  if(t<700) return {elapsed,scene:'locked',scan:0,status:'SIGNAL LOCKED · 100%',proxima:false,planet:false,flash:0};
  if(t<1700) return {elapsed,scene:'scan',scan:(t-700)/1000,status:'SCANNING / CENTAURUS SECTOR',proxima:false,planet:false,flash:0};
  if(t<3100) return {elapsed,scene:'matched',scan:1,status:'PATTERN MATCHED : CENTAURUS SECTOR',proxima:false,planet:false,flash:Math.max(0,1-(t-1700)/250)};
  if(t<4100) return {elapsed,scene:'proxima',scan:1,status:'PROXIMA CENTAURI',proxima:true,planet:false,lock:clamp((t-3100)/700),flash:0};
  return {elapsed,scene:'planet',scan:1,status:t<5450?'ACQUIRING / PROXIMA CENTAURI b':'PROXIMA CENTAURI b / SIGNAL SOURCE IDENTIFIED',proxima:true,planet:true,lock:1,flash:0,
    planetAlpha:0.35+0.65*(0.5+0.5*Math.cos((t-4100)*Math.PI*2/800)),planetAngle:(t-4100)*Math.PI*2/4000};
}
export function effectPresentation(ms,effect='FULL'){
 const mapped=effect==='E26'?Math.min(3099,Math.max(0,ms)):effect==='E27'?3100+Math.max(0,ms):effect==='E28'?5450+Math.max(0,ms):ms;
 const pose=identificationAt(mapped);
 if(effect==='E27'){pose.showTelemetry=false;pose.status=pose.planet?(mapped>=5450?'PROXIMA CENTAURI b / TARGET LOCKED':'PROXIMA CENTAURI b / TARGET ACQUISITION'):'PROXIMA CENTAURI';}
 return pose;
}
