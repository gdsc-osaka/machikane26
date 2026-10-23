export {durationMs,loopHoldMs,dispose,getState} from './effect.js';
import {render as renderEffect} from './effect.js';
export const fixtures=['E06-A','E06-B','E06-C','E06-A-aligned','E06-B-aligned','E06-C-aligned'];
export function render(host,state={}){return renderEffect(host,{fixture:'E06-A',...state})}
