// node --test tests/surge.test.cjs  |  Node.js 20+  |  离线，全部为仿真数据
const {test}=require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const root = __dirname + "/../";
const code = new vm.Script(fs.readFileSync(root+"WeiboDaily.js","utf8"));
const binder=fs.readFileSync(root+"WeiboBind.sgmodule","utf8");
const daily=fs.readFileSync(root+"WeiboDaily.sgmodule","utf8");
const reg=new RegExp(binder.match(/pattern=([^,]+)/)[1]);
const KEY="weiboDailyLocalV1";
const run='run&visit=1&claim=1';
const only='run&visit=0&claim=0';
const base='https://m.weibo.cn';
const endpoint='/c/checkin/ug/v2/signin/signin';
const list='/c/checkin/getTask';
const config='/api/config';
const claim='/c/checkin/ug/score/claim';
const view='/api/container/getIndex';
const session='local_TEST_session==';
const secret='SHOULD_NOT_SHOW';
const req={url:base+endpoint+"?aid=TESTaid&from=feed&st=oldKey&extra="+secret,method:'GET',headers:{
  'cOOkie':'IGNORED='+secret+'; SUB='+session+'; XSRF-TOKEN=oldKey; SUBP='+secret,
  'User-Agent':'Surge Weibo test'}};
