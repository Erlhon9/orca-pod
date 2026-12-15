import {assert,test} from 'orca/testing'
import {applyAppearance,readAppearance} from './panel/appearance'

test('테마 기본값과 오래된 설정은 시스템 설정으로 읽고 명시 선택은 보존한다',()=>{
  for(const value of [undefined,null,'unknown',{},'system'])assert.equal(readAppearance(value),'system')
  assert.equal(readAppearance('light'),'light');assert.equal(readAppearance('dark'),'dark')
})

test('시스템 변경은 자동 테마만 바꾸고 명시한 다크·라이트는 유지한다',()=>{
  const classes=new Set<string>()
  const root={dataset:{},classList:{toggle:(name:string,on:boolean)=>on?classes.add(name):classes.delete(name)}} as any
  applyAppearance('system',root,true);assert.equal(classes.has('light'),false)
  applyAppearance('system',root,false);assert.equal(classes.has('light'),true)
  applyAppearance('dark',root,false);assert.equal(classes.has('light'),false)
  applyAppearance('light',root,true);assert.equal(classes.has('light'),true)
  assert.equal(root.dataset.appearance,'light')
})
