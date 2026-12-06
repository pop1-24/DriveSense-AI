import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

async function compile(name, imports={}) {
  let source=await readFile(new URL('../src/vision/'+name+'.ts',import.meta.url),'utf8');
  for(const [original,replacement] of Object.entries(imports))source=source.replaceAll("'"+original+"'","'"+replacement+"'");
  const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
  return 'data:text/javascript;base64,'+Buffer.from(outputText).toString('base64');
}
const measures=await compile('measurements');
const {measure,orientation,emptyMeasurements}=await import(measures);
const {DriverEngine}=await import(await compile('driverState',{'./measurements':measures}));
const {defaults,validateSettings}=await import(await compile('browserSettings'));
const clean={ear:.30,mar:.16,yaw:0,pitch:0,roll:0};
const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];

test('EAR and MAR use pixel aspect ratio and reject incomplete landmarks',()=>{
  const points=Array.from({length:478},()=>({x:.5,y:.5}));
  const set=(index,x,y)=>{points[index]={x:x/640,y:y/480};};
  for(const eye of [[362,385,387,263,373,380],[33,160,158,133,153,144]]){
    eye.forEach((index,i)=>set(index,[230,240,250,270,250,240][i],[200,194,194,200,206,206][i]));
  }
  [61,291,13,14,81,178,311,402].forEach((index,i)=>set(index,[200,260,230,230,220,220,240,240][i],[320,320,314,326,314,326,314,326][i]));
  const measured=measure(points,640,480,identity);
  assert.ok(Math.abs(measured.ear-.3)<1e-6);
  assert.ok(Math.abs(measured.mar-.2)<1e-6);
  assert.equal(measure([],640,480).ear,null);
});

test('head-pose matrices report calibrated-neutral axes and preserve yaw sign',()=>{
  const a=Math.PI/6;
  const [c,s]=[Math.cos(a),Math.sin(a)];
  const pose=orientation([c,0,s,0,0,1,0,0,-s,0,c,0,0,0,0,1]);
  assert.ok(Math.abs(pose.yaw-30)<1e-6);
  assert.equal(pose.pitch,0);
  assert.equal(orientation(Array(16).fill(0)).yaw,null);
});

test('normal blinks do not trigger warnings; sustained closure escalates; gaps reset',()=>{
  const engine=new DriverEngine();
  assert.equal(engine.update(clean,false,0,defaults).state,'NORMAL');
  assert.equal(engine.update({...clean,ear:.1},false,.1,defaults).state,'NORMAL');
  let packet;
  for(let i=2;i<=42;i++)packet=engine.update({...clean,ear:.1},false,i/10,defaults);
  assert.equal(packet.state,'CRITICAL');
  assert.equal(engine.update(emptyMeasurements,null,10,defaults).state,'UNAVAILABLE');
  assert.equal(engine.update({...clean,ear:.1},false,10.1,defaults).durations[0],0);
});

test('PERCLOS needs valid coverage and one mouth episode is counted once',()=>{
  const engine=new DriverEngine();
  let packet;
  for(let i=0;i<=180;i++){
    packet=engine.update({...clean,mar:i>25&&i<85?.9:.16},false,i/10,defaults);
    if(i<150) assert.equal(packet.perclos,null);
  }
  assert.equal(packet.yawns,1);
  assert.equal(packet.perclos,0);
  assert.equal(engine.update(emptyMeasurements,null,18.1,defaults).perclos,null);
});

test('phone persistence requires timed evidence and invalid observations do not imply clear',()=>{
  const engine=new DriverEngine();
  assert.equal(engine.update(clean,null,0,defaults).state,'UNAVAILABLE');
  let packet;
  for(let i=1;i<=17;i++)packet=engine.update(clean,true,i/10,defaults);
  assert.equal(packet.type,'DISTRACTED_PHONE');
  assert.equal(engine.update(clean,null,1.8,defaults).state,'UNAVAILABLE');
});

test('settings reject incompatible duration order and unsupported resolution',()=>{
  assert.throws(()=>validateSettings({...defaults,ear_critical_time_sec:.5}),/Critical durations/);
  assert.throws(()=>validateSettings({...defaults,width:2000}),/camera/);
  assert.doesNotThrow(()=>validateSettings(defaults));
});
