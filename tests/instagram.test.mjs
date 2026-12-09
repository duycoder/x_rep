import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "..");
const ctx = { URL };
ctx.globalThis = ctx;
vm.runInNewContext(readFileSync(path.join(root, "iglink.js"), "utf8"), ctx, { filename: "iglink.js" });
const { parseLink, cdnOk, extract, extractText, fileName, describeInterrupt } = ctx.XcsInstagram;

const CDN = "https://scontent-hkg1-1.cdninstagram.com/o1/v/t16/f2/m86/AQN.mp4?efg=abc&oh=1";
const CDN2 = "https://instagram.fsgn2-1.fna.fbcdn.net/o1/v/t2/f2/m86/BQX.mp4?efg=def";

test("parseLink accepts post, reel and tv links", () => {
  const p = parseLink("https://www.instagram.com/p/Dgg330dBCr4/?hl=en");
  assert.equal(p.ok, true);
  assert.equal(p.code, "Dgg330dBCr4");
  assert.equal(p.url, "https://www.instagram.com/p/Dgg330dBCr4/");
  assert.equal(parseLink("instagram.com/reel/C1a2b3c4d5E/").url, "https://www.instagram.com/reel/C1a2b3c4d5E/");
  assert.equal(parseLink("https://www.instagram.com/reels/C1a2b3c4d5E/").code, "C1a2b3c4d5E");
  assert.equal(parseLink("https://www.instagram.com/some.user/p/C1a2b3c4d5E/").code, "C1a2b3c4d5E");
  assert.equal(parseLink("https://m.instagram.com/tv/C1a2b3c4d5E").url, "https://www.instagram.com/tv/C1a2b3c4d5E/");
  assert.equal(parseLink("https://www.instagram.com/p/C1a2b3c4d5E/?img_index=3").index, 3);
});

test("parseLink rejects invalid and unsupported links", () => {
  const err = (s) => parseLink(s).error;
  assert.match(err(""), /Chưa dán link/);
  assert.match(err("javascript:alert(1)"), /không hợp lệ/);
  assert.match(err("https://www.tiktok.com/@a/video/123"), /Không phải link Instagram/);
  assert.match(err("https://instagram.com.evil.example/p/C1a2b3c4d5E/"), /Không phải link Instagram/);
  assert.match(err("https://www.instagram.com/stories/someone/123/"), /story/);
  assert.match(err("https://www.instagram.com/someone/"), /trang cá nhân/);
  assert.match(err("https://www.instagram.com/reels/audio/123456/"), /không phải một bài/);
  assert.match(err("https://www.instagram.com/explore/"), /không phải một bài/);
});

test("cdnOk only allows Instagram/Facebook CDN over https", () => {
  assert.equal(cdnOk(CDN), true);
  assert.equal(cdnOk(CDN2), true);
  assert.equal(cdnOk(CDN.replace("https:", "http:")), false);
  assert.equal(cdnOk("https://evil.example/v.mp4"), false);
  assert.equal(cdnOk("https://cdninstagram.com.evil.example/v.mp4"), false);
  assert.equal(cdnOk("not a url"), false);
});

test("extract reads modern media with best video version", () => {
  const json = {
    data: {
      xdt_api__v1__media__shortcode__web_info: {
        items: [{
          code: "Dgg330dBCr4", pk: "111", user: { username: "creator" }, video_duration: 12.3,
          video_versions: [{ width: 480, height: 852, url: CDN2 }, { width: 720, height: 1280, url: CDN }]
        }]
      }
    }
  };
  const rec = extract(json).get("Dgg330dBCr4");
  assert.equal(rec.user, "creator");
  assert.equal(rec.videos.length, 1);
  assert.equal(rec.videos[0].url, CDN);
  assert.equal(rec.videos[0].dur, 12.3);
  assert.equal(fileName(rec, 0), "creator_Dgg330dBCr4.mp4");
  assert.equal(fileName(rec, 1), "creator_Dgg330dBCr4_2.mp4");
});

test("extract keeps carousel videos under the parent code, in order, skipping images", () => {
  const json = {
    code: "PARENT12345", pk: "1", user: { username: "u" }, video_versions: null,
    carousel_media: [
      { pk: "2", code: "CHILD000001", video_versions: [{ width: 1, height: 1, url: CDN }] },
      { pk: "3", image_versions2: { candidates: [] } },
      { pk: "4", video_versions: [{ width: 1, height: 1, url: CDN2 }] }
    ]
  };
  const out = extract(json);
  assert.equal(out.has("CHILD000001"), false);
  assert.deepEqual([...out.get("PARENT12345").videos.map((v) => v.url)], [CDN, CDN2]);
});

test("extract reads legacy shortcode media and sidecars", () => {
  const json = {
    graphql: {
      shortcode_media: {
        shortcode: "LEGACY12345", id: "9", owner: { username: "old" }, is_video: false,
        edge_sidecar_to_children: {
          edges: [
            { node: { shortcode: "KID00000001", id: "10", is_video: true, video_url: CDN, dimensions: { height: 1280 } } },
            { node: { shortcode: "KID00000002", id: "11", is_video: false, display_url: CDN2 } }
          ]
        }
      }
    }
  };
  const rec = extract(json).get("LEGACY12345");
  assert.equal(rec.user, "old");
  assert.deepEqual([...rec.videos.map((v) => v.url)], [CDN]);
});

test("extractText handles for(;;) prefix and multi-line responses", () => {
  const a = JSON.stringify({ code: "AAAAAAAAAAA", pk: "1", video_versions: [{ url: CDN }] });
  const b = JSON.stringify({ code: "BBBBBBBBBBB", pk: "2", video_versions: [{ url: CDN2 }] });
  const out = extractText(`for (;;);${a}\n${b}\n{broken`);
  assert.deepEqual([...out.keys()].sort(), ["AAAAAAAAAAA", "BBBBBBBBBBB"]);
  assert.equal(extractText("no videos here").size, 0);
});

test("describeInterrupt gives readable messages", () => {
  assert.match(describeInterrupt("NOT_VIDEO"), /trang web/);
  assert.match(describeInterrupt("SERVER_FORBIDDEN"), /từ chối/);
});
