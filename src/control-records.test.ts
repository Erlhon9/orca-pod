import assert from 'node:assert/strict'
import {test} from 'node:test'
import {controlRecords,recentControlRecord} from './control-records'
import type {WatchNote} from './control-watch'
import type {ControlTurn} from './control-turns'
test('오래된 관제 응답은 기록에 남지만 기본 응답 줄에는 나타나지 않는다',()=>{
  const records=controlRecords([{k:'user',text:'Old question',at:1,images:0},{k:'text',text:'Old answer',at:2}],[],[])
  assert.equal(records.length,1);assert.equal(recentControlRecord(records,86400_003),null)
  assert.equal(recentControlRecord(records,5000)?.answer,'Old answer')
})
test('대화와 브리핑은 시간순이며 같은 제목의 서로 다른 내용은 보존한다',()=>{
  const note=(id:string,answer:string,at:number)=>({id,scopeKey:'all',label:'All work',answer,at,workspaceIds:[],fingerprint:id} as WatchNote)
  const records=controlRecords([{k:'user',text:'Question',at:20,images:0},{k:'text',text:'Answer',at:21}],[],[note('a','Same',10),note('b','Same',30),note('c','Different',40)])
  assert.deepEqual(records.map(record=>record.answer),['Different','Same','Answer'])
  assert.equal(recentControlRecord(records,50)?.answer,'Answer')
})
test('도구 기록은 요청별로 보존하고 자동 브리핑을 사용자 대화로 중복 표시하지 않는다',()=>{
  const records=controlRecords([{k:'user',text:'Question',at:1,images:0,requestId:'q'},{k:'tool',id:'tool',error:false,name:'pod_sessions',detail:'',at:2,requestId:'q'},{k:'text',text:'Answer',at:3,requestId:'q'},{k:'text',text:'Automatic',at:4,controlKind:'watch'}],[],[])
  assert.equal(records.length,1);assert.equal(records[0].items.length,3);assert.equal(records[0].answer,'Answer')
})
test('중단된 요청의 부분 응답과 중단 기록도 지우지 않는다',()=>{
  const turn:ControlTurn={id:'q',provider:'claude',targets:[],label:'All',text:'Internal input',displayText:'My request',kind:'message',startedAt:1,endedAt:4,status:'interrupted',answer:'',sourceVersion:''}
  const records=controlRecords([{k:'text',text:'Partial response',at:2,requestId:'q'},{k:'note',text:'Interrupted',at:3,requestId:'q'}],[turn],[])
  assert.equal(records[0].prompt,'My request');assert.equal(records[0].answer,'Partial response');assert.equal(records[0].items[1].k,'note')
})
