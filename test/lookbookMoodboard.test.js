import test from "node:test";
import assert from "node:assert/strict";
import { importLookbookMoodboardImages } from "../src/lookbookMoodboard.js";

const context = { projectId: "project", projectName: "Dojo", workflowPackageId: "project", workflowPackagePath: "/fixtures/Dojo" };
const imageResponse = () => new Response(new Blob(["image-bytes"], { type: "image/jpeg" }));

test("Lookbook board images are uploaded with captured project context and use project-owned URLs", async () => {
  const examples = [1, 2].map(n => ({ localUrl: `/uploads/library/${n}.jpg`, catalogUrl: `/api/catalog/${n}`, fileName: `${n}.jpg`, filmStillPalette: ["#123456"] }));
  const originals = structuredClone(examples);
  const forms = [];
  const images = await importLookbookMoodboardImages(examples, {
    workflowContext: context, fetchImage: async () => imageResponse(), createId: () => "new-id",
    uploadAsset: async form => {
      forms.push(form);
      const fileName = form.get("asset").name;
      return { response: { ok: true }, data: { asset: { localUrl: `/workflow-assets/project/inputs/${fileName}`, storedFileName: `inputs/${fileName}`, fileName, mimeType: "image/jpeg" } } };
    }
  });
  assert.equal(forms.length, 2);
  for (const form of forms) {
    assert.equal(form.get("workflowPackagePath"), context.workflowPackagePath);
    assert.equal(form.get("workflowPackageId"), "project");
    assert.equal(form.get("nodeType"), "transfer");
    assert.equal(await form.get("asset").text(), "image-bytes");
  }
  assert.deepEqual(images.map(image => image.localUrl), ["/workflow-assets/project/inputs/1.jpg", "/workflow-assets/project/inputs/2.jpg"]);
  assert.deepEqual(images[0].filmStillPalette, ["#123456"]);
  assert.equal(images[0].catalogUrl, examples[0].catalogUrl);
  assert.deepEqual(examples, originals);
});

test("a retired library upload falls back to its catalog original before project import", async () => {
  const fetched = [];
  const images = await importLookbookMoodboardImages([{ localUrl: "/uploads/missing.jpg", catalogUrl: "/api/catalog/original", fileName: "original.jpg" }], {
    workflowContext: context,
    fetchImage: async url => { fetched.push(url); return url.includes("missing") ? new Response("missing", {status: 404}) : imageResponse(); },
    uploadAsset: async () => ({ response: {ok: true}, data: {asset: {localUrl: "/workflow-assets/project/inputs/original.jpg"}} })
  });
  assert.deepEqual(fetched, ["/uploads/missing.jpg", "/api/catalog/original"]);
  assert.match(images[0].localUrl, /^\/workflow-assets\/project\/inputs\//);
});

test("incomplete board imports reject instead of returning broken library references", async () => {
  let uploads = 0;
  await assert.rejects(importLookbookMoodboardImages([{localUrl:"/uploads/one"}, {localUrl:"/uploads/missing"}], {
    workflowContext: context,
    fetchImage: async url => url.endsWith("missing") ? new Response("missing",{status:404}) : imageResponse(),
    uploadAsset: async () => { uploads++; return {response:{ok:true},data:{asset:{localUrl:"/workflow-assets/project/inputs/one.jpg"}}}; }
  }), /Could not copy/);
  assert.equal(uploads, 1);
  await assert.rejects(importLookbookMoodboardImages([{localUrl:"/uploads/one"}], {
    workflowContext:context, fetchImage:async()=>imageResponse(),
    uploadAsset:async()=>({response:{ok:false},data:{error:"Project is unavailable"}})
  }), /Project is unavailable/);
});
