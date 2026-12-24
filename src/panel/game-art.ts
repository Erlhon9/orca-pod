import type {GameTheme} from '../games'
let actorPalette:Record<string,string>={}
function rect(c:CanvasRenderingContext2D,color:string,x:number,y:number,w:number,h:number){c.fillStyle=actorPalette[color]??color;c.fillRect(Math.round(x),Math.round(y),w,h)}


function drawCat(c:CanvasRenderingContext2D,x:number,y:number,variant:string,t:number){const black=variant==='black-cat',cream=variant==='cream-bike',fur=black?'#252630':cream?'#dbcca7':'#7c898b',phase=Math.floor(t/4)%4,bob=[0,0,-1,0][phase];x=Math.round(x);y=55+bob;
// Tiny, faceless silhouette with uneven steps.
rect(c,fur,x-3,y,14,8);rect(c,fur,x-1,y-2,10,3);rect(c,fur,x+8,y-5,10,9);rect(c,fur,x+9,y-8,3,5);rect(c,fur,x+15,y-8,3,5);rect(c,fur,x+17,y-1,3,3);
// A slightly wonky raised tail and two little pairs of feet.
rect(c,fur,x-7,y-2,5,3);rect(c,fur,x-9,y-5+(phase%2),3,5);const a=[0,1,0,-1][phase],b=[1,0,-1,0][phase];rect(c,fur,x-1+a,y+7,3,4);rect(c,fur,x+7+b,y+7,3,4);rect(c,fur,x+2-a,y+7,2,3);rect(c,fur,x+10-b,y+7,2,3);
if(black){}else if(cream){rect(c,'#698e81',x-2,y+8,24,2);for(const xx of [x-3,x+20]){rect(c,'#3e5550',xx-3,y+9,7,2);rect(c,'#3e5550',xx-3,y+13,7,2);rect(c,'#3e5550',xx-4,y+10,2,4);rect(c,'#3e5550',xx+3,y+10,2,4)}rect(c,'#698e81',x+18,y+1,2,9);rect(c,'#d2b278',x-2,y-2,6,6)}
else{rect(c,'#b89b6b',x-23,y+2,12,9);rect(c,'#dfc28d',x-23,y+2,12,2);rect(c,'#dfc28d',x-18,y+2,2,8);rect(c,'#47534b',x-22,y+11,3,3);rect(c,'#47534b',x-14,y+11,3,3);rect(c,'#9e8e65',x-11,y+6,5,1)}}
function drawTrain(c:CanvasRenderingContext2D,x:number,y:number,kind:string,t:number){if(kind==='sage'){rect(c,'#546f61',x-43,y-6,92,4);rect(c,'#80a28b',x-42,y-2,90,27);rect(c,'#cbd9bd',x-37,y+1,80,12);for(let i=0;i<6;i++)rect(c,'#44665c',x-26+i*13,y+1,3,13);rect(c,'#537c69',x-42,y+15,90,7);rect(c,'#e0d0a0',x-39,y+16,84,2);rect(c,'#354b43',x-42,y+25,90,4);for(const xx of [-29,-11,15,33]){rect(c,'#293d38',x+xx,y+28,8,5);rect(c,'#9db3a1',x+xx+3,y+28,2,3)}rect(c,'#526c61',x-7,y-15,18,2);rect(c,'#526c61',x-11,y-12,3,8);rect(c,'#526c61',x+12,y-12,3,8);rect(c,'#e6d49a',x+43,y+18,6,4);return}
if(kind==='blue'){rect(c,'#d1dce0',x-49,y-2,84,24);rect(c,'#e8ece1',x-48,y-5,68,6);rect(c,'#d1dce0',x+35,y+2,8,20);rect(c,'#d1dce0',x+43,y+8,9,14);rect(c,'#d1dce0',x+52,y+14,8,8);rect(c,'#5b849d',x-49,y+14,105,5);rect(c,'#446c82',x-45,y+2,65,8);rect(c,'#335467',x+26,y+3,9,7);rect(c,'#e4ebdf',x+51,y+17,9,3);rect(c,'#354c52',x-46,y+22,98,5);for(const xx of [-34,-16,19,36])rect(c,'#263a42',x+xx,y+26,8,5);return}
rect(c,'#937349',x-43,y+6,29,21);rect(c,'#c7a261',x-43,y+6,29,4);rect(c,'#cdd7b7',x-39,y+12,8,7);rect(c,'#cdd7b7',x-27,y+12,8,7);rect(c,'#434a40',x-15,y+22,10,3);rect(c,'#bf9b58',x-5,y+11,39,16);rect(c,'#8b7040',x-5,y+25,43,4);rect(c,'#c6a464',x-4,y-5,21,26);rect(c,'#77603e',x-8,y-8,28,4);rect(c,'#e6deaf',x+1,y+1,11,10);rect(c,'#5f5941',x+27,y-2,6,17);rect(c,'#5f5941',x+24,y-5,12,4);rect(c,'#f1d195',x+32,y+16,6,6);for(const xx of [-36,-20,1,15,30]){rect(c,'#343d39',x+xx,y+28,8,6);rect(c,'#a4ad91',x+xx+3,y+29,2,4)}for(let i=0;i<3;i++){rect(c,'#dce1c6'+['99','66','44'][i],x+24-i*11-(t%8),y-14-i*5,8+i*3,5+i)}}
function drawBoat(c:CanvasRenderingContext2D,x:number,y:number,kind:string,t:number){y+=Math.round(Math.sin(t/5));const color=({coral:'#c7846c',mint:'#8fb9a0',navy:'#6c879a'} as Record<string,string>)[kind];rect(c,color,x-24,y+18,65,8);rect(c,color,x-18,y+26,53,5);rect(c,'#4c686b',x-11,y+31,39,3);rect(c,'#e4d3a7',x-23,y+16,65,3);rect(c,'#7d7b60',x+3,y-20,3,37);for(let i=0;i<9;i++){rect(c,'#eee0b3',x+7,y-17+i*4,4+i*3,4)}rect(c,'#b29a68',x-14,y+4,13,12);rect(c,'#d2bd8e',x-14,y+4,13,3);rect(c,'#a9d2c080',x-35,y+35,80,2);rect(c,'#c4e0cc88',x-27,y+38,62,1)}
function draw(canvas:HTMLCanvasElement,time:number,kind:string,position:number,world:GameTheme){const c=canvas.getContext('2d');if(!c)return;c.imageSmoothingEnabled=false;const w=canvas.width,x=position*w-13,t=time;
 const sky=world==='harbor'?'#ccdeda':'#cbd6bc';rect(c,sky,0,0,w,73)
 if(world==='harbor'){
  rect(c,'#b3cbbb',0,43,w,3);rect(c,'#84aba5',0,46,w,27)
  for(let i=0;i<Math.ceil(w/49)+2;i++)rect(c,'#bbd2bf',i*49-t*.7%49,53+i%3*5,10,1)
  drawBoat(c,x,27,kind,t);return
 }
 rect(c,'#b7c7a7',0,47,w,12)
 for(let i=0;i<Math.ceil(w/180)+1;i++){const xx=i*180-t*.22%180;rect(c,'#a7bd99',xx+30,45,22,9);rect(c,'#a7bd99',xx+35,41,12,5)}
 rect(c,'#ded2b5',0,59,w,14);rect(c,'#c3b99b',0,72,w,1)
 if(world==='rail'){
  for(let i=0;i<Math.ceil(w/25)+1;i++)rect(c,'#b9ad8c',i*25-t*1.3%25,64,10,7)
  rect(c,'#7f8d75',0,64,w,1);rect(c,'#7f8d75',0,70,w,1);drawTrain(c,x,32,kind,t)
 }else{
  for(let i=0;i<Math.ceil(w/43)+1;i++)rect(c,'#c8c0a4',i*43-t%43,65+i%2*4,3,1)
  drawCat(c,x,35,kind,t)
 }
}

