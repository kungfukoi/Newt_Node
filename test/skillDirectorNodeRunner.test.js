import assert from "node:assert/strict";
import test from "node:test";
import { nodeApi } from "../src/api/newtApi.js";
import { runSkillDirectorNode } from "../src/nodeRunners/skillDirector.js";

test("StyleTransfer analysis receives the same original examples used for video conditioning", async () => {
  const original = nodeApi.runSkillDirector;
  let request;
  nodeApi.runSkillDirector = async body => {
    request = body;
    return { response: { ok: true }, data: { action: "style", approach: "style-transfer", styleDirection: "Ink drawing" } };
  };
  try {
    await runSkillDirectorNode({ node: { id: "director", data: { skillDirectorAction: "style", skillApproach: "style-transfer" } },
      incoming: { characterIn: [], locationIn: [], imageIn: [], styleIn: [{ source: { type: "transfer", data: {
        title: "Ink board", resultUrl: "/outputs/collage.png", locked: true, activated: true,
        transferImages: [{ localUrl: "/inputs/one.png" }, { localUrl: "/inputs/two.png" }]
      } } }] }, sourceLabel: () => "Ink board" });
    assert.deepEqual(request.styleInputs.map(item => item.url), ["/inputs/one.png", "/inputs/two.png"]);
    assert.equal(request.styleInputs.some(item => item.url === "/outputs/collage.png"), false);
    assert.deepEqual(request.characterInputs, []);
  } finally { nodeApi.runSkillDirector = original; }
});

test("Director rejects a backend resetting StyleTransfer instead of accepting cinematic drafts", async () => {
  const original = nodeApi.runSkillDirector;
  const node = { id: "director", data: { skillDirectorAction: "style", skillApproach: "style-transfer", styleDirection: "Existing ink style" } };
  try {
    for (const approach of ["cinematic", undefined, "style-transfer"]) {
      nodeApi.runSkillDirector = async () => ({ response: { ok: true }, data: { action: "style", approach, styleDirection: "New ink style" } });
      const run = () => runSkillDirectorNode({ node, incoming: { characterIn: [], locationIn: [], imageIn: [], styleIn: [{ source: { data: { title: "Board", resultUrl: "/outputs/board.png" } } }] }, sourceLabel: () => "Board" });
      if (approach === "style-transfer") assert.equal((await run()).approach, "style-transfer");
      else await assert.rejects(run, /different approach/);
      assert.equal(node.data.skillApproach, "style-transfer");
      assert.equal(node.data.styleDirection, "Existing ink style");
    }
  } finally { nodeApi.runSkillDirector = original; }
});

test("Director build sends every connected Reference Setup asset, including the seventh Prop", async () => {
  const previousRun = nodeApi.runSkillDirector;
  let request;
  nodeApi.runSkillDirector = async (body) => {
    request = body;
    return { response: { ok: true }, data: { action: "build", text: "Built Director prompt." } };
  };
  try {
    const propNames = ["can", "frap", "Sign", "book", "koozie", "hat Copy", "goblet"];
    const source = (id, title) => ({ id, data: { title, resultUrl: `/outputs/${id}.png` } });
    const witch = source("witch", "witch");
    const result = await runSkillDirectorNode({
      node: {
        id: "director",
        data: {
          skillDirectorAction: "build",
          sceneOverview: "A still campaign image.",
          skillDurationSeconds: "still",
          lastRunReferenceTags: []
        }
      },
      incoming: {
        characterIn: [{ source: { ...witch, data: { ...witch.data, characterName: "witch", locked: true, activated: true } } }],
        locationIn: [{ source: source("location", "NoiseRedux1") }],
        imageIn: propNames.map((name, index) => ({ source: source(`prop-${index}`, name) }))
      },
      workflowContext: {},
      sourceLabel: (item) => item.data.title
    });

    assert.deepEqual(request.characterInputs.map((item) => item.tag), ["@Witch"]);
    assert.deepEqual(request.locationInputs.map((item) => item.tag), ["@NoiseRedux1"]);
    assert.deepEqual(request.elementInputs.map((item) => item.tag), ["@Can", "@Frap", "@Sign", "@Book", "@Koozie", "@HatCopy", "@Goblet"]);
    assert.equal(result.referenceTags.at(-1), "@Goblet");
  } finally {
    nodeApi.runSkillDirector = previousRun;
  }
});
