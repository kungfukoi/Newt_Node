import test from "node:test";
import assert from "node:assert/strict";
import { compileDirectorStyleTransferPrompt, prepareDirectorStyleTransferRequest } from "../src/directorStyleTransferRequest.js";
import { filmDirectorVideoModelOptions } from "../src/filmDirectorVideoModels.js";
import { buildMinimaxH3ReferencePrompt } from "../src/minimaxH3.js";
import { buildGeminiOmniPrompt } from "../src/geminiOmni.js";
import { clipKlingDirectorPrompt, protectKlingDirectorPrompt, restoreKlingDirectorPrompt } from "../src/klingDirectorPromptOptimization.js";
const references = [1,2,3,4].map(n=>({type:"style",tag:`@DirectorStyle${n}`,url:`/style-${n}.jpg`,boardUrl:"/board.png"})).concat([
  {type:"character",tag:"@Girl",url:"/girl.png"},{type:"location",tag:"@Dojo",url:"/dojo.png"}
]);
const director={approach:"style-transfer",styleDirection:"StyleTransfer is blocked because images were not transferred.",references};
for (const model of filmDirectorVideoModelOptions) {
  test(`${model} receives a complete moodboard role plan without stale planning errors`,()=>{
    const prepared=prepareDirectorStyleTransferRequest({prompt:"Style Direction:\nStyleTransfer is blocked.\n\nShot List:\nCUT 1: @Girl punches in @Dojo.",filmDirector:director,model});
    const compiled=compileDirectorStyleTransferPrompt({...prepared});
    assert.match(compiled,/rendering technique ONLY/);
    assert.match(compiled,/@Girl: character identity/);
    assert.match(compiled,/@Dojo: location geometry/);
    assert.doesNotMatch(compiled,/StyleTransfer is blocked/);
    assert.match(compiled,/Derive the target medium/);
    if(model==="Kling O3 Pro"){
      assert.equal(prepared.filmDirector.references.length,3);
      assert.equal(prepared.filmDirector.references[0].url,"/board.png");
    }else assert.equal(prepared.filmDirector.references.length,6);
  });
}
test("MiniMax native mappers preserve style roles for hosted and local backends",()=>{
  const prompt=compileDirectorStyleTransferPrompt({prompt:"@Girl punches.",filmDirector:director});
  for(const syntax of ["fal","sglang"]){
    const native=buildMinimaxH3ReferencePrompt(prompt,{imageNames:references.map(r=>r.tag.slice(1)),syntax});
    assert.doesNotMatch(native,/@DirectorStyle|@Girl|@Dojo/);
    assert.match(native,/rendering technique ONLY/);
    assert.match(native,/character identity/);
    assert.match(native,syntax==="fal"?/Image 1/:/<Picture 1>/);
  }
});
test("Gemini native image tokens retain all moodboard and content roles",()=>{
  const prompt=compileDirectorStyleTransferPrompt({prompt:"@Girl punches.",filmDirector:director});
  const native=buildGeminiOmniPrompt({prompt,references:references.map(r=>({...r,label:r.tag})),generateAudio:false});
  assert.match(native,/<IMAGE_REF_0>: rendering technique ONLY/);
  assert.match(native,/<IMAGE_REF_4>: character identity/);
  assert.doesNotMatch(native,/@DirectorStyle|@Girl|@Dojo/);
});
test("Kling's 500-byte shot limit preserves both style authority and action",()=>{
  const prepared=prepareDirectorStyleTransferRequest({prompt:"@Girl punches in @Dojo.",filmDirector:director,model:"Kling O3 Pro"});
  const compact=compileDirectorStyleTransferPrompt({...prepared,compact:true});
  const protectedPrompt=protectKlingDirectorPrompt(compact);
  const restored=clipKlingDirectorPrompt(restoreKlingDirectorPrompt(protectedPrompt.prompt,protectedPrompt.literals));
  assert.ok(Buffer.byteLength(restored)<=500);
  assert.match(restored,/@DirectorStyle1.*rendering medium/);
  assert.match(restored,/@Girl punches in @Dojo/);
});
test("reference limits never silently discard unique content",()=>{
  assert.throws(()=>prepareDirectorStyleTransferRequest({prompt:"Scene",filmDirector:director,model:"Kling O3 Pro",directReferenceUrls:["/extra1","/extra2"]}),/reference limit/);
  assert.equal(director.references.length,6);
});
