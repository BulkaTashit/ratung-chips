const $=id=>document.getElementById(id),fmt=n=>Number(n).toLocaleString('ru-RU'),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let adding=false; let state, draft; let previewReady=false;
async function api(path,method='GET',data){const r=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});if(!r.ok){const e=await r.json();throw Error(typeof e.detail==='string'?e.detail:'Проверьте введённые данные')}return r.json()}
function category(r,s){return r>=s.gold?2:r>=s.silver?1:0}
function calc(r,i,s){let t=s.tiers[i],limit=Math.min(Math.floor(r*s.percent/100),t.cap);return {limit,min:t.bb*t.min_bb,max:Math.min(t.bb*t.max_bb,limit)}}
function render(reset=false){let s=draft,r=Math.max(0,Number($('rating').value)||0),k=category(r,s),old=$('table').value;
$('cards').innerHTML=s.tiers.map((t,i)=>{let n=state.players.filter(p=>p.seat_table===i&&p.final_stack===null).length;let metric=(a,b)=>'<div class="metric"><span>'+a+'</span><strong>'+b+'</strong></div>';return '<div class="panel tier-'+i+'"><div class="tier-head"><span class="suit">'+['♦','♣','♠'][i]+'</span><div><h3>'+esc(t.name)+' Table</h3><small>'+['До '+fmt(s.silver-1),fmt(s.silver)+' – '+fmt(s.gold-1),'От '+fmt(s.gold)][i]+'</small></div></div>'+metric('Блайнды',Math.floor(t.bb/2)+'/'+t.bb)+metric('Минимальный бай-ин',fmt(t.bb*t.min_bb))+metric('Максимальный бай-ин',fmt(t.bb*t.max_bb))+metric('Лимит на вечер',fmt(t.cap))+'<div class="seats">'+Array.from({length:10},(_,j)=>'<span class="seat '+(j<n?'occupied':'')+'"></span>').join('')+'</div><p class="hint">'+n+' / 10 мест занято</p></div>'}).join('');
let opts=[0,1,2].filter(i=>i===k||s.lower&&i<k);$('table').innerHTML=opts.map(i=>'<option value="'+i+'">'+['♦','♣','♠'][i]+' '+esc(s.tiers[i].name)+'</option>').join('');$('table').value=!reset&&old!==''&&opts.includes(+old)?old:k;
let i=+$('table').value,v=calc(r,i,s);$('tableChoices').innerHTML=s.tiers.map((t,n)=>'<button type="button" data-choice="'+n+'" aria-pressed="'+(n===i)+'" '+(opts.includes(n)?'':'disabled')+'>'+['♦','♣','♠'][n]+' '+esc(t.name)+'</button>').join('');$('previewPercent').max=Math.max(1,Math.min(100,s.max_percent||30));if(!previewReady){$('previewPercent').value=s.percent;previewReady=true}
let pct=Number($('previewPercent').value),limit=Math.min(Math.floor(r*pct/100),s.tiers[i].cap),full=s.tiers[i].bb*s.tiers[i].max_bb;
$('percentValue').textContent=pct+'%';
let stat=(a,b,cls='')=>'<div><small>'+a+'</small><strong class="'+cls+'">'+b+'</strong></div>';
$('result').innerHTML='<p>Категория игрока по рейтингу: <strong class="rating-tier" data-tier="'+k+'">'+['♦','♣','♠'][k]+' '+esc(s.tiers[k].name)+'</strong></p><div class="stats">'+stat('Доступно на вечер',fmt(limit),'positive')+stat('Рейтинг при полном проигрыше',fmt(r-limit))+stat('Полных бай-инов по '+fmt(full),full>0?Math.floor(limit/full):0)+stat('Максимальная потеря рейтинга',r>0?(limit/r*100).toFixed(1)+'%':'0%')+'</div>';
$('actual').textContent='По сохранённым правилам: лимит '+fmt(calc(r,i,state.rules).limit)+'; вход '+fmt(calc(r,i,state.rules).min)+' – '+fmt(calc(r,i,state.rules).max)+'.';
$('add').disabled=adding||v.max<v.min||state.players.filter(p=>p.seat_table===i&&p.final_stack===null).length>=10||JSON.stringify(draft)!==JSON.stringify(state.rules);
if($('rating').value.trim()===''){$('result').innerHTML='<p class="hint">Введите рейтинг игрока для расчёта.</p>';$('actual').textContent='';$('tableChoices').querySelectorAll('button').forEach(b=>{b.disabled=true;b.setAttribute('aria-pressed','false')});$('add').disabled=true;}
renderRoster()}
let rosterTier=0,expandedPlayer=null,showMap=false;
let rosterQuery='',rosterFilter='all';
function operationHistory(p,tiers){
 const ops=p.operations||[],tier=i=>esc(tiers[i]?.name||'—');
 return '<details class="operation-history"><summary>История операций · '+ops.length+'</summary>'+(!ops.length?'<p class="hint">История недоступна для операций до обновления.</p>':ops.map(o=>{
 const labels={add:'Регистрация',buyin:'Первый бай-ин',rebuy:'Докупка',transfer:'Пересадка',finish:'Завершение игры',rating:'Изменение рейтинга',reenter:'Повторный вход',undo:'Отмена операции'};
 const detail=o.kind==='undo'?esc(labels[o.operation]||o.operation):o.kind==='reenter'?'Бай-ин '+fmt(o.amount)+' · ранее выведено '+fmt(o.cashout):o.kind==='add'?tier(o.table)+' · '+fmt(o.rating):o.kind==='transfer'?tier(o.source)+' → '+tier(o.target)+' · стек '+fmt(o.stack)+(o.withdrawn?' · вывод '+fmt(o.withdrawn):''):o.kind==='rating'?fmt(o.before)+' → '+fmt(o.after):fmt(o.amount)+' · '+tier(o.table);
 return '<div class="operation-row"><small>'+esc(new Date(o.created_at.replace(' ','T')+'Z').toLocaleString('ru-RU'))+'</small><strong>'+esc(labels[o.kind]||o.kind)+(o.undone?' · отменено':'')+'</strong><span>'+detail+'</span></div>';
 }).join(''))+'</details>';
}
function renderRoster(){
const tiers=state.rules.tiers,all=state.players,ps=all.filter(p=>p.seat_table===rosterTier),active=ps.filter(p=>p.final_stack===null),done=ps.filter(p=>p.final_stack!==null),sum=(arr,key)=>arr.reduce((n,p)=>n+Number(p[key]||0),0),spent=state.tables[rosterTier].in,out=state.tables[rosterTier].out,suits=['♦','♣','♠'];
const latest=all.flatMap(p=>(p.operations||[]).filter(o=>!o.undone&&o.kind!=='undo').map(o=>({...o,pid:p.id}))).sort((a,b)=>b.id-a.id)[0];
const metric=(label,value)=>'<div><small>'+label+'</small><strong>'+value+'</strong></div>';
const action=(p,a,label)=>'<button class="action-'+a+'" data-action="'+a+'" data-id="'+p.id+'" '+(a==='buyin'&&Math.min(calc(p.rating,p.seat_table,state.rules).max,calc(p.rating,p.seat_table,state.rules).limit-p.spent)<calc(p.rating,p.seat_table,state.rules).min?'disabled':'')+'>'+label+'</button>';
const player=p=>{const finished=p.final_stack!==null,lim=calc(p.rating,p.seat_table,state.rules).limit,delta=finished?p.final_stack+Number(p.previous_cashout||0)+Number(p.withdrawn||0)-p.spent:0,open=expandedPlayer===p.id;
return '<article class="roster-player"><button class="player-summary" data-expand="'+p.id+'" aria-expanded="'+open+'"><span class="player-avatar">'+esc(p.name.slice(0,1).toUpperCase())+'</span><span class="player-name"><strong>'+esc(p.name)+'</strong><small>'+esc(tiers[p.seat_table].name)+' · Рейтинг: '+fmt(p.rating)+'</small>'+(!finished?'<span class="limit-progress"><span style="width:'+Math.min(100,lim?100*p.spent/lim:0)+'%"></span></span><small>'+(p.spent>=lim?'Лимит докупок исчерпан':fmt(p.spent)+' / '+fmt(lim)+' · осталось '+fmt(Math.max(0,lim-p.spent)))+'</small>':'')+'</span><span class="player-value"><strong class="'+(finished?(delta>=0?'positive':'negative'):'')+'">'+(finished?(delta>0?'+':'')+fmt(delta):fmt(p.spent))+'</strong><small class="'+(finished?'':p.spent?'positive':'')+'">'+(finished?'Завершил':p.spent?'В игре':'Ожидает')+'</small></span><span aria-hidden="true">'+(open?'⌃':'⌄')+'</span></button>'+(open?'<div class="player-detail"><div class="roster-metrics">'+metric('Лимит текущего стола',fmt(lim))+metric('Внесено за вечер',fmt(p.spent))+(p.transferred_stack!=null?metric('Стек при пересадке',fmt(p.transferred_stack)):'')+(p.withdrawn?metric('Выведено при пересадках',fmt(p.withdrawn)):'')+metric(finished?'Итоговый стек':'Осталось для докупки',fmt(finished?p.final_stack:Math.max(0,lim-p.spent)))+(p.previous_cashout?metric('Выведено ранее',fmt(p.previous_cashout)):'')+metric('Итоговый рейтинг',finished?fmt(p.rating+delta):'—')+'</div>'+(!finished?'<div class="player-actions">'+action(p,'buyin','+ Бай-ин / докупка')+(p.spent? action(p,'finish','Завершить игру'):action(p,'delete','Удалить'))+action(p,'transfer','Пересадить')+action(p,'rating','Изменить рейтинг')+'</div>' :'<div class="player-actions">'+action(p,'reenter','Вернуться в игру')+action(p,'rating','Изменить рейтинг')+'</div>') +(latest&&latest.pid===p.id&&latest.kind!=='add'?'<button class="undo-action" data-action="undo" data-id="'+p.id+'" data-op="'+latest.id+'">Отменить последнюю операцию</button>':'')+operationHistory(p,tiers)+'</div>':'')+'</article>'};
const searching=!!rosterQuery.trim()||rosterFilter!=='all',matches=all.filter(p=>p.name.toLocaleLowerCase('ru').includes(rosterQuery.trim().toLocaleLowerCase('ru'))&&(rosterFilter==='all'||rosterFilter===(p.final_stack!==null?'done':p.spent?'active':'waiting')));
const positions=[[50,8],[77,16],[91,35],[91,65],[77,84],[50,92],[23,84],[9,65],[9,35],[23,16]];
$('players').innerHTML=eveningStats(all,state.tables)+'<div class="roster-tabs">'+tiers.map((t,i)=>'<button class="roster-tab rating-tier '+(i===rosterTier?'selected':'')+'" data-tier="'+i+'" data-roster-tier="'+i+'" aria-pressed="'+(i===rosterTier)+'"><strong>'+suits[i]+' '+esc(t.name)+'</strong><small>'+all.filter(p=>p.seat_table===i&&p.final_stack===null).length+' / 10</small><span class="table-fill">'+Array.from({length:10},(_,j)=>'<i class="'+(j<all.filter(p=>p.seat_table===i&&p.final_stack===null).length?'filled':'')+'"></i>').join('')+'</span><small>'+ (10-all.filter(p=>p.seat_table===i&&p.final_stack===null).length)+' свободно</small><small>'+fmt(state.tables[i].balance)+' фишек</small></button>').join('')+'</div><div class="panel roster-balance"><div class="roster-metrics">'+metric('Всего внесено',fmt(spent))+metric('Фишек за столом',fmt(spent-out))+metric('Уже выведено',fmt(out))+metric('Завершили',done.length)+'</div><button class="map-toggle" data-map="1">'+(showMap?'Скрыть схему стола':'Показать схему стола')+'</button>'+(showMap?'<div class="poker-map"><div class="poker-felt"><strong>'+suits[rosterTier]+' '+esc(tiers[rosterTier].name)+'</strong><small>'+fmt(spent-out)+' фишек</small></div>'+positions.map(([x,y],i)=>{let p=active[i];return '<button class="map-seat '+(p?'taken':'')+'" style="left:'+x+'%;top:'+y+'%" '+(p?'data-expand="'+p.id+'"':'disabled')+'><small>'+ (i+1)+'</small><span>'+ (p?esc(p.name):'Свободно')+'</span></button>'}).join('')+'</div><p class="hint">Схема условная, не фиксирует реальные посадочные места.</p>':'')+'</div><div class="roster-list">'+ (searching?'<h3>Найдено по всем столам: '+matches.length+'</h3>'+(matches.map(player).join('')||'<p class="hint">Игроки не найдены.</p>'): (active.length?active.map(player).join(''):'<p class="panel hint">Нет активных игроков за этим столом.</p>')+(done.length?'<h3>Завершили игру · '+done.length+'</h3>'+done.map(player).join(''):''))+'</div>';
}

