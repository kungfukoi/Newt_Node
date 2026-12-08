import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { withOutputFileClaims } from "../server/output-file-claims.js";
import {
  createOutputTargetAsset,
  externalOutputFilePathFromPublicPath,
  externalOutputPublicPath,
  previewOutputTargetAsset
} from "../server/outputTargets.js";

async function withTempOutputDir(callback) {
  const directory = await mkdtemp(path.join(tmpdir(), "newtnode-output-"));
  try {
    await callback(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("preview honors a live claim, and failed operations release unpublished names", async () => {
  await withTempOutputDir(async directory => {
    const body = { outputTargetPath: directory, outputTargetFileName: "take" };
    await assert.rejects(withOutputFileClaims(async () => {
      await createOutputTargetAsset(body, "video", ".mp4");
      assert.equal((await previewOutputTargetAsset(body, "video", ".mp4")).fileName, "take-2.mp4");
      throw new Error("cancelled");
    }), /cancelled/);
    assert.equal((await previewOutputTargetAsset(body, "video", ".mp4")).fileName, "take.mp4");
  });
});

test("independent writers retain their names until completion or process exit", async () => {
  await withTempOutputDir(async directory => {
    const moduleUrl = new URL("../server/outputTargets.js", import.meta.url).href;
    const body = { outputTargetPath: directory, outputTargetFileName: "shot_$index_final" };
    const code = `
      import { createOutputTargetAsset } from ${JSON.stringify(moduleUrl)};
      const result = await createOutputTargetAsset(${JSON.stringify(body)}, "video", ".mp4");
      process.stdout.write(result.fileName);
      process.stdin.resume();
    `;
    const writer = spawn(process.execPath, ["--input-type=module", "-e", code], { windowsHide: true });
    const exited = once(writer, "exit");
    try {
      const [name] = await Promise.race([once(writer.stdout, "data"), exited.then(() => { throw new Error("Writer exited before claiming its file"); })]);
      assert.equal(name.toString(), "shot_01_final.mp4");
      await withOutputFileClaims(async () => {
        assert.equal((await previewOutputTargetAsset(body, "video", ".mp4")).fileName, "shot_02_final.mp4");
        const second = await createOutputTargetAsset(body, "video", ".mp4");
        assert.equal(second.fileName, "shot_02_final.mp4");
        await writeFile(second.filePath, "second");
      });
    } finally { writer.kill(); await exited; }
    await withOutputFileClaims(async () => {
      const recovered = await createOutputTargetAsset(body, "video", ".mp4");
      assert.equal(recovered.fileName, "shot_01_final.mp4");
    });
  });
});

test("simultaneous window exports reserve distinct filenames in a shared output directory", async () => {
  await withTempOutputDir(async directory => {
    const targets = await Promise.all(Array.from({ length: 12 }, () => createOutputTargetAsset({ outputTargetPath: directory, outputTargetFileName: "take" }, "video", ".mp4", "", { rootDir: directory })));
    assert.equal(new Set(targets.map(target => target.filePath)).size, 12);
  });
});

test("draft output allocates an index once and leaves the matching stem available for finishing", async () => {
  await withTempOutputDir(async directory => {
    await writeFile(path.join(directory, "CartoonSubway_2k_01.mp4"), "existing clip");
    const request = { outputTargetPath: directory, outputTargetFileName: "CartoonSubway_2k_$index", seedanceDraftOutput: true };
    const preview = await previewOutputTargetAsset(request, "video", ".mp4");
    assert.equal(preview.fileName, "CartoonSubway_2k_02_draft.mp4");
    const drafts = await Promise.all([createOutputTargetAsset(request, "video", ".mp4"), createOutputTargetAsset(request, "video", ".mp4")]);
    assert.deepEqual(drafts.map(item => item.fileName).sort(), ["CartoonSubway_2k_02_draft.mp4", "CartoonSubway_2k_03_draft.mp4"]);
    const finished = await createOutputTargetAsset({ ...request, outputTargetFileName: "$filename", seedanceDraftOutput: false,
      seedanceFinishedFileName: "CartoonSubway_2k_02.mp4" }, "video", ".mp4");
    assert.equal(finished.fileName, "CartoonSubway_2k_02.mp4");
    const explicit = { ...request, outputTargetFileName: "extra_draft.mov" };
    assert.equal((await createOutputTargetAsset(explicit, "video", ".mp4")).fileName, "extra_draft.mov");
    assert.equal((await createOutputTargetAsset(explicit, "video", ".mp4")).fileName, "extra-2_draft.mov");
  });
});

test("Output filename tokens use the input node name, date, and timestamp", async () => {
  await withTempOutputDir(async (directory) => {
    const target = await createOutputTargetAsset(
      {
        outputTargetPath: path.join(directory, "$date"),
        outputTargetFileName: "$node_$date_$time",
        outputTargetNodeTitle: "Final Output",
        outputTargetSourceNodeTitle: "Video Model"
      },
      "video",
      ".mp4",
      "",
      { rootDir: directory, now: new Date(2026, 7, 5, 14, 3, 9) }
    );

    assert.equal(target.fileName, "Video Model_2026-08-05_14-03-09.mp4");
    assert.equal(path.basename(path.dirname(target.filePath)), "2026-08-05");
    await assert.rejects(stat(target.filePath), { code: "ENOENT" });
  });
});

test("legacy $node_name resolves to the input node name", async () => {
  await withTempOutputDir(async (directory) => {
    const target = await createOutputTargetAsset(
      {
        outputTargetPath: directory,
        outputTargetFileName: "$node_name",
        outputTargetNodeTitle: "Final Output",
        outputTargetSourceNodeTitle: "Image Model"
      },
      "image",
      ".png",
      "",
      { rootDir: directory, now: new Date(2026, 7, 5, 14, 3, 9) }
    );

    assert.equal(target.fileName, "Image Model.png");
  });
});

test("Output $filename preserves the source filename without its extension", async () => {
  await withTempOutputDir(async (directory) => {
    const target = await previewOutputTargetAsset(
      {
        outputTargetPath: path.join(directory, "$filename"),
        outputTargetFileName: "$filename_$index",
        outputTargetSourceNodeTitle: "Video",
        outputTargetSourceFileName: "Original Plate.v2.mov"
      },
      "video",
      ".mp4",
      "",
      { rootDir: directory, now: new Date(2026, 7, 5, 14, 3, 9) }
    );

    assert.equal(target.fileName, "Original Plate.v2_01.mp4");
    assert.equal(path.basename(path.dirname(target.filePath)), "Original Plate.v2");
  });
});

test("Output node name remains available through explicit output tokens", async () => {
  await withTempOutputDir(async (directory) => {
    const target = await createOutputTargetAsset(
      {
        outputTargetPath: directory,
        outputTargetFileName: "$output_node_$index",
        outputTargetNodeTitle: "Final Output",
        outputTargetSourceNodeTitle: "Video Model"
      },
      "video",
      ".mp4",
      "",
      { rootDir: directory, now: new Date(2026, 7, 5, 14, 3, 9) }
    );

    assert.equal(target.fileName, "Final Output_01.mp4");
  });
});

test("Output $index token picks the next available filename number", async () => {
  await withTempOutputDir(async (directory) => {
    await writeFile(path.join(directory, "Video Model_01.mp4"), "existing");

    const firstTarget = await createOutputTargetAsset(
      {
        outputTargetPath: directory,
        outputTargetFileName: "$node_$index",
        outputTargetNodeTitle: "Final Output",
        outputTargetSourceNodeTitle: "Video Model"
      },
      "video",
      ".mp4",
      "",
      { rootDir: directory, now: new Date(2026, 7, 5, 14, 3, 9) }
    );
    const secondTarget = await createOutputTargetAsset(
      {
        outputTargetPath: directory,
        outputTargetFileName: "$node_$index",
        outputTargetNodeTitle: "Final Output",
        outputTargetSourceNodeTitle: "Video Model"
      },
      "video",
      ".mp4",
      "",
      { rootDir: directory, now: new Date(2026, 7, 5, 14, 3, 9) }
    );

    assert.equal(firstTarget.fileName, "Video Model_02.mp4");
    assert.equal(secondTarget.fileName, "Video Model_03.mp4");
  });
});

test("Output saves without $index still avoid overwriting existing files", async () => {
  await withTempOutputDir(async (directory) => {
    await writeFile(path.join(directory, "Video Model.mp4"), "existing");

    const target = await createOutputTargetAsset(
      {
        outputTargetPath: directory,
        outputTargetFileName: "$node",
        outputTargetNodeTitle: "Final Output",
        outputTargetSourceNodeTitle: "Video Model"
      },
      "video",
      ".mp4",
      "",
      { rootDir: directory, now: new Date(2026, 7, 5, 14, 3, 9) }
    );

    assert.equal(target.fileName, "Video Model-2.mp4");
    await assert.rejects(stat(target.filePath), { code: "ENOENT" });
  });
});

test("Output filename preview resolves tokens without creating the target file", async () => {
  await withTempOutputDir(async (directory) => {
    const target = await previewOutputTargetAsset(
      {
        outputTargetPath: directory,
        outputTargetFileName: "$node_$date_$index",
        outputTargetNodeTitle: "Preview Output",
        outputTargetSourceNodeTitle: "Image Model"
      },
      "image",
      ".png",
      "",
      { rootDir: directory, now: new Date(2026, 7, 5, 14, 3, 9) }
    );

    assert.equal(target.fileName, "Image Model_2026-08-05_01.png");
    await assert.rejects(stat(target.filePath), { code: "ENOENT" });
  });
});

test("Output target resolution rebases a copied package path to the open workflow package", async () => {
  await withTempOutputDir(async (directory) => {
    const packagePath = path.join(directory, "SubwayStation");
    const target = await previewOutputTargetAsset(
      {
        workflowPackagePath: packagePath,
        outputTargetPath: "C:\\Users\\someone\\Projects\\SubwayStation\\outputs\\Selects",
        outputTargetFileName: "$node_$index",
        outputTargetSourceNodeTitle: "Video Model"
      },
      "video",
      ".mp4",
      "",
      { rootDir: directory }
    );

    assert.equal(path.dirname(target.filePath), path.join(packagePath, "outputs", "Selects"));
    assert.equal(target.fileName, "Video Model_01.mp4");
  });
});

test("selected Output format overrides an extension typed in the filename field", async () => {
  await withTempOutputDir(async (directory) => {
    const target = await previewOutputTargetAsset(
      {
        outputTargetPath: directory,
        outputTargetFileName: "$node.png",
        outputTargetSourceNodeTitle: "Timeline"
      },
      "video",
      ".mov",
      "",
      { rootDir: directory, forceExtension: true }
    );

    assert.equal(target.fileName, "Timeline.mov");
  });
});

test("external output public paths round-trip filenames with spaces", async () => {
  await withTempOutputDir(async (directory) => {
    const filePath = path.join(directory, "Output Copy_02.mp4");
    const publicPath = externalOutputPublicPath(filePath);

    assert.match(publicPath, /\/Output%20Copy_02\.mp4$/);
    assert.equal(externalOutputFilePathFromPublicPath(publicPath), path.resolve(filePath));
  });
});
