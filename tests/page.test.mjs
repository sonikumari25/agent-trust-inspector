// Tests for the page object that the form and the assistant share. They run without a
// browser: App.page's contact description and summary need no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import { App } from "../script.js";

test("describeContact names the origin and the files, and refuses bad input", () => {
  const ok = App.page.describeContact("https://peer.example/agents/transit");
  assert.equal(ok.ok, true);
  assert.equal(ok.origin, "https://peer.example");
  assert.equal(ok.networkName, "transit");
  assert.match(ok.files[0], /agents\/agent-manifest\.json$/);
  assert.equal(ok.warning, "");
  assert.equal(App.page.describeContact("not a url").ok, false);
  assert.equal(App.page.describeContact("ftp://peer.example/a/b").ok, false);
});

test("describeContact warns about addresses on the visitor's own machine or network", () => {
  assert.match(App.page.describeContact("http://127.0.0.1:9100/a/b").warning, /your own computer/);
  assert.match(App.page.describeContact("http://192.168.1.5/a/b").warning, /your own network/);
  assert.match(App.page.describeContact("http://peer.example/a/b").warning, /HTTPS/);
});

test("the summary is empty before the first inspection", () => {
  assert.deepEqual(App.page.getState(), { version: 0, report: null });
});

test("inspect refuses to run twice at once", async () => {
  App.page.busy = true;
  const result = await App.page.inspect("https://peer.example/a/b");
  App.page.busy = false;
  assert.equal(result.ok, false);
});
