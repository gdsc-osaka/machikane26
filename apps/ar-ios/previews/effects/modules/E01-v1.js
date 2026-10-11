import {drawE01} from './E01-renderer-v1.js';
export const durationMs=6000;
export const loopHoldMs=2000;
export const fixtures=['standard','depth-section'];
export function render(host,state){drawE01(host,state,{open:'/assets/E01/v1/after.png',covered:'/assets/E01/v1/covered.png'});}
