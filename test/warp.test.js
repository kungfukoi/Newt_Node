import test from "node:test";
import assert from "node:assert/strict";
import {cloudAt,warpPoints,warpField,displace,warpSignals,poseAt} from "../public/mograph/warp.mjs";
import {moGraphReferences} from "../server/routes/mograph.js";
import {nodeSchedulingKey} from "../src/nodeScheduling.js";

test("Warp sends the animated clip as the LTX video while Face keeps direct control",async()=>{
  const client={storage:{upload:async file=>file.text()}};
  assert.deepEqual(await moGraphReferences(client,"image","warped",null),{image_url:"image",video_url:"warped"});
  assert.deepEqual(await moGraphReferences(client,"image","rig","static"),{
    image_url:"image",video_url:"static",control_video_url:"rig",skip_control_preprocess:true
  });
});

test("Warp Director uses the selected tool's provider",()=>{
  const node={type:"mograph",data:{moGraphTool:"Warp Director",moGraphMode:"fal"}};
  assert.equal(nodeSchedulingKey(node),"localMedia");
  node.data.warpMode="fal";
  assert.equal(nodeSchedulingKey(node),"fal");
});

test("Warp Director arranges circular rings, partial arcs and single rays on non-square images",()=>{
  const c=cloudAt("Ring",.5,.5,"Test");
  c.columns=4;
  const shape=()=>warpPoints([c],0,200,100).map(p=>[Math.round(p.x),Math.round(p.y)]);
  assert.deepEqual(shape(),[[100,50],[114,50],[100,64],[86,50],[100,36]]);
  c.arc=180;
  c.columns=3;
  assert.deepEqual(shape(),[[100,50],[100,36],[114,50],[100,64]]);
  c.arc=0;
  c.rows=2;
  assert.deepEqual(shape(),[[100,50],[114,50],[121,50]]);
});

test("Individual offsets, row delay and audio add to keyed motion without changing rest positions",()=>{
  const c=cloudAt("Line",.5,.5,"Test");
  c.delay=2;
  c.keys=[{t:0,v:{x:0},ease:"Linear"},{t:10,v:{x:10,y1_0:8},ease:"Hold"},{t:20,v:{x:20}}];
  assert.equal(poseAt(c.keys,15).x,10);
  c.routes=[{target:"y",track:"kick",strength:4,mode:"scale"}];
  assert.throws(()=>warpSignals([c],[],73),/Reconnect/);
  const signals=warpSignals([c],[{id:"kick",energy:[0,0,0,0,0,1]}],73);
  const [center,a,b]=warpPoints([c],5,100,100,signals);
  assert.deepEqual([center.x,center.u,center.v,a.u,a.v,b.u,b.v],[50,55,54,60,58,63,50]);
  c.enabled=false;
  assert.equal(warpPoints([c],5,100,100).length,0);
});

test("Inverse warp moves the source pixel to its pin, with a stationary black mask and distant background",()=>{
  const w=100,h=100;
  const source=new Uint8ClampedArray(w*h*4),out=source.slice();
  for (let i=0;i<w*h;i++) {source[4*i]=i%w;source[4*i+3]=255;}
  const c=cloudAt("Point",.5,.5,"A");
  c.keys=[{t:0,v:{x:5}}];
  const field=warpField(warpPoints([c],0,w,h),w,h);
  displace(source,out,w,h,field);
  assert.equal(out[4*5055],50);
  assert.equal(out[4*5085],85);
  displace(source,out,w,h,field,new Uint8Array(w*h));
  assert.deepEqual(out,source);
});
