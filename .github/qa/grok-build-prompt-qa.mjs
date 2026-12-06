import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [, , scratch, scenario] = process.argv;
const evidence = join(scratch, 'evidence');
const pkg = await import(join(scratch, 'sdk/package/dist/index.js'));
const marker = 'Synthetic prompt + & sample %2F\nExact draft review';
const uri = pkg.getAgentLink('cursor', 'desktop', { prompt: marker });
assert.equal(uri, 'cursor://anysphere.cursor-deeplink/prompt?text=' + encodeURIComponent(encodeURIComponent(marker)));
const expected = /(?:Create chat with prompt|Create Chat with Prompt|Open chat with prompt)/i;
const exe = '/usr/share/cursor/cursor';
const proof = { scenario, version: '3.33.23-1796366965', libraryVersion: '0.1.80', uri, marker, promptSubmitted: false, signedIn: false, reviewActionClicked: false, observations: [] };

function run(executable, args, timeout = 10000) {
  const result = spawnSync(executable, args, { encoding: 'utf8', timeout });
  return { status: result.status, stdout: result.stdout?.trim() ?? '', stderr: result.stderr?.trim() ?? '' };
}
function processes() {
  return readdirSync('/proc').flatMap(pid => {
    if (!/^\d+$/.test(pid)) return [];
    try {
      if (realpathSync('/proc/' + pid + '/exe') !== exe) return [];
      const argv = readFileSync('/proc/' + pid + '/cmdline','utf8').split('\0').filter(Boolean);
      if (argv.some(arg => arg.startsWith('--type='))) return [];
      return [{ pid:Number(pid), argv }];
    } catch {return [];}
  });
}
function windows() {
  const appPids = new Set(processes().map(app => app.pid));
  return run('wmctrl',['-lp']).stdout.split('\n').flatMap(line => {
    const found = /^(0x[\da-f]+)\s+\S+\s+(\d+)\s+\S+\s+(.+)$/i.exec(line);
    if (!found || !appPids.has(Number(found[2]))) return [];
    return [{ id:found[1],pid:Number(found[2]),title:found[3] }];
  });
}
function screen(window) {
  const activate = run('wmctrl',['-ia',window.id]);
  if (activate.status !== 0) return null;
  const active=run('xdotool',['getactivewindow']).stdout;
  if (Number(active)!==Number(window.id)) return null;
  const png = join(evidence, scenario+'-native.png');
  const shot = run('scrot',['-o','-u',png]);
  if (shot.status !== 0) return null;
  const text=run('tesseract',[png,'stdout','--psm','11'],9000).stdout;
  return { png, text };
}
const a11y = `import json, pyatspi
out=[]
for app in pyatspi.Registry.getDesktop(0):
    try:
        if not any(s in (app.name or '').lower() for s in ('cursor','grok build','grokbuild')): continue
        queue=[app]
        for iteration in range(800):
            if not queue: break
            node=queue.pop(0)
            try:
                if node.name: out.append(node.name)
                try:
                    text=node.queryText()
                    if 0 < text.characterCount < 500:
                        out.append(text.getText(0,text.characterCount))
                except Exception: pass
                queue.extend(node[i] for i in range(min(node.childCount,90)))
            except Exception: pass
    except Exception: pass
print(json.dumps(list(dict.fromkeys(out))))
`;
const wm=spawn('openbox',[],{stdio:'ignore'});
const monitor=spawn('dbus-monitor',['--session',"type='signal',interface='org.gtk.gio.DesktopAppInfo',member='Launched'"],{stdio:['ignore','pipe','ignore']});
let rawMonitor='';
monitor.stdout.on('data',data=>rawMonitor+=data);
let phase='default handler';
let classic;
try {
  proof.xdg = run('xdg-mime',['query','default','x-scheme-handler/cursor']);
  proof.gio = run('gio',['mime','x-scheme-handler/cursor']);
  assert.match(proof.xdg.stdout,/^cursor-url-handler\.desktop$/);
  assert.match(proof.gio.stdout,/cursor-url-handler\.desktop/);
  assert.deepEqual(processes(),[]);
  await delay(1400);
  if(scenario==='warm'){
    phase='warm classic editor baseline';
    const project=join(scratch,scenario,'project');
    classic=spawn('/usr/bin/cursor',['--classic','--skip-welcome','--disable-updates','--disable-telemetry',project],
      {stdio:['ignore','pipe','pipe']});
    proof.appOutput='';
    for(const stream of [classic.stdout,classic.stderr]) stream.on('data',data=>proof.appOutput=(proof.appOutput+data).slice(-3500));
    for(let readyDeadline=Date.now()+45000;Date.now()<readyDeadline;){
      if(windows().length) break;
      await delay(1200);
    }
    proof.classicBaseline=windows();
    assert.ok(proof.classicBaseline.length,'No asset-owned classic editor window');
  }
  phase='stock XDG delivery';
  const handoff=spawn('xdg-open',[uri],{stdio:['ignore','pipe','pipe']});
  let handoffOutput='';
  for(const stream of [handoff.stdout,handoff.stderr]) stream.on('data',data=>handoffOutput=(handoffOutput+data).slice(-3500));
  handoff.once('exit',code=>{proof.xdgStatus=code;proof.xdgDiagnostic=handoffOutput;});
  const deadline=Date.now()+65000;
  do {
    const apps=processes();
    for(const window of windows()){
      const result=screen(window);
      if(!result)continue;
      let labels=[];
      const tree=run('/usr/bin/python3',['-c',a11y],7000);
      if (tree.status===0) try{labels=JSON.parse(tree.stdout);}catch{}
      const exactAccessible = labels.some(t=>t===marker);
      const exactVisual = result.text.includes('Synthetic prompt + & sample %2F') && result.text.includes('Exact draft review');
      const modal = expected.test(result.text) || labels.some(label=>expected.test(label));
      const approveControl = /Create\s+Chat/i.test(result.text) || labels.some(label=>/^Create\s+Chat$/i.test(label));
      const cancelControl = /Cancel/i.test(result.text) || labels.some(label=>/^Cancel$/i.test(label));
      proof.observations.push({window,screenText:result.text,labels:labels.slice(0,65),exactAccessible,exactVisual,modal,approveControl,cancelControl});
      proof.observations=proof.observations.slice(-12);
      if (modal && approveControl && cancelControl && (exactAccessible||exactVisual)) {
        proof.review = proof.observations.at(-1);
        proof.exactIncomingUri = apps.some(app=>app.argv.includes(uri)) || rawMonitor.includes(uri);
        proof.windowOwner=apps.find(app=>app.pid===window.pid);
        break;
      }
    }
    if(proof.review)break;
    await delay(2200);
  }while(Date.now()<deadline);
  proof.exactGioRecord=rawMonitor.includes(uri);
  proof.lastProcesses=processes();
  phase='verify visible inert review';
  assert.ok(proof.review,'Review UI with full exact marker was not observed');
  assert.ok(proof.windowOwner && (proof.exactIncomingUri || proof.exactGioRecord),'No exact stock delivery to the owned review');
} catch(error){
  proof.failure={phase,message:error.message};
  process.exitCode=1;
} finally {
  for(const app of processes()) try{process.kill(app.pid,'SIGTERM');}catch{}
  classic?.kill('SIGTERM'); monitor.kill('SIGTERM'); wm.kill('SIGTERM');
  writeFileSync(join(evidence,scenario+'-proof.json'),JSON.stringify(proof,null,2)+'\n');
  console.log(JSON.stringify(proof,null,2));
}
