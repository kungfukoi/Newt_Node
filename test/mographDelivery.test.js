import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import ffmpeg from "ffmpeg-static";
import ffprobe from "@ffprobe-installer/ffprobe";
import express from "express";
import { registerMoGraphRoutes } from "../server/routes/mograph.js";

test("MoGraph encodes the selected delivery dimensions for guides and photographic overlays", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "newt-mograph-"));
  const filePath = path.join(dir, "motion.mp4");
  const history = [];
  const app = express();
  registerMoGraphRoutes(app, {
    ffmpeg, createTarget: async () => ({ filePath, publicPath:"/test/motion.mp4", fileName:"motion.mp4" }),
    projectFromBody: () => ({}), nodeFromBody: () => ({}), appendHistory: job => history.push(job),
    async probeVideoFile(file) {
      const { stdout } = await promisify(execFile)(ffprobe.path, ["-v","error","-count_frames","-select_streams","v:0","-show_entries","stream=width,height,nb_read_frames,r_frame_rate","-of","json",file]);
      const [stream] = JSON.parse(stdout).streams;
      assert.equal(stream.r_frame_rate, "24/1");
      return { width:stream.width,height:stream.height,fps:24,num_frames:Number(stream.nb_read_frames) };
    }
  });
  const server = app.listen(0,"127.0.0.1");
  try {
    await once(server,"listening");
    for (const [resolution,ratio,width,height,codec,tool] of [
      ["640 px","1:1",640,640,"jpeg","Warp Director"], ["1080p","16:9",1920,1080,"png"], ["1080p","9:16",1080,1920,"jpeg"], ["4K","16:9",3840,2160,"png"]
    ]) {
      const picture = sharp({create:{width,height,channels:3,background:"#399074"}});
      const frame = await picture.toFormat(codec).toBuffer();
      const header = Buffer.alloc(4); header.writeUInt32BE(frame.length);
      const packed = codec === "jpeg" ? Buffer.concat([header,frame]) : frame;
      const form = new FormData();
      for (const [key,value] of Object.entries({ratio,resolution,n:73,frameCodec:codec,mode:codec === "jpeg" ? "Overlay" : "Control"})) form.set(key,String(value));
      if (tool) form.set("tool",tool);
      form.set("frames", new Blob(Array(73).fill(packed)), "frames.bin");
      const response = await fetch("http://127.0.0.1:"+server.address().port+"/api/node/mograph",{method:"POST",body:form});
      const data = await response.json();
      assert.equal(response.status,200,data.error);
      assert.deepEqual(data.item.video,{width,height,fps:24,num_frames:73});
      assert.equal(history.at(-1).settings.height,height);
      assert.equal(history.at(-1).mode,tool || "Face Director");
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(dir,{recursive:true,force:true});
  }
});