const CAT_COLORS=['#252630','#d0bb96','#7e9094','#c9a56f','#896657','#778fa0','#ad9fa8','#6e8875']
const VEHICLE_COLORS=['#c6a464','#859e86','#7c9faa','#c49182','#aa9bb4','#89b2a6','#c1b18a','#8b929d']
function shade(hex:string,amount:number):string{return '#'+[1,3,5].map(i=>Math.max(0,Math.min(255,parseInt(hex.slice(i,i+2),16)+amount)).toString(16).padStart(2,'0')).join('')}
export function paintGameArt(canvas:HTMLCanvasElement,time:number,theme:GameTheme,lane:number,position:number):void {
 if(typeof canvas.getContext('2d')?.fillRect!=='function')return
 const color=theme==='cats'?CAT_COLORS[lane%CAT_COLORS.length]:VEHICLE_COLORS[lane%VEHICLE_COLORS.length]
 actorPalette=theme==='cats'?{'#252630':color}:theme==='rail'?{'#c6a464':color,'#bf9b58':color,'#c7a261':color,'#937349':shade(color,-27),'#8b7040':shade(color,-30)}:{'#c7846c':color}
 draw(canvas,time,theme==='cats'?'black-cat':theme==='rail'?'amber':'coral',position,theme)
 actorPalette={}
}
