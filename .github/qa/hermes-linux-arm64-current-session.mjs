import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

const [scratch] = process.argv.slice(2);
const output = join(scratch,'evidence');
const { _electron } = createRequire(join(scratch,'package.json'))('playwright-core');
const { getAgentLink } = await import(join(scratch,'library/package/dist/index.js'));
const appPath=realpathSync(join(scratch,'squashfs-root'));
const binary=join(appPath,'Hermes Agent Canary');
const payload=join(appPath,'resources/agent-payload');
const source=join(payload,'hermes-agent');
const sessionFixtures=[
  { id:'20261129_153400_a1b2c3', title:'Mercury stable session', text:'Mercury notebook 5351' },
  { id:'20261129_153401_d4e5f6', title:'Venus stable session', text:'Venus notebook 6714' },
];
const isolated={
  HOME:process.env.HOME, PATH:process.env.PATH,
  DISPLAY:process.env.DISPLAY, XAUTHORITY:process.env.XAUTHORITY, DBUS_SESSION_BUS_ADDRESS:process.env.DBUS_SESSION_BUS_ADDRESS,
  LANG:'en_US.UTF-8', PYTHONNOUSERSITE:'1', PYTHONDONTWRITEBYTECODE:'1',
  PYTHONPATH:source,
  HERMES_DESKTOP_ISOLATED_BACKEND:'1', HERMES_DESKTOP_IGNORE_EXISTING:'1',
  HERMES_DESKTOP_SKIP_QUIT_CONFIRM:'1', HERMES_DESKTOP_CDP_PORT:'off',
};
for (const [key,name] of Object.entries({
  HERMES_HOME:'profile', HERMES_DESKTOP_USER_DATA_DIR:'app-data', XDG_CONFIG_HOME:'config',
  XDG_CACHE_HOME:'cache', XDG_DATA_HOME:'data', XDG_STATE_HOME:'state', XDG_RUNTIME_DIR:'run',
  TMPDIR:'tmp', HERMES_DESKTOP_CWD:'workspace',
})) {
  isolated[key]=join(scratch,name);
  mkdirSync(isolated[key],{recursive:true,mode:0o700});
}
async function freePort() {
  const server=createServer();
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  const address=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return address;
}
async function poll(task, limit, message) {
  for (const end=Date.now()+limit; Date.now()<end;) {
    const value=await task();
    if (value) return value;
    await delay(300);
  }
  throw Error(message);
}
const token=randomBytes(40).toString('base64url');
const modelPort=await freePort();
const gatewayPort=await freePort();
const modelOrigin='http://127.0.0.1:'+modelPort;
const gatewayOrigin='http://127.0.0.1:'+gatewayPort;
const modelID='qwen3.5-0.8b-qa';
const modelContext=65536;
const proof={stage:'prepare', appVersion:'0.23.6+canary.20261204T064749Z', plainExtractedPublisherBinary:true,
  distribution:'Linux diagnostic AppImage', libraryVersion:'0.1.85', arch:process.arch, chromiumSandbox:false,
  fixtures:sessionFixtures, model: { name:modelID, configuredContext:modelContext }, noExternalAccount:true, noPromptSubmitted:true, cases:[]};