const conf={ok:1,data:{login:true,st:'onlyInWebRequest'}};
const signed={ok:1,data:{sign_in:{continuous:19},header:{points:{value:160}}}};
const tasks=(...daily)=>({ok:1,data:{actions:{daily}}});
const hot={name:'看热搜',ename:'hot_search',action_id:17,status:0};
const award={...hot,status:1,button_text:"领取"};
const awarded={...hot,status:1,button_text:"已领取"};
const content={ok:1,data:{cards:[{}]}};
const gain={ok:1,data:{score:7}};
const sim=()=>{
 const db=new Map(), out=[], urls=[], requests=[], panels=[], posts=[];
 let now=Date.parse('2026-12-16T00:15:00Z');
 const move=seconds=>{now+=seconds*1000};
 const state=()=>JSON.parse(db.get(KEY)||"{}");
 async function fire(arg,queue=[],other={}){
   let done=0, result;
   const messages=[], errors=[];
   const input=queue.slice();
   const opts={$persistentStore:{read:k=>db.get(k)??null,write:(s,k)=>{if(s===null)db.delete(k);else db.set(k,s);return true}},
    $argument:arg,setTimeout:fn=>queueMicrotask(fn),Date:class extends Date {static now(){return now}},
    $notification:{post:(...p)=>messages.push(p.join(' '))},console:{log:m=>out.push(m)},
    $httpClient:{get:(o,cb)=>{
      const u=new URL(o.url);urls.push(u.pathname);requests.push(o);
      if(u.origin!==base || o['auto-redirect']!==false || o['auto-cookie']!==false || o.insecure!==false)errors.push('bad network policy');
      if(o.headers.Cookie.indexOf(secret)!==-1 || o.url.indexOf(secret)!==-1)errors.push('unneeded fields retained');
      const d=input.shift();
      if(d===undefined)errors.push('extra request '+u.pathname);
      function send(v){
        const body=typeof v==='string'?v:JSON.stringify(v);
        cb(v?.err || null,{status:v?.http??200},body);
      }
      if(typeof d==='function')d(send);else queueMicrotask(()=>send(d));
    }},...other};
   opts.$httpClient.post=(o,cb)=>{posts.push(o);opts.$httpClient.get(o,cb)};
   let signal;
   const finished=new Promise(res=>{signal=res});
   opts.$done=r=>{done++;result=r;signal()};
   const timer=setTimeout(()=>signal(),2000);
   try{code.runInNewContext(opts,{timeout:1000});await finished;await new Promise(r=>setImmediate(r));} finally{clearTimeout(timer)}
   assert.equal(done,1);
   if(arg.startsWith('panel-run')) {assert.equal(result.title,'微博 · 手动签到');assert.equal(typeof result.content,'string');panels.push(result);}
   else assert.equal(JSON.stringify(result),'{}');assert.deepEqual(errors,[]);assert.equal(input.length,0,'missing requests');
   assert.doesNotMatch(out.join('\n')+' '+messages.join(' ')+' '+JSON.stringify(result),/SHOULD_NOT_SHOW|local_TEST_session|TESTaid|onlyInWebRequest|oldKey|https:\/\/|XSRF-TOKEN/);
   return messages.join('\n');
 }
 async function bind(){await fire('arm');await fire('bind',[],{$request:req});assert.equal(state().session.sub,session)}
 return {db,out,urls,requests,panels,posts,move,fire,state,bind};
};
test('模块语法、脚本路径和绑定范围',()=>{
 for(const src of [daily,binder]) {
   const defs=src.split('\n').filter(l=>l.includes('type='));
   assert.ok(defs.length>=2);for(const line of defs)assert.equal(line.match(/script-path=([^,]+)/)[1], "https://raw.githubusercontent.com/Shinenono/ios_rule_script/master/script/weibo_daily/WeiboDaily.js?v=1.1.1");
 }
 assert.ok(reg.test(req.url));assert.ok(reg.test(base+list));assert.ok(!reg.test(base+list+'Other'));
 assert.ok(!reg.test(base+'/login'));assert.ok(!reg.test('https://m.weibo.cn.evil.invalid'+list));
 assert.match(daily,/cronexp="15 8,20 \* \* \*"/);assert.doesNotMatch(daily,/\[MITM\]/);
 assert.ok(daily.replaceAll('{{{visit}}}','1').replaceAll('{{{claim}}}','1').includes('"'+run+'&actions={{{actions}}}&plan={{{plan}}}"'));
});
test('未主动开启、过期、非目标或错误方法的请求不绑定',async()=>{
 const x=sim();const fire=r=>x.fire('bind',[],{$request:r});
 await fire(req);assert.ok(!x.state().session);await x.fire('arm');
 for(const url of ['https://example.net'+endpoint,base+'/api/config',base+list+'2','http://m.weibo.cn'+list]) await fire({...req,url});
 await fire({...req,method:'POST'});assert.ok(!x.state().session);x.move(181);await fire(req);assert.ok(!x.state().session);
});
test('空登录提示、单次绑定及登录字段最小化',async()=>{
 const x=sim();await x.fire('arm');assert.match(await x.fire('bind',[],{$request:{...req,headers:{}}}),/未读到/);
 await x.fire('bind',[],{$request:req});assert.doesNotMatch(x.db.get(KEY),/SHOULD_NOT_SHOW/);
 await x.fire('bind',[],{$request:{...req,headers:{Cookie:'SUB=other-person-123'}}});
 assert.equal(x.state().session.sub,session);assert.equal(x.urls.length,0);
});
test('签、访问、复查任务、领取、当日去重、次日重置',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(run,[conf,signed,tasks(hot),content,tasks(award),gain]);
 assert.deepEqual(x.urls,[config,endpoint,list,view,list,claim]);
 assert.match(r,/连续 19 天/);assert.match(r,/领取成功 1 项/);assert.match(r,/热搜任务已完成/);
 assert.match(r,/160/);assert.equal(new URL(x.requests[1].url).searchParams.get("st"),"onlyInWebRequest");
 assert.match(x.requests[1].headers.Cookie,/SUB=local_TEST_session==; XSRF-TOKEN=onlyInWebRequest/);
 assert.equal(new URL(x.requests[5].url).searchParams.get("action_id"),"17");
 const later=await x.fire(run,[conf,tasks(award)]);assert.match(later,/跳过重复/);
 x.move(16*3600);await x.fire(run,[conf,signed,tasks(award),gain]);assert.equal(x.state().today.date,"2026-12-17");
});
test('已签到和重复领奖不增加新领取计数',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(run,[conf,{ok:0,msg:'今天已签到'},tasks(award),{ok:0,msg:'已经领取'}]);
 assert.match(r,/今天已签到/);assert.match(r,/显示已领取 1 项/);assert.doesNotMatch(r,/领取成功/);
});
test('状态不明不能报为成功，带未完成提示的请求不计入奖励',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(run,[conf,{ok:1,data:{unknown:1}},tasks(award),{ok:1,msg:'任务未完成',data:{score:30}},tasks(award)]);
 assert.match(r,/签到未确认/);assert.match(r,/领取待核对/);assert.equal(x.state().today.signed,"");assert.deepEqual(x.state().today.claims,[]);
});
test('浏览未被微博确认，附带任务不重复访问',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(run,[conf,signed,tasks(hot),content,tasks(hot)]);
 assert.match(r,/已访问，微博尚未确认/);await x.fire(run,[conf,tasks(hot)]);
 assert.equal(x.urls.filter(p=>p===view).length,1);
});
test('拒绝任意地址、广告、支付、公开互动与计时任务',async()=>{
 const x=sim();await x.bind();
 const rows=[{name:'访问其他入口',url:'https://invalid.test/'},{name:'评论微博',scheme:'sinaweibo://pageinfo?containerid=999999'},
 {name:'浏览视频20秒',url:base+'/p/999999'},{name:'浏览广告',url:base+'/p/999999'},
 {name:'充值任务',can_claim:true,action_id:23},{name:'未知',action_id:'1&name=abc',can_claim:true},awarded];
 const r=await x.fire(run,[conf,signed,tasks(...rows)]);assert.match(r,/评论/);assert.deepEqual(x.urls,[config,endpoint,list]);
});
test('支持微博页面数字编号，忽略外部地址及其他查询参数',async()=>{
 const x=sim();await x.bind();const row={name:'访问活动',scheme:'sinaweibo://pageinfo?containerid=999999&other='+secret};
 await x.fire(run,[conf,signed,tasks(row),content,tasks({...row,status:1})]);
 assert.equal(x.requests[3].url,base+view+'?containerid=999999&openApp=0');
});
test('领取返回模糊时重新读列表，包括按钮状态和 ID',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(run,[conf,signed,tasks({name:'其他',id:88,button:{text:'待领取'}}),{ok:1},
 tasks({name:'其他',id:88,button:{text:'已领取'}})]);assert.match(r,/显示已领取 1/);assert.deepEqual(x.state().today.claims,['88']);
});
test('任务列表故障时读取签到页内的列表，关闭浏览时仅领奖',async()=>{
 const x=sim();await x.bind();const j=JSON.parse(JSON.stringify(signed));j.data.task_list=[hot,{...award,action_id:90}];
 const r=await x.fire('run&visit=0&claim=1',[conf,j,{http:404},gain]);
 assert.match(r,/附带的任务/);assert.deepEqual(x.urls,[config,endpoint,list,claim]);
});
test('仅签到及关闭领奖参数',async()=>{
 const x=sim();await x.bind();await x.fire(only,[conf,signed]);await x.fire('run&visit=1&claim=0',[conf,tasks(award)]);
 assert.ok(!x.urls.includes(claim));
});
test('同一任务只领一次，每轮不超过 5 项',async()=>{
 const x=sim();await x.bind();const rows=[award,award,...Array.from({length:6},(_,i)=>({...award,action_id:i+1}))];
 const r=await x.fire(run,[conf,signed,tasks(...rows),...Array(5).fill(gain)]);
 assert.match(r,/另有 2 项/);assert.equal(x.state().today.claims.length,5);
});
for(const [what,res] of [['失效',{ok:1,data:{login:false}}],['验证页','<html>安全验证</html>'],['风控',{ok:0,msg:'请先完成安全验证'}],['跳转',{http:302}],['限制',{http:429}],['禁止',{http:403}]]){
 test(what+'时立即停止，解除绑定前不再发起请求',async()=>{
   const x=sim();await x.bind();assert.match(await x.fire(run,[res]),/已暂停/);
   await x.fire(run);assert.equal(x.urls.length,1);await x.bind();assert.ok(!x.state().paused);
 });
}
test('网络超时后保留成功步骤、释放执行锁，不显示错误中的隐私信息',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(run,[conf,signed,{err:secret}]);assert.match(r,/网络或服务异常/);assert.ok(!x.state().lock);
 await x.fire(run,[conf,tasks()]);assert.equal(x.urls.filter(p=>p===endpoint).length,1);
});
test('响应含隐私信息、HTML、异常 JSON 均不写日志',async()=>{
 const x=sim();await x.bind();
 await x.fire(run,[{ok:0,local:secret,msg:secret}]);await x.fire(run,[conf,'<html>not JSON</html>',secret]);
 assert.ok(!x.state().today.signed);
});
test('查看状态不联网、彻底清除、本机无绑定时不发请求',async()=>{
 const x=sim();await x.bind();assert.match(await x.fire('status'),/已保存/);await x.fire('clear');
 assert.equal(x.db.size,0);assert.match(await x.fire(run),/尚未绑定/);assert.equal(x.urls.length,0);
});
test('并发执行和清除时不继续提交或恢复旧会话',async()=>{
 const x=sim();await x.bind();let send;const pending=x.fire(run,[next=>{send=next}]);
 assert.match(await x.fire(run),/正在执行/);await x.fire('clear');send(conf);await pending;
 assert.equal(x.db.size,0);assert.deepEqual(x.urls,[config]);
});

