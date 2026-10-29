// Finite, gesture-driven optical effects. No idle particles or decorative telemetry.
export const clamp=x=>Math.max(0,Math.min(1,x));
const rgba=(rgb,a=1)=>`rgb(${rgb.map(x=>x*255).join(' ')} / ${a})`;
function line(c,a,b,color,width){c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke()}
export function paintAssembly(c,w,h,filled,rgb,time){
 if(filled<=0)return;const top=h*(1-filled);
 c.save();c.beginPath();c.rect(0,top,w,h-top);c.clip();
 // Only deposited material exists. The final filtered scene is already visible underneath.
 for(let row=0;row<18;row++)for(let col=0;col<24;col++){
  const x=col*w/24,y=row*h/18,cw=w/24,ch=h/18;
  const arrival=clamp((filled-(17-row)/18)*18),flash=Math.pow(1-arrival,2);
  if(arrival<=0)continue;
  c.fillStyle=rgba(rgb,(.045+.28*flash)*arrival);c.fillRect(x+.7,y+.7,cw-1.4,ch-1.4);
  if((row+col)%3===0)line(c,[x+2,y+ch-2],[x+cw-2,y+ch-2],rgba(rgb,.13*arrival),.65);
 }
 for(let y=top;y<h;y+=3)line(c,[0,y],[w,y],rgba(rgb,.055),.7);
 c.restore();
 c.shadowColor=rgba(rgb,.65);c.shadowBlur=7;
 line(c,[0,top],[w,top],rgba(rgb,.2),7);
 line(c,[0,top],[w,top],rgba(rgb,.9),2);
 for(let i=0;i<4;i++){const x=((time*.18+i*w/4)%w);line(c,[x,top],[Math.min(w,x+18),top],'#e6f8ff',.8)}
 c.shadowBlur=0;c.strokeStyle=rgba(rgb,.65);c.lineWidth=.8;c.strokeRect(.5,top+.5,w-1,h-top-1);
 // Facet bonds stay inside the growing material, never an empty bounding window.
 for(const x of[0,w]){line(c,[x,h-12],[x,h],rgba(rgb,.8),1.5);line(c,[x,h],[x===0?12:w-12,h],rgba(rgb,.8),1.5)}
}
export function supplyFX(c,{nodes,rect,held,palette,elapsed,filled}){
 let packets=0,impacts=0;const front=rect.y+rect.height*(1-filled),last=Math.floor(elapsed/24);
 for(const node of nodes){if(!held.includes(node.channel))continue;const rgb=palette[node.channel],sx=node.x,sy=node.y;
  const pulse=clamp(elapsed/120);c.strokeStyle=rgba(rgb,.6*(1-pulse));c.lineWidth=2;c.beginPath();c.arc(sx,sy,22+12*pulse,0,Math.PI*2);c.stroke();
  c.shadowColor=rgba(rgb,.5);c.shadowBlur=5;
  for(let e=Math.max(0,last-16);e<=last;e++){
   const age=elapsed-e*24,t=age/200,ex=rect.x+rect.width*(.08+((e*7)%19)/22),ey=front;
   const px=sx+(ex-sx)*.55+Math.sin(e*1.7)*20,py=sy-(sy-ey)*.30;
   const point=u=>[(1-u)*(1-u)*sx+2*(1-u)*u*px+u*u*ex,(1-u)*(1-u)*sy+2*(1-u)*u*py+u*u*ey];
   if(t<=1){const p=point(t),tail=point(Math.max(0,t-.12));line(c,tail,p,rgba(rgb,.85),2);line(c,point(Math.max(0,t-.035)),p,'#e8f7ff',.85);packets++}
   else if(age<340&&filled>0){const q=(age-200)/140,a=(1-q)*.6;c.shadowBlur=0;c.strokeStyle=rgba(rgb,a);c.lineWidth=.7;c.beginPath();c.ellipse(ex,ey,2+q*10,1+q*3,0,0,Math.PI*2);c.stroke();line(c,[ex-q*12,ey-2],[ex+q*12,ey-2],rgba(rgb,a),.8);impacts++}
  }c.shadowBlur=0;
 }
 return{packets,impacts};
}
export function passFX(c,rect,rgb,age){
 const{x,y,width:w,height:h}=rect,lock=1-clamp(age/130);
 if(age<120){const t=age/120,glare=(1-t)*.09;c.save();c.beginPath();c.rect(x,y,w,h);c.clip();
  const gx=x-w*.6+t*w*2.2;c.fillStyle=`rgb(222 249 255 / ${glare})`;c.beginPath();c.moveTo(gx,y);c.lineTo(gx+w*.1,y);c.lineTo(gx+w*.1-h*.6,y+h);c.lineTo(gx-h*.6,y+h);c.closePath();c.fill();c.restore();
  for(let i=1;i<=3;i++){const shrink=i*6*(1-t);c.strokeStyle=rgba(rgb,(1-t)*.12/i);c.lineWidth=.7;c.strokeRect(x+shrink,y+shrink,w-2*shrink,h-2*shrink)}
 }
 // Paired prism rims and a trailing plate contour. Interior color comes only from the final pipeline.
 for(const[pad,alpha,width]of[[3,.16,5],[0,.85,1.6],[-2,.6,.8],[-7,.15,1]]){
  c.strokeStyle=pad===-2?`rgb(224 248 255 / ${alpha})`:rgba(rgb,alpha);c.lineWidth=width;c.strokeRect(x-pad,y-pad,w+2*pad,h+2*pad);
 }
 if(lock>0){c.shadowColor=rgba(rgb,.8);c.shadowBlur=12;const n=w*.24;
  for(const xx of[x,x+w]){line(c,[xx,y],[xx+(xx===x?n:-n),y],'#dff7ff',lock*2);line(c,[xx,y+h],[xx+(xx===x?n:-n),y+h],'#dff7ff',lock*2)}c.shadowBlur=0;
 }
 // These streaks remain attached to the departing corners; there is no screen-wide flash.
 const speed=clamp(age/300),tail=9+40*speed;
 for(const xx of[x,x+w])for(const yy of[y,y+h])line(c,[xx,yy],[xx+(xx===x?tail:-tail)*.3,yy+(yy===y?tail:-tail)],rgba(rgb,.35),1);
}
