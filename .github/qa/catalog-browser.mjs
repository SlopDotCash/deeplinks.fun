import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium, firefox, webkit, devices } from 'playwright';

const [entry, destination, bundle, source = 'https://deeplinks.fun/'] = process.argv.slice(2);
const { agents, getAgentIcon, getAgentRoute, getAgentLink } = await import(entry);
const serializedPrompt = 'tell me about deeplinks.fun';
const groupName = 'Agent deep links';
const allPlatforms = ['desktop', 'web', 'ios', 'android'];
const platformTab = {desktop:'Desktop',web:'Web',ios:'Mobile',android:'Mobile'};
const configureInputs = {
  openclaw: {label: 'Gateway address', field: 'server', value: 'https://gateway.example/openclaw/'},
  hermes: {label: 'Hermes Web Access address', field: 'server', value: 'https://gateway.example/hermes/'},
  opencode: {label: 'OpenCode server origin', field: 'server', value: 'https://opencode.example'},
};
function expected(platform) {
  return Object.values(agents).flatMap(agent => {
    const route = getAgentRoute(agent.id,platform);
    if (!route) return [];
    if (agent.id==='openclaw' && ['web','android'].includes(platform)) return [{agent,setup:true}];
    const opts = route.fields?.prompt ? {prompt:serializedPrompt} : {};
    const prefs = {allowExperimental:true,allowSend:true};
    const href = getAgentLink(agent.id,platform,{...opts,...prefs}) ?? getAgentLink(agent.id,platform,prefs);
    if (href) return [{agent,href}];
    if (route.required?.includes('directory')) return [{agent,setup:true,directory:true}];
    if (route.required?.includes('server')) return [{agent,setup:true}];
    return [];
  });
}