test('新版模块使用首次自动绑定，无须手动运行',async()=>{
 assert.match(binder,/argument=bind-once/);
 const x=sim();await x.fire('bind-once',[],{$request:req});
 assert.equal(x.state().session.sub,session);assert.equal(x.urls.length,0);
 await x.fire(only,[conf,signed]);assert.match(x.state().today.signed,/已签到/);
});
test('自动绑定不覆盖已有账号、过期窗口也不会覆盖',async()=>{
 const x=sim();await x.bind();const before=x.db.get(KEY);
 const other={...req,headers:{Cookie:'SUB=another-session-123'}};
 await x.fire('bind-once',[],{$request:other});assert.equal(x.db.get(KEY),before);
 await x.fire('arm');x.move(181);await x.fire('bind-once',[],{$request:other});
 assert.equal(x.state().session.sub,session);
});
test('手动开启窗口后仍能重绑，保存一次即结束',async()=>{
 const x=sim();await x.bind();await x.fire('arm');
 const other={...req,headers:{Cookie:'SUB=another-session-123'}};
 await x.fire('bind-once',[],{$request:other});
 assert.equal(x.state().session.sub,'another-session-123');
 await x.fire('bind-once',[],{$request:req});
 assert.equal(x.state().session.sub,'another-session-123');
});
test('自动绑定仅匹配指定请求，匿名请求不创建会话',async()=>{
 const x=sim();
 for(const wrong of [{...req,method:'POST'},{...req,url:'https://example.invalid/abcd'},
 {...req,url:base+list+'123'},{...req,headers:{Cookie:'SUB=bad'}},{...req,headers:{}}]){
  await x.fire('bind-once',[],{$request:wrong});assert.ok(!x.state().session);
 }
 await x.fire('bind-once',[],{$request:req});assert.equal(x.state().session.sub,session);
});

