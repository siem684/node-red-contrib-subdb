const test = require("node:test");
const assert = require("node:assert");
const Module = require("module");
const path = require("path");

const nodeFile = path.join(__dirname, "..", "get-subs.js");

// Stand-in for the subdb library: every callback is queued so a test decides when it runs.
let pending, downloads;
function FakeSubDb() {
  this.computeHash = (file, cb) => pending.push({ stage: "hash", file, cb });
  this.api = {
    search_subtitles: (hash, cb) => pending.push({ stage: "search", cb }),
    download_subtitle: (hash, lang, file, cb) => {
      downloads.push(file);
      pending.push({ stage: "download", cb });
    }
  };
}

const load = Module._load;
Module._load = function(request, ...rest) {
  return request === "subdb" ? FakeSubDb : load.call(this, request, ...rest);
};

function createNode() {
  pending = [];
  downloads = [];
  const node = { errors: [], statuses: [] };
  let Type;
  require(nodeFile)({
    nodes: {
      createNode: self => {
        self.on = (event, handler) => (node.input = handler);
        self.status = s => node.statuses.push(s.text);
        self.error = (err, msg) => node.errors.push([err, msg]);
      },
      registerType: (name, constructor) => (Type = constructor)
    }
  });
  new Type({});
  return node;
}

test("overlapping messages each keep their own subtitle filename", () => {
  const node = createNode();
  node.input({ payload: "a.mp4" });
  node.input({ payload: "b.mp4" });
  const [a, b] = pending.splice(0);
  for (const first of [a, b]) {
    first.cb(null, "hash");
    pending.pop().cb(null, ["en"]);
    pending.pop().cb(null, "saved");
  }
  assert.deepStrictEqual(downloads, ["a.srt", "b.srt"]);
  assert.deepStrictEqual(node.statuses, ["a.srt", "b.srt"]);
});

for (const failing of ["hash", "search", "download"]) {
  test(`a ${failing} failure is reported with its message`, () => {
    const node = createNode();
    const msg = { payload: "a.mp4" };
    const error = new Error(failing + " failed");
    node.input(msg);
    while (pending.length) {
      const step = pending.shift();
      if (step.stage === failing) step.cb(error);
      else step.cb(null, step.stage === "search" ? ["en"] : "ok");
    }
    assert.strictEqual(node.errors.length, 1);
    assert.strictEqual(node.errors[0][0], error);
    assert.strictEqual(node.errors[0][1], msg);
    assert.deepStrictEqual(node.statuses, []);
  });
}

for (const empty of ["search", "download"]) {
  test(`no subtitle found at ${empty} shows a status instead of success`, () => {
    const node = createNode();
    node.input({ payload: "a.mp4" });
    while (pending.length) {
      const step = pending.shift();
      if (step.stage === empty) step.cb(null, ""); // what subdb 0.0.3 passes on a 404
      else step.cb(null, step.stage === "search" ? ["en"] : "ok");
    }
    assert.deepStrictEqual(node.statuses, ["no subtitle found"]);
    assert.deepStrictEqual(node.errors, []);
    assert.strictEqual(downloads.length, empty === "search" ? 0 : 1);
  });
}