const persist=()=>writeFileSync(join(output,'proof.json'),JSON.stringify(proof,null,2)+'\n');
function spawnLoopback(executable,args,env,label) {
  const log=openSync(join(scratch,label+'.log'),'w',0o600);
  const child=spawn(executable,args,{
    env,cwd:isolated.HERMES_DESKTOP_CWD,detached:true,stdio:['ignore',log,log],
  });
  closeSync(log);
  return child;
}
function readAssociation() {
  const read=(file,args)=>execFileSync(file,args,{encoding:'utf8',env:isolated,timeout:5000}).trim();
  return {
    xdg:read('xdg-mime',['query','default','x-scheme-handler/hermes']),
    gio:read('gio',['mime','x-scheme-handler/hermes']),
  };
}
async function stop(child) {
  if (!child || child.exitCode!==null || child.signalCode!==null) return;
  try { process.kill(-child.pid,'SIGTERM'); } catch {}
  await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(4500)]);
}
function storeSnapshot() {
  const db=new DatabaseSync(join(isolated.HERMES_HOME,'state.db'),{readOnly:true});
  try {
    return {
      sessions:db.prepare('SELECT id,title FROM sessions ORDER BY started_at,id').all(),
      messages:db.prepare('SELECT session_id,role,content FROM messages ORDER BY id').all(),
    };
  } finally { db.close(); }
}
let model,gateway,application,page;
const warmProcesses=[];
const readRenderer = () => page.evaluate(({ fixtures }) => {
  const body = document.body.innerText;
  const exactFixtureText = fixtures.filter(({text}) => body.includes(text)).map(({title}) => title);
  const statusLines = body.split("\n").filter(line => /connecting|resume|couldn.t finish|loading|message|provider|refresh/iu.test(line)).slice(0, 20);
  const editors = [...document.querySelectorAll('[contenteditable="true"]')].map(editor => {
    const bounds = editor.getBoundingClientRect();
    const top = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    return {
      textEmpty: !editor.innerText.trim(),
      hitTestable: Boolean(bounds.width && bounds.height && top && editor.contains(top)),
    };
  });
  return { hash: location.hash, exactFixtureText, statusLines, editors };
}, {fixtures:sessionFixtures});
try {
  const seed=[
    'from hermes_state import SessionDB','import json,sys,time',
    'db=SessionDB()', 'for f in json.loads(sys.argv[1]):',
    ' db.create_session(f["id"],"cli")',' db.set_session_title(f["id"],f["title"])',
    ' db.append_message(f["id"],"assistant",f["text"])',' time.sleep(.15)','db.close()',
  ].join('\n');
  execFileSync(join(payload,'venv/bin/python'),['-c',seed,JSON.stringify(sessionFixtures)],
    {env:isolated,cwd:isolated.HERMES_DESKTOP_CWD,timeout:45000,stdio:'pipe'});
  proof.databaseBefore=storeSnapshot();
  assert.deepEqual(proof.databaseBefore.sessions.map(row=>row.id),sessionFixtures.map(row=>row.id));
  assert.equal(proof.databaseBefore.messages.length,2);
  writeFileSync(join(isolated.HERMES_HOME,'config.yaml'),[
    'model:','  provider: custom','  default: '+modelID,'  base_url: '+modelOrigin+'/v1','  context_length: '+modelContext,'',
  ].join('\n'),{mode:0o600});

  proof.stage='loopback model';
  persist();
  const modelBin=execFileSync('/usr/bin/find',[join(scratch,'model-server'),'-type','f','-name','llama-server'],{encoding:'utf8'}).trim();
  assert.ok(modelBin && !modelBin.includes('\n'));
  model=spawnLoopback(modelBin,['--host','127.0.0.1','--port',String(modelPort),'--model',join(scratch,'model.gguf'),
    '--alias',modelID,'--threads','2','--n-gpu-layers','0','--ctx-size',String(modelContext),'--parallel','1','--no-warmup','--metrics'],isolated,'model');
  await poll(async()=>{
    if (model.exitCode!==null) throw Error('The loopback model process exited');
    const reply=await fetch(modelOrigin+'/v1/models',{signal:AbortSignal.timeout(1500)}).catch(()=>null);
    return reply?.ok && (await reply.json()).data?.some(entry=>entry.id===modelID);
  },70000,'A locally loaded model did not advertise its name');
  proof.stage='loopback Gateway';
  persist();
  const args = ['serve','--host','127.0.0.1','--port',String(gatewayPort)];
  const gatewayEnv = {...isolated,HERMES_DESKTOP:'1',HERMES_DASHBOARD_SESSION_TOKEN:token};
  gateway=spawnLoopback(join(payload,'bin/hermes'),args,gatewayEnv,'gateway');
  await poll(async()=>{
    if (gateway.exitCode!==null) throw Error('The stock Gateway process exited');
    const url=gatewayOrigin+'/api/profiles';
    const secured=await fetch(url,{headers:{'X-Hermes-Session-Token':token},signal:AbortSignal.timeout(1600)}).catch(()=>null);
    proof.gatewayLastCredentialedStatus=secured?.status ?? null;
    if (!secured?.ok) return false;
    await secured.body?.cancel();
    const anonymous=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(1600)}).catch(()=>null);
    if (!anonymous) return false;
    await anonymous.body?.cancel();
    proof.gatewayLastAnonymousStatus=anonymous.status;
    if (anonymous.status!==401) return false;
    proof.gatewayAuth={anonymous:anonymous.status,credentialed:secured.status};
    return true;
  },125000,'Expected exact profile authentication on the loopback Gateway was unavailable');
  const sockets=execFileSync('ss',['-ltnH'],{encoding:'utf8',timeout:5000}).trim().split('\n');
  const endpoints=sockets.map(line=>line.trim().split(/\s+/u)[3]).filter(endpoint=>endpoint?.endsWith(':'+gatewayPort));
  assert.deepEqual(endpoints,['127.0.0.1:'+gatewayPort]);

  proof.stage='cold app argv launch';
  proof.associationBefore=readAssociation();
  persist();
  const launchArgs=['--no-sandbox','--disable-gpu','--lang=en-US','--user-data-dir='+isolated.HERMES_DESKTOP_USER_DATA_DIR];
  proof.primaryAndWarmSenderFlags=launchArgs.slice(0,3);
  const desktopEnv={...isolated,HERMES_DESKTOP_REMOTE_URL:gatewayOrigin,HERMES_DESKTOP_REMOTE_TOKEN:token};
  const coldHref=getAgentLink('hermes','desktop',{session:sessionFixtures[0].id});
  assert.equal(coldHref,'hermes://open/'+sessionFixtures[0].id);
  application=await _electron.launch({
    executablePath:binary,args:[...launchArgs,coldHref],cwd:isolated.HERMES_DESKTOP_CWD,env:desktopEnv,
    timeout:45000,
  });
  proof.appPid=application.process().pid;
  assert.equal(realpathSync('/proc/'+proof.appPid+'/exe'),binary);
  page=await application.firstWindow({timeout:35000});
  await application.evaluate(({app})=>{
    globalThis.savedSessionArgv=[];
    app.on('second-instance',(_event,argv)=>globalThis.savedSessionArgv.push(
      argv.find(value=>/^hermes:\/\/open\/[a-z0-9_]+$/u.test(value)) ?? null,
    ));
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  const editor='[data-slot="composer-root"] [contenteditable="true"]';
  for (const [phase,index] of [['cold',0],['warm',1],['warm',0]]) {
    proof.stage=phase+' argv saved session '+index;
    const fixture=sessionFixtures[index];
    const href=getAgentLink('hermes','desktop',{session:fixture.id});
    assert.equal(href,'hermes://open/'+fixture.id);
    let sender;
    if (phase==='warm') {
      sender=spawnLoopback(binary,[...launchArgs,href],desktopEnv,'warm-'+index);
      warmProcesses.push({sender,href,label:'warm-'+index});
    }
    const ready=await poll(async()=>{
      const tour=page.getByRole('heading',{name:'Hermes got a new look',exact:true});
      if (await tour.isVisible()) {
        await page.screenshot({path:join(output,'optional-tour.png'),animations:'disabled',timeout:10000});
        await page.keyboard.press('Escape');
        await tour.waitFor({state:'hidden',timeout:8000});
        proof.tourDismissedWithEscape = true;
      }
      const skip=page.getByRole('button',{name:"I'll choose a provider later",exact:true}).first();
      if (await skip.isVisible()) await skip.click({timeout:4000});
      return page.evaluate(({fixture, other, editor})=>{
        const hit=node=>{
          const bounds=node.getBoundingClientRect();
          const top=document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
          return bounds.width>0 && bounds.height>0 && top && (top===node || node.contains(top));
        };
        const text=[...document.querySelectorAll('p,span,div')].some(node=>
          node.childElementCount===0 && node.textContent?.trim()===fixture.text && hit(node));
        const empty=[...document.querySelectorAll(editor)].some(node=>
          node.isContentEditable && !node.innerText.trim() && hit(node));
        const body=document.body.innerText;
        return location.hash==='#/'+fixture.id && text && empty && !body.includes(other.text) && !body.includes('Resume failed');
      },{fixture,other:sessionFixtures[1-index],editor});
    },80000,'Exact visible transcript and empty composer did not reach the stock saved-session URL');
    assert.ok(ready);
    if (sender) {
      await poll(()=>sender.exitCode===0,12000,'The stock second Electron instance did not exit');
      const observed=await application.evaluate(()=>globalThis.savedSessionArgv.at(-1));
      assert.equal(observed,href);
    }
    assert.equal(application.process().pid,proof.appPid);
    assert.equal(application.windows().length,1);
    const screenshot=phase+'-session-'+index+'.png';
    await page.screenshot({path:join(output,screenshot),animations:'disabled',timeout:10000});
    const ocr=execFileSync('tesseract',[join(output,screenshot),'stdout','--psm','11'],{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']});
    assert.match(ocr,new RegExp(fixture.text,'u'));
    assert.doesNotMatch(ocr,new RegExp(sessionFixtures[1-index].text,'u'));
    proof.cases.push({phase,href,exactHash:true,visibleTranscript:true,exactTranscriptOcr:true,editableEmptyComposer:true,
      ...(phase==='warm' && {exactSecondInstanceArgument:true, senderExited:true}),screenshot});
    persist();
  }
  proof.associationAfter=readAssociation();
  proof.databaseAfter=storeSnapshot();
  assert.deepEqual(proof.databaseAfter,proof.databaseBefore);
  const metrics=await fetch(modelOrigin+'/metrics',{signal:AbortSignal.timeout(4000)}).then(response=>response.text());
  proof.inference=metrics.split('\n').filter(line=>/^llamacpp:(prompt_tokens_total|tokens_predicted_total)\s/u.test(line));
  assert.ok(proof.inference.length===2 && proof.inference.every(line=>Number(line.split(/\s+/u).at(-1))===0));
  proof.stage='verified';
} catch (error) {
  if (page) {
    proof.failureRenderer = await readRenderer().catch(() => null);
    await page.screenshot({path:join(output,'warm-boundary.png'),animations:'disabled',timeout:10000}).catch(() => {});
  }
  proof.error=String(error.message).replaceAll(token,'[redacted]').split('\n')[0];
  process.exitCode=1;
} finally {
  if (application) {
    proof.associationAfter=readAssociation();
    proof.observedSecondInstanceArguments=await application.evaluate(()=>globalThis.savedSessionArgv??[]).catch(()=>[]);
    proof.finalRendererHash=await page?.evaluate(()=>location.hash).catch(()=>null);
  }
  if (proof.databaseBefore) {
    proof.databaseAfter=storeSnapshot();
    proof.databaseUnchanged=JSON.stringify(proof.databaseBefore)===JSON.stringify(proof.databaseAfter);
  }
  if (model) {
    const reply=await fetch(modelOrigin+'/metrics',{signal:AbortSignal.timeout(3000)}).catch(()=>null);
    if (reply?.ok) proof.inference=(await reply.text()).split('\n')
      .filter(line=>/^llamacpp:(prompt_tokens_total|tokens_predicted_total)\s/u.test(line));
  }
  proof.warmSenders=warmProcesses.map(({sender,href,label})=>({
    href,exitCode:sender.exitCode,signalCode:sender.signalCode,
    relevantStderr:readFileSync(join(scratch,label+'.log'),'utf8').replaceAll(token,'[redacted]').split('\n')
      .filter(line=>/sandbox|single.instance|lock; exiting|FATAL|segmentation/iu.test(line)).slice(-8),
  }));
  if (proof.stage==='loopback Gateway' && gateway) {
    const log=readFileSync(join(scratch,'gateway.log'),'utf8').replaceAll(token,'[redacted]');
    proof.gatewayStartupClues=log.split('\n').filter(line=>/RuntimeError:|ImportError:|ModuleNotFoundError:|Error:|Listening|Uvicorn running/u.test(line)).slice(-12);
  }
  if (application) {
    const done=await Promise.race([application.close().then(()=>true,()=>false),delay(10000,false)]);
    if (!done) application.process().kill();
  }
  await Promise.all([stop(gateway),stop(model),...warmProcesses.map(({sender})=>stop(sender))]);
  persist();
  console.log(JSON.stringify({stage:proof.stage,error:proof.error,cases:proof.cases.length}));
}