const panelRun='panel-run&visit=1&claim=1';
const panelContext=trigger=>({$input:{purpose:'panel',position:'policy-selection',panelName:'微博手动签到'},$trigger:trigger});
test('面板引用正确并传入模块功能选项',()=>{
 assert.match(daily,/script-name=微博面板执行/);
 assert.match(daily,/微博面板执行 = type=generic,.*timeout=100,argument="panel-run&visit=\{\{\{visit\}\}\}&claim=\{\{\{claim\}\}\}&actions=\{\{\{actions\}\}\}&plan=\{\{\{plan\}\}\}"/);
});
test('自动刷新和首次显示面板不联网、不签到、不弹通知',async()=>{
 const x=sim();await x.bind();const before=x.db.get(KEY);
 assert.equal(await x.fire(panelRun,[],panelContext('auto-interval')),'');
 assert.equal(await x.fire(panelRun,[],panelContext(undefined)),'');
 assert.equal(x.db.get(KEY),before);assert.equal(x.urls.length,0);
 assert.match(x.panels.at(-1).content,/点右上角刷新/);
});
test('点击刷新执行签到、浏览及领奖，面板显示实际结果',async()=>{
 const x=sim();await x.bind();
 await x.fire(panelRun,[conf,signed,tasks(hot),content,tasks(award),gain],panelContext('button'));
 assert.deepEqual(x.urls,[config,endpoint,list,view,list,claim]);
 assert.match(x.panels.at(-1).content,/领取成功 1 项/);assert.match(x.panels.at(-1).content,/连续 19 天/);
 assert.equal(x.panels.at(-1).style,'good');
 await x.fire(panelRun,[conf,tasks(award)],panelContext('button'));
 assert.equal(x.urls.filter(p=>p===endpoint).length,1);
});
test('未绑定面板提示绑定，点击也不发送请求',async()=>{
 const x=sim();await x.fire(panelRun,[],panelContext('button'));
 assert.match(x.panels.at(-1).content,/尚未绑定/);assert.equal(x.urls.length,0);
});
test('模糊签到结果及风控在面板显示，暂停后不再请求',async()=>{
 const x=sim();await x.bind();
 await x.fire('panel-run&visit=0&claim=0',[conf,{ok:1,data:{}}],panelContext('button'));
 assert.match(x.panels.at(-1).content,/未确认/);assert.equal(x.panels.at(-1).style,'alert');
 await x.fire(panelRun,[{http:429}],panelContext('button'));assert.equal(x.panels.at(-1).style,'alert');
 await x.fire(panelRun,[],panelContext('button'));assert.match(x.panels.at(-1).content,/重新绑定/);
});
test('面板执行遇到损坏存储会返回错误面板，完成回调只执行一次',async()=>{
 const x=sim();x.db.set(KEY,'not-json');await x.fire(panelRun,[],panelContext('button'));
 assert.equal(x.panels.at(-1).style,'error');assert.equal(x.urls.length,0);
});

