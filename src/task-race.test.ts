import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readRacePlan,raceTasks,moveRaceTask} from './task-race'
import type {FocusTask} from './focus-tasks'
const tasks=['a','b','c'].map(key=>({key}) as FocusTask)
test('수동 순서를 유지하며 새 업무는 추천 순서로 추가하고 사라진 업무는 제외한다',()=>{
 const plan={order:['gone','c','a'],minutes:{a:30}}
 assert.deepEqual(raceTasks(tasks,plan).map(t=>t.key),['c','a','b'])
 assert.deepEqual(moveRaceTask(tasks,plan,'a',-1).order,['a','c','b'])
 assert.equal(moveRaceTask(tasks,plan,'c',-1),plan)
 assert.deepEqual(raceTasks(tasks,{...plan,order:[]}).map(t=>t.key),['a','b','c'])
})
test('저장 데이터의 중복과 비정상 시간은 제거하며 미정을 임의 추정하지 않는다',()=>{
 assert.deepEqual(readRacePlan({order:['a','a',false],minutes:{a:30,b:-1,c:1.5,d:1441,e:'20'}}),{order:['a'],minutes:{a:30}})
 assert.deepEqual(readRacePlan(null),{order:[],minutes:{}})
})
