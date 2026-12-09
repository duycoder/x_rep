import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "..");
const load = (file, ctx) => vm.runInNewContext(readFileSync(path.join(root, file), "utf8"), ctx, { filename: file });

const ctx = { URL };
ctx.globalThis = ctx;
load("ttlink.js", ctx);
const { parseLink, checkItem, cdnOk, describeInterrupt, safeName } = ctx.XcsTikTok;

const CDN_URL = "https://v16-webapp-prime.tiktok.com/video/tos/useast2a/abc/?mime_type=video_mp4";
const allowed = { id: "7301234567890123456", user: "creator", url: CDN_URL, downloadSetting: 0, privateAccount: false, privateItem: false, secret: false };

test("parseLink accepts TikTok video links", () => {
  const p = parseLink("https://www.tiktok.com/@some.user/video/7301234567890123456?is_from_webapp=1&lang=en");
  assert.equal(p.ok, true);
  assert.equal(p.kind, "video");
  assert.equal(p.id, "7301234567890123456");
  assert.equal(p.user, "some.user");
  assert.equal(p.url, "https://www.tiktok.com/@some.user/video/7301234567890123456");
  assert.equal(parseLink("tiktok.com/@a/video/7301234567890123456").ok, true);
  assert.equal(parseLink("https://m.tiktok.com/v/7301234567890123456.html").id, "7301234567890123456");
  assert.equal(parseLink("https://www.tiktok.com/embed/v2/7301234567890123456").id, "7301234567890123456");
});

test("parseLink accepts short links", () => {
  assert.deepEqual({ ...parseLink("https://vm.tiktok.com/ZMabc123/") }, { ok: true, kind: "short", url: "https://vm.tiktok.com/ZMabc123/" });
  assert.equal(parseLink("https://www.tiktok.com/t/ZTabc123/").kind, "short");
});

test("parseLink rejects invalid and unsupported links with clear errors", () => {
  const err = (s) => parseLink(s).error;
  assert.match(err(""), /Chưa dán link/);
  assert.match(err("not a url at all"), /không hợp lệ/);
  assert.match(err("javascript:alert(1)"), /không hợp lệ/);
  assert.match(err("https://www.youtube.com/watch?v=x"), /Không phải link TikTok/);
  assert.match(err("https://tiktok.com.evil.example/@a/video/7301234567890123456"), /Không phải link TikTok/);
  assert.match(err("https://www.tiktok.com/@a/photo/7301234567890123456"), /bài ảnh/);
  assert.match(err("https://www.tiktok.com/@a/live"), /livestream/);
  assert.match(err("https://www.tiktok.com/@a"), /trang cá nhân/);
  assert.match(err("https://www.tiktok.com/explore"), /không phải một video/);
  assert.match(err("https://vm.tiktok.com/"), /rút gọn/);
});

test("checkItem only allows videos the creator lets people download", () => {
  assert.equal(checkItem(allowed).ok, true);
  assert.match(checkItem(null).error, /Chưa có dữ liệu/);
  assert.match(checkItem({ ...allowed, downloadSetting: 3 }).error, /tắt tải/);
  assert.match(checkItem({ ...allowed, canDownload: false }).error, /tắt tải/);
  assert.match(checkItem({ ...allowed, downloadSetting: undefined }).error, /không cho biết/);
  assert.match(checkItem({ ...allowed, privateItem: true }).error, /riêng tư/);
  assert.match(checkItem({ ...allowed, secret: true }).error, /riêng tư/);
  assert.match(checkItem({ ...allowed, privateAccount: true }).error, /tài khoản riêng tư/);
  assert.match(checkItem({ ...allowed, url: "" }).error, /link tải/);
  assert.match(checkItem({ ...allowed, url: "https://evil.example/v.mp4" }).error, /link tải/);
});

test("cdnOk only accepts https TikTok CDN hosts", () => {
  assert.equal(cdnOk(CDN_URL), true);
  assert.equal(cdnOk("https://v19-webapp-prime.us.tiktok.com/video/x"), true);
  assert.equal(cdnOk("https://v16m.tiktokcdn-us.com/abc/video.mp4"), true);
  assert.equal(cdnOk("http://v16m.tiktokcdn.com/abc"), false);
  assert.equal(cdnOk("https://www.tiktok.com/@a/video/1"), false);
  assert.equal(cdnOk("https://tiktokcdn.com.evil.example/x"), false);
  assert.equal(cdnOk("blob:https://www.tiktok.com/x"), false);
});

test("describeInterrupt and safeName", () => {
  assert.match(describeInterrupt("SERVER_FORBIDDEN"), /từ chối/);
  assert.match(describeInterrupt("NETWORK_FAILED"), /mạng/);
  assert.match(describeInterrupt("USER_CANCELED"), /huỷ/);
  assert.match(describeInterrupt("FILE_NO_SPACE"), /đầy/);
  assert.match(describeInterrupt("WHATEVER"), /WHATEVER/);
  assert.equal(safeName("a/b\\c:d"), "a_b_c_d");
  assert.equal(safeName(""), "tiktok");
});

test("tthook extracts video links and permission flags from page data", () => {
  const data = {
    __DEFAULT_SCOPE__: {
      "webapp.video-detail": {
        itemInfo: {
          itemStruct: {
            id: "7301234567890123456",
            privateItem: false,
            video: { playAddr: "https://v16-webapp-prime.tiktok.com/play", downloadAddr: CDN_URL },
            author: { uniqueId: "creator", downloadSetting: 3, privateAccount: false }
          }
        }
      }
    }
  };
  const posted = [];
  const listeners = {};
  const script = { textContent: JSON.stringify(data) };
  const win = {
    location: { origin: "https://www.tiktok.com", href: "https://www.tiktok.com/" },
    postMessage: (m) => posted.push(m),
    addEventListener: (t, f) => (listeners[t] = f),
    fetch: () => Promise.resolve(),
    XMLHttpRequest: function () {},
    document: { addEventListener: (t, f) => (listeners["doc:" + t] = f), querySelectorAll: () => [script] },
    JSON, URL, Map, Array
  };
  win.window = win;
  win.XMLHttpRequest.prototype = { open() {}, send() {} };
  load("tthook.js", win);
  listeners["doc:DOMContentLoaded"]();
  assert.equal(posted.length, 1);
  const [it] = posted[0].items;
  assert.equal(posted[0].source, "xcs-tt");
  assert.equal(it.id, "7301234567890123456");
  assert.equal(it.user, "creator");
  assert.equal(it.url, CDN_URL, "prefers downloadAddr");
  assert.equal(it.downloadSetting, 3);
  // Item round-trips to the policy check: this creator turned downloads off.
  assert.match(checkItem(it).error, /tắt tải/);
});

test("only real MP4 video responses are saved, never HTML pages", () => {
  const { videoType, isMp4, describeHttp } = ctx.XcsTikTok;
  assert.equal(videoType("video/mp4"), true);
  assert.equal(videoType("application/octet-stream"), true);
  assert.equal(videoType(""), true, "missing header is decided by the MP4 byte check");
  assert.equal(videoType("text/html; charset=utf-8"), false);
  assert.equal(videoType("application/json"), false);
  const mp4 = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const html = new TextEncoder().encode("<!DOCTYPE html><html>");
  assert.equal(isMp4(mp4), true);
  assert.equal(isMp4(html), false);
  assert.equal(isMp4(undefined), false);
  assert.match(describeInterrupt("NOT_VIDEO"), /trang web thay vì video/);
  assert.match(describeHttp(403), /từ chối/);
  assert.match(describeHttp(404), /không còn/);
  assert.match(describeHttp(500), /500/);
});
