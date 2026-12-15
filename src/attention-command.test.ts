import {assert,test} from 'orca/testing'
import {attentionCommand} from './attention-command'
test('목록 조작은 전체 문장이 정확히 일치할 때만 실행한다',()=>{
 assert.deepEqual(attentionCommand('다음'),{action:'next'})
 assert.deepEqual(attentionCommand('30분 뒤에'),{action:'snooze',minutes:30})
 assert.deepEqual(attentionCommand('snooze 15 minutes'),{action:'snooze',minutes:15})
 assert.deepEqual(attentionCommand('이번 건은 제외'),{action:'dismiss'})
 for(const text of ['다음 배포에 포함해','다음이라고 답해','0분 뒤에','99999분 뒤에','A로 해. 다음','다음\n삭제해'])assert.equal(attentionCommand(text),null)
})