test('诊断只保留固定任务名称和白名单状态，不泄露任务内隐私',async()=>{
 const x=sim();await x.bind();
 const row={name:secret,ename:secret,status:2,button:{text:secret,title:'已领取',url:secret},
  progress:'1/1',action_id:123456789,uid:secret,cookie:secret,url:secret,description:secret};
 await x.fire(run,[conf,signed,tasks(row,{name:'开启通知',button_text:'已领取'})]);
 const report=x.state().diagnostic;
 assert.match(report,/微博任务诊断 v1.1.1/);assert.match(report,/status=2/);
 assert.match(report,/button.title=已领取/);assert.match(report,/progress=1\/1/);
 assert.match(report,/开启通知 \| 识别为已领取/);assert.doesNotMatch(report,/SHOULD_NOT_SHOW|123456789|uid|cookie/);
 assert.ok(x.out.includes(report));
});
test('单独诊断只读缓存，不联网、不弹通知、不修改存储',async()=>{
 const x=sim();assert.equal(await x.fire('diagnose'),'');assert.match(x.out.at(-1),/尚无快照/);
 await x.bind();await x.fire(run,[conf,signed,tasks(awarded)]);
 const before=x.db.get(KEY),n=x.urls.length;x.move(3600);
 assert.equal(await x.fire('diagnose'),'');assert.equal(x.urls.length,n);assert.equal(x.db.get(KEY),before);
 assert.equal(x.out.at(-1),x.state().diagnostic);
 assert.match(daily,/微博任务诊断 = type=generic,.*argument=diagnose/);
});
test('渔场签到不能用普通访问代替，未接入任务不产生额外请求',async()=>{
 const x=sim();await x.bind();
 const rows=['微博渔场签到','参与发博打卡','摸个鱼','添加任务桌面小组件'].map(name=>({
  name,ename:'fishery_visit',status:0,scheme:'sinaweibo://pageinfo?containerid=230283'}));
 const r=await x.fire(run,[conf,signed,tasks(...rows)]);
 assert.deepEqual(x.urls,[config,endpoint,list]);assert.match(r,/发博打卡、答题、计时观看、游戏及合作任务尚未接入/);
 assert.match(x.state().diagnostic,/微博渔场签到 \| 未识别到完成标记 \| 未执行任务动作/);
});
test('任务列表失效时替换旧诊断，未知数字不被新增诊断逻辑当作领奖依据',async()=>{
 const x=sim();await x.bind();
 await x.fire(run,[conf,signed,tasks({name:'关注',status:2,action_id:8})]);
 assert.deepEqual(x.urls,[config,endpoint,list]);assert.match(x.state().diagnostic,/status=2/);
 await x.fire(run,[conf,{ok:1,data:{unexpected:secret}}]);
 assert.match(x.state().diagnostic,/本轮未识别到日常任务列表/);
 assert.doesNotMatch(x.state().diagnostic,/status=2/);
});

