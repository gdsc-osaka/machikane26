export const clamp=v=>Math.max(0,Math.min(1,v));
export const easeInOutCubic=t=>{t=clamp(t);return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;};
export const inverseCubic=y=>{y=clamp(y);return y<.5?Math.cbrt(y/4):1-Math.cbrt((1-y)/4);};
export const easeOutCubic=t=>1-Math.pow(1-clamp(t),3);
export function easeOutBack(t){t=clamp(t);return 1+2.70158*Math.pow(t-1,3)+1.70158*Math.pow(t-1,2);}
export const laserAperture=p=>easeInOutCubic(p/.08)*easeInOutCubic((1-p)/.08);
export const starIgnitionTime=(y,bounds)=>inverseCubic((y-bounds.top)/(bounds.bottom-bounds.top))*1000;
export function decodeText(text,elapsed,duration=380,seed=0){
 const t=clamp(elapsed/duration),alphabet='0123ΔΛΞΠΣ#%';
 if(t>=1)return text;if(t<=0)return '';
 const confirmed=Math.floor(text.length*t),visible=Math.min(text.length,confirmed+3);
 return [...text].slice(0,visible).map((c,i)=>i<confirmed||c===' '?c:alphabet[(seed+i*7+Math.floor(elapsed/32))%alphabet.length]).join('');
}
export function planetPose(elapsed){
 const age=Math.max(0,elapsed-4100),settle=easeOutCubic(age/900),angle=2.6+(-.9-2.6)*settle;
 return {age,angle,orbit:easeOutCubic(age/550),lock:easeOutCubic((age-900)/450),locked:age>=1350};
}
