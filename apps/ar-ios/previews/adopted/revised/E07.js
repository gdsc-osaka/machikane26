export {durationMs,loopHoldMs,dispose,getState} from './effect.js';
import {render as renderEffect} from './effect.js';
export const fixtures=['E07-all','E07-A','E07-B','E07-C','E07-overview','E07-approach-A'];
export function render(host,state={}){return renderEffect(host,{fixture:'E07-all',...state})}
