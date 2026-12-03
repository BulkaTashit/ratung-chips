const $=id=>document.getElementById(id),fmt=n=>Number(n).toLocaleString('ru-RU'),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let adding=false; let state, draft; let previewReady=false;
async function api(path,method='GET',data){const r=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});if(!r.ok){const e=await r.json();throw Error(typeof e.detail==='string'?e.detail:'Проверьте введённые данные')}return r.json()}
function category(r,s){return r>=s.gold?2:r>=s.silver?1:0}
function calc(r,i,s){let t=s.tiers[i],limit=Math.min(Math.floor(r*s.percent/100),t.cap);return {limit,min:t.bb*t.min_bb,max:Math.min(t.bb*t.max_bb,limit)}}
function render(reset=false){let s=draft,r=Math.max(0,Number($('rating').value)||0),k=category(r,s),old=$('table').value;
$('cards').innerHTML=s.tiers.map((t,i)=>{let n=state.players.filter(p=>p.seat_table===i).length;let metric=(a,b)=>'<div class="metric"><span>'+a+'</span><strong>'+b+'</strong></div>';return '<div class="panel tier-'+i+'"><div class="tier-head"><span class="suit">'+['♦','♣','♠'][i]+'</span><div><h3>'+esc(t.name)+' Table</h3><small>'+['До '+fmt(s.silver-1),fmt(s.silver)+' – '+fmt(s.gold-1),'От '+fmt(s.gold)][i]+'</small></div></div>'+metric('Блайнды',Math.floor(t.bb/2)+'/'+t.bb)+metric('Минимальный бай-ин',fmt(t.bb*t.min_bb))+metric('Максимальный бай-ин',fmt(t.bb*t.max_bb))+metric('Лимит на вечер',fmt(t.cap))+'<div class="seats">'+Array.from({length:10},(_,j)=>'<span class="seat '+(j<n?'occupied':'')+'"></span>').join('')+'</div><p class="hint">'+n+' / 10 мест занято</p></div>'}).join('');
let opts=[0,1,2].filter(i=>i===k||s.lower&&i<k);$('table').innerHTML=opts.map(i=>'<option value="'+i+'">'+['♦','♣','♠'][i]+' '+esc(s.tiers[i].name)+'</option>').join('');$('table').value=!reset&&old!==''&&opts.includes(+old)?old:k;
let i=+$('table').value,v=calc(r,i,s);$('table').dataset.tier=i;if(!previewReady){$('previewPercent').value=s.percent;$('previewCap').value=30000;previewReady=true}
let pct=Number($('previewPercent').value),cap=Number($('previewCap').value),limit=Math.min(Math.floor(r*pct/100),cap,s.tiers[i].cap),full=s.tiers[i].bb*s.tiers[i].max_bb;
$('percentValue').textContent=pct+'%';$('capValue').textContent=fmt(cap);
let stat=(a,b,cls='')=>'<div><small>'+a+'</small><strong class="'+cls+'">'+b+'</strong></div>';
$('result').innerHTML='<p>Категория игрока по рейтингу: <strong class="rating-tier" data-tier="'+k+'">'+['♦','♣','♠'][k]+' '+esc(s.tiers[k].name)+'</strong></p><div class="stats">'+stat('Доступно на вечер',fmt(limit),'positive')+stat('Рейтинг при полном проигрыше',fmt(r-limit))+stat('Полных бай-инов по '+fmt(full),full>0?Math.floor(limit/full):0)+stat('Максимальная потеря рейтинга',r>0?(limit/r*100).toFixed(1)+'%':'0%')+'</div>';
$('actual').textContent='По сохранённым правилам: лимит '+fmt(calc(r,i,state.rules).limit)+'; вход '+fmt(calc(r,i,state.rules).min)+' – '+fmt(calc(r,i,state.rules).max)+'.';
$('add').disabled=adding||v.max<v.min||state.players.filter(p=>p.seat_table===i).length>=10||JSON.stringify(draft)!==JSON.stringify(state.rules);
$('players').innerHTML=s.tiers.map((t,i)=>'<div class="panel"><h3>'+esc(t.name)+'</h3><div class="scroll"><table><thead><tr><th>Игрок</th><th>Рейтинг</th><th>Лимит</th><th>Внесено</th><th>Итог</th><th>Действия</th></tr></thead><tbody>'+state.players.filter(p=>p.seat_table===i).map(p=>'<tr><td>'+esc(p.name)+'</td><td>'+fmt(p.rating)+'</td><td>'+fmt(calc(p.rating,i,state.rules).limit)+'</td><td>'+fmt(p.spent)+'</td><td>'+(p.final_stack===null?'—':fmt(p.rating-p.spent+p.final_stack))+'</td><td>'+(p.final_stack===null?'<button data-action="buyin" data-id="'+p.id+'">Бай-ин / докупка</button><button data-action="finish" data-id="'+p.id+'">Завершить игру</button>':'')+(p.spent===0?'<button data-action="delete" data-id="'+p.id+'">Удалить</button>':'')+'</td></tr>') .join('')+'</tbody></table></div></div>').join('');document.querySelectorAll('tbody tr').forEach(tr=>Array.from(tr.cells).forEach((td,i)=>td.dataset.label=['Игрок','Рейтинг','Лимит','Внесено','Итог','Действия'][i]))}
function settings(){let s=draft;const field=(label,key,val,type='number')=>'<label>'+label+'<input data-key="'+key+'" type="'+type+'" value="'+esc(val)+'"></label>';$('rules').innerHTML='<label class="lower-setting"><span class="lower-copy"><strong>Игра за столами ниже категории</strong><small>Игрок может выбрать стол с меньшим рейтинговым порогом.</small></span><input type="checkbox" role="switch" id="lower" '+(s.lower?'checked':'')+'><span class="lower-track" aria-hidden="true"></span></label>'+field('Silver от','silver',s.silver)+field('Gold от','gold',s.gold)+field('Процент рейтинга','percent',s.percent)+s.tiers.map((t,i)=>'<div class="panel">'+field('Название','tiers.'+i+'.name',t.name,'text')+field('Большой блайнд','tiers.'+i+'.bb',t.bb)+field('Мин. BB','tiers.'+i+'.min_bb',t.min_bb)+field('Макс. BB','tiers.'+i+'.max_bb',t.max_bb)+field('Лимит','tiers.'+i+'.cap',t.cap)+'</div>').join('')}
async function load(){state=await api('state');draft=structuredClone(state.rules);settings();render(true)}
async function run(fn){try{$('message').textContent='';await fn()}catch(e){$('message').textContent=e instanceof TypeError?'Не удалось подключиться к серверу. Проверьте интернет и повторите попытку.':e.message}}
$('rules').oninput=e=>{if(e.target.id==='lower')draft.lower=e.target.checked;else if(e.target.dataset.key){let keys=e.target.dataset.key.split('.'),o=draft;while(keys.length>1)o=o[keys.shift()];o[keys[0]]=e.target.type==='number'?Number(e.target.value):e.target.value}render()};
$('rating').oninput=()=>render(true);$('table').onchange=()=>render();
document.querySelectorAll('nav button').forEach(b=>{b.classList.toggle('active',b.dataset.tab==='calc');b.onclick=()=>{['calc','roster','settings'].forEach(id=>$(id).hidden=id!==b.dataset.tab);document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('active',x===b));$(b.dataset.tab).scrollIntoView({block:'start',behavior:'smooth'})}});$('previewPercent').oninput=$('previewCap').oninput=()=>render();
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
if(adding)return;
const b=$('add');adding=true;b.disabled=true;b.textContent='Добавляем…';b.classList.remove('added');
try{
await api('players','POST',{name:$('name').value,rating:Number($('rating').value),table:Number($('table').value)});
$('name').value='';b.textContent='✓ Игрок добавлен';b.classList.add('added');$('message').textContent='';
try{await load()}catch(e){$('message').textContent='Игрок добавлен, но список не обновился. Обновите страницу.'}
setTimeout(()=>{adding=false;b.classList.remove('added');b.textContent='Добавить игрока';render()},2000);
}catch(e){adding=false;b.textContent='Добавить игрока';$('message').textContent=e instanceof TypeError?'Не удалось подключиться к серверу. Проверьте список игроков перед повторной попыткой.':e.message;render()}
};
$('players').onclick=e=>{let a=e.target.dataset.action,id=e.target.dataset.id;if(!a)return;run(async()=>{if(a==='delete'){await api('players/'+id,'DELETE')}else{let v=prompt(a==='buyin'?'Количество очков для входа':'Итоговый стек');if(v===null||v.trim()==='')return;await api('players/'+id+'/'+a,'POST',{amount:Number(v)})}await load()})};
$('clear').onclick=()=>{if(confirm('Удалить рассадку? Сначала сохраните итоговые рейтинги.'))run(async()=>{await api('players','DELETE');await load()})};
run(load);
