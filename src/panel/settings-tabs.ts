import {h} from './ui'
import {t} from './i18n'
export type SettingsTab='general'|'work'|'alerts'|'control'|'games'
export function settingsTabs(sections:Record<SettingsTab,HTMLElement[]>,initial:SettingsTab='general',news:{counts?:Partial<Record<SettingsTab,number>>;visit?:(tab:SettingsTab)=>void}={}):HTMLElement{
 const keys:SettingsTab[]=['general','work','alerts','control','games'],labels={general:t('일반'),work:t('업무'),alerts:t('알림'),control:t('관제'),games:t('타이머')},root=h('div',{class:'settings-tabs-host'}),nav=h('nav',{class:'settings-tabs',role:'tablist','aria-label':t('설정 종류')})
 const panels=keys.map(key=>h('section',{class:'settings-tab-panel',id:`settings-${key}`,role:'tabpanel','aria-labelledby':`settings-tab-${key}`},sections[key]))
 const select=(key:SettingsTab,focus=false)=>{keys.forEach((k,i)=>{buttons[i].setAttribute('aria-selected',String(k===key));buttons[i].tabIndex=k===key?0:-1;panels[i].hidden=k!==key});if(focus)buttons[keys.indexOf(key)].focus();const page=root.closest('.settings-page');if(page)page.scrollTop=0;news.visit?.(key)}
 const buttons=keys.map((key,i)=>{const b=h('button',{type:'button',role:'tab',id:`settings-tab-${key}`,'data-settings-tab':key,'aria-controls':`settings-${key}`,onClick:()=>select(key)},labels[key],news.counts?.[key]?h('span',{class:'settings-new-count','data-settings-new':key},String(news.counts[key])):null);b.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?keys.length-1:(i+(e.key==='ArrowRight'?1:-1)+keys.length)%keys.length;select(keys[next],true)});return b})
 nav.append(...buttons);root.append(nav,...panels);select(initial);return root
}