async function validateContext(browser, person, options, interests) {
  const context = await browser.newContext(options);
  try {
    let blockedRequests=0;
    await context.route('**/*', routed=>{
      const request=routed.request();
      if (new URL(request.url()).origin===new URL(source).origin && ['GET','HEAD'].includes(request.method())) {
        return routed.continue();
      }
      blockedRequests++;
      return routed.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(source,{waitUntil:'domcontentloaded',timeout:22000});
    const actualModule=await page.locator('head script[type=module][src^="/assets/"]').getAttribute('src');
    assert.equal(actualModule,bundle);
    const nav=page.locator('[aria-label="Target platform"]');
    const styles=page.locator('[aria-label="Button style"]');
    const scope=page.locator('section[aria-label=' + JSON.stringify(groupName) + ']');
    const devicesGroup=page.locator('[aria-label="Mobile OS"]');
    const primary=scope.locator('.agent-row');
    const results=[];
    for (const platform of interests) {
      await nav.getByRole('button',{name:platformTab[platform],exact:true}).click();
      if (['ios','android'].includes(platform) && await devicesGroup.count()) {
        await devicesGroup.getByRole('button',{name:platform==='ios' ? 'iOS' : 'Android',exact:true}).click();
      }
      const predictions=expected(platform);
      let hrefsBefore;
      const validated=[];
      const destinationDiff=[];
      for (const iconOnly of [false,true]) {
        await styles.getByRole('button',{name:iconOnly ? 'Icons only' : 'Icons + names',exact:true}).click();
        const actual=await primary.locator(':scope > *').evaluateAll(nodes=>nodes.map(node=>({
          label:node.getAttribute('aria-label'),href:node.getAttribute('href'),
          icon:node.querySelector('img')?.getAttribute('src') ?? null,text:node.innerText,
          decoded:Boolean(node.querySelector('img')?.naturalWidth),tab:node.getAttribute('target'),
        })));
        assert.equal(actual.length,predictions.length,person+' '+platform);
        for (const prediction of predictions) {
          const {agent,href,setup,directory}=prediction;
          const label=(setup?'Configure ':'Open ')+agent.name;
          const button=actual.find(row=>row.label===label);
          assert.ok(button,label + ' missing on ' + platform);
          assert.equal(button.icon,getAgentIcon(agent.id),label);
          if (!button.decoded) {
            const installed=primary.locator('[aria-label]').filter({has:primary.locator('img')});
            assert.ok(await installed.count());
            const locator=primary.locator('img').nth(actual.indexOf(button));
            await locator.evaluate(image=>image.decode());
            assert.ok(await locator.evaluate(image=>image.naturalWidth>0),label+' icon decode');
          }
          assert.equal(button.href,href ?? null,label);
          assert.equal(Boolean(button.text),!iconOnly,label+' visible text');
          if (!setup) {
            if (href.startsWith('https:') || href.startsWith('http:')) assert.equal(button.tab,'_blank',label);
            else assert.equal(button.tab,null,label);
            continue;
          }
          const opener=primary.locator('button[aria-label=' + JSON.stringify(label) + ']');
          await opener.focus();
          await page.keyboard.press('Enter');
          const form=scope.locator('[role=region][aria-label=' + JSON.stringify(label+' link') + ']');
          const inputSpec=directory ? {label:'Local folder',field:'directory',value:'/synthetic/demo-folder'} : configureInputs[agent.id];
          assert.ok(inputSpec,label);
          const input=form.getByLabel(inputSpec.label,{exact:true});
          const launch=form.getByRole('link',{name:'Open '+agent.name,exact:true});
          assert.equal(await launch.count(),0,label+' before configuration');
          await input.fill(inputSpec.field==='directory' ? 'relative/path' : 'javascript:alert(1)');
          assert.equal(await launch.count(),0,label+' invalid configuration');
          await input.fill(inputSpec.value);
          assert.equal(await launch.getAttribute('href'),getAgentLink(agent.id,platform,{[inputSpec.field]:inputSpec.value}),label+' configured');
          assert.equal(Boolean(await launch.innerText()),!iconOnly,label+' configured visible text');
          await opener.focus();
          await page.keyboard.press('Enter');
        }
        const actionShelf=page.getByRole('region',{name:'Apps and plugins',exact:true});
        const links=await actionShelf.locator('a[aria-label]').evaluateAll(nodes=>nodes.map(node=>({
          label:node.getAttribute('aria-label'),href:node.getAttribute('href'),
          text:node.innerText,hasIcon:Boolean(node.querySelector('img')),
        })));
        for (const link of links) {
          const url=new URL(link.href);
          assert.notEqual(url.protocol,'javascript:');
          assert.equal(Boolean(link.text),!iconOnly,link.label);
          assert.equal(link.hasIcon,true,link.label);
        }
        const hrefs=links.map(({label,href})=>({label,href}));
        if (hrefsBefore) assert.deepEqual(hrefs,hrefsBefore);
        hrefsBefore=hrefs;
        if (new Set(hrefs.map(({href})=>href)).size!==hrefs.length) destinationDiff.push('duplicates');
        assert.equal(destinationDiff.length,0);
        validated.push({iconOnly,primary:predictions.length,configured:predictions.filter(row=>row.setup).length,staticActions:links.length});
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),person+' horizontal overflow');
      results.push({platform,variants:validated});
    }
    assert.ok((await page.getByRole('link',{name:'Download ZIP',exact:true}).getAttribute('href')).endsWith('/releases/latest/download/agent-deeplinks.zip'));
    return {person,version:browser.version(),actualModule,blockedRequests,results};
  } finally {
    await context.close();
  }
}

const previous=process.env.MATRIX_RESUME ? JSON.parse(readFileSync(destination,'utf8')).results : [];
const report={source,comparator:'SDK build byte-identical to the digest-verified npm v0.1.80 release',scope:'Visible links and exact core SDK output. No provider destination visited.',results:previous};
try {
  for (const [engine, configs] of [
    [chromium,[['Desktop Chromium',{},allPlatforms],['Pixel Chromium',devices['Pixel 9'],['android']]]],
    [firefox,[['Firefox at 375px',{viewport:{width:375,height:850}},allPlatforms]]],
    [webkit,[['Desktop WebKit',{},allPlatforms],['iPhone WebKit',devices['iPhone 15'],['ios']]]],
  ]) {
    if (process.env.MATRIX_SKIP_FIREFOX && engine === firefox) continue;
    if (process.env.MATRIX_FIREFOX_ONLY && engine !== firefox) continue;
    const remaining=configs.filter(([person])=>!previous.some(done=>done.person===person));
    if (!remaining.length) continue;
    const browser=await engine.launch({timeout:45000});
    try {
      for (const [person, options, coverage] of remaining) {
        report.results.push(await validateContext(browser,person,options,coverage));
        console.log(person,'passed',coverage.join(', '));
      }
    } finally {
      await browser.close();
    }
  }
  report.passed=true;
} catch (error) {
  report.error=String(error.message);
  process.exitCode=1;
}
writeFileSync(destination,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({passed:report.passed,error:report.error,profiles:report.results.length}));