$('toggleRules').onclick=()=>{const hidden=!$('cards').hidden;$('cards').hidden=hidden;$('toggleRules').setAttribute('aria-expanded',String(!hidden));};
$('clearSearch').onclick=()=>{$('rosterSearch').value='';rosterQuery='';renderRoster();$('rosterSearch').focus()};
$('rosterSearch').oninput=e=>{rosterQuery=e.target.value;renderRoster()};
$('rosterFilter').onchange=e=>{rosterFilter=e.target.value;renderRoster()};
function settings(){let s=draft;const field=(label,key,val,type='number')=>'<label>'+label+'<input data-key="'+key+'" type="'+type+'" value="'+esc(val)+'"></label>';$('rules').innerHTML='<label class="lower-setting"><span class="lower-copy"><strong>Игра за столами ниже категории</strong><small>Игрок может выбрать стол с меньшим рейтинговым порогом.</small></span><input type="checkbox" role="switch" id="lower" '+(s.lower?'checked':'')+'><span class="lower-track" aria-hidden="true"></span></label>'+field('Silver от','silver',s.silver)+field('Gold от','gold',s.gold)+field('Процент рейтинга','percent',s.percent)+field('Верхняя граница процента рейтинга (%)','max_percent',s.max_percent)+ '<p class="hint">Максимальное значение ползунка калькулятора (1–100%). Процент рейтинга не должен превышать эту границу.</p>'+s.tiers.map((t,i)=>'<div class="panel">'+field('Название','tiers.'+i+'.name',t.name,'text')+field('Большой блайнд','tiers.'+i+'.bb',t.bb)+field('Мин. BB','tiers.'+i+'.min_bb',t.min_bb)+field('Макс. BB','tiers.'+i+'.max_bb',t.max_bb)+field('Лимит','tiers.'+i+'.cap',t.cap)+'</div>').join('')}
async function load(){state=await api('state');draft=structuredClone(state.rules);previewReady=false;settings();render(true)}
async function run(fn){try{$('message').textContent='';await fn()}catch(e){$('message').textContent=e instanceof TypeError?'Не удалось подключиться к серверу. Проверьте интернет и повторите попытку.':e.message}}
$('rules').oninput=e=>{if(e.target.id==='lower')draft.lower=e.target.checked;else if(e.target.dataset.key){let keys=e.target.dataset.key.split('.'),o=draft;while(keys.length>1)o=o[keys.shift()];o[keys[0]]=e.target.type==='number'?Number(e.target.value):e.target.value}render()};
$('rating').oninput=()=>render(true);$('tableChoices').onclick=e=>{const b=e.target.closest('button[data-choice]');if(!b||b.disabled)return;$('table').value=b.dataset.choice;render()};
document.querySelectorAll('nav button').forEach(b=>{b.classList.toggle('active',b.dataset.tab==='calc');b.onclick=()=>{$('tableRules').hidden=b.dataset.tab==='results';document.body.classList.toggle('results-view',b.dataset.tab==='results');['calc','roster','settings','results'].forEach(id=>$(id).hidden=id!==b.dataset.tab);document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('active',x===b));if(b.dataset.tab==='results')run(renderResults);$(b.dataset.tab).scrollIntoView({block:'start',behavior:'smooth'})}});$('previewPercent').oninput=()=>render();
$('save').onclick=async()=>{
const b=$('save');if(b.disabled)return;
b.disabled=true;b.textContent='Сохраняем…';$('message').textContent='';
try{
await api('rules','PUT',draft);
b.textContent='✓ Правила сохранены';b.classList.add('added');
try{await load()}catch(e){$('message').textContent='Правила сохранены, но данные не обновились. Обновите страницу.'}
await new Promise(resolve=>setTimeout(resolve,2000));
}catch(e){$('message').textContent=e instanceof TypeError?'Не удалось подключиться к серверу. Проверьте интернет и повторите попытку.':e.message}
finally{b.classList.remove('added');b.textContent='Сохранить правила';b.disabled=false}
};
$('add').onclick=async()=>{
if(adding||$('rating').value.trim()==='')return;
const b=$('add');adding=true;b.disabled=true;b.textContent='Добавляем…';b.classList.remove('added');
try{
await api('players','POST',{name:$('name').value,rating:Number($('rating').value),table:Number($('table').value)});
$('name').value='';$('rating').value='';monsSelected=false;monsMatches();b.textContent='✓ Игрок добавлен';b.classList.add('added');$('message').textContent='';
try{await load()}catch(e){$('message').textContent='Игрок добавлен, но список не обновился. Обновите страницу.'}
setTimeout(()=>{adding=false;b.classList.remove('added');b.textContent='Добавить игрока';render()},2000);
}catch(e){adding=false;b.textContent='Добавить игрока';$('message').textContent=e instanceof TypeError?'Не удалось подключиться к серверу. Проверьте список игроков перед повторной попыткой.':e.message;render()}
};
function playerDialog(p,kind){
const d=$('playerDialog'),s=state.rules,v=calc(p.rating,p.seat_table,s),max=Math.min(v.max,v.limit-p.spent),body=$('dialogBody'),ok=$('dialogConfirm'),err=$('dialogError');
$('dialogTitle').textContent=kind==='buyin'?'Бай-ин / докупка':kind==='finish'?'Завершить игру':kind==='rating'?'Изменить рейтинг':'Пересадка игрока';$('dialogInfo').textContent=p.name+' · '+s.tiers[p.seat_table].name;err.textContent='';
if(kind==='rating'){
body.innerHTML='<label>Начальный рейтинг<input id="dialogAmount" type="number" min="0" max="1000000000" step="1" inputmode="numeric" value="'+p.rating+'"></label><p class="hint">Бай-ины и стек не изменяются. Категория и лимиты проверяются сервером.</p>';
const input=$('dialogAmount'),validate=()=>{const n=Number(input.value);ok.disabled=input.value===''||!Number.isInteger(n)||n<0||n>1000000000};input.oninput=validate;validate();
}else if(kind==='buyin'){
body.innerHTML='<p class="hint">Остаток: '+fmt(Math.max(0,v.limit-p.spent))+'</p>'+(max<v.min?'<p>Недостаточно лимита для минимального бай-ина.</p>':'<p class="hint">Допустимо: '+fmt(v.min)+' – '+fmt(max)+'</p>')+'<label>Количество фишек<input id="dialogAmount" type="number" inputmode="numeric" min="'+v.min+'" max="'+max+'" step="1"></label><div class="quick-amounts">'+[...new Set([v.min,Math.floor((v.min+max)/2),max])].filter(n=>n>=v.min&&n<=max).map(n=>'<button type="button" data-amount="'+n+'">'+fmt(n)+'</button>').join('')+'</div>';
const input=$('dialogAmount'),validate=()=>{const n=Number(input.value);ok.disabled=!input.value||!Number.isInteger(n)||n<v.min||n>max;};input.oninput=validate;body.querySelectorAll('[data-amount]').forEach(b=>b.onclick=()=>{input.value=b.dataset.amount;validate()});validate();
}else if(kind==='finish'){
const balance=state.tables[p.seat_table].balance,last=!state.players.some(q=>q.id!==p.id&&q.seat_table===p.seat_table&&q.spent>0&&q.final_stack===null);
body.innerHTML='<p class="hint">Внесено за вечер: '+fmt(p.spent)+'</p><p class="hint">Выведено при пересадках: '+fmt(p.withdrawn||0)+'</p><p class="hint">Максимально доступно для вывода: '+fmt(balance)+'</p>'+(last?'<p class="hint">Последний игрок должен вывести весь остаток стола.</p>':'')+'<label>Итоговый стек<input id="dialogAmount" type="number" inputmode="numeric" min="0" max="'+balance+'" step="1" '+(last?'value="'+balance+'"':'placeholder="Введите итоговый стек"')+'></label><div class="roster-metrics"><div><small>Изменение рейтинга</small><strong id="finishDelta">—</strong></div><div><small>Итоговый рейтинг</small><strong id="finishRating">—</strong></div></div>';
const input=$('dialogAmount'),validate=()=>{const n=Number(input.value),valid=input.value!==''&&Number.isInteger(n)&&n>=0&&n<=balance&&(!last||n===balance);ok.disabled=!valid;const delta=n+Number(p.withdrawn||0)-p.spent;$('finishDelta').textContent=valid?(delta>0?'+':'')+fmt(delta):'—';$('finishRating').textContent=valid?fmt(p.rating+delta):'—';};input.oninput=validate;validate();
}else{
const options=s.tiers.map((t,i)=>({t,i,v:calc(p.rating,i,s)})).filter(x=>x.i!==p.seat_table&&(x.i===category(p.rating,s)||s.lower&&x.i<category(p.rating,s))&&x.v.max>=x.v.min&&state.players.filter(q=>q.seat_table===x.i&&q.final_stack===null).length<10);
body.innerHTML='<p class="hint">Лимит бай-инов сохраняется. Разница между фактическим и переносимым стеком выводится в рейтинг.</p><label>Новый стол</label><input type="hidden" id="dialogTable" value="'+(options[0]?.i??'')+'"><div class="transfer-choices">'+s.tiers.map((t,i)=>'<button type="button" data-transfer-tier="'+i+'" aria-pressed="'+(options[0]?.i===i)+'" '+(options.some(x=>x.i===i)?'':'disabled')+'>'+['♦','♣','♠'][i]+' '+esc(t.name)+'</button>').join('')+'</div>'+(options.length?'':'<p>Нет доступных столов.</p>');
const balance=state.tables[p.seat_table].balance,last=!state.players.some(q=>q.id!==p.id&&q.seat_table===p.seat_table&&q.spent>0&&q.final_stack===null);
body.innerHTML+='<label>Фактический стек<input id="actualStack" type="number" min="0" max="'+balance+'" step="1" inputmode="numeric" '+(!p.spent?'value="0" readonly':last?'value="'+balance+'"':'placeholder="Все фишки игрока"')+'></label><label>Стек для переноса<input id="transferStack" type="number" min="0" max="'+balance+'" step="1" inputmode="numeric" '+(!p.spent?'value="0" readonly':'placeholder="Сколько переносим"')+'></label><p class="hint">Фишек за текущим столом: '+fmt(balance)+'</p><p id="withdrawPreview"></p><p id="transferLimit" class="hint"></p>';
const input=$('transferStack'),actual=$('actualStack'),select=$('dialogTable');const validate=()=>{const n=Number(input.value),a=Number(actual.value),target=options.find(x=>x.i===Number(select.value));const valid=actual.value!==''&&input.value!==''&&Number.isInteger(a)&&Number.isInteger(n)&&n>=0&&n<=a&&a<=balance&&(!last||a===balance);ok.disabled=!target||!valid;$('withdrawPreview').textContent=valid?'Вывод при пересадке: '+fmt(a-n):'Укажите корректные суммы стеков';$('transferLimit').textContent=target?'Остаток для докупки за новым столом: '+fmt(Math.max(0,target.v.limit-p.spent)):''};input.oninput=validate;actual.oninput=validate;body.querySelectorAll('[data-transfer-tier]').forEach(b=>b.onclick=()=>{select.value=b.dataset.transferTier;body.querySelectorAll('[data-transfer-tier]').forEach(q=>q.setAttribute('aria-pressed',String(q===b)));validate()});validate();
}
let busy=false;ok.onclick=async()=>{if(ok.disabled||busy)return;busy=true;ok.disabled=true;$('dialogCancel').disabled=true;err.textContent='';try{await api('players/'+p.id+'/'+kind,'POST',kind!=='transfer'?{amount:Number($('dialogAmount').value)}:{table:Number($('dialogTable').value),source:p.seat_table,stack:Number($('transferStack').value),actual_stack:Number($('actualStack').value)});if(kind==='transfer')rosterTier=Number($('dialogTable').value);d.close();await load()}catch(e){if(d.open){err.textContent=e.message;ok.disabled=false}else $('message').textContent='Операция выполнена, но данные не обновились. Обновите страницу.'}finally{busy=false;$('dialogCancel').disabled=false}};
d.oncancel=e=>{if(busy)e.preventDefault()};d.showModal();
}
$('dialogCancel').onclick=()=>$('playerDialog').close();
$('players').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.rosterTier!==undefined){rosterTier=Number(b.dataset.rosterTier);rosterQuery='';rosterFilter='all';$('rosterSearch').value='';$('rosterFilter').value='all';expandedPlayer=null;renderRoster();return}if(b.dataset.map){showMap=!showMap;renderRoster();return}if(b.dataset.expand!==undefined){const id=state.players.find(p=>String(p.id)===b.dataset.expand)?.id;expandedPlayer=expandedPlayer===id?null:id;renderRoster();return}let a=b.dataset.action,id=b.dataset.id;if(!a)return;if(a==='undo'||a==='reenter'){const p=state.players.find(q=>String(q.id)===id);if(!p)return;const amount=calc(p.rating,p.seat_table,state.rules).min;if(!confirm(a==='undo'?'Отменить последнюю операцию вечера?':'Вернуть игрока за тот же стол с бай-ином '+fmt(amount)+'?'))return;b.disabled=true;run(async()=>{try{await api('players/'+id+'/'+a,'POST',a==='undo'?{operation_id:Number(b.dataset.op)}:undefined);await load()}finally{b.disabled=false}});return}if(a==='buyin'||a==='transfer'||a==='finish'||a==='rating'){const p=state.players.find(q=>String(q.id)===id);if(p)playerDialog(p,a);return}run(async()=>{if(a==='delete'){await api('players/'+id,'DELETE')}else{let v=prompt(a==='buyin'?'Количество очков для входа':'Итоговый стек');if(v===null||v.trim()==='')return;await api('players/'+id+'/'+a,'POST',{amount:Number(v)})}await load()})};
function eveningStats(players,tables){
 const seated=players.filter(p=>p.final_stack===null),playing=seated.filter(p=>p.spent>0).length,done=players.length-seated.length,free=30-seated.length,chips=tables.reduce((n,t)=>n+t.balance,0);
 const metric=(l,v)=>'<div><small>'+l+'</small><strong>'+fmt(v)+'</strong></div>';
 return '<div class="panel evening-overview"><div class="evening-heading"><h3>Игровой вечер</h3><small>'+seated.length+' / 30 мест занято</small></div><div class="evening-metrics">'+metric('Участники',players.length)+metric('В игре',playing)+metric('Завершили',done)+metric('Свободно',free)+'</div><div class="evening-progress" role="progressbar" aria-label="Занятые места" aria-valuenow="'+seated.length+'" aria-valuemax="30"><span style="width:'+Math.min(100,seated.length/30*100)+'%"></span></div><div class="evening-heading"><small>Ожидают бай-ин: '+(seated.length-playing)+'</small></div><div class="evening-chips"><small>Фишек в игре · все столы</small><strong>'+fmt(chips)+'</strong></div></div>';
}
function report(players,tiers){
 const delta=p=>p.final_stack+Number(p.previous_cashout||0)+Number(p.withdrawn||0)-p.spent,done=players.filter(p=>p.final_stack!==null).sort((a,b)=>delta(b)-delta(a)||a.name.localeCompare(b.name,'ru')),sum=(a,f)=>a.reduce((n,p)=>n+f(p),0),metric=(l,v)=>'<div><small>'+l+'</small><strong>'+fmt(v)+'</strong></div>',signed=n=>(n>0?'+':'')+fmt(n),cls=n=>n>0?'positive':n<0?'negative':'',pct=p=>p.rating>0?signed(Math.round(delta(p)/p.rating*1000)/10)+'%':'—';
 const leaders=done.filter(p=>delta(p)>0).slice(0,3);
 return '<div class="evening-metrics">'+metric('Завершили',done.length)+metric('Внесено',sum(done,p=>p.spent))+metric('Выведено',sum(done,p=>p.final_stack+Number(p.previous_cashout||0)+Number(p.withdrawn||0)))+metric('Разница',sum(done,delta))+'</div>'+(leaders.length?'<h3 class="results-heading">🏆 Лидеры вечера</h3><div class="evening-leaders">'+leaders.map((p,i)=>'<div class="leader-row"><span class="leader-medal">'+['🥇','🥈','🥉'][i]+'</span><div class="leader-name"><strong>'+esc(p.name)+'</strong><small>'+esc(tiers[p.seat_table].name)+'</small></div><div class="leader-score positive"><strong>'+signed(delta(p))+'</strong><small>'+pct(p)+'</small></div></div>').join('')+'</div>':'')+(done.length?'<h3 class="results-heading">Все результаты</h3>'+done.map((p,i)=>'<div class="result-player result-ranked"><div class="result-head"><span class="result-rank">#'+(i+1)+'</span><div class="leader-name"><strong>'+esc(p.name)+'</strong><small>'+esc(tiers[p.seat_table].name)+'</small></div><div class="leader-score '+cls(delta(p))+'"><strong>'+signed(delta(p))+'</strong><small>'+pct(p)+'</small></div></div><div class="roster-metrics">'+metric('До игры',p.rating)+metric('После игры',p.rating+delta(p))+'</div>'+operationHistory(p,tiers)+'</div>').join(''):'<p class="hint">Пока никто не завершил игру.</p>');
}
async function renderResults(){
const history=await api('evenings'),active=state.players.filter(p=>p.final_stack===null&&p.spent>0).length,ready=state.players.some(p=>p.final_stack!==null)&&!active&&state.tables.every(t=>t.balance===0);
$('currentResults').innerHTML=state.players.length?report(state.players,state.rules.tiers)+'<p class="hint">'+(ready?'Баланс всех столов сходится. Можно завершить вечер.':'Предварительные итоги. Активных играющих: '+active)+'</p>':'<p class="hint">Нет текущего игрового вечера.</p>';
$('closeEvening').disabled=!ready;
$('historyResults').innerHTML=history.length?history.map(e=>'<details class="panel"><summary>Вечер №'+e.id+' · '+esc(new Date(e.ended_at.replace(' ','T')+'Z').toLocaleString('ru-RU'))+'</summary>'+report(e.players,e.rules.tiers)+'<button type="button" class="delete-evening" data-evening="'+e.id+'">🗑 Удалить вечер</button></details>').join(''):'<p class="hint">История пока пуста.</p>';
}
$('historyResults').onclick=e=>{
 const b=e.target.closest('button[data-evening]');if(!b||b.disabled)return;
 const id=Number(b.dataset.evening);
 if(!confirm('Удалить вечер №'+id+'? Все его результаты будут удалены без возможности восстановления.'))return;
 b.disabled=true;
 run(async()=>{try{await api('evenings/'+id,'DELETE');await renderResults()}finally{b.disabled=false}});
};
async function closeEvening(){if(!confirm('Завершить вечер и сохранить результаты? Игроки без бай-инов будут исключены из отчёта.'))return;await api('players','DELETE');await load();document.querySelector('nav button[data-tab="results"]').click()}
$('clear').onclick=()=>run(closeEvening);
$('closeEvening').onclick=()=>run(closeEvening);
let monsPlayers=[],monsBusy=false,monsSelected=false;
function monsMatches(){
 const q=$('name').value.trim().toLocaleLowerCase('ru'),box=$('monsMatches');
 const matches=q&&!monsSelected?monsPlayers.filter(p=>p.name.toLocaleLowerCase('ru').includes(q)).sort((a,b)=>Number(b.name.toLocaleLowerCase('ru').startsWith(q))-Number(a.name.toLocaleLowerCase('ru').startsWith(q))||a.position-b.position).slice(0,12):[];
 box.replaceChildren();box.hidden=!matches.length;
 for(const p of matches){
  const b=document.createElement('button');b.type='button';b.className='mons-match';
  const n=document.createElement('span'),r=document.createElement('strong');
  n.textContent='#'+p.position+' · '+p.name;r.textContent=fmt(p.rating);
  b.append(n,r);b.onclick=()=>{$('name').value=p.name;$('rating').value=p.rating;monsSelected=true;monsMatches();if(state)render(true)};box.append(b);
 }
}
$('name').addEventListener('input',()=>{if(monsSelected){$('rating').value='';if(state)render(true)}monsSelected=false;monsMatches()});
async function loadMons(force=false){
 if(monsBusy)return;monsBusy=true;$('monsSync').disabled=true;
 try{
  const data=await api(force?'mons/sync':'mons',force?'POST':'GET');monsPlayers=data.players;
  $('monsStatus').textContent=data.updated?monsPlayers.length+' игроков · '+(data.stale?'сохранённый кеш · ':'')+new Date(data.updated*1000).toLocaleString('ru-RU'):'Рейтинг недоступен. Можно ввести вручную.';
  monsMatches();
 }catch(e){$('monsStatus').textContent='Не удалось обновить рейтинг. Доступен ручной ввод.'}
 finally{monsBusy=false;$('monsSync').disabled=false}
}
$('monsSync').onclick=()=>loadMons(true);
run(load);loadMons();setInterval(()=>loadMons(),300000);

let toastTimer;const toast=$('message');new MutationObserver(()=>{clearTimeout(toastTimer);if(toast.textContent){toast.classList.add('toast-visible');toastTimer=setTimeout(()=>{toast.textContent='';toast.classList.remove('toast-visible')},8000)}else toast.classList.remove('toast-visible')}).observe(toast,{childList:true,characterData:true,subtree:true});toast.onclick=()=>{toast.textContent=''};
