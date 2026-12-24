import assert from 'node:assert/strict'
import {test} from 'node:test'
import {paintGameArt} from './panel/game-art'
import type {GameTheme} from './games'
function render(theme:GameTheme,lane:number){const rectangles:{box:number[];color:string}[]=[],context={fillStyle:'',imageSmoothingEnabled:true,fillRect(...box:number[]){rectangles.push({box,color:this.fillStyle})}},canvas={width:720,height:73,getContext:()=>context};paintGameArt(canvas as unknown as HTMLCanvasElement,0,theme,lane,.25);return rectangles}
test('고양이·기차·배는 같은 테마 안에서 실루엣을 바꾸지 않고 색만 다르게 그린다',()=>{
 for(const theme of ['cats','rail','harbor'] as GameTheme[]){const first=render(theme,0),second=render(theme,1);assert.deepEqual(first.map(x=>x.box),second.map(x=>x.box));assert.notDeepEqual(first.map(x=>x.color),second.map(x=>x.color));assert.deepEqual(render(theme,0),render(theme,8))}
})