const mid1='5375628540119099',mid2='5375048214909788';
const uid1='1000000001',uid2='1000000002';
const actionRun=p=>'run&visit=0&claim=1&actions=1&plan='+encodeURIComponent(JSON.stringify(p));
const commentTask={name:'评论',ename:'comment',status:0,action_id:12};
const repostTask={name:'转发微博',ename:'repost',status:0,action_id:13};
const followTask={name:'关注',ename:'follow',status:0,action_id:8};
const likeTask={name:'限时点赞有礼',ename:'act_like',status:0,action_id:11};
const ready=t=>({...t,status:1,button_text:'领取'});
const accepted={ok:1,data:{id:'987654321'}};
const commentPlan={comment:[{id:mid1,text:'中文 & + = \n'+secret}]};

test('未配置、禁用及非法互动配置均不产生写操作',async()=>{
 for(const arg of ['run&visit=0&claim=1&actions=1&plan=0',
  actionRun(commentPlan).replace('actions=1','actions=0'),
  actionRun({comment:[{id:'1&evil=yes',text:'x'}]}),
  actionRun({comment:[{id:mid1,text:''}]}),actionRun({post:[{text:'x'}]}),
  actionRun({follow:[{id:uid1},{id:uid2},{id:'1000000003'}]}),
  'run&visit=0&claim=1&actions=1&plan=%bad']) {
   const x=sim();await x.bind();await x.fire(arg,[conf,signed,tasks(commentTask,followTask)]);
   assert.equal(x.posts.length,0);
 }
});
test('自动评论使用表单编码且复查完成后领奖，不在日志记录文案',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(actionRun(commentPlan),[conf,signed,tasks(commentTask),accepted,tasks(ready(commentTask)),gain]);
 assert.equal(x.posts.length,1);const post=x.posts[0],form=new URLSearchParams(post.body);
 assert.equal(post.url,base+'/api/comments/create');assert.equal(form.get('id'),mid1);
 assert.equal(form.get('mid'),mid1);assert.equal(form.get('content'),commentPlan.comment[0].text);
 assert.equal(form.get('st'),'onlyInWebRequest');assert.equal(post.headers['Content-Type'],'application/x-www-form-urlencoded');
 assert.match(r,/评论任务已确认完成/);assert.match(r,/领取成功 1 项/);
 assert.doesNotMatch(x.db.get(KEY),/SHOULD_NOT_SHOW/);
});
test('接口接受不等于任务完成，同日不重复评论、次日可按配置执行',async()=>{
 const x=sim();await x.bind();const arg=actionRun(commentPlan);
 const r=await x.fire(arg,[conf,signed,tasks(commentTask),accepted,tasks(commentTask)]);
 assert.match(r,/接口已接受/);assert.match(r,/任务尚未确认完成/);assert.doesNotMatch(r,/任务已确认完成/);
 await x.fire(arg,[conf,tasks(commentTask)]);assert.equal(x.posts.length,1);
 x.move(24*3600);await x.fire(arg,[conf,signed,tasks(commentTask),accepted,tasks(commentTask)]);
 assert.equal(x.posts.length,2);
});
test('评论超时保持待核对，跨日及重新绑定均不自动重发',async()=>{
 const x=sim();await x.bind();const arg=actionRun(commentPlan);
 await x.fire(arg,[conf,signed,tasks(commentTask),{err:secret}]);
 assert.equal(x.state().actionHistory['comment:'+mid1].state,'pending');
 x.move(24*3600);await x.bind();
 await x.fire(arg,[conf,signed,tasks(commentTask)]);assert.equal(x.posts.length,1);
});
test('不明确的写操作结果不能重发，不继续第二个公开转发',async()=>{
 const x=sim();await x.bind();const p={repost:[{id:mid1,text:'x'},{id:mid2,text:'y'}]};
 const r=await x.fire(actionRun(p),[conf,signed,tasks(repostTask),{unknown:secret},tasks(repostTask)]);
 assert.match(r,/结果待核对/);assert.equal(x.posts.length,1);
 assert.equal(new URLSearchParams(x.posts[0].body).get('dualPost'),'0');
 // 配置仅保留结果不明的对象，跨日仍不重发。
 x.move(24*3600);await x.fire(actionRun({repost:[p.repost[0]]}),[conf,signed,tasks(repostTask)]);
 assert.equal(x.posts.length,1);
});
test('关注任务一旦确认完成就停止，固定已处理对象跨日也不会重复关注',async()=>{
 const x=sim();await x.bind();const p={follow:[{id:uid1},{id:uid2}]};
 await x.fire(actionRun(p),[conf,signed,tasks(followTask),accepted,tasks(ready(followTask)),gain]);
 assert.equal(x.posts.length,1);assert.equal(new URLSearchParams(x.posts[0].body).get('uid'),uid1);
 x.move(24*3600);await x.fire(actionRun({follow:[{id:uid1}]}),[conf,signed,tasks(followTask)]);
 assert.equal(x.posts.length,1);
});
test('两个关注分次复查，修改配置不能突破每日两次上限',async()=>{
 const x=sim();await x.bind();
 await x.fire(actionRun({follow:[{id:uid1},{id:uid2}]}),
  [conf,signed,tasks(followTask),accepted,tasks(followTask),accepted,tasks(followTask)]);
 const r=await x.fire(actionRun({follow:[{id:'1000000003'}]}),[conf,tasks(followTask)]);
 assert.equal(x.posts.length,2);assert.match(r,/今日配置上限/);
});
test('点赞核对指定微博及已关注作者，已赞或不匹配的目标不提交',async()=>{
 for(const data of [{id:mid2,user:{following:true}}, {id:mid1,user:{following:false}},
   {id:mid1,user:{following:true},attitudes_status:1}]){
  const x=sim();await x.bind();await x.fire(actionRun({like:[{id:mid1}]}),
   [conf,signed,tasks(likeTask),{ok:1,data}]);assert.equal(x.posts.length,0);
 }
 const x=sim();await x.bind();
 const r=await x.fire(actionRun({like:[{id:mid1}]}),[conf,signed,tasks(likeTask),
  {ok:1,data:{idstr:mid1,user:{following:true},attitudes_status:0}},accepted,tasks(ready(likeTask)),gain]);
 assert.equal(x.posts.length,1);assert.equal(new URLSearchParams(x.posts[0].body).get('attitude'),'heart');
 assert.match(r,/点赞任务已确认完成/);
});
test('已完成或列表不存在的任务不执行配置中的互动',async()=>{
 const x=sim();await x.bind();const p={...commentPlan,follow:[{id:uid1}]};
 await x.fire(actionRun(p),[conf,signed,tasks({...commentTask,button_text:'已领取'})]);
 assert.equal(x.posts.length,0);
});
test('操作后任务列表不可识别时停止后续操作和旧状态领奖',async()=>{
 const x=sim();await x.bind();
 await x.fire(actionRun({follow:[{id:uid1},{id:uid2}],...commentPlan}),
  [conf,signed,tasks(followTask,commentTask,award),accepted,{ok:1,data:{}}]);
 assert.equal(x.posts.length,1);assert.equal(x.urls.filter(u=>u===claim).length,0);
});
test('写接口拒绝不算完成，频率限制会立即暂停',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(actionRun(commentPlan),[conf,signed,tasks(commentTask),{ok:0,msg:'失败'},tasks(commentTask)]);
 assert.match(r,/未被接口接受/);assert.doesNotMatch(r,/任务已确认完成/);
 x.move(24*3600);const stopped=await x.fire(actionRun(commentPlan),
  [conf,signed,tasks(commentTask),{ok:0,errno:20016,msg:secret}]);
 assert.match(stopped,/已暂停/);assert.equal(x.state().actionHistory['comment:'+mid1].state,'pending');
 await x.fire(actionRun(commentPlan));assert.equal(x.posts.length,2);
});
test('写操作等待期间清除绑定不会恢复旧登录或继续发请求',async()=>{
 const x=sim();await x.bind();let send;
 const pending=x.fire(actionRun(commentPlan),[conf,signed,tasks(commentTask),next=>{send=next}]);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof send,'function');
 await x.fire('clear');send(accepted);await pending;
 assert.equal(x.db.size,0);assert.equal(x.posts.length,1);
});
test('查看互动配置只显示计数，不联网、不输出目标或文案',async()=>{
 const x=sim();const arg=actionRun(commentPlan).replace(/^run&/,'plan&');
 const r=await x.fire(arg);assert.match(r,/评论 1 项/);assert.equal(x.urls.length,0);
 assert.doesNotMatch(r,new RegExp(mid1));
});
test('未知完成状态不触发公开互动，必须先识别未完成状态',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(actionRun(commentPlan),[conf,signed,tasks({...commentTask,status:2})]);
 assert.equal(x.posts.length,0);assert.match(r,/任务状态不明/);
 await x.fire(actionRun(commentPlan),[conf,tasks({...commentTask,status:undefined,button_text:'评论'}),
  accepted,tasks(ready(commentTask)),gain]);
 assert.equal(x.posts.length,1);
});
test('实际诊断的 status=3 对应已领取，13 项中只提示 11 项待查看',async()=>{
 const x=sim();await x.bind();
 const names=['答题挑战赛','限时点赞有礼','参与发博打卡','关注','转发微博','评论',
  '看短剧','看直播','摸个鱼','添加任务桌面小组件','微博渔场签到','开启通知','看热搜'];
 const rows=names.map((name,i)=>({name,status:i<11?0:3,id:i+1}));
 const r=await x.fire(run+'&actions=1&plan=0',[conf,signed,tasks(...rows)]);
 assert.match(r,/列表 13 项，已领取 2 项，请在微博查看 11 项/);
 assert.deepEqual(x.urls,[config,endpoint,list]);
 assert.match(x.state().diagnostic,/开启通知 \| 识别为已领取 \| 无需领取/);
 assert.match(x.state().diagnostic,/看热搜 \| 识别为已领取 \| 无需领取/);
 assert.doesNotMatch(x.state().diagnostic,/可尝试浏览/);
});
test('字符串状态 3 同样跳过公开互动和重复领奖',async()=>{
 const x=sim();await x.bind();
 const r=await x.fire(actionRun(commentPlan),[conf,signed,tasks({...commentTask,status:'3'})]);
 assert.equal(x.posts.length,0);assert.deepEqual(x.urls,[config,endpoint,list]);
 assert.match(r,/已领取 1 项/);assert.doesNotMatch(r,/请在微博查看/);
});
